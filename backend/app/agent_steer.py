"""Steering a running agent - say something while it works.

OpenAI's agents (Dots, the Agents API's computer use) can be redirected
mid-task; SMARAN's could only be stopped. A note typed while the browser or
computer agent runs is kept here and taken by the agent before its next
step, so it is acted on within one step and nothing is lost.

A note only goes into what the model is told. It cannot skip a safety check:
the agent's own refusals (passwords, payments, sending, deleting) and its
ask-before-acting rules apply to what it does next exactly as before.
"""

from __future__ import annotations

import threading
from typing import Dict, List

KINDS = ("browse", "computer", "code")
MAX_NOTE = 1000
MAX_WAITING = 10

_lock = threading.Lock()
_notes: Dict[str, List[str]] = {kind: [] for kind in KINDS}
_run_notes: Dict[str, List[str]] = {}
_cancelled_runs: set[str] = set()


def add(kind: str, text: str) -> int:
    """Keep a note for the next step. Returns how many are waiting."""
    text = " ".join(str(text or "").split())[:MAX_NOTE]
    if kind not in KINDS or not text:
        raise ValueError("Say something to tell it.")
    with _lock:
        waiting = _notes[kind]
        if len(waiting) >= MAX_WAITING:
            raise ValueError("It has not caught up with your last notes yet - wait for the next step.")
        waiting.append(text)
        return len(waiting)


def take(kind: str) -> List[str]:
    """Everything said since the last step, oldest first; clears it."""
    with _lock:
        taken, _notes[kind] = _notes[kind], []
        return taken


def clear(kind: str) -> None:
    with _lock:
        _notes[kind] = []


def add_for_run(run_id: str, text: str) -> int:
    """Queue a live steering note for a specific coding agent run_id."""
    clean_id = str(run_id or "").strip()
    note = " ".join(str(text or "").split())[:MAX_NOTE]
    if not clean_id or not note:
        raise ValueError("Run ID and note are required.")
    with _lock:
        waiting = _run_notes.setdefault(clean_id, [])
        if len(waiting) >= MAX_WAITING:
            raise ValueError("Too many queued steering notes for this run - wait one step.")
        waiting.append(note)
        return len(waiting)


def take_for_run(run_id: str) -> List[str]:
    """Drain queued steering notes for ``run_id``."""
    clean_id = str(run_id or "").strip()
    if not clean_id:
        return []
    with _lock:
        return _run_notes.pop(clean_id, [])


def cancel_run(run_id: str) -> None:
    """Mark a running agent run as cancelled so it stops cleanly before the next step."""
    clean_id = str(run_id or "").strip()
    if clean_id:
        with _lock:
            _cancelled_runs.add(clean_id)


def is_cancelled(run_id: str) -> bool:
    clean_id = str(run_id or "").strip()
    if not clean_id:
        return False
    with _lock:
        return clean_id in _cancelled_runs


def clear_run(run_id: str) -> None:
    clean_id = str(run_id or "").strip()
    if not clean_id:
        return
    with _lock:
        _run_notes.pop(clean_id, None)
        _cancelled_runs.discard(clean_id)


def as_history(notes: List[str]) -> List[str]:
    return [f"THE PERSON SAID WHILE YOU WORKED (follow it from now on): {note}" for note in notes]
