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

#: Every address here was opened on Windows 11 (2026-10-10) and the name is
#: the breadcrumb Settings showed for it, so a page can be checked by name
#: after opening. More specific pages come first: "night light" before
#: "display", "colour filters" before "colours", "startup apps" before "apps".
SETTINGS_PAGES = [
    (r"\bnight ?light\b", "ms-settings:nightlight", "System > Display > Night light"),
    (r"\b(graphics|gpu preference)\b", "ms-settings:display-advancedgraphics", "System > Display > Graphics"),
    (r"\b(text size|font size|bigger text|larger text)\b", "ms-settings:easeofaccess-display", "Accessibility > Text size"),
    (r"\bnarrator\b", "ms-settings:easeofaccess-narrator", "Accessibility > Narrator"),
    (r"\b(colou?r filters?|colou?r ?blind\w*)\b", "ms-settings:easeofaccess-colorfilter", "Accessibility > Color filters"),
    (r"\b(contrast themes?|high contrast)\b", "ms-settings:easeofaccess-highcontrast", "Accessibility > Contrast themes"),
    (r"\b(on-?screen keyboard|sticky keys|filter keys)\b", "ms-settings:easeofaccess-keyboard", "Accessibility > Keyboard"),
    (r"\b(accessibility|ease of access)\b", "ms-settings:easeofaccess", "Accessibility"),
    (r"\b(colou?rs?|accent colou?r|dark mode|light mode|dark theme|light theme)\b", "ms-settings:colors", "Personalization > Colors"),
    (r"\block ?screen\b", "ms-settings:lockscreen", "Personalization > Lock screen"),
    (r"\bthemes?\b", "ms-settings:themes", "Personalization > Themes"),
    (r"\btaskbar\b", "ms-settings:taskbar", "Personalization > Taskbar"),
    (r"\bstart menu\b", "ms-settings:personalization-start", "Personalization > Start"),
    (r"\b(startup apps|startup programs|startup)\b", "ms-settings:startupapps", "Apps > Startup"),
    (r"\bclipboard\b", "ms-settings:clipboard", "System > Clipboard"),
    (r"\b(multitasking|snap windows?|snap layouts?)\b", "ms-settings:multitasking", "System > Multitasking"),
    (r"\bvpn\b", "ms-settings:network-vpn", "Network & internet > VPN"),
    (r"\b(airplane mode|aeroplane mode|flight mode)\b", "ms-settings:network-airplanemode", "Network & internet > Airplane mode"),
    (r"\b(mobile hotspot|hotspot)\b", "ms-settings:network-mobilehotspot", "Network & internet > Mobile hotspot"),
    (r"\b(sign-?in options|windows hello|fingerprint|facial recognition|face recognition)\b",
     "ms-settings:signinoptions", "Accounts > Sign-in options"),
    (r"\b(your info|account picture|profile picture)\b", "ms-settings:yourinfo", "Accounts > Your info"),
    (r"\b(windows backup|backup)\b", "ms-settings:backup", "Accounts > Windows backup"),
    (r"\b(windows security|defender|antivirus)\b", "ms-settings:windowsdefender", "Privacy & security > Windows Security"),
    (r"\b(device encryption|bitlocker)\b", "ms-settings:deviceencryption", "Privacy & security > Device encryption"),
    (r"\b(camera|webcam) (access|permissions?|privacy)\b|\bwebcam\b", "ms-settings:privacy-webcam", "Privacy & security > Camera"),
    (r"\b(microphone|mic) (access|permissions?|privacy)\b", "ms-settings:privacy-microphone", "Privacy & security > Microphone"),
    (r"\blocation\b", "ms-settings:privacy-location", "Privacy & security > Location"),
    (r"\b(recovery|reset this pc)\b", "ms-settings:recovery", "System > Recovery"),
    (r"\btroubleshoot\w*\b", "ms-settings:troubleshoot", "System > Troubleshoot"),
    (r"\b(activation|product key)\b", "ms-settings:activation", "System > Activation"),
    (r"\boptional features\b", "ms-settings:optionalfeatures", "System > Optional features"),
    (r"\bgame ?mode\b", "ms-settings:gaming-gamemode", "Gaming > Game Mode"),
    (r"\b(typing|autocorrect|spell ?check\w*)\b", "ms-settings:typing", "Time & language > Typing"),
    (r"\bspeech\b", "ms-settings:speech", "Time & language > Speech"),
    (r"\b(sound devices|audio devices)\b", "ms-settings:sound-devices", "System > Sound > All sound devices"),
    (r"\busb\b", "ms-settings:usb", "Bluetooth & devices > USB"),
    (r"\b(about|windows version|version of windows|which windows|os version|build number|system info|specifications?|specs)\b",
     "ms-settings:about", "System > About"),
    (r"\b(windows update|updates?)\b", "ms-settings:windowsupdate", "Windows Update"),
    (r"\b(wi-?fi|wifi|wireless)\b", "ms-settings:network-wifi", "Network & internet > Wi-Fi"),
    (r"\b(network|internet|ethernet)\b", "ms-settings:network", "Network & internet"),
    (r"\bbluetooth\b", "ms-settings:bluetooth", "Bluetooth & devices > Devices"),
    (r"\b(display|screen resolution|brightness|resolution)\b", "ms-settings:display", "System > Display"),
    (r"\b(sound|volume|audio|speaker|microphone)\b", "ms-settings:sound", "System > Sound"),
    (r"\b(battery|power|sleep|screen timeout)\b", "ms-settings:batterysaver", "System > Power & battery"),
    (r"\b(storage|disk space|free space)\b", "ms-settings:storagesense", "System > Storage"),
    (r"\b(default apps)\b", "ms-settings:defaultapps", "Apps > Default apps"),
    (r"\b(apps|installed apps|programs)\b", "ms-settings:appsfeatures", "Apps > Installed apps"),
    (r"\b(wallpaper|background|personali[sz]ation)\b", "ms-settings:personalization", "Personalization"),
    (r"\b(date|time|time ?zone|clock)\b", "ms-settings:dateandtime", "Time & language > Date & time"),
    (r"\b(language|region|keyboard layout)\b", "ms-settings:regionlanguage", "Time & language > Language & region"),
    (r"\b(privacy|permissions?)\b", "ms-settings:privacy", "Privacy & security"),
    (r"\b(notifications?)\b", "ms-settings:notifications", "System > Notifications"),
    (r"\b(mouse)\b", "ms-settings:mousetouchpad", "Bluetooth & devices > Mouse"),
    (r"\b(printers?|scanners?)\b", "ms-settings:printers", "Bluetooth & devices > Printers & scanners"),
    (r"\b(accounts?)\b", "ms-settings:accounts", "Accounts"),
]

#: A goal with a further step after opening a page: not a direct one.
_MORE_STEPS = re.compile(
    r"\b(then|after that|afterwards|phir|uske baad|fir|"
    r"(and|aur|&) (then )?(open|go|click|select|turn|switch|change|set|choose|enable|disable|delete|remove|"
    r"move|copy|send|share|play|close|install|uninstall|download|upload|save|rename|print|"
    r"on|off|band|chalu|kholo|khol|hatao|bhejo|chalao|karo|kar do))\b", re.I)

#: Doing something to files, not asking what is there. "Move my latest
#: download to Desktop" was answered with a list of Downloads and called done.
_FILE_ACTION = re.compile(
    r"\b(delete|remove|move|copy|rename|clean|clear|empty|zip|unzip|compress|extract|upload|send|share|attach|"
    r"print|play|run|install|edit|sort|organi[sz]e|open the|open my|hatao|hata do|mitao|mita do|bhejo|chalao|"
    r"delete karo|copy karo|move karo)\b", re.I)

_OPEN_SETTINGS = re.compile(r"\b(open|show|go to|launch|kholo|khol)\b.*\bsettings?\b|\bsettings?\b.*\b(open|kholo|khol)\b", re.I)


def settings_page(goal: str):
    """(address, name) of the Settings page a goal is about, or None."""
    for pattern, uri, name in SETTINGS_PAGES:
        if re.search(pattern, goal or "", re.I):
            return uri, name
    return None


# "Open display settings and then open Night light" took the screen loop 50
# seconds and twelve steps (it searched the web for night light on the way)
# on the owner's PC. Every page in it has its own address: going through
# Display to reach Night light ends on the same page as opening Night light.
_STEP_SPLIT = re.compile(r"\s*(?:,|&|\b(?:and then|then|after that|afterwards|aur phir|uske baad|phir|fir|and|aur)\b)\s*",
                         re.I)
_SETTINGS_ACTION = re.compile(
    r"\b(turn|switch|toggle|enable|disable|change|set|increase|decrease|raise|lower|reduce|click|press|select|"
    r"choose|pick|on|off|band|chalu|badha\w*|ghata\w*|kam|zyada|remove|delete|add|connect|disconnect|pair|"
    r"forget|install|uninstall|update|check|scan|apply|reset|type|write|search|tell|read|copy|close|karo|kar do)\b",
    re.I)


def settings_route(goal: str):
    """For a goal that is only about Settings pages: ([pages opened in turn],
    whether something is left to do on the last one). "Go to Personalization
    and then open Colors" -> ([Personalization, Colors], False); "open
    Bluetooth settings and turn it on" -> ([Bluetooth], True). None when the
    goal does not start with a Settings page."""
    if not re.search(r"\bsett?ings?\b", goal or "", re.I):
        return None                       # "open camera" is the Camera app, not its privacy page
    pages = []
    for part in [p for p in _STEP_SPLIT.split(goal or "") if p and p.strip()]:
        page = settings_page(part)
        acts = {a.lower() for a in _SETTINGS_ACTION.findall(part)}
        if page and acts and acts <= {"click", "press", "select", "choose", "pick"}:
            pages.append(page)            # "click Colors" is going to the Colors page
            continue
        if acts:
            # "turn on night light in settings": open Night light, the loop
            # presses the switch.
            pages += [page] if page else []
            return (pages, True) if pages else None
        if page:
            pages.append(page)
        elif not re.search(r"\bsett?ings?\b", part, re.I):
            return (pages, True) if pages else None   # a step that is not a page: the loop does it
    return (pages, False) if pages else None


_SETTINGS_CRUMBS_PS = r"""
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$want = $env:UIA_EXPECT
for ($i = 0; $i -lt 16; $i++) {
  $win = $A::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children,
    (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Settings')))
  if ($win) {
    $texts = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants,
      (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)))
    $crumbs = @($texts | Where-Object { -not $_.Current.AutomationId } | Select-Object -First 4 | ForEach-Object { $_.Current.Name })
    if ($crumbs -contains $want) { 'yes'; exit 0 }
  }
  Start-Sleep -Milliseconds 250
}
'no'
"""


def settings_shows(name: str) -> Optional[bool]:
    """Whether the Settings window's breadcrumb ends in this page's name
    ("System > Display > Night light" -> "Night light"), read through UI
    Automation for up to 4 seconds. None when it could not be read."""
    if sys.platform != "win32":
        return None
    import os
    leaf = name.split(" > ")[-1]
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _SETTINGS_CRUMBS_PS],
                             capture_output=True, text=True, timeout=20, env={**os.environ, "UIA_EXPECT": leaf},
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        return None
    said = out.stdout.strip()
    return True if said == "yes" else False if said == "no" else None


def open_uri(uri: str) -> bool:
    if sys.platform != "win32":
        return False
    if uri.lower().startswith(("http://", "https://")):
        # Web pages open in the browser chosen in Settings > Cowork, like every
        # other link SMARAN opens (this used to always use the system default).
        from app.desktop_agent import _browser_open
        try:
            return bool(_browser_open(uri))
        except Exception:  # noqa: BLE001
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
    # From the clock and Windows' own network report - "aaj ki date aur time
    # batao" took 14 s through Settings, "Wi-Fi kis network se connected hai"
    # 20 s (owner's PC, 2026-10-11). Both have an exact answer here.
    ("datetime", r"\b(date|time|tarikh|taarikh|tareekh|samay|kitne baje|kya din|which day|what day|day is it|day today)\b"),
    ("wifi", r"\b(wi-?fi|wifi|wireless|ssid)\b|\b(network|internet)\b.*\b(connected|kis|which|konsa|kaun ?sa|name)\b"),
]

#: Facts that need no PowerShell, and whose Settings page adds nothing.
_QUICK_FACTS = {"datetime", "wifi"}


def wifi_status() -> Dict[str, Any]:
    """The connected Wi-Fi network, as Windows reports it (netsh)."""
    if sys.platform != "win32":
        return {}
    try:
        out = subprocess.run(["netsh", "wlan", "show", "interfaces"], capture_output=True, text=True, timeout=10,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    info: Dict[str, Any] = {}
    for line in out.splitlines():
        key, sep, value = line.partition(" : ")
        key = key.strip().lower()
        if sep and key in ("state", "ssid", "signal", "radio type", "band"):
            info[key] = value.strip()
    return info

_ASKING = re.compile(r"\b(tell|what|which|how much|how many|show|check|batao|bata|kitna|kitni|kitne|kya|kaun|"
                     r"kaunsa|konsa|kis)\b|\?", re.I)
#: "How much time will this take" asks for a duration, not the clock.
_DURATION = re.compile(r"\b(how (much|long)|kitna time|kitni der|lagega|lagegi|take|takes|took|taking|remaining|"
                       r"left|baaki)\b", re.I)


def asked_facts(goal: str) -> List[str]:
    if not _ASKING.search(goal or ""):
        return []
    found = [name for name, pattern in FACT_QUESTIONS if re.search(pattern, goal or "", re.I)]
    if "datetime" in found and _DURATION.search(goal or ""):
        found.remove("datetime")
    return found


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
        elif name == "datetime":
            now = time.localtime()
            lines.append("Today is %s, and the time is %s." % (time.strftime("%A, %d %B %Y", now),
                                                               time.strftime("%I:%M %p", now).lstrip("0")))
        elif name == "wifi":
            wifi = facts.get("wifi") or {}
            if wifi.get("state", "").lower() == "connected" and wifi.get("ssid"):
                extra = ", ".join(x for x in (("signal " + wifi["signal"]) if wifi.get("signal") else "",
                                              wifi.get("band", "")) if x)
                lines.append("Wi-Fi is connected to %s%s." % (wifi["ssid"], (" (%s)" % extra) if extra else ""))
            elif wifi:
                lines.append("Wi-Fi is not connected to any network (state: %s)." % (wifi.get("state") or "unknown"))
            else:
                lines.append("This computer has no Wi-Fi adapter that Windows reports.")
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
    # Dictated after "likho:" / "write:" - written exactly as given; the owner's
    # "likho: ...poora hua" came out as "...poora hua." with a full stop added.
    exact = re.search(r"\b(?:write|type|likho)\s*:\s*[\"']?(.+?)[\"']?\s*$", goal or "", re.I)
    if exact and len(exact.group(1).split()) <= 40:
        return exact.group(1).strip()
    found = _SAYING.search(goal or "")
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
    if not _LIST_FILES.search(goal or "") or _FILE_ACTION.search(goal or ""):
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


# --- a site in a named browser -------------------------------------------------
#
# "Chrome kholo aur Gmail open karo" took the screen loop 104 s and six
# steps, said Chrome was not installed (it was), and opened Gmail in Brave,
# the default browser - not what was asked (owner's PC, 2026-10-11). The
# browser is started with the address, and the window title says whether
# the page is there.

_BROWSER_NAMES = [("google chrome", "chrome"), ("chrome", "chrome"), ("microsoft edge", "edge"),
                  ("edge", "edge"), ("brave", "brave"), ("firefox", "firefox")]
_BROWSER_LABEL = {"chrome": "Chrome", "edge": "Edge", "brave": "Brave", "firefox": "Firefox"}
_BROWSER_EXE = {"chrome": "chrome.exe", "edge": "msedge.exe", "brave": "brave.exe", "firefox": "firefox.exe"}
#: name -> (address, a word its window title carries). Longer names first.
SITES = [
    ("google drive", "https://drive.google.com/", "Drive"), ("google calendar", "https://calendar.google.com/", "Calendar"),
    ("google maps", "https://www.google.com/maps", "Maps"), ("google docs", "https://docs.google.com/document/", "Docs"),
    ("google sheets", "https://docs.google.com/spreadsheets/", "Sheets"), ("gmail", "https://mail.google.com/", "Gmail"),
    ("youtube", "https://www.youtube.com/", "YouTube"), ("whatsapp", "https://web.whatsapp.com/", "WhatsApp"),
    ("linkedin", "https://www.linkedin.com/", "LinkedIn"), ("github", "https://github.com/", "GitHub"),
    ("chatgpt", "https://chatgpt.com/", "ChatGPT"), ("instagram", "https://www.instagram.com/", "Instagram"),
    ("facebook", "https://www.facebook.com/", "Facebook"), ("outlook", "https://outlook.live.com/mail/", "Outlook"),
    ("netflix", "https://www.netflix.com/", "Netflix"), ("amazon", "https://www.amazon.in/", "Amazon"),
    ("flipkart", "https://www.flipkart.com/", "Flipkart"), ("notion", "https://www.notion.so/", "Notion"),
    ("drive", "https://drive.google.com/", "Drive"), ("calendar", "https://calendar.google.com/", "Calendar"),
    ("google", "https://www.google.com/", "Google"),
]
_OPEN_WORDS = re.compile(r"\b(open|kholo|khol|khol do|start|launch|chalu|chalao|go to|jao|le chalo|par jao|pe jao)\b", re.I)
#: Anything more than opening goes to the screen loop, which can do it.
_MORE_THAN_OPENING = re.compile(
    r"\b(search|dhundo|dhoondo|khojo|type|write|likho|send|bhejo|compose|reply|play|bajao|delete|hatao|post|"
    r"login|log in|sign in|sign-in|download|upload|click|scroll|read|padho|message|mail karo|subscribe|buy|"
    r"order|pay|new tab|incognito|private)\b", re.I)


def browser_site(goal: str):
    """(browser or None, (name, address, title word) or None) for a goal that
    only opens a browser and/or a known site; None for anything else."""
    text = (goal or "").lower()
    if not _OPEN_WORDS.search(text) or _MORE_THAN_OPENING.search(text):
        return None
    browser = next((b for word, b in _BROWSER_NAMES if re.search(r"\b%s\b" % re.escape(word), text)), None)
    site = next(((n, url, title) for n, url, title in SITES if re.search(r"\b%s\b" % re.escape(n), text)), None)
    if site and site[0] == "google" and browser == "chrome" and "google chrome" in text and \
            not re.search(r"\bgoogle\b(?!\s+chrome)", text):
        site = None                                # "Google Chrome kholo" is the browser, not google.com
    if not browser and not site:
        return None
    # Words left over that are neither the browser, the site nor glue: a
    # different request (e.g. "open my gmail draft about x") - not this.
    rest = text
    for word in [w for w, _ in _BROWSER_NAMES] + [n for n, _, _ in SITES]:
        rest = re.sub(r"\b%s\b" % re.escape(word), " ", rest)
    rest = _OPEN_WORDS.sub(" ", rest)
    rest = re.sub(r"\b(and|aur|then|phir|fir|in|me|mein|par|pe|on|the|my|mera|meri|please|plz|karo|kar do|"
                  r"do|app|browser|website|site|tab|account|ko|ka|ki|se|now|abhi|jaldi|use|using|with)\b", " ", rest)
    if re.sub(r"[^a-z0-9]+", "", rest):
        return None
    return browser, site


#: Window titles of a site's page for people who are not signed in.
_SIGNED_OUT = re.compile(r"sign in|sign-in|log in|login|create (an )?account|secure, ai-powered email|"
                         r"choose an account|welcome to", re.I)


def _windows_of(exe: str) -> List[str]:
    """Titles of the visible top-level windows of a program."""
    if sys.platform != "win32":
        return []
    import ctypes
    from ctypes import wintypes
    import psutil
    user32 = ctypes.windll.user32
    titles: List[str] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            try:
                if psutil.Process(pid.value).name().lower() == exe:
                    buf = ctypes.create_unicode_buffer(512)
                    user32.GetWindowTextW(hwnd, buf, 512)
                    if buf.value:
                        titles.append(buf.value)
            except (psutil.Error, OSError):
                pass
        return True
    user32.EnumWindows(each, 0)
    return titles


# --- opening a folder or a common app, checked by its window --------------------
#
# "Downloads folder kholo" took the screen loop 29 s and six steps, "Task
# Manager kholo" 11 s (owner's PC, 2026-10-11). Both are one call to Windows.

#: name said -> (name for open_application, a word its window title carries)
APPS = [("task manager", "task manager", "Task Manager"), ("calculator", "calculator", "Calculator"),
        ("calc", "calculator", "Calculator"), ("notepad", "notepad", "Notepad"), ("paint", "paint", "Paint"),
        ("vs code", "vs code", "Visual Studio Code"), ("vscode", "vs code", "Visual Studio Code"),
        ("visual studio code", "vs code", "Visual Studio Code"), ("spotify", "spotify", "Spotify"),
        ("command prompt", "cmd", "Command Prompt"), ("cmd", "cmd", "Command Prompt"),
        ("powershell", "powershell", "PowerShell")]
_GLUE = re.compile(r"\b(and|aur|then|phir|fir|the|my|mera|meri|please|plz|karo|kar do|do|app|application|folder|"
                   r"window|ko|ka|ki|now|abhi|jaldi)\b", re.I)


def open_target(goal: str):
    """("folder", path, name) or ("app", app name, title word) for a goal that
    only opens one of them; None for anything else."""
    text = (goal or "").lower()
    if not _OPEN_WORDS.search(text) or _MORE_THAN_OPENING.search(text) or _LIST_FILES.search(text) \
            or _WRITE.search(text):
        return None
    found = None
    for word, name in _FOLDERS.items():
        if re.search(r"\b%s\b" % re.escape(word), text):
            import os
            path = os.path.join(os.path.expanduser("~"), name)
            found, used = ("folder", path, name), word
            break
    if not found:
        for word, app, title in APPS:
            if re.search(r"\b%s\b" % re.escape(word), text):
                found, used = ("app", app, title), word
                break
    if not found:
        return None
    rest = _GLUE.sub(" ", _OPEN_WORDS.sub(" ", re.sub(r"\b%s\b" % re.escape(used), " ", text)))
    return found if not re.sub(r"[^a-z0-9]+", "", rest) else None


def _all_window_titles() -> List[str]:
    if sys.platform != "win32":
        return []
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    titles: List[str] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            buf = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, buf, 512)
            if buf.value:
                titles.append(buf.value)
        return True
    user32.EnumWindows(each, 0)
    return titles


def open_and_check(target, say) -> Optional[str]:
    kind, what, word = target
    if kind == "folder":
        import os
        if not os.path.isdir(what):
            say("Opened %s" % word, "There is no %s folder at %s." % (word, what), ok=False)
            return "There is no %s folder on this computer." % word
        if not open_uri(what):
            return None
    else:
        from app.desktop_agent import DesktopAgent
        result = DesktopAgent._action_open_application({"name": what})
        if not result.get("success"):
            # Task Manager, already open, hands over to its own window and the
            # new one exits with an error code - that is "open", not "failed"
            # (seen on the owner's PC).
            if any(word.lower() in t.lower() for t in _all_window_titles()):
                say("Opened %s" % word, "%s was already open." % word)
                return "%s is open (it was already running)." % word
            say("Opened %s" % word, result.get("error", "It did not start."), ok=False)
            return "%s did not open: %s" % (word, result.get("error", "it did not start"))
    for _ in range(30):                          # up to 15 s
        time.sleep(0.5)
        if any(word.lower() in t.lower() for t in _all_window_titles()):
            say("Opened %s" % word, "A %s window is open." % word)
            return "Opened %s." % word
    say("Opened %s" % word, "Started, but no window titled %s appeared." % word, ok=False)
    return "%s was started, but no %s window appeared - check it." % (word, word)


# --- any installed app, by the name in the Start menu --------------------------
#
# "WhatsApp kholo" went to the screen loop: APPS above knows eight programs.
# Windows lists every installed app - Store apps like WhatsApp too - with an
# id that opens it (Get-StartApps; shell:AppsFolder\<id>). (2026-10-11)

_APPS_CACHE: Dict[str, Any] = {"at": 0.0, "apps": []}


def _start_apps() -> List[Dict[str, str]]:
    """The Start menu's apps, read at most every five minutes (about 1 s each)."""
    if _APPS_CACHE["apps"] and time.time() - _APPS_CACHE["at"] < 300:
        return _APPS_CACHE["apps"]
    apps = _read_start_apps()
    if apps:
        _APPS_CACHE.update(at=time.time(), apps=apps)
    return apps


def _read_start_apps() -> List[Dict[str, str]]:
    import json as _json
    import subprocess
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command",
             "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"],
            capture_output=True, text=True, timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        data = _json.loads(out.stdout or "[]")
    except Exception:  # noqa: BLE001 - no list means no shortcut, not an error
        return []
    if isinstance(data, dict):
        data = [data]
    return [{"name": str(d.get("Name") or ""), "id": str(d.get("AppID") or "")} for d in data if d.get("AppID")]


def installed_app(goal: str):
    """("startapp", app id, display name) when the goal only opens one
    installed app named in it; None otherwise."""
    text = (goal or "").lower()
    if sys.platform != "win32" or not _OPEN_WORDS.search(text) or _MORE_THAN_OPENING.search(text) \
            or _WRITE.search(text):
        return None
    said = re.sub(r"[^a-z0-9+ ]+", " ", _GLUE.sub(" ", _OPEN_WORDS.sub(" ", text))).split()
    if not said or len(said) > 4:
        return None
    wanted = " ".join(said)
    # A word that names a kind of thing, not an app: "go to Apps" (the Settings
    # page) matched a web link called "Tools for Desktop Apps" and opened it.
    if wanted in _GENERIC_NAMES or len(wanted) < 3:
        return None
    # Links and documents in the Start menu are not apps.
    apps = [a for a in _start_apps() if not re.search(r"\.(url|chm|pdf|txt|html?|lnk)$", a["id"], re.I)
            and not re.search(r"\b(uninstall|help|readme|documentation|manual|website|release notes|tools for)\b",
                              a["name"], re.I)]
    for app in apps:
        if app["name"].lower() == wanted:          # "File Explorer" is an app, not a file listing
            return ("startapp", app["id"], app["name"])
    if _LIST_FILES.search(text):
        return None
    # Otherwise the name must start with what was said: "whatsapp" -> "WhatsApp
    # Beta", never a word from the middle of some other name.
    best = None
    for app in apps:
        name = app["name"].lower()
        if name.startswith(wanted + " ") and (best is None or len(name) < len(best["name"])):
            best = app
    return ("startapp", best["id"], best["name"]) if best else None


_GENERIC_NAMES = {"app", "apps", "application", "applications", "program", "programs", "tool", "tools",
                  "window", "windows", "page", "tab", "file", "files", "folder", "folders", "settings",
                  "setting", "game", "games", "music", "video", "videos", "browser", "it", "this", "that",
                  "everything", "all", "something", "new", "home", "start", "menu", "system"}


def open_installed(target, say) -> Optional[str]:
    _, app_id, name = target
    if not open_uri("shell:AppsFolder\\" + app_id):
        return None
    word = name.split(" - ")[0].split("(")[0].strip()
    for _ in range(30):                          # up to 15 s
        time.sleep(0.5)
        if any(word.lower() in t.lower() for t in _all_window_titles()):
            say("Opened %s" % name, "A %s window is open." % word)
            return "Opened %s." % name
    say("Opened %s" % name, "Started, but no window titled %s appeared." % word, ok=False)
    return "%s was started, but no %s window appeared yet - check it." % (name, word)


# --- volume and music: the keyboard's own media keys ----------------------------
#
# "Volume kam karo", "gaana roko", "next song" - one key each, the same keys a
# keyboard has, so they work with Spotify, YouTube in a browser or anything
# else that plays. Each press is 2% of the volume.

_VK = {"up": 0xAF, "down": 0xAE, "mute": 0xAD, "play": 0xB3, "next": 0xB0, "previous": 0xB1}
_MEDIA = [
    ("mute", re.compile(r"\b(un ?mute|mute|awaaz band|aawaz band|sound off|sound band)\b", re.I), 1),
    ("up", re.compile(r"\b(volume|awaaz|aawaz|sound)\b.{0,20}\b(up|increase|raise|louder|badhao|badha do|tez|"
                      r"zyada|jyada|full|max)\b|\b(increase|raise|turn up)\b.{0,10}\b(volume|sound)\b", re.I), 5),
    ("down", re.compile(r"\b(volume|awaaz|aawaz|sound)\b.{0,20}\b(down|decrease|lower|softer|kam|ghatao|"
                        r"dheere|dheemi|halki)\b|\b(decrease|lower|turn down)\b.{0,10}\b(volume|sound)\b", re.I), 5),
    ("next", re.compile(r"\b(next|agla|agle|skip)\b.{0,10}\b(song|track|gaana|gana|video)\b|"
                        r"\b(song|gaana|gana|track)\b.{0,10}\b(next|skip|badlo|change)\b", re.I), 1),
    ("previous", re.compile(r"\b(previous|pichla|pichhla|last|pehle wala)\b.{0,10}\b(song|track|gaana|gana)\b", re.I), 1),
    # A music word is required, or the whole request is just "pause" /
    # "resume karo": "mere resume ki file dhoondo" pressed play/pause.
    ("play", re.compile(r"^\s*(pause|resume|play pause|play/pause)\s*(karo|kar do|it|please|the music)?\s*[.!]?\s*$|"
                        r"\b(pause|resume|rok do|roko|ruko|chalu karo|dobara chalao|play karo)\b.{0,15}"
                        r"\b(music|song|songs|gaana|gana|gaane|video|track|media|playback)\b|"
                        r"\b(music|song|gaana|gana|gaane|video|track)\b.{0,15}\b(pause|resume|rok do|roko|play karo|"
                        r"chalu karo)\b", re.I), 1),
]


def media_key(goal: str):
    """(key, presses, label) for a goal that is only a volume or music key."""
    text = (goal or "").strip()
    # A second task joined on ("...aur Spotify kholo") would be dropped.
    if not text or _MORE_STEPS.search(text) or len(text) > 80 \
            or re.search(r"\b(aur|and|then|phir|fir|uske baad|after that)\b", text, re.I):
        return None
    for key, pattern, presses in _MEDIA:
        if pattern.search(text):
            if key == "play" and not re.search(r"\b(music|song|gaana|gana|video|track|media|playback|pause|resume)\b",
                                               text, re.I):
                return None          # "ruko" alone is "wait", not "pause the music"
            return key, presses
    return None


def press_media(key: str, presses: int, say) -> Optional[str]:
    if sys.platform != "win32":
        return None
    import ctypes
    user32 = ctypes.windll.user32
    for _ in range(presses):
        user32.keybd_event(_VK[key], 0, 0, 0)
        user32.keybd_event(_VK[key], 0, 2, 0)      # KEYEVENTF_KEYUP
        time.sleep(0.03)
    done = {"up": "Turned the volume up (%d steps of 2%%)." % presses,
            "down": "Turned the volume down (%d steps of 2%%)." % presses,
            "mute": "Pressed mute - press it again to unmute.",
            "play": "Pressed play/pause for whatever is playing.",
            "next": "Skipped to the next track.", "previous": "Went back to the previous track."}[key]
    say("Pressed the %s key" % key, done)
    return done


_SCREENSHOT = re.compile(r"\b(screenshot|screen ?shot|screen capture|capture (the )?screen|ss lo|ss le|"
                         r"screen ki (photo|pic|tasveer))\b", re.I)


def wants_screenshot(goal: str) -> bool:
    """'screenshot lo' and nothing more: the screen loop spent 58 s and 12 steps
    on it, trying a key it did not know, and gave up (owner's PC)."""
    text = (goal or "").lower()
    if not _SCREENSHOT.search(text) or _MORE_STEPS.search(text):
        return False
    rest = _SCREENSHOT.sub(" ", text)
    rest = re.sub(r"\b(take|lo|le|lelo|le lo|kar|karo|kar do|do|a|the|my|of|screen|full|please|plz|now|abhi|"
                  r"capture|save|ek|ka|ki|ko)\b", " ", rest)
    return not re.sub(r"[^a-z0-9]+", "", rest)


def take_screenshot(say) -> Optional[str]:
    import base64
    import os
    from app.desktop_agent import DesktopAgent
    shot = DesktopAgent._action_take_screenshot({})
    if not shot.get("success"):
        say("Took a screenshot", shot.get("error", "It failed."), ok=False)
        return None
    folder = os.path.join(os.path.expanduser("~"), "Pictures", "Screenshots")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "SMARAN-%s.png" % time.strftime("%Y%m%d-%H%M%S"))
    with open(path, "wb") as fh:
        fh.write(base64.b64decode(shot["screenshot_base64"]))
    if not os.path.isfile(path) or os.path.getsize(path) < 1000:
        say("Saved the screenshot", "The file was not written.", ok=False)
        return None
    size = "%dx%d" % (shot.get("width", 0), shot.get("height", 0))
    say("Took a screenshot", "Saved %s (%s) - the whole screen as it was, SMARAN included if it was in front."
        % (path, size))
    return "Screenshot saved to %s (%s)." % (path, size)


def open_in_browser(browser: Optional[str], site, say) -> Optional[str]:
    from app import cowork_prefs
    if browser:
        path = cowork_prefs.browser_path(browser)
        label = _BROWSER_LABEL[browser]
        if not path:
            say("Looked for %s" % label, "%s is not installed on this computer." % label, ok=False)
            return "%s is not installed on this computer, so nothing was opened." % label
        exe = _BROWSER_EXE[browser]
        try:
            subprocess.Popen([path] + ([site[1]] if site else []))
        except OSError as exc:
            say("Started %s" % label, "It did not start: %s" % exc, ok=False)
            return None
    else:
        from app.desktop_agent import _browser_open
        if not _browser_open(site[1]):
            return None
        label, exe = "your browser", None
    want = site[2] if site else None
    seen: List[str] = []
    for _ in range(40):                     # up to 20 s for a cold start and the page
        time.sleep(0.5)
        if exe:
            seen = _windows_of(exe)
        else:
            seen = [t for e in _BROWSER_EXE.values() for t in _windows_of(e)]
        if seen and (not want or any(want.lower() in t.lower() for t in seen)):
            break
    if not seen:
        say("Started %s" % label, "No %s window appeared." % label, ok=False)
        return "%s did not show a window, so I cannot confirm it opened." % label.capitalize()
    if want and not any(want.lower() in t.lower() for t in seen):
        say("Opened %s in %s" % (site[0].title(), label),
            "The %s window does not show %s - it may be asking you to sign in." % (label, want), ok=False)
        return ("Opened %s in %s, but its window does not show %s yet - check it (it may need you to sign in)."
                % (site[1], label, want))
    if site:
        title = next((t for t in seen if want.lower() in t.lower()), "")
        # Gmail's own page for people who are not signed in also says "Gmail"
        # (seen on the owner's PC: Chrome was not signed in; Brave was). Say so.
        if _SIGNED_OUT.search(title):
            say("Opened %s in %s" % (want, label),
                "%s shows %s's sign-in page - you are not signed in to %s in %s." % (label.capitalize(), want, want, label))
            return ("Opened %s in %s, but you are not signed in to %s there - %s shows its sign-in page. "
                    "Sign in once in %s and it will stay signed in." % (want, label, want, label, label))
        say("Opened %s in %s" % (want, label), "%s's window shows %s." % (label.capitalize(), want))
        return "Opened %s in %s - its window shows %s." % (want, label, want)
    say("Opened %s" % label, "%s is open." % label)
    return "Opened %s." % label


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
    from app import control_prefs
    if control_prefs.switched_off():
        return None                     # run() reports it; nothing here may act
    step = 0

    def say(label: str, result: str, ok: bool = True) -> None:
        nonlocal step
        step += 1
        emit({"type": "step", "n": step, "action": "direct", "label": label, "ok": ok,
              "result": result, "thought": "", "model": "done directly", "where": "no screenshot"})

    # A goal with a step after this one ("check the battery and turn on
    # battery saver", "work out 5*5 then write it in Notepad") is only half
    # done by any handler here, so all of it goes to the loop.
    more = bool(_MORE_STEPS.search(goal or ""))
    wanted = asked_facts(goal) if not more else []
    quick_only = bool(wanted) and set(wanted) <= _QUICK_FACTS
    page = settings_page(goal) if (_OPEN_SETTINGS.search(goal or "") or (wanted and not quick_only)) else None
    if wanted:
        facts = {} if quick_only else system_facts()
        if "wifi" in wanted:
            facts["wifi"] = wifi_status()
        answer = describe_facts(facts, wanted)
        if not answer:
            return None
        say("Read from Windows", answer)
        if page and open_uri(page[0]):
            say(f"Opened Settings > {page[1]}", "It shows the same details.")
        return answer

    # Settings pages are opened by their own address - the last one named,
    # since going through the ones before it ends on the same page - and
    # checked by the name Settings shows. "Go to Personalization and then
    # open Colors" was once opened at Personalization and called done; now
    # it opens Colors. Anything left to do there ("...and turn it on") goes
    # to the loop, which starts on the right page instead of the Start menu.
    route = settings_route(goal)
    if route:
        pages, rest = route
        uri, name = pages[-1]
        leaf = name.split(" > ")[-1]
        if not open_uri(uri):
            return None
        shown = settings_shows(name)
        if shown is False:
            say(f"Opened Settings > {name}", f"Opened {uri}, but Settings does not show {leaf}.", ok=False)
            return None
        say(f"Opened Settings > {name}",
            f"Settings shows {leaf}." if shown else f"Opened {uri}; the page title could not be read to confirm it.")
        if rest:
            return None
        return f"Opened Settings at {name}." + ("" if shown else " I could not read the page title to confirm it.")

    # Before the "more steps" rule: "Chrome kholo phir Gmail kholo" is still
    # only opening, and browser_site refuses anything more than that.
    target = browser_site(goal)
    if target:
        # No browser named and the app is installed (WhatsApp, Spotify): the
        # app, not its website.
        app = installed_app(goal) if target[0] is None else None
        if app:
            done = open_installed(app, say)
            if done:
                return done
        done = open_in_browser(target[0], target[1], say)
        if done:
            return done
    if wants_screenshot(goal):
        done = take_screenshot(say)
        if done:
            return done
    media = media_key(goal)
    if media:
        done = press_media(media[0], media[1], say)
        if done:
            return done
    opening = open_target(goal)
    if opening:
        done = open_and_check(opening, say)
        if done:
            return done
    elif not browser_site(goal):
        app = installed_app(goal)
        if app:
            done = open_installed(app, say)
            if done:
                return done

    search = web_search(goal) if not more else None
    if search:
        if not open_uri(search["url"]):
            return None
        say(f'Searched {search["site"]} for "{search["query"]}"',
            "Opened the results page in your browser by its address.")
        return f'Opened {search["site"]} results for "{search["query"]}".'

    folder = known_folder(goal) if not more else None
    if folder:
        everything = folder_contents(folder, limit=0)
        answer = describe_folder(folder, everything[:30], len(everything))
        say("Read the folder from the disk", answer)
        if open_uri(folder):
            say("Opened it in File Explorer", "Explorer shows the same files.")
        return answer

    if not more and re.search(r"\bnotepad\b", goal or "", re.I) and _WRITE.search(goal or ""):
        done = write_in_notepad(goal, say)
        if done:
            return done

    sum_ = arithmetic(goal) if not more else None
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
