"""Clipboard history: text copied in any app, kept to copy again later.

Off until switched on in Settings -> General. Text only, the newest 200 items,
each up to 20,000 characters, in DATA_DIR/clipboard_history.json on this
computer and nowhere else.

What is never kept:
  * anything a password manager marks private. They set the
    "ExcludeClipboardContentFromMonitorProcessing" format, or
    "CanIncludeInClipboardHistory" = 0 - the same signals Windows' own Win+V
    history obeys;
  * SMARAN's own pastes (dictation, the agents), which put text on the
    clipboard for a moment and restore the old content.

Watched by polling GetClipboardSequenceNumber, a counter Windows bumps on
every change: one cheap call a second, no window and no hook.
"""
from __future__ import annotations

import ctypes
import hashlib
import json
import logging
import os
import sys
import threading
import time
from typing import Dict, List, Optional

from app.config import settings

logger = logging.getLogger(__name__)

MAX_ITEMS = 200
MAX_CHARS = 20_000
CF_UNICODETEXT = 13
_lock = threading.Lock()
_paused_until = 0.0


def _path() -> str:
    return os.path.join(settings.DATA_DIR, "clipboard_history.json")


def _load() -> List[Dict]:
    try:
        with open(_path(), encoding="utf-8") as fh:
            items = json.load(fh)
        return [i for i in items if isinstance(i, dict) and isinstance(i.get("text"), str)]
    except (OSError, ValueError):
        return []


def _save(items: List[Dict]) -> None:
    os.makedirs(os.path.dirname(_path()), exist_ok=True)
    tmp = _path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(items, fh, ensure_ascii=False)
    os.replace(tmp, _path())


def pause(seconds: float = 2.0) -> None:
    """Ignore clipboard changes for a moment: SMARAN is pasting, not the person."""
    global _paused_until
    _paused_until = max(_paused_until, time.monotonic() + seconds)


# --- the Windows clipboard ----------------------------------------------------

def _api():
    from ctypes import wintypes
    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.RegisterClipboardFormatW.restype = wintypes.UINT
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    return user32, kernel32


def _open(user32) -> bool:
    for _ in range(10):
        if user32.OpenClipboard(None):
            return True
        time.sleep(0.05)
    return False


def read_text(respect_private: bool = True) -> Optional[str]:
    """The clipboard's text, or None when there is none - or, unless told
    otherwise, when it is marked private. A paste that only borrows the
    clipboard and puts it back (pc_direct) reads it whatever it is."""
    user32, kernel32 = _api()
    exclude = user32.RegisterClipboardFormatW("ExcludeClipboardContentFromMonitorProcessing")
    allow = user32.RegisterClipboardFormatW("CanIncludeInClipboardHistory")
    if not _open(user32):
        return None
    try:
        if respect_private and exclude and user32.IsClipboardFormatAvailable(exclude):
            return None
        if respect_private and allow and user32.IsClipboardFormatAvailable(allow):
            handle = user32.GetClipboardData(allow)
            pointer = kernel32.GlobalLock(handle) if handle else None
            if pointer:
                try:
                    if ctypes.c_uint32.from_address(pointer).value == 0:
                        return None
                finally:
                    kernel32.GlobalUnlock(handle)
        if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
            return None
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return None
        pointer = kernel32.GlobalLock(handle)
        if not pointer:
            return None
        try:
            return ctypes.wstring_at(pointer)
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def write_text(text: Optional[str]) -> None:
    """Put text on the clipboard; None leaves it empty."""
    user32, kernel32 = _api()
    if not _open(user32):
        raise OSError("The clipboard is busy. Try again.")
    try:
        user32.EmptyClipboard()
        if text is None:
            return
        data = ctypes.create_unicode_buffer(text)
        size = ctypes.sizeof(data)
        handle = kernel32.GlobalAlloc(0x0002, size)   # GMEM_MOVEABLE
        pointer = kernel32.GlobalLock(handle)
        ctypes.memmove(pointer, data, size)
        kernel32.GlobalUnlock(handle)
        user32.SetClipboardData(CF_UNICODETEXT, handle)
    finally:
        user32.CloseClipboard()


# --- the history --------------------------------------------------------------

def _item_id(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8", "replace")).hexdigest()[:16]


def remember(text: str) -> None:
    text = (text or "")[:MAX_CHARS]
    if not text.strip():
        return
    item_id = _item_id(text)
    with _lock:
        items = [i for i in _load() if i.get("id") != item_id]
        items.insert(0, {"id": item_id, "text": text, "at": time.time()})
        _save(items[:MAX_ITEMS])


def items(query: str = "") -> List[Dict]:
    found = _load()
    needle = (query or "").strip().lower()
    if needle:
        found = [i for i in found if needle in i["text"].lower()]
    return found


def copy(item_id: str) -> bool:
    match = next((i for i in _load() if i.get("id") == item_id), None)
    if not match:
        return False
    pause()
    write_text(match["text"])
    return True


def delete(item_id: str) -> None:
    with _lock:
        _save([i for i in _load() if i.get("id") != item_id])


def clear() -> None:
    with _lock:
        _save([])


class _Watcher:
    def __init__(self) -> None:
        self._stop: Optional[threading.Event] = None

    @property
    def active(self) -> bool:
        return self._stop is not None

    def set(self, on: bool) -> None:
        if on and sys.platform != "win32":
            raise RuntimeError("Clipboard history is available on Windows.")
        if on and not self._stop:
            stop = threading.Event()
            self._stop = stop
            threading.Thread(target=self._watch, args=(stop,), name="clipboard-history", daemon=True).start()
        elif not on and self._stop:
            self._stop.set()
            self._stop = None

    def _watch(self, stop: threading.Event) -> None:
        user32 = ctypes.windll.user32
        seen = user32.GetClipboardSequenceNumber()
        while not stop.wait(1.0):
            current = user32.GetClipboardSequenceNumber()
            if current == seen:
                continue
            seen = current
            if time.monotonic() < _paused_until:
                continue
            try:
                text = read_text()
                if text:
                    remember(text)
            except Exception:  # noqa: BLE001 - one unreadable copy must not stop the watch
                logger.debug("clipboard read failed", exc_info=True)


watcher = _Watcher()
