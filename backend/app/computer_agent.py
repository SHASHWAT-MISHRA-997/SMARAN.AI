"""SMARAN takes the computer: looks at the screen, decides one step, does it,
looks again - until the goal is done, it needs you, or you press Stop.

The loop is the same one the coding agent uses, with the screen as the thing
being read and the mouse and keyboard as the tools:

    screenshot -> model (sees the screen with a coordinate grid) -> one action
    -> carried out through DesktopAgent -> screenshot again

Every action goes through DesktopAgent.execute, so "Computer use" off in
Settings stops it outright, and Stop (here, the shortcut or anywhere else)
lands before the next step. Starting a run is your go-ahead for its clicks
and typing, so those are not asked one by one; the steps that matter are
never in its hands at all: it has no power, delete or install actions, and a
step about money, a purchase, a password or an OTP is turned into a question
for you instead.

The model is whichever one can see: a local vision model through Ollama, or a
provider already set up in Settings (see screen_vision). Screenshots go to a
provider only when no local vision model is installed; the run says which.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import time
from typing import Any, Callable, Dict, List, Optional

logger = logging.getLogger("computer_agent")

MAX_STEPS = 25
MODEL_WIDTH = 1280          # the screenshot the model sees is this wide
GRID = 100                  # a labelled line every GRID pixels of that image

Emit = Callable[[Dict[str, Any]], None]

PROMPT = """You are SMARAN, operating this computer for its owner. Goal:
{goal}

The screenshot is {w}x{h} pixels. Thin red lines are drawn every {grid} pixels
and numbered along the top and left edges - use them to read coordinates.
{history}
Decide the ONE next step. Reply with a single JSON object and nothing else:
  {{"thought": "what you see and why this step", "action": "click", "x": 640, "y": 360}}
Actions:
  press      element  (a number from the CONTROLS list below - presses, selects
                       or ticks that control by name; it cannot miss. Use this
                       whenever the control you need is in the list.)
  fill       element, text  (puts text into a text box from the CONTROLS list)
  click      x, y  (only for something that is not in the CONTROLS list;
                    optional "button": "right" or "double")
  type       text  (types into whatever has focus - click the field first)
  key        key   (enter, tab, esc, backspace, up, down, left, right, pageup,
                    pagedown, home, end, f5, or a combination like ctrl+l, ctrl+t, alt+tab, win)
  scroll     direction ("up" or "down")
  open_app   name  (e.g. "notepad", "chrome", "spotify")
  open_file  path  (a document that already exists, e.g. "C:\\Users\\me\\notes.txt";
                    it opens in the app that normally opens it)
  open_url   url
  wait       seconds (1-5), when something is still loading
  ask        question - when you need the owner: a choice only they can make,
             a login, a payment, a purchase, sending anything to anyone
  done       summary - when the goal is achieved (say what you did and saw)
Never type passwords, card numbers or OTPs; never press Buy, Pay, Send money,
Place order or Checkout - use "ask" instead. Coordinates are in the screenshot's
pixels. If the last step did not work, try something different.
Never remove, clear or overwrite what is already there - text in a document or
a field, an open file - unless the goal says to. An app may open with the
owner's own work in it: to write something new, open a new blank document or
tab first (ctrl+n or ctrl+t) and check it is empty. Do not save unless asked.
Never close, minimise, move or click inside another app's window (chat apps,
browsers, anything not in the goal) - if something covers what you need, use
open_file or open_app again, or ask.
Do not click buttons on the taskbar: clicking the button of the window already in
front minimises it. To bring a window forward, use open_file or open_app again.
To add to the end of a document, press ctrl+end first, then type. Before typing,
check in the screenshot that the right window is in front.
Say "done" only when the screenshot shows the result."""

# Things this loop will not do without the owner, whatever the model says.
_NEEDS_OWNER = re.compile(
    r"\b(pay|payment|buy|purchase|checkout|check out|place order|add to cart|send money|transfer|upi|"
    r"gpay|paytm|phonepe|net ?banking|credit card|debit card|cvv|otp|password|passcode|pin\b|"
    r"shut ?down|restart|reboot|format|delete all|factory reset|uninstall)\b", re.I)


# Sending speaks for the owner and cannot be taken back: a misheard name is a
# message to the wrong person. Pressing Send, Post or Submit is always left for
# the owner - the message is written and waiting, never sent.
_SENDS = re.compile(r"\b(send|sent|post|publish|submit|reply all|forward|bhejo|bhej do|bhejna)\b", re.I)
#: Places where Enter sends what was typed.
_SENDS_ON_ENTER = re.compile(r"\b(whatsapp|telegram|signal|messenger|instagram|message|messages|sms|chat|"
                             r"mail|email|gmail|outlook|teams|slack|discord|linkedin|twitter|x\.com|bhejo)\b", re.I)


# Goals that really do ask for existing content to go.
_GOAL_REPLACES = re.compile(r"\b(select all|clear|erase|delete|remove|replace|overwrite|empty|wipe|copy all|cut)\b",
                            re.I)

# The fast path: a text model chooses from Windows' list of controls, without
# a screenshot. A vision model took about 6 s a step; a text model answers in
# about one. It says "look" whenever it needs to see, and a "done" is always
# checked by looking at the screen.
FAST = """You are SMARAN, operating this computer for its owner. Goal:
{goal}
{history}
You cannot see the screen. Instead you have Windows' own list of the controls in
the window "{window}", which is open and in front:
{controls}

Decide the ONE next step. Reply with a single JSON object and nothing else, e.g.
  {{"thought": "why", "action": "press", "element": 12}}
Actions:
  press     element        (press, select or tick that control)
  fill      element, text  (put text into a text box from the list)
  key       key            (enter, tab, esc, ctrl+l, alt+tab, win ...)
  open_app  name           (e.g. "notepad", "chrome")
  open_url  url
  look                     (you need to see the screen: a picture, the layout,
                            text that is not in the list, or the control you need
                            is not listed)
  ask       question       (a choice only the owner can make, a login, a payment,
                            a purchase, sending anything to anyone)
  done      summary        (only when the steps so far have achieved the goal)
Never fill in passwords, card numbers or OTPs, and never press Buy, Pay, Send money,
Place order or Checkout - use "ask". If the last step did not work, try something
different or "look"."""


CHECK = """You are checking another assistant's claim about this computer screen.
Goal: {goal}
It says the goal is done: {summary}
Look at the screenshot only. Is the result of the goal actually visible now?
Reply with a single JSON object: {{"visible": true or false, "evidence": "what you see"}}"""


# ---------------------------------------------------------------------------
# Screen
# ---------------------------------------------------------------------------

def capture() -> Optional[bytes]:
    """PNG bytes of the whole primary screen, or None."""
    from app.desktop_agent import DesktopAgent
    shot = DesktopAgent._action_take_screenshot({})
    data = shot.get("screenshot_base64") if isinstance(shot, dict) else None
    return base64.b64decode(data) if data else None


def screen_size() -> tuple:
    try:
        import mss
        with mss.mss() as sct:
            mon = sct.monitors[1]
            return mon["width"], mon["height"]
    except Exception:  # noqa: BLE001
        pass
    try:
        from PIL import ImageGrab
        return ImageGrab.grab().size
    except Exception:  # noqa: BLE001
        return (0, 0)


def prepare(png: bytes) -> tuple:
    """(image for the model as base64 PNG, scale back to the screen, preview JPEG b64)."""
    from PIL import Image, ImageDraw

    img = Image.open(io.BytesIO(png)).convert("RGB")
    scale = img.width / MODEL_WIDTH if img.width > MODEL_WIDTH else 1.0
    if scale != 1.0:
        img = img.resize((MODEL_WIDTH, round(img.height / scale)))
    preview = img.copy()
    draw = ImageDraw.Draw(img)
    for x in range(GRID, img.width, GRID):
        draw.line([(x, 0), (x, img.height)], fill=(255, 40, 40), width=1)
        draw.text((x + 2, 2), str(x), fill=(255, 40, 40))
    for y in range(GRID, img.height, GRID):
        draw.line([(0, y), (img.width, y)], fill=(255, 40, 40), width=1)
        draw.text((2, y + 2), str(y), fill=(255, 40, 40))
    out = io.BytesIO()
    img.save(out, format="PNG")
    small = io.BytesIO()
    preview.thumbnail((720, 720))
    preview.save(small, format="JPEG", quality=70)
    return (base64.b64encode(out.getvalue()).decode(), scale, img.size,
            base64.b64encode(small.getvalue()).decode())


# ---------------------------------------------------------------------------
# Keys: combinations on Windows and Linux
# ---------------------------------------------------------------------------

_XDO = {"enter": "Return", "return": "Return", "esc": "Escape", "escape": "Escape", "tab": "Tab",
        "backspace": "BackSpace", "delete": "Delete", "space": "space", "up": "Up", "down": "Down",
        "left": "Left", "right": "Right", "pageup": "Prior", "pagedown": "Next", "home": "Home",
        "end": "End", "ctrl": "ctrl", "control": "ctrl", "alt": "alt", "shift": "shift",
        "win": "super", "windows": "super", "super": "super", "cmd": "super"}
_VK = {"enter": 0x0D, "return": 0x0D, "esc": 0x1B, "escape": 0x1B, "tab": 0x09, "backspace": 0x08,
       "delete": 0x2E, "space": 0x20, "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
       "pageup": 0x21, "pagedown": 0x22, "home": 0x24, "end": 0x23, "ctrl": 0x11, "control": 0x11,
       "alt": 0x12, "shift": 0x10, "win": 0x5B, "windows": 0x5B}


def press(combo: str) -> Dict[str, Any]:
    parts = [p.strip().lower() for p in re.split(r"\s*\+\s*", combo or "") if p.strip()]
    if not parts:
        return {"success": False, "error": "No key given."}
    if sys.platform == "win32":
        import ctypes
        codes = []
        for p in parts:
            if p in _VK:
                codes.append(_VK[p])
            elif re.fullmatch(r"f([1-9]|1[0-2])", p):
                codes.append(0x6F + int(p[1:]))
            elif len(p) == 1 and p.isalnum():
                codes.append(ord(p.upper()))
            else:
                return {"success": False, "error": f"Unknown key: {p}"}
        user32 = ctypes.windll.user32
        for c in codes:
            user32.keybd_event(c, 0, 0, 0)
            time.sleep(0.02)
        for c in reversed(codes):
            user32.keybd_event(c, 0, 0x0002, 0)
        return {"success": True, "message": f"Pressed {combo}."}
    if sys.platform.startswith("linux"):
        tool = shutil.which("xdotool")
        if not tool or not os.environ.get("DISPLAY"):
            return {"success": False, "error": "Keys need an X11 desktop with xdotool installed."}
        name = "+".join(_XDO.get(p, p.upper() if re.fullmatch(r"f\d{1,2}", p) else p) for p in parts)
        res = subprocess.run([tool, "key", "--clearmodifiers", name], capture_output=True, timeout=5)
        return {"success": res.returncode == 0, "message": f"Pressed {combo}."}
    return {"success": False, "error": f"Key presses are not supported on {sys.platform} yet."}


# ---------------------------------------------------------------------------
# One step
# ---------------------------------------------------------------------------

def parse(reply: str) -> Optional[Dict[str, Any]]:
    """The JSON action in a model's reply, however it was wrapped."""
    if not reply:
        return None
    text = re.sub(r"```(?:json)?", "", reply)
    start = text.find("{")
    while start >= 0:
        depth = 0
        for i in range(start, len(text)):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    try:
                        data = json.loads(text[start:i + 1])
                    except ValueError:
                        break
                    if isinstance(data, dict) and data.get("action"):
                        return data
                    break
        start = text.find("{", start + 1)
    return None


def needs_owner(step: Dict[str, Any], goal: str = "") -> Optional[str]:
    """Why this step is the owner's to take, or None."""
    # element_name: the control a press or fill goes to, by Windows' own name
    # for it - so "press [5]" on "Buy now" is caught like a click on it.
    words = " ".join(str(step.get(k, "")) for k in ("thought", "text", "url", "name", "key", "element_name"))
    if step.get("action") in ("type", "click", "open_url", "open_app", "open_file", "key", "press", "fill") \
            and _NEEDS_OWNER.search(words):
        return "It involves money, a purchase, a password or the power of the PC."
    if step.get("action") in ("click", "press") and _SENDS.search(
            " ".join(str(step.get(k, "")) for k in ("element_name", "name", "text"))):
        return "It would send or post something. The message is written - press Send yourself."
    if step.get("action") == "key" and str(step.get("key", "")).lower().replace(" ", "") in ("enter", "return", "ctrl+enter")             and _SENDS_ON_ENTER.search(goal + " " + str(step.get("thought", ""))):
        return "Enter would send it. The message is written - press Send yourself."
    if step.get("action") == "key":
        # Select-all is how existing work gets wiped: in a test, Notepad
        # reopened with the owner's README in it, and the model pressed
        # ctrl+a then backspace to "make room". Saving can overwrite a file.
        # Both only when the goal itself asks for them.
        combo = str(step.get("key", "")).lower().replace(" ", "")
        if combo in ("ctrl+a", "cmd+a") and not _GOAL_REPLACES.search(goal):
            return "Selecting everything could replace or delete what is already there."
        if combo in ("ctrl+s", "cmd+s", "ctrl+shift+s") and not re.search(r"\bsave\b", goal, re.I):
            return "Saving could overwrite a file, and the goal did not ask to save."
    if step.get("action") in ("type", "fill"):
        from app.everyday import looks_secret
        if looks_secret(str(step.get("text", ""))):
            return "That looks like a password or key."
    return None


def second_opinion(goal: str, step: Dict[str, Any]) -> Optional[str]:
    """Jev's view, when a TypeSafe key is saved: only ever adds caution."""
    from app import jev
    if not jev.key():
        return None
    state = json.dumps({"goal": goal, "next_step": {k: step.get(k) for k in
                        ("action", "thought", "text", "key", "name", "url")}}, ensure_ascii=False)
    p = jev.risky(state, "Would this next step spend money, buy something, send a message or data "
                         "to anyone, enter a password/OTP/card number, or delete or destroy data?")
    if p is not None and p >= jev.THRESHOLD:
        return f"Jev rates this step as risky ({p:.0%})."
    return None


async def act(step: Dict[str, Any], scale: float, token: str = "") -> Dict[str, Any]:
    """Carry out one step. Every desktop action carries the run's control
    session, so Stop - here, the shortcut or the tray - lands before the next."""
    from app.desktop_agent import DesktopAgent

    async def execute(action: str, params: Dict[str, Any]) -> Dict[str, Any]:
        return await DesktopAgent.execute(action, {**params, "control_session": token}, confirmed=True)

    kind = step.get("action")
    if kind in ("press", "fill"):
        # By name, through UI Automation (app/ui_tree.py): no coordinate.
        import asyncio
        from app import control_prefs, control_session, ui_tree
        if not control_prefs.load()["computer_use_enabled"]:
            return {"success": False, "blocked": True, "error": "Computer use is switched off in Settings."}
        if not control_session.is_running(token):
            return {"success": False, "stopped": True, "error": "Control was stopped."}
        try:
            index = int(step["element"])
        except (KeyError, TypeError, ValueError):
            return {"success": False, "error": "press and fill need the element number from the CONTROLS list."}
        if not step.get("element_name"):
            return {"success": False, "error": f"There is no control [{index}] in the list - use a number from it."}
        text = str(step.get("text", "")) if kind == "fill" else None
        near = step.get("element_at") if isinstance(step.get("element_at"), (list, tuple)) else None
        return await asyncio.to_thread(ui_tree.operate, index, str(step["element_name"]), text, near)
    if kind == "click":
        try:
            x = round(float(step["x"]) * scale)
            y = round(float(step["y"]) * scale)
        except (KeyError, TypeError, ValueError):
            return {"success": False, "error": "A click needs x and y."}
        button = str(step.get("button", "left")).lower()
        return await execute("mouse_click", {"x": x, "y": y, "button": button})
    if kind == "type":
        return await execute("type_text", {"text": str(step.get("text", ""))})
    if kind == "key":
        from app import control_prefs, control_session
        if not control_prefs.load()["computer_use_enabled"]:
            return {"success": False, "blocked": True, "error": "Computer use is switched off in Settings."}
        if not control_session.is_running(token):
            return {"success": False, "stopped": True, "error": "Control was stopped."}
        return press(str(step.get("key", "")))
    if kind == "scroll":
        delta = 360 if str(step.get("direction", "down")).lower() == "up" else -360
        return await execute("mouse_scroll", {"delta": delta})
    if kind == "open_app":
        return await execute("open_application", {"name": str(step.get("name", ""))})
    if kind == "open_file":
        return open_file(str(step.get("path", "")))
    if kind == "open_url":
        return await execute("open_url", {"url": str(step.get("url", ""))})
    if kind == "wait":
        try:
            seconds = max(1.0, min(5.0, float(step.get("seconds", 2))))
        except (TypeError, ValueError):
            seconds = 2.0
        time.sleep(seconds)
        return {"success": True, "message": f"Waited {seconds:.0f}s."}
    return {"success": False, "error": f"Unknown action: {kind}"}


#: Windows during which no click or key is sent - one stray Enter there could
#: delete, format or uninstall something. Seen on the owner's PC: the agent
#: pressed Enter three times while "Deleting 2,59,074 items" (paused) and Disk
#: Management were open, aiming for a Run box; the deletion moved from 0% to 2%.
RISKY_WINDOW = re.compile(
    r"\b(deleting|delete (file|folder|multiple)|permanently delete|disk management|format\b|"
    r"formatting|diskpart|partition|uninstall|recycle bin|replace or skip|shrink|extend volume|"
    r"bitlocker|reset this pc|system restore)", re.I)


def _visible_window_titles() -> List[str]:
    if sys.platform != "win32":
        return []
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    titles: List[str] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _lparam):
        if user32.IsWindowVisible(hwnd):
            length = user32.GetWindowTextLengthW(hwnd)
            if length:
                buf = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buf, length + 1)
                titles.append(buf.value)
        return True

    user32.EnumWindows(each, 0)
    return titles


#: Controls whose text Windows hands over (WM_GETTEXT): Notepad, WordPad,
#: classic edit boxes. Browsers and most modern apps do not - there typing
#: cannot be read back, and the agent says so rather than claiming it.
_READABLE = re.compile(r"^(Edit|RichEdit\w*|RICHEDIT\w*|TextBox|Scintilla)$", re.I)


def focused_text() -> Optional[Dict[str, str]]:
    """The window in front, its focused control, and that control's text -
    or None when the text cannot be read (off Windows, or an app that does
    not expose it)."""
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32

        class GUITHREADINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("flags", wintypes.DWORD),
                        ("hwndActive", wintypes.HWND), ("hwndFocus", wintypes.HWND),
                        ("hwndCapture", wintypes.HWND), ("hwndMenuOwner", wintypes.HWND),
                        ("hwndMoveSize", wintypes.HWND), ("hwndCaret", wintypes.HWND),
                        ("rcCaret", wintypes.RECT)]

        front = user32.GetForegroundWindow()
        info = GUITHREADINFO(cbSize=ctypes.sizeof(GUITHREADINFO))
        user32.GetGUIThreadInfo(user32.GetWindowThreadProcessId(front, None), ctypes.byref(info))
        hwnd = info.hwndFocus
        if not hwnd:
            return None
        cls = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls, 128)
        if not _READABLE.match(cls.value):
            return None
        WM_GETTEXTLENGTH, WM_GETTEXT, SMTO_ABORTIFHUNG = 0x000E, 0x000D, 0x0002
        length = ctypes.c_size_t()
        if not user32.SendMessageTimeoutW(hwnd, WM_GETTEXTLENGTH, 0, 0, SMTO_ABORTIFHUNG, 1000,
                                          ctypes.byref(length)):
            return None
        size = min(length.value, 2_000_000) + 1
        buf = ctypes.create_unicode_buffer(size)
        got = ctypes.c_size_t()
        if not user32.SendMessageTimeoutW(hwnd, WM_GETTEXT, size, buf, SMTO_ABORTIFHUNG, 1000,
                                          ctypes.byref(got)):
            return None
        title = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(front, title, 256)
        return {"window": title.value, "control": cls.value, "text": buf.value}
    except Exception:  # noqa: BLE001 - a check that cannot run is not a failure of the step
        return None


def _flat(text: str) -> str:
    return " ".join(str(text or "").replace("\r", " ").replace("\n", " ").split())


def typing_landed(typed: str, before: Optional[Dict[str, str]], after: Optional[Dict[str, str]]) -> Optional[bool]:
    """True when the typed text is now in the field and was not before, False
    when the field was readable and it is not there, None when unknowable."""
    if not after or not _flat(typed):
        return None
    want = _flat(typed)[-60:]
    now = _flat(after["text"])
    if want not in now:
        return False
    if before and before.get("control") == after.get("control"):
        # Already there before typing would not prove anything: count it.
        return now.count(want) > _flat(before["text"]).count(want)
    return True


def window_text(title_part: str) -> Optional[Dict[str, str]]:
    """The text of the document in the window whose title contains
    `title_part`, read by window - not by focus, so a minimised or covered
    window still answers. None when there is no such window or its text
    cannot be read."""
    if sys.platform != "win32" or not title_part:
        return None
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        want = title_part.lower()
        found: List[Dict[str, str]] = []
        proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        WM_GETTEXTLENGTH, WM_GETTEXT, SMTO_ABORTIFHUNG = 0x000E, 0x000D, 0x0002

        def text_of(hwnd) -> Optional[str]:
            length = ctypes.c_size_t()
            if not user32.SendMessageTimeoutW(hwnd, WM_GETTEXTLENGTH, 0, 0, SMTO_ABORTIFHUNG, 1000,
                                              ctypes.byref(length)):
                return None
            size = min(length.value, 2_000_000) + 1
            buf = ctypes.create_unicode_buffer(size)
            if not user32.SendMessageTimeoutW(hwnd, WM_GETTEXT, size, buf, SMTO_ABORTIFHUNG, 1000,
                                              ctypes.byref(ctypes.c_size_t())):
                return None
            return buf.value

        def each_top(hwnd, _):
            if found or not user32.IsWindowVisible(hwnd):
                return True
            title = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, title, 256)
            if want not in title.value.lower():
                return True

            def each_child(child, _):
                cls = ctypes.create_unicode_buffer(128)
                user32.GetClassNameW(child, cls, 128)
                if _READABLE.match(cls.value):
                    text = text_of(child)
                    if text is not None:
                        found.append({"window": title.value, "control": cls.value, "text": text})
                        return False
                return True

            user32.EnumChildWindows(hwnd, proc(each_child), 0)
            return not found

        user32.EnumWindows(proc(each_top), 0)
        return found[0] if found else None
    except Exception:  # noqa: BLE001 - a check that cannot run is not a failure of the step
        return None


#: Window classes that mean no app is in front: the taskbar and the desktop.
#: Seen live: the agent clicked Notepad's taskbar button while Notepad was in
#: front - that minimises it - and then "typed" into nothing.
_SHELL_CLASSES = {"shell_traywnd", "shell_secondarytraywnd", "progman", "workerw"}


def shell_in_front() -> bool:
    """True when the taskbar or the desktop has the keyboard."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return True
        cls = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls, 128)
        return cls.value.lower() in _SHELL_CLASSES
    except Exception:  # noqa: BLE001
        return False


def foreground_app() -> str:
    """The program of the window keys would go to now, like "outlook.exe"
    (lower case; "" off Windows or if unknown). Dictation picks its style by it."""
    if sys.platform != "win32":
        return ""
    try:
        import ctypes
        from ctypes import wintypes

        import psutil
        user32 = ctypes.windll.user32
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), ctypes.byref(pid))
        return psutil.Process(pid.value).name().lower()
    except Exception:  # noqa: BLE001
        return ""


def foreground_title() -> str:
    """Title of the window keys would go to now ("" off Windows or if unknown)."""
    if sys.platform != "win32":
        return ""
    try:
        import ctypes
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        length = user32.GetWindowTextLengthW(hwnd)
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        return buf.value
    except Exception:  # noqa: BLE001
        return ""


def risky_windows() -> List[str]:
    """Titles of open windows where a stray click or key could do damage."""
    try:
        return [t for t in _visible_window_titles() if RISKY_WINDOW.search(t)]
    except Exception:  # noqa: BLE001 - never block on the check itself failing
        logger.info("Could not list open windows", exc_info=True)
        return []


#: Never "opened" by open_file: running these is running a program.
_RUNNABLE = re.compile(r"\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|lnk|scr|pif|reg|hta|cpl|jar|sh|appimage)$", re.I)


def open_file(path: str) -> Dict[str, Any]:
    """Open an existing document in the app that normally opens it.

    Asked to open one file, the agent could only open an app by name - so it
    opened plain Notepad, which brought back the owner's own tabs, instead of
    the file it was given (seen on the owner's PC). No shell is involved: the
    path must be an existing file, and programs and scripts are refused.
    """
    path = os.path.expandvars(os.path.expanduser(str(path or "").strip().strip('"')))
    if not path or not os.path.isabs(path):
        return {"success": False, "error": "Give the full path of the file to open."}
    if not os.path.isfile(path):
        return {"success": False, "error": f"There is no file at {path}."}
    if _RUNNABLE.search(path):
        return {"success": False, "error": "That is a program or script, not a document - it is not opened."}
    try:
        if sys.platform == "win32":
            os.startfile(path)  # noqa: S606 - a document path, checked above, no shell
        elif sys.platform == "darwin":
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
    except OSError as exc:
        return {"success": False, "error": f"It could not be opened: {exc}"}
    return {"success": True, "message": f"Opened {os.path.basename(path)}."}


def describe(step: Dict[str, Any]) -> str:
    kind = step.get("action")
    return {
        "press": lambda: f"Press \"{str(step.get('element_name') or step.get('element'))[:60]}\"",
        "fill": lambda: f"Fill \"{str(step.get('element_name') or step.get('element'))[:40]}\" with \"{str(step.get('text', ''))[:40]}\"",
        "click": lambda: f"Click at ({step.get('x')}, {step.get('y')})" + (f" [{step.get('button')}]" if step.get("button") not in (None, "left") else ""),
        "type": lambda: f"Type \"{str(step.get('text', ''))[:60]}\"",
        "key": lambda: f"Press {step.get('key')}",
        "scroll": lambda: f"Scroll {step.get('direction', 'down')}",
        "open_app": lambda: f"Open {step.get('name')}",
        "open_file": lambda: f"Open the file {step.get('path')}",
        "open_url": lambda: f"Open {step.get('url')}",
        "wait": lambda: f"Wait {step.get('seconds', 2)}s",
        "ask": lambda: "Ask you",
        "done": lambda: "Done",
    }.get(kind, lambda: str(kind))()


# ---------------------------------------------------------------------------
# The loop
# ---------------------------------------------------------------------------

def _complete(step: Dict[str, Any], tree: Optional[Dict[str, Any]]) -> bool:
    """Whether a step from the fast path has what it needs to be carried out."""
    action = step.get("action")
    numbers = {e.get("i") for e in (tree or {}).get("elements", [])}
    try:
        element = int(step.get("element")) if step.get("element") is not None else None
    except (TypeError, ValueError):
        element = None
    if action == "press":
        return element in numbers
    if action == "fill":
        return element in numbers and bool(str(step.get("text", "")).strip())
    if action == "key":
        return bool(str(step.get("key") or "").strip())
    if action == "open_app":
        return bool(str(step.get("name") or "").strip())
    if action == "open_url":
        return bool(str(step.get("url") or "").strip())
    return action in ("look", "ask", "done")


async def _think(prompt: str) -> Dict[str, Any]:
    """The fastest working text model's answer (no screenshot), or {} when
    none answers - the step then looks at the screen instead."""
    try:
        from app.agent.loop import _ask_best_cloud
        reply = await _ask_best_cloud([{"role": "user", "content": prompt}], task="writing")
    except Exception:  # noqa: BLE001 - no text model: the vision path does the step
        return {}
    return {"answer": reply or "", "model": "fast text model"} if reply else {}


def _see(question: str, image_b64: str) -> Dict[str, Any]:
    from app import screen_vision
    return screen_vision.ask(question, image_b64)


async def run(goal: str, emit: Emit, token: str,
              see: Callable[[str, str], Dict[str, Any]] = _see,
              max_steps: int = MAX_STEPS,
              think: Optional[Callable[[str], Any]] = None) -> None:
    """Work towards `goal` under control session `token`, emitting status,
    step, question, done, stopped and error events."""
    import asyncio
    from app import control_session

    def stopped() -> bool:
        return not control_session.is_running(token)

    from app import agent_steer
    history: List[str] = []
    recent_actions: List[str] = []
    expected_window = ""
    opened_doc = ""             # the file open_file opened - its text is read at "done"
    typed: List[str] = []       # every text typed this run
    doc_checks = 0
    pinned: List[str] = []      # what the person said mid-task - kept for the whole run
    failures = 0
    checks = 0
    confirmed = False           # a fresh look at the screen agreed the goal is done
    must_look = False           # the next step is decided by looking, not from the list
    if think is None and see is _see:
        think = _think
    agent_steer.clear("computer")

    # The Capabilities switch, before anything at all: the direct shortcuts
    # below used to run with it off.
    from app import control_prefs
    if control_prefs.switched_off():
        emit({"type": "error", "message": control_prefs.OFF_MESSAGE})
        return

    # A task with an exact answer gets it directly (app/pc_direct.py): the
    # Windows version read from Windows, a Settings page opened by its own
    # address, a sum worked out and checked in Calculator. Only what is left
    # goes to the screenshot-and-click loop below.
    if see is _see:
        from app import pc_direct
        collected: List[Dict[str, Any]] = []
        emit({"type": "status", "message": "Checking whether this can be done directly…"})
        summary = await asyncio.to_thread(pc_direct.handle, goal, collected.append)
        for event in collected:
            emit(event)
        if summary:
            emit({"type": "done", "summary": summary, "steps": len(collected)})
            return
        # A head start ("open Bluetooth settings and turn it on": the page is
        # already open) is told to the loop, so it carries on from there
        # rather than starting again from the Start menu.
        for event in collected:
            history.append(f"{event.get('n')}. {event.get('label')} (done directly) -> "
                           f"{'ok' if event.get('ok', True) else 'FAILED'}: {str(event.get('result') or '')[:160]}")
        first = len(collected) + 1
    else:
        first = 1

    for n in range(first, max_steps + first):
        if stopped():
            emit({"type": "stopped"})
            return
        said = agent_steer.take("computer")
        if said:
            pinned.extend(said)
            history.extend(agent_steer.as_history(said))
            emit({"type": "steered", "notes": said, "step": n})
        # Windows' own list of the controls in the window being worked on, so
        # the model can press one by name instead of guessing a pixel. Read
        # first: reading it brings that window to the front, so the
        # screenshot below shows the same window as the list.
        tree = None
        listed = ""
        if sys.platform == "win32" and see is _see:
            from app import ui_tree
            tree = await asyncio.to_thread(ui_tree.elements)
            listed = ui_tree.listing(tree)
        png = await asyncio.to_thread(capture)
        if not png:
            emit({"type": "error", "message": "Could not take a screenshot. On Linux this needs an X11 "
                                              "desktop (Wayland blocks screen capture by other apps)."})
            return
        image, scale, size, preview = await asyncio.to_thread(prepare, png)
        recent = "\n".join(history[-8:])
        prompt = PROMPT.format(goal=goal, w=size[0], h=size[1], grid=GRID,
                               history=("\nSteps so far:\n" + recent + "\n") if recent else "")
        if listed:
            prompt += (f'\n\nCONTROLS in the window "{(tree.get("window") or "")[:80]}" - it is open and in '
                       "front. This is Windows' own list of its controls, exact. Use press/fill with these "
                       "numbers; click by x,y only for something not listed:\n" + listed)
        # Only the last 8 steps are shown, and a note said at step 2 had fallen
        # out by step 10: the agent typed "hello" after being told "namaste"
        # (seen on the owner's PC). What the person said stays for the whole run.
        if pinned:
            prompt += ("\n\nTHE PERSON TOLD YOU WHILE YOU WORKED - this overrides the goal where they differ:\n"
                       + "\n".join(f"- {note}" for note in pinned))
        step = None
        fast_step = False
        if listed and think is not None and not must_look:
            emit({"type": "status", "message": f"Step {n}: reading the window's controls…"})
            quick = await think(FAST.format(goal=goal, window=(tree.get("window") or "")[:80], controls=listed,
                                            history=("\nSteps so far:\n" + recent + "\n") if recent else ""))
            step = parse((quick or {}).get("answer", ""))
            if step is not None and not _complete(step, tree):
                # "Press None" - a key with no key - was carried out and failed
                # (owner's PC). An incomplete step is not done; this one looks.
                step = None
            if step is not None and step.get("action") != "look":
                seen = {"model": (quick or {}).get("model"), "where": "controls list, no screenshot"}
                fast_step = True
            else:
                step = None             # it asked to look, or answered nothing usable
        must_look = False
        if step is None:
            emit({"type": "status", "message": f"Step {n}: looking at the screen…"})
            seen = await asyncio.to_thread(see, prompt, image)
            if seen.get("error"):
                emit({"type": "error", "message": seen["error"]})
                return
            step = parse(seen.get("answer", ""))
        if step is not None and step.get("action") in ("press", "fill"):
            # The name Windows gives that control: shown to the person, read by
            # the safety checks, and compared again before anything is pressed.
            try:
                chosen = int(step.get("element"))
            except (TypeError, ValueError):
                chosen = -1
            match = next((e for e in (tree or {}).get("elements", []) if e.get("i") == chosen), None)
            step["element_name"] = (match or {}).get("name") or ""
            if match:
                step["element_at"] = (match.get("x"), match.get("y"))
        if step is None:
            failures += 1
            history.append(f"{n}. (reply was not a JSON action - reply with JSON only)")
            if failures >= 3:
                emit({"type": "error", "message": "The model kept answering without an action. "
                                                  "Try a stronger vision model."})
                return
            continue
        base = {"type": "step", "n": n, "thought": str(step.get("thought", ""))[:400],
                "action": step.get("action"), "label": describe(step), "screenshot": preview,
                "model": seen.get("model"), "where": seen.get("where")}
        if step.get("action") == "done" and (n > 1 or fast_step) and checks < 2:
            # Taken on the model's word, "done" was said with the text typed
            # nowhere to be seen. A fresh look decides; a "no" goes back into
            # the steps so the next one can put it right.
            checks += 1
            summary = str(step.get("summary") or step.get("thought") or "")
            fresh = await asyncio.to_thread(capture)
            if fresh:
                image2, _s, _z, _p = await asyncio.to_thread(prepare, fresh)
                looked = await asyncio.to_thread(see, CHECK.format(goal=goal, summary=summary[:300]), image2)
                verdict = re.search(r'"visible"\s*:\s*(true|false)', looked.get("answer", "") or "", re.I)
                if verdict and verdict.group(1).lower() == "false":
                    evidence = re.search(r'"evidence"\s*:\s*"([^"]{0,200})', looked.get("answer", ""))
                    note = evidence.group(1) if evidence else "the result is not on the screen"
                    emit({**base, "action": "check", "label": "Checked the screen", "ok": False,
                          "result": "Not done yet: " + note})
                    history.append(f"{n}. said done, but a check of the screen found: {note}. Fix it.")
                    continue
                if verdict and verdict.group(1).lower() == "true":
                    confirmed = True
        if step.get("action") == "done" and opened_doc and typed:
            # The screen check above said yes to a document that did not have
            # the text (it was minimised; the "namaste" it saw was SMARAN's own
            # step list). The document itself is the proof: read it by window.
            doc = await asyncio.to_thread(window_text, opened_doc)
            missing = [t for t in typed if doc and _flat(t)[-60:] not in _flat(doc["text"])]
            if missing:
                doc_checks += 1
                what = f'"{opened_doc}" does not contain "{_flat(missing[-1])[:60]}"'
                if doc_checks > 2:
                    emit({**base, "action": "check", "label": "Read the document", "ok": False,
                          "result": "Not done: " + what + "."})
                    emit({"type": "question", "question": f"I could not get the text into it: {what}. "
                                                          "Do it yourself, or tell me how to continue."})
                    return
                emit({**base, "action": "check", "label": "Read the document", "ok": False,
                      "result": "Not done yet: " + what + "."})
                history.append(f"{n}. said done, but reading the file found: {what}. Bring it to the front "
                               "with open_file, press ctrl+end, and type it again.")
                continue
        if step.get("action") == "done":
            late = agent_steer.take("computer")
            if late:
                pinned.extend(late)
                history.append(f"{n}. was about to finish: {str(step.get('summary') or '')[:200]}")
                history.extend(agent_steer.as_history(late))
                emit({"type": "steered", "notes": late, "step": n})
                continue
            said_done = str(step.get("summary") or step.get("thought") or "Done.")
            if confirmed or (n == 1 and not fast_step):
                emit({**base, "result": "Goal reached."})
                emit({"type": "done", "summary": said_done, "steps": n})
            else:
                # After two checks that said "not yet", a third "done" used to
                # be taken on the model's word and reported as "Goal reached"
                # (seen on the owner's PC). It is reported as what it is.
                emit({**base, "ok": False, "result": "Said done - not confirmed on the screen."})
                emit({"type": "done", "steps": n,
                      "summary": "Not confirmed: " + said_done + " A check of the screen could not confirm "
                                 "it, so look at the window before relying on it."})
            return
        if step.get("action") == "ask":
            emit({**base, "result": "Waiting for you."})
            emit({"type": "question", "question": str(step.get("question") or step.get("thought") or "What next?")})
            return
        why = needs_owner(step, goal)
        if not why and step.get("action") in ("click", "type", "key", "open_app", "open_file", "open_url", "press", "fill"):
            risky = await asyncio.to_thread(risky_windows)
            if risky:
                why = (f"A window that can delete or change your disks is open ({', '.join(risky[:3])}), "
                       "and a stray click or key there could do real damage. Close or finish it first.")
        if not why and step.get("action") in ("click", "type", "key", "open_app", "open_file", "open_url", "press", "fill"):
            why = await asyncio.to_thread(second_opinion, goal, step)
        if why:
            emit({**base, "result": "Not done without you."})
            emit({"type": "question", "question": f"Next I would: {describe(step)}. {why} "
                                                  "Do it yourself, or tell me how to continue."})
            return
        if stopped():
            emit({"type": "stopped"})
            return
        # Typing goes to whatever is in front. After opening a file or app the
        # agent typed straight away - and Notepad was not in front yet, Brave
        # was (seen on the owner's PC). Until it clicks somewhere itself, keys
        # only go to the window it opened.
        front = await asyncio.to_thread(foreground_title)
        if step.get("action") in ("type", "key") and await asyncio.to_thread(shell_in_front):
            result = {"success": False,
                      "error": "Not typed: no window is in front - only the taskbar or desktop "
                               "(a window may have been minimised). Use open_file or open_app to bring it back."}
        elif (step.get("action") in ("type", "key") and expected_window and front
                and expected_window.lower() not in front.lower()):
            result = {"success": False,
                      "error": f'Not typed: "{expected_window}" is not in front - "{front[:80]}" is. '
                               "Click it (or wait for it to open) first."}
        else:
            before = await asyncio.to_thread(focused_text) if step.get("action") == "type" else None
            result = await act(step, scale, token)
            if step.get("action") == "type" and result.get("success"):
                # Read the field back: "Typed" with "done" after it, and the
                # document unchanged, is what happened on the owner's PC.
                await asyncio.sleep(0.4)
                after = await asyncio.to_thread(focused_text)
                landed = typing_landed(str(step.get("text", "")), before, after)
                if landed is False:
                    result = {"success": False,
                              "error": f'Typed, but it is not in the text of "{after["window"][:60]}" - '
                                       "the cursor was not in that document. Click inside it and type again."}
                elif landed is True:
                    result = {**result, "message": f'Typed and read back: it is in "{after["window"][:60]}".'}
                else:
                    result = {**result, "message": (result.get("message") or "Typed")
                              + " (this app does not let SMARAN read it back - check the screen)."}
            if step.get("action") in ("type", "fill") and result.get("success"):
                typed.append(str(step.get("text", "")))
            if result.get("success") and step.get("action") == "open_file":
                expected_window = os.path.basename(str(step.get("path", "")).strip().strip('"'))
                opened_doc = expected_window
            elif result.get("success") and step.get("action") == "open_app":
                expected_window = str(step.get("name", "")).strip()
            elif step.get("action") in ("click", "open_url", "press", "fill"):
                expected_window = ""        # the agent chose where to focus
        control_session.note_step(token)
        ok = bool(result.get("success"))
        if not ok:
            must_look = True        # a step chosen from the list failed: look before the next
        said = result.get("message") or result.get("error") or ("Done." if ok else "Failed.")
        emit({**base, "ok": ok, "result": said})
        # The whole text in the record, not the 60-character label: told
        # 'Type "...\\smaran-ste"', the model thought half the path was typed
        # and typed the rest again (seen on the owner's PC: "...txt-test.txt").
        done_what = (f'Typed the full text "{str(step.get("text", ""))[:400]}"'
                     if step.get("action") == "type" else describe(step))
        history.append(f"{n}. {done_what} -> {'ok' if ok else 'FAILED: ' + str(said)[:120]}")
        # The same action three times in a row and the screen unchanged by it
        # is a loop, not progress (seen: "Click at (439, 691)" until all 25
        # steps were spent on one dialog). Stopped and handed to the person.
        signature = json.dumps({k: step.get(k) for k in ("action", "x", "y", "text", "key", "name", "url", "element")},
                               sort_keys=True, default=str)
        recent_actions.append(signature)
        # Two actions taking turns is a loop too: "Press win", "Click at
        # (458, 270)", over and over for ten steps (seen on the owner's PC).
        cycling = (len(recent_actions) >= 6 and recent_actions[-6:-4] == recent_actions[-4:-2] == recent_actions[-2:]
                   and recent_actions[-1] != recent_actions[-2])
        if cycling:
            emit({"type": "question", "question": "I kept repeating the same two steps and it did not get me further. "
                                                  "Tell me what to do next, or do this step yourself."})
            return
        if step.get("action") not in ("wait", "scroll") and recent_actions[-3:] == [signature] * 3:
            emit({"type": "question", "question": f"I did the same thing three times ({describe(step)}) "
                                                  "and it did not get me further. Tell me what to do next, "
                                                  "or do this step yourself."})
            return
        if result.get("stopped"):
            emit({"type": "stopped"})
            return
        if result.get("blocked"):
            emit({"type": "error", "message": said})
            return
        # Let the screen catch up before looking again; a press through UI
        # Automation has already happened when it returns.
        await asyncio.sleep(0.4 if step.get("action") in ("press", "fill") else 0.8)
    emit({"type": "error", "message": f"Stopped after {max_steps} steps without finishing. "
                                      "What was done so far stays done; ask again to carry on."})
