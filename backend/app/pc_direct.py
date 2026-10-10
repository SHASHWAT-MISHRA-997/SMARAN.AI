"""Computer use without guessing: tasks that have an exact answer get it.

"Whole computer" works by looking at a screenshot and choosing a pixel to
click. That is slow (a vision model per step) and it misses: asked "Open
Settings and tell me which Windows version this is", it spent nine steps and
42 seconds and ended on Network & internet (seen on the owner's PC). For
tasks like that there is no need to look at all:

- facts about this computer (Windows version, memory, processor, disk,
  battery, name, IP address) are read from Windows itself - exact, in about a
  second - and the matching Settings page is opened to show them;
- a Settings page is opened by its own address (ms-settings:about), not by
  clicking through menus;
- arithmetic is worked out exactly, then Calculator is opened and shown the
  same sum, and its display is read back to confirm it agrees.

`handle(goal)` returns None for anything else, and the screen loop takes over.
"""
from __future__ import annotations

import ast
import json
import operator
import re
import subprocess
import sys
import time
from typing import Any, Callable, Dict, List, Optional

Emit = Callable[[Dict[str, Any]], None]

# --- Settings pages, by their own addresses --------------------------------

SETTINGS_PAGES = [
    (r"\b(about|windows version|version of windows|which windows|os version|build number|system info|specifications?|specs)\b",
     "ms-settings:about", "System > About"),
    (r"\b(windows update|updates?)\b", "ms-settings:windowsupdate", "Windows Update"),
    (r"\b(wi-?fi|wifi|wireless)\b", "ms-settings:network-wifi", "Network & internet > Wi-Fi"),
    (r"\b(network|internet|ethernet)\b", "ms-settings:network", "Network & internet"),
    (r"\bbluetooth\b", "ms-settings:bluetooth", "Bluetooth & devices"),
    (r"\b(display|screen resolution|brightness|resolution)\b", "ms-settings:display", "System > Display"),
    (r"\b(sound|volume|audio|speaker|microphone)\b", "ms-settings:sound", "System > Sound"),
    (r"\b(battery|power)\b", "ms-settings:batterysaver", "System > Power & battery"),
    (r"\b(storage|disk space|free space)\b", "ms-settings:storagesense", "System > Storage"),
    (r"\b(apps|installed apps|programs)\b", "ms-settings:appsfeatures", "Apps > Installed apps"),
    (r"\b(default apps)\b", "ms-settings:defaultapps", "Apps > Default apps"),
    (r"\b(wallpaper|background|personali[sz]ation|theme|dark mode|light mode)\b", "ms-settings:personalization", "Personalisation"),
    (r"\b(date|time|time ?zone|clock)\b", "ms-settings:dateandtime", "Time & language > Date & time"),
    (r"\b(language|keyboard layout)\b", "ms-settings:regionlanguage", "Time & language > Language"),
    (r"\b(privacy|permissions?)\b", "ms-settings:privacy", "Privacy & security"),
    (r"\b(notifications?)\b", "ms-settings:notifications", "System > Notifications"),
    (r"\b(mouse)\b", "ms-settings:mousetouchpad", "Bluetooth & devices > Mouse"),
    (r"\b(printers?)\b", "ms-settings:printers", "Bluetooth & devices > Printers"),
    (r"\b(accounts?|sign-?in options)\b", "ms-settings:accounts", "Accounts"),
]

#: A goal with a further step after opening a page: not a direct one.
_MORE_STEPS = re.compile(
    r"\b(then|after that|afterwards|and (open|go|click|select|turn|switch|change|set|choose|enable|disable)|"
    r"phir|uske baad|aur phir|fir)\b", re.I)

_OPEN_SETTINGS = re.compile(r"\b(open|show|go to|launch|kholo|khol)\b.*\bsettings?\b|\bsettings?\b.*\b(open|kholo|khol)\b", re.I)


def settings_page(goal: str):
    """(address, name) of the Settings page a goal is about, or None."""
    for pattern, uri, name in SETTINGS_PAGES:
        if re.search(pattern, goal or "", re.I):
            return uri, name
    return None


def open_uri(uri: str) -> bool:
    if sys.platform != "win32":
        return False
    try:
        import os
        os.startfile(uri)  # noqa: S606 - a fixed ms-settings: or app address
        return True
    except OSError:
        return False


# --- facts about this computer, read from Windows ---------------------------

_FACTS_PS = r"""
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
[pscustomobject]@{
  os_name = $os.Caption; display_version = $cv.DisplayVersion; build = "$($cv.CurrentBuild).$($cv.UBR)";
  architecture = $os.OSArchitecture; computer_name = $env:COMPUTERNAME;
  ram_gb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1);
  cpu = $cpu.Name; cores = $cpu.NumberOfCores; threads = $cpu.NumberOfLogicalProcessors;
  disk_c_total_gb = [math]::Round($disk.Size / 1GB, 0); disk_c_free_gb = [math]::Round($disk.FreeSpace / 1GB, 0);
  battery_percent = $bat.EstimatedChargeRemaining; battery_status = $bat.BatteryStatus;
  ip = $ip
} | ConvertTo-Json -Compress
"""


def system_facts() -> Dict[str, Any]:
    """Read from Windows, not looked up or guessed. Empty off Windows."""
    if sys.platform != "win32":
        return {}
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _FACTS_PS],
                             capture_output=True, text=True, timeout=20,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return json.loads(out.stdout.strip() or "{}")
    except (OSError, subprocess.SubprocessError, ValueError):
        return {}


# Win32_Battery BatteryStatus: 2 = on mains, others are discharging/charging states.
_CHARGING = {2: "plugged in", 6: "charging", 7: "charging", 8: "charging", 9: "charging", 1: "on battery"}

FACT_QUESTIONS = [
    ("windows", r"\b(windows version|version of windows|which windows|windows (10|11)|os version|build( number)?|operating system|kaun ?sa windows)\b"),
    ("ram", r"\b(ram|memory)\b"),
    ("cpu", r"\b(cpu|processor)\b"),
    ("disk", r"\b(disk|storage|free space|space left|c drive|c:)\b"),
    ("battery", r"\b(battery|charge|charging)\b"),
    ("name", r"\b(computer name|pc name|device name|hostname)\b"),
    ("ip", r"\b(ip address|my ip|local ip|\bip\b)\b"),
]

_ASKING = re.compile(r"\b(tell|what|which|how much|how many|show|check|batao|bata|kitna|kitni|kya|kaun)\b|\?", re.I)


def asked_facts(goal: str) -> List[str]:
    if not _ASKING.search(goal or ""):
        return []
    return [name for name, pattern in FACT_QUESTIONS if re.search(pattern, goal or "", re.I)]


def describe_facts(facts: Dict[str, Any], wanted: List[str]) -> str:
    lines = []
    for name in wanted:
        if name == "windows" and facts.get("os_name"):
            version = f" {facts['display_version']}" if facts.get("display_version") else ""
            lines.append(f"{facts['os_name']}{version} (build {facts.get('build')}, {facts.get('architecture')}).")
        elif name == "ram" and facts.get("ram_gb"):
            lines.append(f"Memory (RAM): {facts['ram_gb']} GB.")
        elif name == "cpu" and facts.get("cpu"):
            lines.append(f"Processor: {facts['cpu'].strip()} ({facts.get('cores')} cores, {facts.get('threads')} threads).")
        elif name == "disk" and facts.get("disk_c_total_gb"):
            lines.append(f"C: drive: {facts['disk_c_free_gb']} GB free of {facts['disk_c_total_gb']} GB.")
        elif name == "battery":
            if facts.get("battery_percent") is None:
                lines.append("No battery was found - this looks like a desktop PC.")
            else:
                state = _CHARGING.get(facts.get("battery_status"), "")
                lines.append(f"Battery: {facts['battery_percent']}%" + (f", {state}." if state else "."))
        elif name == "name" and facts.get("computer_name"):
            lines.append(f"Computer name: {facts['computer_name']}.")
        elif name == "ip":
            lines.append(f"Local IP address: {facts['ip']}." if facts.get("ip") else "No local IP address - not connected.")
    return " ".join(lines)


# --- arithmetic, exactly -----------------------------------------------------

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.Mod: operator.mod, ast.Pow: operator.pow,
        ast.USub: operator.neg, ast.UAdd: operator.pos}


def _evaluate(node):
    if isinstance(node, ast.Expression):
        return _evaluate(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        if isinstance(node.op, ast.Pow) and abs(_evaluate(node.right)) > 100:
            raise ValueError("power too large")
        return _OPS[type(node.op)](_evaluate(node.left), _evaluate(node.right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](_evaluate(node.operand))
    raise ValueError("not plain arithmetic")


_SUM = re.compile(r"(-?\d[\d,]*(?:\.\d+)?(?:\s*(?:[-+*/x×÷^%]|times|plus|minus|divided by|into)\s*-?\d[\d,]*(?:\.\d+)?)+)", re.I)


def arithmetic(goal: str) -> Optional[Dict[str, Any]]:
    """The sum in a goal like "work out 1234 x 56", worked out exactly."""
    if not re.search(r"\b(calculat|calculator|work out|compute|what is|how much is|solve|kitna)", goal or "", re.I):
        return None
    match = _SUM.search(goal or "")
    if not match:
        return None
    text = match.group(1)
    expr = text.replace(",", "")
    for word, sym in (("divided by", "/"), ("times", "*"), ("plus", "+"), ("minus", "-"), ("into", "*")):
        expr = re.sub(word, sym, expr, flags=re.I)
    expr = expr.replace("x", "*").replace("X", "*").replace("×", "*").replace("÷", "/").replace("^", "**")
    try:
        value = _evaluate(ast.parse(expr, mode="eval"))
    except (ValueError, SyntaxError, ZeroDivisionError, OverflowError):
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, float):
        value = round(value, 10)
    return {"text": text.strip(), "expression": expr, "value": value}


_CALC_READ_PS = r"""
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Calculator')
$win = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if (-not $win) { exit 0 }
$id = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'CalculatorResults')
$res = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $id)
if ($res) { $res.Current.Name }
"""


def calculator_display() -> Optional[str]:
    """What Calculator's display says, read through UI Automation."""
    if sys.platform != "win32":
        return None
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _CALC_READ_PS],
                             capture_output=True, text=True, timeout=15,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return out.stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


def _digits(text: str) -> str:
    """'Display is 69,104' -> '69104'; '-3.5' stays '-3.5'."""
    found = re.findall(r"-?[\d,]+(?:\.\d+)?", text or "")
    return found[-1].replace(",", "") if found else ""


def _type_into_calculator(expression: str) -> None:
    """Escape clears, then the sum, then Enter - keys Calculator accepts."""
    _send_text("\x1b" + expression.replace("**", "^") + "\r")


def _send_text(text: str) -> None:
    """Type characters to the window in front with SendInput (Unicode)."""
    import ctypes
    from ctypes import wintypes

    INPUT_KEYBOARD, KEYEVENTF_UNICODE, KEYEVENTF_KEYUP = 1, 0x0004, 0x0002
    VK = {"\x1b": 0x1B, "\r": 0x0D}

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong))]

    class INPUT(ctypes.Structure):
        class _U(ctypes.Union):
            _fields_ = [("ki", KEYBDINPUT), ("pad", ctypes.c_byte * 32)]
        _anonymous_ = ("u",)
        _fields_ = [("type", wintypes.DWORD), ("u", _U)]

    def send(vk=0, scan=0, flags=0):
        event = INPUT(type=INPUT_KEYBOARD)
        event.ki = KEYBDINPUT(vk, scan, flags, 0, None)
        ctypes.windll.user32.SendInput(1, ctypes.byref(event), ctypes.sizeof(INPUT))

    for ch in text:
        if ch in VK:
            send(vk=VK[ch]); send(vk=VK[ch], flags=KEYEVENTF_KEYUP)
        else:
            send(scan=ord(ch), flags=KEYEVENTF_UNICODE)
            send(scan=ord(ch), flags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)
        time.sleep(0.03)


def _paste_text(text: str) -> None:
    """Put the text in with one paste. Typed key by key, Notepad dropped
    letters ("The build passed." arrived as "The build ssed." on the owner's
    PC). Whatever was on the clipboard is put back afterwards."""
    # Through user32/kernel32 directly: win32clipboard is not in the
    # packaged app, and this needs nothing that is not already in Windows.
    import ctypes
    from ctypes import wintypes

    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    CF_UNICODETEXT, GMEM_MOVEABLE = 13, 0x0002
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL

    def opened() -> bool:
        for _ in range(10):
            if user32.OpenClipboard(None):
                return True
            time.sleep(0.05)
        return False

    def read():
        if not opened():
            return None
        try:
            handle = user32.GetClipboardData(CF_UNICODETEXT)
            if not handle:
                return None
            pointer = kernel32.GlobalLock(handle)
            try:
                return ctypes.wstring_at(pointer)
            finally:
                kernel32.GlobalUnlock(handle)
        finally:
            user32.CloseClipboard()

    def write(value):
        if not opened():
            raise OSError("the clipboard is busy")
        try:
            user32.EmptyClipboard()
            if value is None:
                return
            data = ctypes.create_unicode_buffer(value)
            size = ctypes.sizeof(data)
            handle = kernel32.GlobalAlloc(GMEM_MOVEABLE, size)
            pointer = kernel32.GlobalLock(handle)
            ctypes.memmove(pointer, data, size)
            kernel32.GlobalUnlock(handle)
            user32.SetClipboardData(CF_UNICODETEXT, handle)
        finally:
            user32.CloseClipboard()

    previous = read()
    write(text)
    time.sleep(0.1)
    _press_ctrl("v")
    time.sleep(0.4)
    write(previous)


def _press_ctrl(letter: str) -> None:
    """Ctrl + a letter, as one chord, to the window in front."""
    import ctypes
    user32 = ctypes.windll.user32
    VK_CONTROL, KEYUP = 0x11, 0x0002
    vk = ord(letter.upper())
    user32.keybd_event(VK_CONTROL, 0, 0, 0)
    user32.keybd_event(vk, 0, 0, 0)
    user32.keybd_event(vk, 0, KEYUP, 0)
    user32.keybd_event(VK_CONTROL, 0, KEYUP, 0)


_WRITE = re.compile(r"\b(write|type|likho|likh do|note down|jot)\b", re.I)
_SAYING = re.compile(r"\b(?:saying|that says|which says|stating|that|likho ki|ki)\s*[:\-]?\s*[\"']?(.+?)[\"']?\s*$", re.I)


def note_text(goal: str) -> Optional[str]:
    """What to write, taken from the goal ("a short note saying the build
    passed" -> "The build passed."), or written by a model when the goal asks
    for something to be composed. None when neither works."""
    found = (re.search(r"\b(?:write|type|likho)\s*:\s*[\"']?(.+?)[\"']?\s*$", goal or "", re.I)
             or _SAYING.search(goal or ""))
    if found and len(found.group(1).split()) <= 40:
        text = found.group(1).strip().rstrip(".") + "."
        return text[0].upper() + text[1:]
    try:
        import asyncio
        from app.agent.loop import _ask_best_cloud
        messages = [{"role": "system", "content": "Write only the text that should go into the document for "
                                                  "this request - no preamble, no quotes, no explanation."},
                    {"role": "user", "content": goal}]
        reply = asyncio.run(_ask_best_cloud(messages, task="writing"))
        return reply.strip() if reply and reply.strip() else None
    except Exception:  # noqa: BLE001 - no model: the screen loop gets the goal instead
        return None


def write_in_notepad(goal: str, say) -> Optional[str]:
    """Open Notepad, a new empty tab, type the text, read it back. Never
    touches a tab that already has text in it, and never saves."""
    from app.computer_agent import focused_text
    text = note_text(goal)
    if not text:
        return None
    try:
        subprocess.Popen(["notepad.exe"], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        return None
    for _ in range(50):
        time.sleep(0.3)
        if "notepad" in _foreground_title().lower():
            break
    if "notepad" not in _foreground_title().lower():
        say("Opened Notepad", "It did not come to the front, so nothing was typed.", ok=False)
        return "Notepad opened but was not in front, so I typed nothing."
    # A new tab, always: Notepad reopens the owner's own tabs, and one of
    # them may hold their work.
    _press_ctrl("n")
    time.sleep(0.8)
    field = focused_text()
    if field is None or "notepad" not in _foreground_title().lower():
        say("Opened a new tab", "Could not confirm an empty Notepad tab in front, so nothing was typed.", ok=False)
        return "I could not confirm an empty Notepad tab, so I typed nothing."
    if field["text"].strip():
        say("Opened a new tab", "The tab in front is not empty, so nothing was typed into it.", ok=False)
        return "The Notepad tab in front already had text, so I typed nothing."
    say("Opened Notepad, new empty tab", "Checked: the tab is empty.")
    _paste_text(text)
    time.sleep(0.5)
    after = focused_text()
    flat = lambda s: " ".join(str(s or "").split())  # noqa: E731
    if after and flat(text) in flat(after["text"]):
        say(f'Typed "{text[:80]}"', "Read it back from Notepad: it is there. Not saved.")
        return f'Wrote "{text}" in a new Notepad tab and checked it is there. It is not saved.'
    say(f'Typed "{text[:80]}"', "Reading Notepad back did not find the text.", ok=False)
    return "I typed the note, but reading Notepad back did not find it - check the window."


# --- a web search, opened by its own address ---------------------------------

_SITES = {
    "youtube": ("YouTube", "https://www.youtube.com/results?search_query="),
    "google": ("Google", "https://www.google.com/search?q="),
    "amazon": ("Amazon", "https://www.amazon.in/s?k="),
    "flipkart": ("Flipkart", "https://www.flipkart.com/search?q="),
    "wikipedia": ("Wikipedia", "https://en.wikipedia.org/w/index.php?search="),
}
# "search YouTube for lofi music", "search lofi music on YouTube",
# "open YouTube and search for lofi music", "youtube par lofi music search karo"
_SEARCH_PATTERNS = [
    re.compile(r"\bsearch\s+(?P<site>\w+)\s+for\s+(?P<q>.+)$", re.I),
    re.compile(r"\bsearch\s+(?:for\s+)?(?P<q>.+?)\s+(?:on|in)\s+(?P<site>\w+)\b.*$", re.I),
    re.compile(r"\b(?:open\s+)?(?P<site>\w+)(?:\s+in the browser)?\s+and\s+search\s+(?:for\s+)?(?P<q>.+)$", re.I),
    re.compile(r"\b(?P<site>\w+)\s+(?:pe|par|mein|me)\s+(?P<q>.+?)\s+(?:search|dhundo|dhoondo|khojo)(?:\s+karo)?\b", re.I),
]


def web_search(goal: str) -> Optional[Dict[str, str]]:
    """{"site", "query", "url"} for a goal that is only a search on a known
    site - nothing after it ("and play the first one" is not just a search)."""
    from urllib.parse import quote_plus
    text = (goal or "").strip().rstrip(".!?")
    if re.search(r"\b(and|then|phir)\s+(play|open|click|buy|add|watch|download|chalao|bajao)\b", text, re.I):
        return None
    for pattern in _SEARCH_PATTERNS:
        found = pattern.search(text)
        if found and found.group("site").lower() in _SITES:
            query = found.group("q").strip().strip("\"'")
            if not query or len(query) > 200:
                return None
            name, base = _SITES[found.group("site").lower()]
            return {"site": name, "query": query, "url": base + quote_plus(query)}
    return None


# --- what is in a folder, read from the disk ---------------------------------

_FOLDERS = {
    "downloads": "Downloads", "download": "Downloads", "desktop": "Desktop", "documents": "Documents",
    "document": "Documents", "pictures": "Pictures", "photos": "Pictures", "music": "Music",
    "videos": "Videos", "video": "Videos",
}
_LIST_FILES = re.compile(r"\b(files?|what('?s| is) in|whats in|list|contents?|kya hai|kya kya hai|kaun ?si|"
                         r"newest|latest|recent|largest|biggest)\b", re.I)


def known_folder(goal: str) -> Optional[str]:
    """The user folder a goal names (Downloads, Desktop ...), when it asks
    what is in it."""
    if not _LIST_FILES.search(goal or ""):
        return None
    for word, name in _FOLDERS.items():
        if re.search(r"\b" + word + r"\b", goal or "", re.I):
            import os
            path = os.path.join(os.path.expanduser("~"), name)
            return path if os.path.isdir(path) else None
    return None


def folder_contents(path: str, limit: int = 30) -> List[Dict[str, Any]]:
    """Visible files and folders, newest first. desktop.ini, hidden and
    system files and Office's "~$" lock files are left out - Explorer does
    not show them either."""
    import os
    import stat
    items = []
    for entry in os.scandir(path):
        try:
            info = entry.stat()
            attrs = getattr(info, "st_file_attributes", 0)
            if attrs & (stat.FILE_ATTRIBUTE_HIDDEN | stat.FILE_ATTRIBUTE_SYSTEM) or entry.name.startswith("~$") \
                    or entry.name.lower() == "desktop.ini":
                continue
            items.append({"name": entry.name, "folder": entry.is_dir(), "size": 0 if entry.is_dir() else info.st_size,
                          "modified": info.st_mtime})
        except OSError:
            continue
    items.sort(key=lambda item: item["modified"], reverse=True)
    return items[:limit] if limit else items


def _size(n: int) -> str:
    for unit in ("bytes", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "bytes" else f"{n:.1f} {unit}"
        n /= 1024
    return str(n)


def describe_folder(path: str, items: List[Dict[str, Any]], total: int) -> str:
    import os
    name = os.path.basename(path)
    if not items:
        return f"{name} is empty."
    shown = ", ".join(f"{i['name']}" + ("" if i["folder"] else f" ({_size(i['size'])})") for i in items)
    more = f" - the {len(items)} newest of {total}" if total > len(items) else ""
    return f"{name} has {total} item{'s' if total != 1 else ''}{more}, newest first: {shown}."


def _foreground_title() -> str:
    from app.computer_agent import foreground_title
    return foreground_title() or ""


# --- the entry point ---------------------------------------------------------

def handle(goal: str, emit: Emit) -> Optional[str]:
    """Do the goal directly when it is one of the kinds above, passing `emit`
    the same step events the screen loop sends. Returns the summary, or None
    to hand the goal to the screen loop. Runs in a worker thread: `emit` only
    collects, and the caller sends the events on."""
    if sys.platform != "win32":
        return None
    step = 0

    def say(label: str, result: str, ok: bool = True) -> None:
        nonlocal step
        step += 1
        emit({"type": "step", "n": step, "action": "direct", "label": label, "ok": ok,
              "result": result, "thought": "", "model": "done directly", "where": "no screenshot"})

    wanted = asked_facts(goal)
    page = settings_page(goal) if (_OPEN_SETTINGS.search(goal or "") or wanted) else None
    if wanted:
        facts = system_facts()
        answer = describe_facts(facts, wanted)
        if not answer:
            return None
        say("Read from Windows", answer)
        if page and open_uri(page[0]):
            say(f"Opened Settings > {page[1]}", "It shows the same details.")
        return answer

    # Only a goal that is just "open this page". "Go to Personalization and
    # then open Colors" was opened at Personalization and called done - half
    # of it; a goal with more steps goes to the loop, which does all of them.
    if page and _OPEN_SETTINGS.search(goal or "") and not _MORE_STEPS.search(goal or ""):
        if not open_uri(page[0]):
            return None
        say(f"Opened Settings > {page[1]}", f"Opened directly at {page[0]}.")
        return f"Opened Settings at {page[1]}."

    search = web_search(goal)
    if search:
        if not open_uri(search["url"]):
            return None
        say(f'Searched {search["site"]} for "{search["query"]}"',
            "Opened the results page in your browser by its address.")
        return f'Opened {search["site"]} results for "{search["query"]}".'

    folder = known_folder(goal) if not _MORE_STEPS.search(goal or "") else None
    if folder:
        everything = folder_contents(folder, limit=0)
        answer = describe_folder(folder, everything[:30], len(everything))
        say("Read the folder from the disk", answer)
        if open_uri(folder):
            say("Opened it in File Explorer", "Explorer shows the same files.")
        return answer

    if re.search(r"\bnotepad\b", goal or "", re.I) and _WRITE.search(goal or ""):
        done = write_in_notepad(goal, say)
        if done:
            return done

    sum_ = arithmetic(goal)
    if sum_:
        exact = sum_["value"]
        say("Worked it out", f"{sum_['text']} = {exact}")
        if re.search(r"\bcalculator\b|\bcalc\b", goal or "", re.I):
            if not open_uri("calculator:"):
                return f"{sum_['text']} = {exact}. (Calculator could not be opened.)"
            for _ in range(50):          # up to 15 s: Calculator starts slowly the first time
                time.sleep(0.3)
                if "calculator" in _foreground_title().lower():
                    break
            if "calculator" not in _foreground_title().lower():
                say("Opened Calculator", "It did not come to the front, so nothing was typed into it.", ok=False)
                return f"{sum_['text']} = {exact}. Calculator opened but was not in front, so I did not type into it."
            time.sleep(0.4)
            _type_into_calculator(sum_["expression"])
            time.sleep(0.6)
            shown = calculator_display() or ""
            if _digits(shown) and float(_digits(shown)) == float(exact):
                say("Typed it into Calculator", f"Calculator shows {_digits(shown)} - the same.")
                return f"{sum_['text']} = {exact}. Calculator shows the same."
            say("Typed it into Calculator",
                f"Calculator's display read \"{shown or 'nothing'}\" - not the expected {exact}.", ok=False)
            return f"{sum_['text']} = {exact} (worked out exactly). Calculator did not show the same - check it."
        return f"{sum_['text']} = {exact}."
    return None
