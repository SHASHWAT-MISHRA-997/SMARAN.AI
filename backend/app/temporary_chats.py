"""Temporary chats: a conversation that is not kept.

Like ChatGPT's Temporary Chat and Claude's incognito chat. While it is open
the model sees its earlier turns as usual, but it is left out of the history
list, nothing from it is written to memory (the Memory Vault or Zep), and it
is deleted when you leave it. Should the app close first, the ids are kept in
DATA_DIR/temporary_chats.json and those conversations are deleted at the next
start - the file holds ids only, never what was said.
"""
from __future__ import annotations

import json
import logging
import os
import threading
from typing import Set

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_ids: Set[str] = set()
_loaded = False


def _path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "temporary_chats.json")


def _load() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True
    try:
        with open(_path(), encoding="utf-8") as handle:
            _ids.update(str(i) for i in json.load(handle))
    except (OSError, ValueError):
        pass


def _save() -> None:
    try:
        path = _path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(sorted(_ids), handle)
    except OSError as exc:
        logger.warning("could not note the temporary chats: %s", exc)


def mark(session_id: str) -> None:
    with _lock:
        _load()
        if session_id not in _ids:
            _ids.add(session_id)
            _save()


def is_temporary(session_id: str) -> bool:
    with _lock:
        _load()
        return session_id in _ids


def ids() -> Set[str]:
    with _lock:
        _load()
        return set(_ids)


def forget(session_id: str) -> None:
    with _lock:
        _load()
        if session_id in _ids:
            _ids.discard(session_id)
            _save()


def sweep(db) -> int:
    """Delete every temporary conversation still on disk; how many went."""
    from app.models import ChatMessage, ChatSession
    gone = 0
    for session_id in ids():
        db.query(ChatMessage).filter(ChatMessage.session_id == session_id).delete(synchronize_session=False)
        gone += db.query(ChatSession).filter(ChatSession.id == session_id).delete(synchronize_session=False)
        forget(session_id)
    db.commit()
    return gone
