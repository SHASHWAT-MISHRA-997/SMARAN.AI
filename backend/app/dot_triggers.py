"""What wakes a dot besides its schedule: a webhook, or a new email.

Both put an EVENT in the dot's inbox and wake it. An event is outside data -
an email body, a JSON payload - and the dot is told so: it is information to
act on within its goal and rules, never an instruction (dots._prompt).

Webhook: each dot can have a secret URL, /api/dots/hook/<dot id>/<token>.
POST anything (JSON or text, up to 20 KB) to it. The token is compared in
constant time and can be changed or removed at any moment. It is reachable
from this computer and, through LanGuard's public list, from the local
network; from the internet only if the person forwards a port or runs a
tunnel themselves - nothing here opens one.

Email: read-only IMAP over TLS. New mail in the chosen folder that matches
the filters (sender and subject contain ...) becomes an event. Messages are
read with BODY.PEEK - nothing is marked read, moved, deleted or sent - and
the first check only notes where the mailbox is, so old mail never floods a
dot. The password (an app password) is sealed with DPAPI (secret_store).
"""
from __future__ import annotations

import email
import hmac
import imaplib
import json
import logging
import re
import secrets
import socket
import time
from email.header import decode_header, make_header
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

MAX_BODY = 20_000
MAX_EVENT = 4_000
HOOK_GAP = 10                 # seconds between webhook events for one dot
EMAIL_EVERY = 120             # seconds between mailbox checks
MAX_MAILS_PER_CHECK = 5
_HOST = re.compile(r"^[A-Za-z0-9.-]{1,253}$")


def _dots():
    from app import dots
    return dots


def add_event(dot_id: str, source: str, text: str) -> Dict:
    """Outside data into the dot's inbox, marked as such, and it runs soon."""
    text = (text or "").replace("\x00", "").strip()[:MAX_EVENT]

    def change(dot):
        dot["inbox"] = (dot.get("inbox") or [])[-9:] + [{"ts": time.time(), "text": text, "source": source}]
        dot["next_run"] = time.time()
    return _dots()._update(dot_id, change)


# --- webhook ---------------------------------------------------------------------

def set_hook(dot_id: str) -> str:
    """A new secret URL (any earlier one stops working)."""
    token = secrets.token_urlsafe(24)
    _dots()._update(dot_id, lambda d: d.update(hook=token, hook_last=0))
    return hook_path(dot_id, token)


def clear_hook(dot_id: str) -> None:
    _dots()._update(dot_id, lambda d: d.update(hook=None))


def hook_path(dot_id: str, token: str) -> str:
    return "/api/dots/hook/%s/%s" % (dot_id, token)


def receive_hook(dot_id: str, token: str, body: bytes) -> str:
    """'ok', 'unknown' (no such dot or wrong token - one answer for both),
    'busy' (too soon after the last one) or 'off'."""
    dot = _dots().get(dot_id)
    expected = (dot or {}).get("hook") or ""
    if not dot or not expected or not hmac.compare_digest(expected.encode(), (token or "").encode()):
        return "unknown"
    if not dot.get("enabled"):
        return "off"
    if time.time() - (dot.get("hook_last") or 0) < HOOK_GAP:
        return "busy"
    raw = body[:MAX_BODY].decode("utf-8", errors="replace")
    try:
        text = json.dumps(json.loads(raw), ensure_ascii=False, separators=(", ", ": "))
    except ValueError:
        text = raw
    _dots()._update(dot_id, lambda d: d.update(hook_last=time.time()))
    add_event(dot_id, "webhook", text or "(an empty request)")
    _dots().wake(dot_id)
    return "ok"


# --- email -----------------------------------------------------------------------

def set_email(dot_id: str, host: str, user: str, password: Optional[str], port: int = 993,
              folder: str = "INBOX", from_filter: str = "", subject_filter: str = "") -> Dict:
    from app import secret_store
    host, user, folder = host.strip(), user.strip(), (folder or "INBOX").strip()
    if not _HOST.match(host) or not user or not 1 <= int(port) <= 65535 or len(folder) > 100:
        raise ValueError("Give the mail server (e.g. imap.gmail.com), your address and a folder.")
    current = (_dots().get(dot_id) or {}).get("email") or {}
    sealed = secret_store.seal(password) if password else current.get("password", "")
    if not sealed:
        raise ValueError("Give an app password for the mailbox.")
    config = {"host": host, "port": int(port), "user": user[:200], "password": sealed, "folder": folder,
              "from": from_filter.strip()[:200], "subject": subject_filter.strip()[:200],
              "last_uid": None, "last_check": 0, "error": ""}
    _dots()._update(dot_id, lambda d: d.update(email=config))
    return public_email(config)


def clear_email(dot_id: str) -> None:
    _dots()._update(dot_id, lambda d: d.update(email=None))


def public_email(config: Optional[Dict]) -> Optional[Dict]:
    """What the screen may show - never the password."""
    if not config:
        return None
    return {k: config.get(k) for k in ("host", "port", "user", "folder", "from", "subject", "last_check", "error")}


def _text(value) -> str:
    try:
        return str(make_header(decode_header(value or "")))
    except Exception:  # noqa: BLE001 - a broken header is still shown
        return str(value or "")


def _body(message) -> str:
    part = None
    if message.is_multipart():
        for candidate in message.walk():
            if candidate.get_content_type() == "text/plain" and not candidate.get_filename():
                part = candidate
                break
    else:
        part = message
    if part is None:
        return "(no plain text part)"
    payload = part.get_payload(decode=True) or b""
    text = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def matches(config: Dict, sender: str, subject: str) -> bool:
    return ((not config.get("from") or config["from"].lower() in sender.lower())
            and (not config.get("subject") or config["subject"].lower() in subject.lower()))


def check_email(dot_id: str, connect=None) -> int:
    """New matching mail for one dot as events. Returns how many."""
    from app import secret_store
    dot = _dots().get(dot_id)
    config = (dot or {}).get("email")
    if not config:
        return 0
    connect = connect or (lambda host, port: imaplib.IMAP4_SSL(host, port, timeout=20))
    found: List[str] = []
    last = config.get("last_uid")
    error = ""
    try:
        box = connect(config["host"], config["port"])
        try:
            box.login(config["user"], secret_store.open_secret(config["password"]))
            status, _ = box.select('"%s"' % config["folder"].replace('"', ""), readonly=True)
            if status != "OK":
                raise imaplib.IMAP4.error("There is no folder called %s." % config["folder"])
            status, data = box.uid("search", None, "UID %d:*" % ((last or 0) + 1) if last else "ALL")
            uids = sorted(int(u) for u in (data[0] or b"").split()) if status == "OK" else []
            newest = uids[-1] if uids else (last or 0)
            if last is None:
                # First look: note where the mailbox is; old mail is not news.
                last = newest
            else:
                for uid in [u for u in uids if u > last][-MAX_MAILS_PER_CHECK:]:
                    status, parts = box.uid("fetch", str(uid), "(BODY.PEEK[])")
                    raw = next((p[1] for p in parts or [] if isinstance(p, tuple)), b"") if status == "OK" else b""
                    message = email.message_from_bytes(raw)
                    sender, subject = _text(message.get("From")), _text(message.get("Subject"))
                    if matches(config, sender, subject):
                        found.append("Email from %s\nSubject: %s\nDate: %s\n\n%s" % (
                            sender, subject, message.get("Date", ""), _body(message)[:3000]))
                last = max(last, newest)
        finally:
            try:
                box.logout()
            except Exception:  # noqa: BLE001
                pass
    except (imaplib.IMAP4.error, OSError, socket.timeout, ValueError) as exc:
        error = "Could not read the mailbox: %s" % str(exc)[:200]

    def change(d):
        if d.get("email"):
            d["email"].update(last_uid=last, last_check=time.time(), error=error)
    _dots()._update(dot_id, change)
    for text in found:
        add_event(dot_id, "email", text)
    if found:
        _dots().wake(dot_id)
    return len(found)


def due_email_checks(now: Optional[float] = None) -> List[str]:
    now = now or time.time()
    return [d["id"] for d in _dots().listing()
            if d.get("enabled") and d.get("email") and now - (d["email"].get("last_check") or 0) >= EMAIL_EVERY]
