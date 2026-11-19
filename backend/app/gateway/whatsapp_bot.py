"""2-Way WhatsApp Linked Device Gateway for SMARAN.AI.

Runs an isolated headless Chromium/Edge/Chrome session pointed at
https://web.whatsapp.com using Chrome DevTools Protocol (CDP) via the browser
already installed on this computer — zero extra downloads, works identically in
dev mode, PyInstaller builds, Microsoft Store MSIX, and Linux packages.

How it works:
1. User clicks "Connect WhatsApp" in SMARAN.AI -> headless browser opens
   https://web.whatsapp.com with a persistent profile in DATA_DIR/whatsapp_profile.
2. SMARAN.AI extracts WhatsApp Web's official Linked Devices QR code directly
   from the page and renders it live inside SMARAN.AI's UI (auto-refreshing as
   WhatsApp rotates the QR).
3. User scans the QR in WhatsApp -> Linked devices -> Link a device.
4. Once linked, SMARAN.AI stays connected persistently across restarts, watches
   for incoming prompts in "Message Yourself" (self-chat) or @smaran / /task
   commands (or all unread 1:1 DMs if enabled), runs SMARAN.AI's assistant or
   agent loop, and sends the reply directly back inside WhatsApp.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import queue
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.gateway import BaseGateway

logger = logging.getLogger("gateway.whatsapp")

_REPLY_HEADER = "\u2726 SMARAN.AI"
_TRIGGER_PREFIXES = (
    "@smaran",
    "/smaran",
    "/task",
    "/dots",
    "/dot",
    "/status",
    "/help",
    "/start",
    "/approve",
    "/decline",
)


def _default_user_agent() -> str:
    if sys.platform == "darwin":
        return (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
        )
    if sys.platform.startswith("linux"):
        return (
            "Mozilla/5.0 (X11; Linux x86_64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
        )
    return (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    )


def _profile_dir() -> str:
    override = os.getenv("SMARAN_WHATSAPP_PROFILE", "").strip()
    if override:
        return override
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "whatsapp_profile")


def _fingerprint(text: str) -> str:
    norm = re.sub(r"\s+", " ", (text or "").strip()).lower()
    return hashlib.sha1(norm.encode("utf-8", errors="ignore")).hexdigest()


def _qr_from_ref(data_ref: str) -> str:
    """Fallback QR PNG/SVG data URL from WhatsApp Web's [data-ref] token."""
    if not data_ref:
        return ""
    try:
        import io
        import segno
        qr = segno.make(data_ref, error="L")
        buf = io.BytesIO()
        qr.save(buf, kind="svg", scale=6, border=2, dark="#111111", light="#ffffff")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/svg+xml;base64,{b64}"
    except Exception as exc:  # noqa: BLE001
        logger.debug("segno fallback failed: %s", exc)
        return ""


def _strip_mention(text: str) -> str:
    cleaned = (text or "").strip()
    for prefix in ("@smaran.ai", "@smaran", "/smaran"):
        if cleaned.lower().startswith(prefix):
            rest = cleaned[len(prefix):].lstrip(" :,-\n\t")
            return rest or "/help"
    return cleaned


def _has_trigger_prefix(text: str) -> bool:
    low = (text or "").strip().lower()
    return any(low == p or low.startswith(p + " ") or low.startswith(p + ":") or low.startswith(p + "\n")
               for p in _TRIGGER_PREFIXES)


def _clean_stale_locks(profile_dir: str) -> None:
    """Remove stale Chromium lock files left by an unexpected exit."""
    for name in ("SingletonLock", "SingletonCookie", "SingletonSocket", "DevToolsActivePort"):
        path = os.path.join(profile_dir, name)
        try:
            if os.path.lexists(path):
                os.remove(path)
        except OSError:
            pass


_STATE_PROBE_JS = r"""
(() => {
  const loggedIn = Boolean(
    document.querySelector('#pane-side') ||
    document.querySelector('[aria-label="Chat list"]') ||
    document.querySelector('[data-testid="chat-list"]')
  );
  if (loggedIn) {
    let accountName = '';
    const profileImg = document.querySelector('header img[alt], [data-testid="menu-bar-user-avatar"] img');
    if (profileImg && profileImg.alt && !/profile/i.test(profileImg.alt)) {
      accountName = profileImg.alt.trim();
    }
    return { loggedIn: true, accountName };
  }

  // Auto-click WhatsApp's "Click to reload QR code" button if it timed out
  const reloadBtn = document.querySelector('[data-testid="refresh-large"], button[aria-label*="Reload"], [role="button"][aria-label*="Reload"]');
  if (reloadBtn) {
    try { reloadBtn.click(); } catch (e) {}
    return { loggedIn: false };
  } else {
    for (const el of document.querySelectorAll('button, [role="button"], span')) {
      const txt = (el.innerText || '').trim().toLowerCase();
      if (txt.includes('reload qr') || txt === 'click to reload qr code') {
        try { el.click(); } catch (e) {}
        return { loggedIn: false };
      }
    }
  }

  const refEl = document.querySelector('[data-ref]');
  const ref = refEl ? (refEl.getAttribute('data-ref') || '') : '';
  const canvas = document.querySelector('canvas[aria-label*="Scan"], canvas[aria-label*="QR"], canvas');
  let canvasDataUrl = '';
  let rect = null;
  if (canvas && canvas.width >= 120 && canvas.height >= 120) {
    try {
      canvasDataUrl = canvas.toDataURL('image/png');
    } catch (e) {}
    const r = canvas.getBoundingClientRect();
    if (r.width >= 100 && r.height >= 100) {
      rect = { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: r.height };
    }
  }
  const bodySnippet = (document.body ? document.body.innerText : '').slice(0, 300);
  return { loggedIn: false, ref, canvasDataUrl, rect, title: document.title, bodySnippet };
})()
"""


_SCAN_CHATS_JS = r"""
(() => {
  const pane = document.querySelector('#pane-side');
  if (!pane) return [];
  const rows = Array.from(pane.querySelectorAll('[role="listitem"], [role="row"]'));
  const out = [];
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const row = rows[i];
    const titleEl = row.querySelector('span[dir="auto"][title], span[title]');
    const title = titleEl ? (titleEl.getAttribute('title') || titleEl.innerText || '').trim() : '';
    if (!title) continue;
    const rawLines = (row.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
    const preview = rawLines.length >= 3 ? rawLines[rawLines.length - 1]
      : (rawLines.length >= 2 ? rawLines[1] : '');

    let unread = 0;
    const badge = row.querySelector('span[aria-label*="unread"], span[data-testid="icon-unread-count"]');
    if (badge) {
      const m = ((badge.getAttribute('aria-label') || badge.innerText || '').match(/\d+/) || []);
      unread = m.length ? parseInt(m[0], 10) : 1;
    }
    const isSelf = /\(you\)/i.test(title) || /message yourself/i.test(row.innerText || '');
    const isGroup = Boolean(row.querySelector('[data-icon="default-group"], [data-icon="default-group-refreshed"]'));
    row.setAttribute('data-smaran-wa-idx', String(i));
    out.push({ idx: i, title, preview, unread, isSelf, isGroup });
  }
  return out;
})()
"""


_READ_LAST_MSG_JS = r"""
(() => {
  const main = document.querySelector('#main');
  if (!main) return null;
  const headerTitle = (main.querySelector('header span[title], header [data-testid="conversation-info-header-chat-title"]')?.innerText || '').trim();
  const nodes = Array.from(main.querySelectorAll('div.message-in, div.message-out'));
  if (!nodes.length) return { headerTitle, empty: true };
  const last = nodes[nodes.length - 1];
  const isOutgoing = last.classList.contains('message-out');
  const idHolder = last.closest('[data-id]') || last.querySelector('[data-id]');
  const msgId = idHolder ? (idHolder.getAttribute('data-id') || '') : '';
  const textParts = Array.from(last.querySelectorAll('.selectable-text span, span.selectable-text'))
    .map(el => el.innerText || '')
    .filter(Boolean);
  const text = (textParts.length ? textParts.join('\n') : (last.innerText || '')).trim();
  const isGroup = Boolean(main.querySelector('header [data-icon="default-group"], header [data-icon="default-group-refreshed"]'));
  return { headerTitle, msgId, isOutgoing, text, isGroup };
})()
"""


class WhatsAppGateway(BaseGateway):
    """Real 2-way WhatsApp Linked Device gateway powered by headless CDP."""

    _instance: Optional["WhatsAppGateway"] = None

    def __init__(self) -> None:
        super().__init__("whatsapp")
        self.state: str = "stopped"         # stopped | starting | qr_ready | connected | error
        self.qr_data_url: str = ""
        self._last_ref: str = ""
        self.account_name: str = ""
        self.trigger_mode: str = "self_and_mention"  # self_and_mention | all_unread
        self.default_chat_id: str = ""
        self.last_error: str = ""
        self.messages_handled: int = 0
        self.last_message: Optional[Dict[str, str]] = None

        self._stop_event = threading.Event()
        self._worker_thread: Optional[threading.Thread] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._lock = threading.Lock()
        self._send_queue: "queue.Queue[Tuple[str, str, threading.Event, Dict[str, Any]]]" = queue.Queue()

        # CDP connection owned strictly by the worker thread
        self._proc: Optional[subprocess.Popen] = None
        self._ws = None
        self._cdp_id = 0
        self._port = 0

        # Deduplication & echo-prevention state
        self._seen_msg_ids: set = set()
        self._seen_chat_previews: Dict[str, str] = {}
        self._sent_fingerprints: List[str] = []
        self._baselined: bool = False

    @classmethod
    def get_instance(cls) -> "WhatsAppGateway":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def has_saved_session(self) -> bool:
        p = _profile_dir()
        return os.path.isdir(os.path.join(p, "Default")) or os.path.isdir(os.path.join(p, "IndexedDB"))

    def is_running(self) -> bool:
        return self._running and self._worker_thread is not None and self._worker_thread.is_alive()

    def status_dict(self) -> Dict[str, Any]:
        with self._lock:
            running = self.is_running()
            state = self.state if running else ("error" if self.last_error and self.state == "error" else "stopped")
            return {
                "running": running,
                "connected": running and state == "connected",
                "state": state,
                "qr_data_url": self.qr_data_url if (running and state == "qr_ready") else "",
                "account_name": self.account_name,
                "trigger_mode": self.trigger_mode,
                "default_chat_id": self.default_chat_id,
                "messages_handled": self.messages_handled,
                "last_message": self.last_message,
                "has_saved_session": self.has_saved_session(),
                "problem": self.last_error or "",
            }

    def set_config(self, trigger_mode: Optional[str] = None, default_chat_id: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            if trigger_mode in ("self_and_mention", "all_unread"):
                self.trigger_mode = trigger_mode
            if default_chat_id is not None:
                self.default_chat_id = re.sub(r"[^\d+]", "", str(default_chat_id).strip())
        try:
            from app.gateway import saved
            saved.update("whatsapp", trigger_mode=self.trigger_mode, default_chat_id=self.default_chat_id)
        except Exception:  # noqa: BLE001
            pass
        return self.status_dict()

    # ── Lifecycle ──────────────────────────────────────────────────────────

    async def start(self, config: Optional[Dict[str, Any]] = None) -> bool:
        cfg = config or {}
        if cfg.get("trigger_mode") in ("self_and_mention", "all_unread"):
            self.trigger_mode = cfg["trigger_mode"]
        if cfg.get("default_chat_id"):
            self.default_chat_id = re.sub(r"[^\d+]", "", str(cfg["default_chat_id"]).strip())

        if self.is_running():
            return True

        from app.live_browser import find_browser
        browser_exe = find_browser()
        if not browser_exe:
            self.last_error = (
                "No Chrome, Edge, Chromium, or Brave browser was found on this computer. "
                "Install Microsoft Edge or Google Chrome to link WhatsApp."
            )
            self.state = "error"
            return False

        try:
            self._loop = asyncio.get_running_loop()
        except RuntimeError:
            self._loop = None

        with self._lock:
            self._stop_event.clear()
            self._running = True
            self.state = "starting"
            self.last_error = ""
            self.qr_data_url = ""
            self._last_ref = ""
            self._baselined = False

        self._worker_thread = threading.Thread(
            target=self._run_worker,
            args=(browser_exe,),
            name="smaran-whatsapp-gateway",
            daemon=True,
        )
        self._worker_thread.start()

        # Wait briefly (up to 4s) to catch immediate startup errors or fast QR/session ready
        deadline = time.time() + 4.0
        while time.time() < deadline:
            if self.state in ("qr_ready", "connected", "error"):
                break
            if not self._worker_thread.is_alive():
                break
            await asyncio.sleep(0.2)

        return self.state != "error" and self.is_running()

    async def stop(self) -> bool:
        self._stop_event.set()
        self._running = False
        thread = self._worker_thread
        if thread and thread.is_alive():
            await asyncio.to_thread(thread.join, 6.0)
        self._close_browser()
        with self._lock:
            self.state = "stopped"
            self.qr_data_url = ""
            self._running = False
        return True

    async def unlink(self) -> bool:
        """Stop WhatsApp gateway and delete the saved Linked Device browser session."""
        await self.stop()
        profile = _profile_dir()
        for _ in range(6):
            if not os.path.exists(profile):
                break
            shutil.rmtree(profile, ignore_errors=True)
            if os.path.exists(profile):
                await asyncio.sleep(0.4)
        with self._lock:
            self.account_name = ""
            self.last_error = ""
            self.qr_data_url = ""
            self._seen_msg_ids.clear()
            self._seen_chat_previews.clear()
            self._sent_fingerprints.clear()
        return True

    async def send_message(self, recipient_id: str, text: str) -> bool:
        res = await self.send_to_phone(recipient_id, text)
        return bool(res.get("sent"))

    async def send_to_phone(self, phone: str, text: str) -> Dict[str, Any]:
        """Send a WhatsApp message directly through the linked WhatsApp Web session."""
        if not self.is_running() or self.state != "connected":
            return {"sent": False, "reason": "WhatsApp is not linked yet. Scan the QR code first."}
        digits = re.sub(r"[^\d]", "", str(phone or ""))
        body = (text or "").strip()
        if not body:
            return {"sent": False, "reason": "Message text cannot be empty."}
        if not digits and not phone:
            return {"sent": False, "reason": "Phone number with country code is required."}

        done = threading.Event()
        result: Dict[str, Any] = {"sent": False, "reason": "Timed out waiting for WhatsApp Web."}
        self._send_queue.put((digits or str(phone), body, done, result))
        await asyncio.to_thread(done.wait, 25.0)
        return result

    # ── CDP Helpers (Worker Thread Only) ───────────────────────────────────

    def _cdp(self, method: str, params: Optional[Dict[str, Any]] = None, timeout: float = 15.0) -> Dict[str, Any]:
        if self._ws is None:
            raise RuntimeError("WhatsApp browser socket is closed.")
        self._cdp_id += 1
        wanted = self._cdp_id
        self._ws.send(json.dumps({"id": wanted, "method": method, "params": params or {}}))
        deadline = time.time() + timeout
        while True:
            rem = deadline - time.time()
            if rem <= 0:
                raise TimeoutError(f"CDP timeout on {method}")
            raw = self._ws.recv(timeout=rem)
            msg = json.loads(raw)
            if msg.get("id") == wanted:
                if "error" in msg:
                    raise RuntimeError(str(msg["error"].get("message", "CDP error")))
                return msg.get("result", {})

    def _eval(self, expression: str, timeout: float = 15.0) -> Any:
        res = self._cdp(
            "Runtime.evaluate",
            {"expression": expression, "returnByValue": True, "awaitPromise": True},
            timeout=timeout,
        )
        if res.get("exceptionDetails"):
            return None
        return res.get("result", {}).get("value")

    def _launch_browser(self, executable: str) -> None:
        from app.live_browser import OWN_PORTS
        from websockets.sync.client import connect

        profile = _profile_dir()
        os.makedirs(profile, exist_ok=True)
        _clean_stale_locks(profile)

        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self._port = sock.getsockname()[1]
        OWN_PORTS.add(self._port)

        ua = _default_user_agent()
        args = [
            executable,
            "--headless=new",
            f"--remote-debugging-port={self._port}",
            "--remote-debugging-address=127.0.0.1",
            f"--user-data-dir={profile}",
            f"--user-agent={ua}",
            "--hide-crash-restore-bubble",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--disable-sync",
            "--disable-blink-features=AutomationControlled",
            "--disable-features=Translate,OptimizationHints",
            "--window-size=1280,900",
            "about:blank",
        ]
        if sys.platform.startswith("linux") and hasattr(os, "geteuid") and os.geteuid() == 0:
            args.insert(1, "--no-sandbox")

        flags = 0
        if sys.platform == "win32":
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

        self._proc = subprocess.Popen(
            args,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=flags,
        )

        target = None
        deadline = time.time() + 20.0
        while time.time() < deadline and not self._stop_event.is_set():
            if self._proc.poll() is not None:
                raise RuntimeError("Headless browser exited unexpectedly while starting WhatsApp Web.")
            time.sleep(0.3)
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self._port}/json/list", timeout=2) as resp:
                    pages = [t for t in json.load(resp) if t.get("type") == "page"]
                    if pages:
                        target = pages[0]
                        break
            except OSError:
                continue

        if not target:
            raise RuntimeError("Could not attach to the headless browser for WhatsApp Web.")

        self._ws = connect(target["webSocketDebuggerUrl"], max_size=None, open_timeout=10)
        self._cdp("Page.enable")
        self._cdp("Runtime.enable")
        self._cdp("Network.enable")
        self._cdp("Network.setUserAgentOverride", {"userAgent": ua})
        self._cdp(
            "Page.addScriptToEvaluateOnNewDocument",
            {"source": "Object.defineProperty(navigator, 'webdriver', { get: () => undefined });"},
        )
        self._cdp("Page.navigate", {"url": "https://web.whatsapp.com"})

    def _close_browser(self) -> None:
        from app.live_browser import OWN_PORTS

        ws = self._ws
        self._ws = None
        if ws is not None:
            try:
                ws.close()
            except Exception:  # noqa: BLE001
                pass
        if self._port:
            OWN_PORTS.discard(self._port)
            self._port = 0
        proc = self._proc
        self._proc = None
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=4)
            except Exception:  # noqa: BLE001
                try:
                    proc.kill()
                except Exception:  # noqa: BLE001
                    pass

    # ── Worker Loop ────────────────────────────────────────────────────────

    def _run_worker(self, browser_exe: str) -> None:
        try:
            self._launch_browser(browser_exe)
        except Exception as exc:  # noqa: BLE001
            logger.warning("WhatsApp browser launch failed: %s", exc)
            with self._lock:
                self.last_error = str(exc)
                self.state = "error"
                self._running = False
            self._close_browser()
            return

        was_connected = False
        try:
            while not self._stop_event.is_set():
                if self._proc is None or self._proc.poll() is not None:
                    with self._lock:
                        self.last_error = "WhatsApp Web browser process stopped unexpectedly."
                        self.state = "error"
                    break

                probe = None
                try:
                    probe = self._eval(_STATE_PROBE_JS, timeout=12.0)
                except Exception as exc:  # noqa: BLE001
                    logger.debug("WhatsApp state probe error: %s", exc)
                    with self._lock:
                        if self.state == "qr_ready":
                            self.state = "starting"
                            self.qr_data_url = ""
                            self._last_ref = ""
                    time.sleep(1.5)
                    continue

                if not isinstance(probe, dict):
                    time.sleep(1.0)
                    continue

                if not probe.get("loggedIn"):
                    was_connected = False
                    self._baselined = False
                    ref = str(probe.get("ref") or "")
                    canvas_url = str(probe.get("canvasDataUrl") or "")
                    qr_img = ""

                    if canvas_url.startswith("data:image/png;base64,") and len(canvas_url) > 500:
                        qr_img = canvas_url
                    elif ref:
                        qr_img = self.qr_data_url if ref == self._last_ref else _qr_from_ref(ref)
                    elif probe.get("rect"):
                        try:
                            rect = probe["rect"]
                            shot = self._cdp(
                                "Page.captureScreenshot",
                                {
                                    "format": "png",
                                    "clip": {
                                        "x": float(rect["x"]),
                                        "y": float(rect["y"]),
                                        "width": float(rect["width"]),
                                        "height": float(rect["height"]),
                                        "scale": 1,
                                    },
                                },
                                timeout=8.0,
                            )
                            if shot.get("data"):
                                qr_img = "data:image/png;base64," + shot["data"]
                        except Exception:  # noqa: BLE001
                            pass

                    if qr_img:
                        with self._lock:
                            self._last_ref = ref
                            self.qr_data_url = qr_img
                            self.state = "qr_ready"
                            self.last_error = ""
                    else:
                        with self._lock:
                            self.qr_data_url = ""
                            self._last_ref = ""
                            self.state = "starting"
                    time.sleep(1.5)
                    continue

                # Logged in!
                if not was_connected:
                    was_connected = True
                    acct = str(probe.get("accountName") or "")
                    with self._lock:
                        self.state = "connected"
                        self.qr_data_url = ""
                        self.last_error = ""
                        if acct:
                            self.account_name = acct
                    try:
                        from app.gateway import saved
                        saved.save("whatsapp", {
                            "enabled": True,
                            "trigger_mode": self.trigger_mode,
                            "default_chat_id": self.default_chat_id,
                        })
                    except Exception:  # noqa: BLE001
                        pass

                # 1) Process any queued direct outbound sends
                self._drain_send_queue()

                # 2) Poll incoming messages and reply with SMARAN.AI
                self._poll_chats_once()

                time.sleep(1.8)
        except Exception as exc:  # noqa: BLE001
            logger.warning("WhatsApp worker loop crashed: %s", exc)
            with self._lock:
                self.last_error = str(exc)
                self.state = "error"
        finally:
            self._close_browser()
            with self._lock:
                self._running = False
                if self.state != "error":
                    self.state = "stopped"

    def _drain_send_queue(self) -> None:
        while not self._stop_event.is_set():
            try:
                target, text, done_ev, result = self._send_queue.get_nowait()
            except queue.Empty:
                break
            try:
                ok, reason = self._send_direct_via_web(target, text)
                result["sent"] = ok
                result["reason"] = reason
            except Exception as exc:  # noqa: BLE001
                result["sent"] = False
                result["reason"] = str(exc)
            finally:
                done_ev.set()

    def _send_direct_via_web(self, target: str, text: str) -> Tuple[bool, str]:
        if target.lower() == "self":
            chats = self._eval(_SCAN_CHATS_JS) or []
            self_chat = next((c for c in chats if c.get("isSelf")), None)
            if not self_chat:
                return False, "Could not find your 'Message Yourself' chat in WhatsApp."
            self._click_chat_index(self_chat["idx"])
            time.sleep(0.7)
            sent = self._type_and_send_in_active_chat(text)
            return (True, "Sent to your WhatsApp self-chat.") if sent else (False, "Compose box was not ready.")

        digits = re.sub(r"[^\d]", "", target)
        if not digits:
            return False, "Phone number must contain digits with country code (e.g. 919876543210)."

        url = f"https://web.whatsapp.com/send?phone={digits}&text={urllib.parse.quote(text)}"
        self._cdp("Page.navigate", {"url": url})
        deadline = time.time() + 18.0
        while time.time() < deadline and not self._stop_event.is_set():
            status = self._eval(r"""
            (() => {
              const body = (document.body ? document.body.innerText : '').toLowerCase();
              if (body.includes('phone number shared via url is invalid')) {
                return { invalid: true };
              }
              const sendBtn = document.querySelector(
                '#main footer button[aria-label="Send"], #main footer [data-testid="compose-btn-send"], ' +
                '#main footer span[data-icon="send"], #main footer span[data-icon="wds-ic-send-filled"]'
              );
              const box = document.querySelector('#main footer div[contenteditable="true"][role="textbox"], #main footer div[contenteditable="true"]');
              if (sendBtn && box) {
                const clickable = sendBtn.closest('button') || sendBtn;
                clickable.click();
                return { clicked: true };
              }
              return { ready: Boolean(box) };
            })()
            """)
            if isinstance(status, dict):
                if status.get("invalid"):
                    self._cdp("Page.navigate", {"url": "https://web.whatsapp.com"})
                    return False, "WhatsApp says that phone number is not registered on WhatsApp."
                if status.get("clicked"):
                    self._record_sent(text)
                    time.sleep(1.0)
                    return True, f"Message sent on WhatsApp to +{digits}."
            time.sleep(0.7)
        return False, "Timed out waiting for WhatsApp Web send button."

    def _poll_chats_once(self) -> None:
        chats = self._eval(_SCAN_CHATS_JS)
        if not isinstance(chats, list):
            return

        if not self._baselined:
            for c in chats:
                self._seen_chat_previews[c["title"]] = c.get("preview", "")
                if c.get("isSelf") and not self.account_name:
                    with self._lock:
                        self.account_name = c["title"]
            self._baselined = True
            return

        candidates = []
        for c in chats:
            title = c.get("title", "")
            preview = c.get("preview", "")
            unread = int(c.get("unread") or 0)
            is_self = bool(c.get("isSelf"))
            is_group = bool(c.get("isGroup"))
            prev_seen = self._seen_chat_previews.get(title)

            if is_self:
                # Self-chat messages are never marked unread; detect preview changes
                if preview and preview != prev_seen and not preview.startswith(_REPLY_HEADER):
                    candidates.append(c)
            elif unread > 0:
                if self.trigger_mode == "all_unread":
                    if (not is_group) or _has_trigger_prefix(preview):
                        candidates.append(c)
                else:
                    if _has_trigger_prefix(preview):
                        candidates.append(c)

            self._seen_chat_previews[title] = preview

        for chat in candidates[:3]:
            if self._stop_event.is_set():
                break
            self._handle_candidate_chat(chat)

    def _click_chat_index(self, idx: int) -> None:
        self._eval(f"""
        (() => {{
          const row = document.querySelector('#pane-side [data-smaran-wa-idx="{int(idx)}"]');
          if (row) {{
            row.scrollIntoView({{ block: 'nearest' }});
            row.click();
          }}
        }})()
        """)

    def _handle_candidate_chat(self, chat: Dict[str, Any]) -> None:
        self._click_chat_index(chat["idx"])
        time.sleep(0.7)
        msg = self._eval(_READ_LAST_MSG_JS)
        if not isinstance(msg, dict) or msg.get("empty"):
            return

        text = str(msg.get("text") or "").strip()
        msg_id = str(msg.get("msgId") or f"{chat['title']}::{_fingerprint(text)}")
        is_outgoing = bool(msg.get("isOutgoing"))
        is_self = bool(chat.get("isSelf"))
        is_group = bool(msg.get("isGroup") or chat.get("isGroup"))

        if not text:
            return
        if msg_id in self._seen_msg_ids:
            return
        if text.startswith(_REPLY_HEADER) or _fingerprint(text) in self._sent_fingerprints:
            self._seen_msg_ids.add(msg_id)
            return
        if not is_self and is_outgoing:
            self._seen_msg_ids.add(msg_id)
            return
        if not is_self:
            if is_group and not _has_trigger_prefix(text):
                self._seen_msg_ids.add(msg_id)
                return
            if self.trigger_mode == "self_and_mention" and not _has_trigger_prefix(text):
                self._seen_msg_ids.add(msg_id)
                return

        self._seen_msg_ids.add(msg_id)
        if len(self._seen_msg_ids) > 1000:
            self._seen_msg_ids = set(list(self._seen_msg_ids)[-500:])

        prompt = _strip_mention(text)
        reply = self._generate_reply_sync(prompt)
        formatted = f"{_REPLY_HEADER}\n{reply.strip()}"[:3800]
        if self._type_and_send_in_active_chat(formatted):
            self._record_sent(formatted)
            with self._lock:
                self.messages_handled += 1
                self.last_message = {
                    "from": chat.get("title") or msg.get("headerTitle") or "WhatsApp",
                    "preview": prompt[:140],
                    "at": datetime.now(timezone.utc).isoformat(),
                }
            # Refresh seen preview so self-chat does not re-trigger on our reply
            self._seen_chat_previews[chat["title"]] = formatted.splitlines()[0]

    def _record_sent(self, text: str) -> None:
        fp = _fingerprint(text)
        self._sent_fingerprints.append(fp)
        # Also record the first line (WhatsApp chat list preview shows first line)
        first_line = (text or "").splitlines()[0].strip() if text else ""
        if first_line:
            self._sent_fingerprints.append(_fingerprint(first_line))
        if len(self._sent_fingerprints) > 200:
            self._sent_fingerprints = self._sent_fingerprints[-100:]

    def _type_and_send_in_active_chat(self, text: str) -> bool:
        focused = self._eval(r"""
        (() => {
          const box = document.querySelector(
            '#main footer div[contenteditable="true"][role="textbox"], ' +
            '#main footer div[contenteditable="true"]'
          );
          if (!box) return false;
          box.focus();
          return true;
        })()
        """)
        if not focused:
            return False

        lines = (text or "").replace("\r\n", "\n").split("\n")
        for idx, line in enumerate(lines):
            if line:
                self._cdp("Input.insertText", {"text": line})
            if idx < len(lines) - 1:
                self._cdp("Input.dispatchKeyEvent", {
                    "type": "keyDown", "key": "Enter", "code": "Enter",
                    "windowsVirtualKeyCode": 13, "modifiers": 8,
                })
                self._cdp("Input.dispatchKeyEvent", {
                    "type": "keyUp", "key": "Enter", "code": "Enter",
                    "windowsVirtualKeyCode": 13, "modifiers": 8,
                })
        time.sleep(0.15)
        self._cdp("Input.dispatchKeyEvent", {
            "type": "keyDown", "key": "Enter", "code": "Enter",
            "windowsVirtualKeyCode": 13,
        })
        self._cdp("Input.dispatchKeyEvent", {
            "type": "keyUp", "key": "Enter", "code": "Enter",
            "windowsVirtualKeyCode": 13,
        })
        time.sleep(0.4)
        return True

    def _generate_reply_sync(self, prompt: str) -> str:
        """Run SMARAN.AI's assistant/agent engine for a WhatsApp message."""
        async def _compute() -> str:
            text = (prompt or "").strip()
            from app import maker
            if maker.asks_about_maker(text):
                return maker.reply(text)

            low = text.lower()
            if low in ("/start", "/help", "help"):
                return (
                    "Connected to SMARAN.AI on your computer.\n\n"
                    "- Ask any question (with live web search when needed).\n"
                    "- /task <instruction> — run the autonomous agent on your PC.\n"
                    "- /dots — check or steer your always-on Dots.\n"
                    "- /status — check if SMARAN.AI is online."
                )
            if low == "/status":
                return "SMARAN.AI is running on your computer and listening on WhatsApp."
            if low.startswith(("/dots", "/dot", "/approve", "/decline")):
                return await asyncio.to_thread(self._dot_command, text)
            if low.startswith("/task"):
                task_body = text[5:].strip()
                if not task_body:
                    return "Write what to do after /task, e.g.: /task summarize the latest PDF in Downloads"
                from app.agent import loop as agent_loop
                last_msg = ""
                errors: List[str] = []
                changed: set = set()
                async for event in agent_loop.run(task=task_body, mode="smart", max_steps=15):
                    et = event.get("type")
                    if et == "message" and event.get("text"):
                        last_msg = event["text"]
                    elif et == "tool_call" and event.get("name") in ("write_file", "edit_file", "delete_file"):
                        p = (event.get("arguments") or event.get("args") or {}).get("path")
                        if p:
                            changed.add(str(p))
                    elif et == "error":
                        errors.append(str(event.get("message")))
                reply = last_msg or ("Stopped: " + "; ".join(errors) if errors else "Task completed.")
                if changed:
                    reply += "\n\nFiles changed: " + ", ".join(sorted(changed)[:10])
                return reply

            from app.agent.scheduler import research_answer
            return (await research_answer(text)) or "I could not find an answer right now."

        try:
            if self._loop and self._loop.is_running():
                fut = asyncio.run_coroutine_threadsafe(_compute(), self._loop)
                return str(fut.result(timeout=120))
            return str(asyncio.run(_compute()))
        except Exception as exc:  # noqa: BLE001
            logger.warning("WhatsApp AI reply failed: %s", exc)
            return f"Could not complete that request right now: {str(exc)[:280]}"
