"""Ask SMARAN about your screen: press a shortcut, speak, press it again.

Smaru appears over whatever is on screen, answers in a speech bubble, reads
the answer aloud, and - when the answer is about a particular place on the
screen - sits right beside it with an arrow pointing at it.

Built from parts the app already has, not copies of them:
  * the microphone recorder and the shortcut come from dictation and
    desktop_prefs;
  * speech to text is the same faster-whisper call dictation uses;
  * the answer comes from screen_vision.ask, which tries a model on this
    computer first and then the cloud keys saved in Settings;
  * the bubble is a small window opened by host_window, drawing the app's
    own PetAvatar (the #buddy view of the interface).

Windows only, and only in the installed app, like dictation. Off until a
shortcut is chosen in Settings -> General.
"""
from __future__ import annotations

import logging
import re
import threading
import time
from typing import Dict, Optional, Tuple

logger = logging.getLogger(__name__)

#: Asked of the model on top of screen_vision's own instructions. Points are on
#: a 0-1000 scale of the image, so they survive the screenshot being shrunk.
POINT_HINT = (" If your answer is about one particular place on the screen (a button, a field, "
              "an error), end it with [POINT:x,y] giving that place's centre, where x and y "
              "are from 0 to 1000 across the image width and height. Otherwise add nothing.")

_POINT = re.compile(r"\[POINT:\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\]", re.I)

state: Dict = {"phase": "idle", "question": "", "answer": "", "point": None,
               "error": "", "model": "", "at": 0.0}
_lock = threading.Lock()


def _set(**changes) -> None:
    with _lock:
        state.update(changes, at=time.time())


def split_point(answer: str, width: int, height: int) -> Tuple[str, Optional[Tuple[int, int]]]:
    """The answer without its [POINT:x,y] tag, and that point in screen pixels."""
    match = _POINT.search(answer or "")
    text = _POINT.sub("", answer or "").strip()
    if not match or width <= 0 or height <= 0:
        return text, None
    x, y = (min(1000, int(v)) for v in match.groups())
    return text, (round(x / 1000 * width), round(y / 1000 * height))


def _screenshot() -> Tuple[str, int, int]:
    from app.desktop_agent import DesktopAgent
    shot = DesktopAgent._action_take_screenshot({})
    if not shot.get("success"):
        raise RuntimeError(shot.get("error") or "The screen could not be captured.")
    return shot["screenshot_base64"], int(shot["width"]), int(shot["height"])


def ask(question: str) -> Dict:
    """Look at the screen now and answer. Also what the bubble shows."""
    question = (question or "").strip()
    if not question:
        _set(phase="error", error="Nothing was heard. Press the shortcut and ask again.")
        return dict(state)
    _set(phase="thinking", question=question, answer="", point=None, error="", model="")
    _show()
    try:
        from app import screen_vision
        png, width, height = _screenshot()
        result = screen_vision.ask(question + POINT_HINT, png)
        if result.get("error"):
            _set(phase="error", error=result["error"])
        else:
            # The screenshot is in physical pixels; windows are placed in the
            # scaled ones Windows reports. At 125% display scaling they differ
            # by a quarter, and the arrow landed beside the thing it meant.
            screen_w, screen_h = width, height
            try:
                from app import host_window
                screen = host_window._screen()
                screen_w, screen_h = screen["width"] or width, screen["height"] or height
            except Exception:  # noqa: BLE001 - not Windows: the screenshot's own size
                pass
            text, point = split_point(result.get("answer", ""), screen_w, screen_h)
            _set(phase="answer", answer=text, point=point, model=result.get("model", ""))
    except Exception as exc:  # noqa: BLE001 - shown in the bubble, never raised into the hotkey loop
        logger.warning("screen buddy failed: %s", exc, exc_info=True)
        _set(phase="error", error="That did not work: %s" % exc)
    _show()
    return dict(state)


def dismiss() -> None:
    _set(phase="idle", question="", answer="", point=None, error="")
    try:
        from app import host_window
        host_window.hide_buddy()
    except Exception:  # noqa: BLE001
        pass


def _show() -> None:
    try:
        from app import host_window
        host_window.show_buddy(state.get("point"))
    except Exception:  # noqa: BLE001 - no window (a browser): the state endpoint still answers
        logger.debug("buddy window unavailable", exc_info=True)


# --- push to talk --------------------------------------------------------------

def _make_recorder():
    from app.dictation import _Recorder
    return _Recorder()


_recorder = None
_busy = threading.Lock()


def toggle() -> None:
    """One press starts listening, the next stops and asks."""
    global _recorder
    if state["phase"] == "listening" and _recorder is not None:
        pcm = _recorder.stop()
        _set(phase="thinking")
        threading.Thread(target=_finish, args=(pcm,), name="buddy-ask", daemon=True).start()
        return
    if _busy.locked():
        return
    _recorder = _recorder or _make_recorder()
    try:
        _recorder.start()
    except Exception as exc:  # noqa: BLE001
        _set(phase="error", error=str(exc))
        _show()
        return
    _set(phase="listening", question="", answer="", point=None, error="")
    _show()


def _finish(pcm: bytes) -> None:
    import os
    with _busy:
        from app.dictation import RATE, _write_wav
        if len(pcm) < RATE * 2 // 3:
            dismiss()
            return
        path = _write_wav(pcm)
        try:
            from app.utils import _transcribe_local_media
            question = (_transcribe_local_media(path, "auto", False) or "").strip()
        finally:
            try:
                os.remove(path)
            except OSError:
                pass
        ask(question)


def _make_hotkey():
    from app.desktop_prefs import _Hotkey
    return _Hotkey(hotkey_id=3, on_press=toggle, alternatives=False)


hotkey = _make_hotkey()
