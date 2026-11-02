"""Ask SMARAN about your screen: press a shortcut, speak, press it again.

Smaru appears over whatever is on screen, answers in a speech bubble, reads
the answer aloud, and - when the answer is about a particular place on the
screen - sits right beside it with an arrow pointing at it.

Built from parts the app already has, not copies of them:
  * the microphone recorder and the shortcut come from dictation and
    desktop_prefs;
  * speech to text is dictation.transcribe;
  * the screenshot and answer come from screen_vision.look (as for a typed
    or spoken screen question), which tries a model on this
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
        # The screenshot is in physical pixels; windows are placed in the
        # scaled ones Windows reports (at 125% they differ by a quarter, and
        # the arrow landed beside the thing it meant). It is of the monitor
        # the cursor is on, which with two screens is the one being asked about.
        scale, cursor = 1.0, None
        try:
            from app import host_window
            scale, cursor = host_window.screen_scale() or 1.0, host_window._cursor()
        except Exception:  # noqa: BLE001 - not Windows: the screenshot's own pixels
            pass
        at = (round(cursor[0] * scale), round(cursor[1] * scale)) if cursor else None
        result = screen_vision.look(question + POINT_HINT, monitor_at=at)
        if result.get("error"):
            _set(phase="error", error=result["error"])
        else:
            text, found = split_point(result.get("answer", ""), result.get("width", 0), result.get("height", 0))
            point = None
            if found:
                point = (round((found[0] + result.get("left", 0)) / scale),
                         round((found[1] + result.get("top", 0)) / scale))
            _set(phase="answer", answer=text, point=point, model=result.get("model", ""))
            if point and _moves_cursor():
                _glide(point)
    except Exception as exc:  # noqa: BLE001 - shown in the bubble, never raised into the hotkey loop
        logger.warning("screen buddy failed: %s", exc, exc_info=True)
        _set(phase="error", error="That did not work: %s" % exc)
    _show()
    return dict(state)


def _moves_cursor() -> bool:
    """Settings -> General: move the pointer to what the answer is about."""
    try:
        from app import desktop_prefs
        return bool(desktop_prefs.load().get("buddy_moves_cursor"))
    except Exception:  # noqa: BLE001
        return False


def _glide(point) -> None:
    try:
        from app import host_window
        host_window.glide_cursor(*point)
    except Exception:  # noqa: BLE001 - the arrow still shows the place
        logger.debug("cursor not moved", exc_info=True)


def _follow() -> None:
    """While it listens, the bubble stays by the pointer, as the person moves
    it to what they are asking about."""
    from app import host_window
    while state["phase"] == "listening":
        try:
            host_window.move_buddy_near(None)
        except Exception:  # noqa: BLE001
            return
        time.sleep(0.12)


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
    threading.Thread(target=_follow, name="buddy-follow", daemon=True).start()


def _finish(pcm: bytes) -> None:
    with _busy:
        from app.dictation import transcribe
        question = transcribe(pcm)
        if question is None:
            dismiss()
            return
        ask(question)


def _make_hotkey():
    from app.desktop_prefs import _Hotkey
    return _Hotkey(hotkey_id=3, on_press=toggle, alternatives=False)


hotkey = _make_hotkey()
