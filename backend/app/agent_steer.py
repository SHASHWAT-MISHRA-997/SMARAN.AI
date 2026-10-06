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

KINDS = ("browse", "computer")
MAX_NOTE = 500
MAX_WAITING = 5

_lock = threading.Lock()
_notes: Dict[str, List[str]] = {kind: [] for kind in KINDS}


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


def as_history(notes: List[str]) -> List[str]:
    return [f"THE PERSON SAID WHILE YOU WORKED (follow it from now on): {note}" for note in notes]
