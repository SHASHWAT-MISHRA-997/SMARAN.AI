"""Control of the desktop window this app is drawn in.

The workspace and the backend run in one process, so the window object can be
handed here when it is made and driven from an HTTP route afterwards. That is
what makes a genuine picture-in-picture possible: shrinking a div inside the
page only floats over the page, while resizing and pinning the actual window
floats over everything else on the desktop, which is the point of it.

In the browser there is no window to drive, so every call reports that
plainly rather than pretending it worked.
"""

from __future__ import annotations

import logging
import sys
import threading
import time
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

#: Set by desktop_app when it creates the window. None in a browser.
_window: Optional[Any] = None

#: What to go back to. Captured on the way into PiP rather than assumed, so
#: restoring returns the window you had and not a guess at a default.
_previous: Optional[Dict[str, int]] = None

#: Which pinned mode is active - "pip", "float" or None. The page needs to
#: know which, because the two show different things.
_mode: Optional[str] = None

# Two different things, which had been one.
#
# Picture-in-picture is the assistant and nothing else - a small pane you
# glance at and talk to while you work in another application. It is
# deliberately too small to hold a workspace, because it is not meant to.
#
# A floating window is the whole app, kept above your other windows. Chat,
# sidebar, everything - just not buried behind the browser you are reading.
#
# One button did both and the result satisfied neither: too big to be a
# picture-in-picture, too small and too stripped to be the app.
PIP_WIDTH = 300
PIP_HEIGHT = 420
# 480 wide was tried and was wrong for a reason worth writing down: below
# 768px the interface switches to its phone layout, so a "floating window
# showing the whole app" became a drawer covering a single column. The width
# is therefore fixed just past that breakpoint - it is the narrowest the real
# layout exists at - and the size came out of the height instead.
FLOAT_WIDTH = 800
FLOAT_HEIGHT = 600
EDGE_GAP = 24


#: The address the app is served from, given with the window. The buddy
#: window opens the same interface at #buddy.
_base_url: str = ""


def register(window: Any, url: str = "") -> None:
    global _window, _base_url
    _window = window
    _base_url = url
    logger.info("Desktop window registered for picture-in-picture")


def _handle() -> Optional[int]:
    """The OS window handle, found by its title.

    pywebview does not hand one out, and the DWM calls below need it. The
    title is unique enough here - there is one SMARAN.AI window.
    """
    if sys.platform != "win32":
        return None
    try:
        import ctypes

        hwnd = ctypes.windll.user32.FindWindowW(None, "SMARAN.AI")
        return hwnd or None
    except Exception:
        return None


def _set_corners(rounded: bool) -> bool:
    """Round the window's corners, or put them back.

    Windows 11 has an attribute for this - DWMWA_WINDOW_CORNER_PREFERENCE,
    33 - and honours it on build 22000 and later. On Windows 10 the call
    returns a failure code and the corners stay square, which is the correct
    outcome there rather than something to report as broken.
    """
    hwnd = _handle()
    if not hwnd:
        return False
    try:
        import ctypes

        DWMWA_WINDOW_CORNER_PREFERENCE = 33
        DWMWCP_ROUND = 2
        DWMWCP_DEFAULT = 0
        value = ctypes.c_int(DWMWCP_ROUND if rounded else DWMWCP_DEFAULT)
        result = ctypes.windll.dwmapi.DwmSetWindowAttribute(
            hwnd, DWMWA_WINDOW_CORNER_PREFERENCE,
            ctypes.byref(value), ctypes.sizeof(value))
        return result == 0
    except Exception as exc:
        logger.info("Could not set the corner style: %s", exc)
        return False


def available() -> bool:
    return _window is not None


def status() -> Dict[str, Any]:
    return {
        "available": available(),
        "pinned": _previous is not None,
        "mode": _mode,
        "detail": (
            "The desktop window can be shrunk and pinned above other apps."
            if available() else
            "There is no desktop window to pin - this is running in a browser, "
            "which cannot float over other applications."
        ),
    }


# ── Window changes go through Win32 directly, never through pywebview ───────
#
# Setting pywebview's window properties from a request thread froze the whole
# app on the owner's PC (2026-10-05, py-spy dump): "Hey Jarvis" called
# bring_to_front on the server's event loop, `window.on_top = True` set
# WinForms' TopMost from that thread, TopMost sends a message to the window's
# thread and waits - while holding the Python lock - and the window's thread
# needed that lock to run its own Python handlers. Each waited for the other
# for ever: the window stopped responding and the backend stopped answering,
# the phone included. ctypes lets go of the Python lock for every call, so the
# same requests made through user32 cannot deadlock like that.

_SWP_NOSIZE, _SWP_NOMOVE, _SWP_NOACTIVATE, _SWP_NOZORDER = 0x0001, 0x0002, 0x0010, 0x0004
_HWND_TOPMOST, _HWND_NOTOPMOST = -1, -2


def _user32():
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    return user32


def _rect(hwnd: int) -> Dict[str, int]:
    import ctypes
    from ctypes import wintypes

    r = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(r))
    return {"x": r.left, "y": r.top, "width": r.right - r.left, "height": r.bottom - r.top}


def _screen() -> Dict[str, int]:
    import ctypes

    return {"width": ctypes.windll.user32.GetSystemMetrics(0), "height": ctypes.windll.user32.GetSystemMetrics(1)}


def _topmost(hwnd: int, on: bool) -> None:
    _user32().SetWindowPos(hwnd, _HWND_TOPMOST if on else _HWND_NOTOPMOST, 0, 0, 0, 0,
                           _SWP_NOMOVE | _SWP_NOSIZE | _SWP_NOACTIVATE)


def _place(hwnd: int, x: int, y: int, width: int, height: int) -> None:
    _user32().SetWindowPos(hwnd, 0, x, y, width, height, _SWP_NOZORDER | _SWP_NOACTIVATE)


def _window_handle() -> Optional[int]:
    if not available():
        return None
    return _handle()


def enter_pip(mode: str = "pip") -> Dict[str, Any]:
    """Pin the window above the others, either as the assistant or as the app.

    mode "pip"   - small, the assistant alone.
    mode "float" - the whole app, kept on top.
    """
    global _previous, _mode
    if not available():
        return {"ok": False, "error": status()["detail"]}
    hwnd = _handle()
    if not hwnd:
        return {"ok": False, "error": "The SMARAN.AI window could not be found to pin."}

    width, height = (FLOAT_WIDTH, FLOAT_HEIGHT) if mode == "float" else (PIP_WIDTH, PIP_HEIGHT)
    try:
        # Never taller or wider than the screen it has to fit on: the part
        # that would go missing is the bottom, where the composer and the call
        # controls are. The margin leaves room for the taskbar.
        screen = _screen()
        width = min(width, max(240, screen["width"] - 80))
        height = min(height, max(320, screen["height"] - 120))
        if _previous is None:
            _previous = _rect(hwnd)
        _mode = mode
        _user32().ShowWindow(hwnd, 9)                    # SW_RESTORE
        # Centred: a character you talk to, not a thumbnail shoved in a corner.
        _place(hwnd, max(0, (screen["width"] - width) // 2), max(0, (screen["height"] - height) // 2),
               width, height)
        _topmost(hwnd, True)
        rounded = _set_corners(True)
        return {"ok": True, "pinned": True, "rounded": rounded, "mode": mode,
                "width": width, "height": height,
                "detail": ("The assistant, pinned above your other windows."
                           if mode != "float" else
                           "The whole app, kept above your other windows. "
                           "Drag any edge to resize it.")}
    except Exception as exc:
        return {"ok": False, "error": "Could not pin the window: %s" % str(exc)[:120]}


def exit_pip() -> Dict[str, Any]:
    """Back to the size and place it was before."""
    global _previous, _mode
    if not available():
        return {"ok": False, "error": status()["detail"]}
    hwnd = _handle()
    if not hwnd:
        return {"ok": False, "error": "The SMARAN.AI window could not be found."}
    try:
        _topmost(hwnd, False)
        _set_corners(False)
        if _previous:
            _place(hwnd, _previous["x"], _previous["y"], _previous["width"], _previous["height"])
            _previous = None
        _mode = None
        return {"ok": True, "pinned": False, "mode": None,
                "detail": "Back to the full window."}
    except Exception as exc:
        return {"ok": False, "error": "Could not restore the window: %s" % str(exc)[:120]}


def bring_to_front() -> Dict[str, Any]:
    """Restore the window if minimised and put it in front of the others.

    Windows only lets a background process take the foreground in limited
    cases; restoring the window and making it briefly topmost is the reliable
    way that stays within the rules.
    """
    if not available():
        return {"ok": False, "error": status()["detail"]}
    hwnd = _handle()
    if not hwnd:
        return {"ok": False, "error": "The SMARAN.AI window could not be found."}
    try:
        user32 = _user32()
        user32.ShowWindow(hwnd, 9)                       # SW_RESTORE, also un-hides
        _topmost(hwnd, True)                             # above the rest, just for a moment
        user32.SetForegroundWindow(hwnd)
        if _mode is None:                                # pinned windows stay on top
            _topmost(hwnd, False)
        return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": "Could not bring the window forward: %s" % str(exc)[:120]}


# --- the screen buddy (app/screen_buddy.py) ------------------------------------
#
# A second, small window: Smaru and a speech bubble, above every other window,
# beside the place on screen the answer is about - or near the mouse pointer
# when it is about nothing in particular. Made the first time it is needed and
# then moved, shown and hidden, rather than opened afresh each time.

BUDDY_WIDTH = 380
BUDDY_HEIGHT = 260
_buddy: Optional[Any] = None
#: Set once the buddy window is on screen; until then it cannot be moved.
_buddy_ready = threading.Event()


def _cursor() -> tuple:
    import ctypes
    from ctypes import wintypes
    point = wintypes.POINT()
    _user32().GetCursorPos(ctypes.byref(point))
    return point.x, point.y


def buddy_position(point: Optional[tuple], area: tuple, cursor: tuple) -> tuple:
    """Top-left of the bubble: just below and right of the point it shows,
    kept inside `area` (left, top, right, bottom) - the monitor that point is
    on. The page draws its arrow from that corner."""
    x, y = point if point else (cursor[0], cursor[1])
    left_edge, top_edge, right_edge, bottom_edge = area
    left = min(max(left_edge, x + 8), max(left_edge, right_edge - BUDDY_WIDTH))
    top = min(max(top_edge, y + 8), max(top_edge, bottom_edge - BUDDY_HEIGHT))
    return int(left), int(top)


def monitor_area(x: int, y: int) -> tuple:
    """(left, top, right, bottom) of the work area of the monitor showing
    (x, y) - in the coordinates this app places windows in. With two screens
    the bubble used to be kept on the first one whatever was asked about."""
    import ctypes
    from ctypes import wintypes

    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT),
                    ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
    user32 = _user32()
    user32.MonitorFromPoint.restype = ctypes.c_void_p
    user32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]
    monitor = user32.MonitorFromPoint(wintypes.POINT(int(x), int(y)), 2)      # MONITOR_DEFAULTTONEAREST
    info = MONITORINFO()
    info.cbSize = ctypes.sizeof(MONITORINFO)
    if monitor and user32.GetMonitorInfoW(ctypes.c_void_p(monitor), ctypes.byref(info)):
        r = info.rcWork
        return r.left, r.top, r.right, r.bottom
    return 0, 0, user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)


def physical_monitors() -> list:
    """Every monitor as (left, top, right, bottom) in physical pixels - what a
    screenshot holds - read on this thread as a per-monitor DPI-aware program
    would, then set back. Primary first."""
    import ctypes
    from ctypes import wintypes

    user32 = _user32()
    found = []
    enum_proc = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p,
                                   ctypes.POINTER(wintypes.RECT), ctypes.c_void_p)

    def collect(monitor, dc, rect, data):
        r = rect.contents
        found.append((r.left, r.top, r.right, r.bottom))
        return 1
    previous = None
    try:
        user32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
        user32.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        previous = user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))   # PER_MONITOR_AWARE_V2
    except AttributeError:                                                    # before Windows 10 1607
        pass
    try:
        user32.EnumDisplayMonitors(None, None, enum_proc(collect), None)
    finally:
        if previous:
            user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(previous))
    found.sort(key=lambda r: (r[0] != 0 or r[1] != 0, r[0], r[1]))      # the primary starts at 0,0
    return found


def screen_scale() -> float:
    """Physical pixels (screenshots) per pixel of window placement: 1.25 at
    125% display scaling when this app is not DPI-aware, 1 when it is."""
    try:
        primary = physical_monitors()[0]
        logical = _user32().GetSystemMetrics(0)
        return ((primary[2] - primary[0]) / logical) if logical else 1.0
    except Exception:  # noqa: BLE001 - not Windows
        return 1.0


def move_buddy_near(point: Optional[tuple] = None) -> bool:
    """Put the bubble by `point`, or by the cursor - on whichever monitor that
    is. Only moves a bubble already on screen."""
    if not _buddy_ready.is_set():
        return False
    cursor = _cursor()
    anchor = point or cursor
    left, top = buddy_position(point, monitor_area(*anchor), cursor)
    hwnd = _buddy_hwnd()
    if not hwnd:
        return False
    _user32().SetWindowPos(hwnd, _HWND_TOPMOST, left, top, 0, 0, _SWP_NOSIZE | _SWP_NOACTIVATE | 0x0040)
    return True


def glide_cursor(x: int, y: int, seconds: float = 0.35) -> None:
    """Move the mouse pointer to (x, y) smoothly, so the eye can follow it."""
    import time as _time
    start = _cursor()
    steps = max(1, int(seconds / 0.015))
    for i in range(1, steps + 1):
        t = i / steps
        ease = t * t * (3 - 2 * t)
        _user32().SetCursorPos(int(start[0] + (x - start[0]) * ease), int(start[1] + (y - start[1]) * ease))
        _time.sleep(seconds / steps)


def show_buddy(point: Optional[tuple] = None) -> bool:
    """Show the buddy window, placed for `point` (screen pixels) if given."""
    global _buddy
    if not available() or sys.platform != "win32":
        return False
    user32 = _user32()
    cursor = _cursor()
    left, top = buddy_position(point, monitor_area(*(point or cursor)), cursor)
    try:
        if _buddy is None:
            import webview
            from urllib.parse import urlsplit
            # The address the window was opened with: its current URL can be
            # None while it loads, which opened the buddy at "://#buddy".
            parts = urlsplit(_base_url or _window.get_current_url() or "")
            if not (parts.scheme and parts.netloc):
                raise RuntimeError("the app's address is not known yet")
            origin = "{0.scheme}://{0.netloc}".format(parts)
            _buddy_ready.clear()
            _buddy = webview.create_window(
                "SMARAN.AI Buddy", origin + "/#buddy", width=BUDDY_WIDTH, height=BUDDY_HEIGHT,
                x=left, y=top, frameless=True, on_top=True, resizable=False, focus=False,
                background_color="#0b0b12")
            _buddy.events.shown += _buddy_ready.set
            return True
        # Made a moment ago and not on screen yet: wait for it; it was
        # already put in place.
        if not _buddy_ready.wait(8):
            return True
        # Moved and shown through the Windows API, not pywebview's move(),
        # which passes None for the size and fails under Python 3.14 - the
        # window stayed hidden after the first answer.
        hwnd = _buddy_hwnd()
        if not hwnd:
            return False
        SWP_SHOWWINDOW = 0x0040
        user32.SetWindowPos(hwnd, _HWND_TOPMOST, left, top, 0, 0,
                            _SWP_NOSIZE | _SWP_NOACTIVATE | SWP_SHOWWINDOW)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Buddy window could not be shown: %s", exc, exc_info=True)
        return False


def _buddy_hwnd() -> Optional[int]:
    """This process's buddy window - not one of another SMARAN running beside it."""
    import ctypes
    import os
    from ctypes import wintypes
    user32 = _user32()
    hwnd = user32.FindWindowExW(None, None, None, "SMARAN.AI Buddy")
    while hwnd:
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == os.getpid():
            return hwnd
        hwnd = user32.FindWindowExW(None, hwnd, None, "SMARAN.AI Buddy")
    return None


def hide_buddy() -> None:
    if _buddy is not None and _buddy_ready.is_set():
        try:
            hwnd = _buddy_hwnd()
            if hwnd:
                _user32().ShowWindow(hwnd, 0)    # SW_HIDE
        except Exception:  # noqa: BLE001
            pass


def close_app(delay_seconds: float = 2.0) -> bool:
    """Shut the window so an installer can replace the files it is running from.

    Used by the updater and nothing else. The delay exists so the reply to the
    request that asked for this reaches the page before the process it came
    from goes away - closing immediately meant the interface saw a dropped
    connection and reported a failure for something that had worked.

    Returns whether there is a window to close at all. Run from a script
    rather than the installed app, there is not, and saying so is better than
    the interface claiming it closed something.
    """
    if not available():
        return False

    def _shut() -> None:
        time.sleep(delay_seconds)
        try:
            _window.destroy()
        except Exception:
            # The window may already be gone - which is the outcome wanted.
            logger.info("The window was already closed.")

    threading.Thread(target=_shut, daemon=True).start()
    return True
