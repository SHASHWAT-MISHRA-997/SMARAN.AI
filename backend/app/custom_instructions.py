"""Custom instructions: what SMARAN should know about you and how it should reply.

ChatGPT's Custom Instructions, Claude's personal preferences. Kept on this
computer per account (DATA_DIR/custom_instructions.json), so the phone, the
VS Code extension and the CLI all get the same ones - the chat used to read
them from the browser's storage, which nothing ever wrote to.
"""
from __future__ import annotations

import json
import os
import threading
from typing import Dict

MAX_CHARS = 2000
_lock = threading.Lock()


def _path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "custom_instructions.json")


def _all() -> Dict[str, str]:
    try:
        with open(_path(), encoding="utf-8") as handle:
            data = json.load(handle)
        return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def load(user_id) -> str:
    with _lock:
        return _all().get(str(user_id), "")


def save(user_id, text: str) -> str:
    text = (text or "").strip()
    if len(text) > MAX_CHARS:
        raise ValueError("Custom instructions can be up to %d characters." % MAX_CHARS)
    with _lock:
        data = _all()
        if text:
            data[str(user_id)] = text
        else:
            data.pop(str(user_id), None)
        path = _path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False)
        os.replace(tmp, path)
    return text
