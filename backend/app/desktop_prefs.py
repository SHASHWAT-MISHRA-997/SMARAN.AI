"""Settings -> General (Desktop): each switch does what it says.

The tab used to save a JSON file that nothing read: SMARAN did not start
with Windows, the Quick Entry shortcut did nothing, the computer went to
sleep (and scheduled jobs with it), and the stored "version" went stale
after the first update. Now:

  run_on_startup   a Run entry for this user (Windows) or an autostart file
                   (Linux) pointing at the installed app. Installed app only.
  quick_entry      a system-wide hotkey that brings SMARAN to the front.
                   Windows, installed app.
  keep_awake       asks Windows not to idle-sleep while SMARAN runs. The
                   screen may still turn off; closing a laptop lid still
                   sleeps.

Applied on save and again at start, from the same file.
"""
from __future__ import annotations

import json
import logging
import os
import re
import sys
import threading
from typing import Dict, Optional

from app.config import settings

logger = logging.getLogger(__name__)

DEFAULTS = {"run_on_startup": False, "quick_entry_shortcut": "Ctrl+Alt+J", "keep_awake": False,
            # Closing the window hides it to the tray instead of quitting, so
            # Dots, Telegram and scheduled jobs keep going (app/tray_icon.py).
            # On by default (2026-11-21), as ChatGPT and Claude do: closing
            # leaves SMARAN in the tray. Settings -> General turns it off.
            "keep_running": True,
            # With keep_running: open as a tray icon, no window (desktop_app).
            "start_in_tray": False,
            # Dictate into any app (app/dictation.py). Off until chosen: it
            # opens the microphone, and that is the owner's decision.
            # Ctrl+Alt+D by default (2026-11-21, the owner's request): the
            # microphone opens only when it is pressed to start, and closes
            # when pressed again. Not Ctrl+Alt+Space, which the Claude app
            # takes (see _RETIRED_SHORTCUTS). Settings -> General clears it.
            "dictate_shortcut": "Ctrl+Alt+D",
            # Dictation's shaping (dictation.shape): tidy on this computer by
            # default; the AI styles send the words to the cloud model.
            "dictation_style": "tidy",
            # Names and terms ("SMARAN", "Shashwat"), or "heard => written".
            "dictation_words": [],
            # [{"say": "my address", "text": "..."}]: say the trigger, get the text.
            "dictation_snippets": [],
            # {"outlook.exe": "email"}: a style for one app (dictation.style_for).
            "dictation_app_styles": {},
            # Command mode: select text, press, say what to do with it.
            "command_shortcut": "",
            # Ask about the screen (app/screen_buddy.py): off until chosen, for
            # the same reason - it opens the microphone and reads the screen.
            "buddy_shortcut": "",
            # Screen buddy: also move the mouse pointer to what the answer is
            # about. Off: moving someone's pointer unasked is a surprise.
            "buddy_moves_cursor": False,
            # Clipboard history (everyday.clipboard_history): on, as it always
            # was - memory only, secrets skipped. The switch turns it off.
            "clipboard_history": True,
            # Where downloaded models are kept (Hugging Face cache). "" = inside
            # the data folder. Read by desktop_app at start, so a change takes
            # effect after a restart. Models are many GB: local video alone
            # downloads about 19 GB, and the owner wants that off C:.
            "models_dir": ""}
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "SMARAN.AI"
_lock = threading.Lock()


def installed() -> bool:
    return bool(getattr(sys, "frozen", False))


def _path() -> str:
    return os.path.join(settings.DATA_DIR, "desktop_prefs.json")


def load() -> Dict:
    try:
        with open(_path(), encoding="utf-8") as fh:
            saved = json.load(fh)
    except (OSError, ValueError):
        saved = {}
    prefs = dict(DEFAULTS)
    prefs.update({k: v for k, v in saved.items() if k in DEFAULTS})
    if str(prefs.get("quick_entry_shortcut", "")).lower() in _RETIRED_SHORTCUTS:
        prefs["quick_entry_shortcut"] = DEFAULTS["quick_entry_shortcut"]
    return prefs


def _executable() -> str:
    return os.environ.get("APPIMAGE") or sys.executable


# --- run on startup -----------------------------------------------------------

STARTUP_TASK_ID = "SmaranStartup"
_STORE_DEFAULT_PFN = "SMARAN.AI.SMARAN.AI_3j1k1tjtcvrt6"


def _store_pfn() -> str:
    """Return the active MSIX PackageFamilyName when packaged, or the Store default."""
    if sys.platform != "win32":
        return ""
    try:
        import ctypes
        length = ctypes.c_uint32(0)
        rc = ctypes.windll.kernel32.GetCurrentPackageFamilyName(ctypes.byref(length), None)
        # ERROR_INSUFFICIENT_BUFFER = 122
        if rc == 122 and length.value > 0:
            buf = ctypes.create_unicode_buffer(length.value)
            if ctypes.windll.kernel32.GetCurrentPackageFamilyName(ctypes.byref(length), buf) == 0:
                if buf.value:
                    return buf.value
    except Exception:
        pass
    return _STORE_DEFAULT_PFN


def _store_startup_reg_path() -> str:
    return (
        r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion"
        r"\AppModel\SystemAppData\%s\%s" % (_store_pfn(), STARTUP_TASK_ID)
    )


def _store_startup_reg_read() -> Optional[bool]:
    if sys.platform != "win32":
        return None
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _store_startup_reg_path()) as key:
            state, _ = winreg.QueryValueEx(key, "State")
            # Windows StartupTaskState: 0=Disabled, 1=DisabledByUser, 2=Enabled, 3=DisabledByPolicy, 4=EnabledByPolicy
            return int(state) in (2, 4)
    except OSError:
        return None


def _store_startup_reg_set(on: bool) -> bool:
    if sys.platform != "win32":
        return False
    try:
        import winreg
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _store_startup_reg_path()) as key:
            winreg.SetValueEx(key, "State", 0, winreg.REG_DWORD, 2 if on else 0)
            if on:
                winreg.SetValueEx(key, "UserEnabledStartupOnce", 0, winreg.REG_DWORD, 1)
        return True
    except OSError:
        return False


def _winrt_startup_task(action: str) -> Optional[str]:
    """Call Windows.ApplicationModel.StartupTask for MSIX Store builds (no admin needed)."""
    if sys.platform != "win32":
        return None
    import base64
    import subprocess
    ps_script = f"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
function Await($op, $resultType) {{
  $netTask = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $netTask.Wait(8000) | Out-Null
  return $netTask.Result
}}
$stType = [Windows.ApplicationModel.StartupTask,Windows.ApplicationModel,ContentType=WindowsRuntime]
$stateType = [Windows.ApplicationModel.StartupTaskState,Windows.ApplicationModel,ContentType=WindowsRuntime]
$task = Await ($stType::GetAsync('{STARTUP_TASK_ID}')) $stType
if ('{action}' -eq 'enable') {{
  $st = Await ($task.RequestEnableAsync()) $stateType
  Write-Output $st.ToString()
}} elseif ('{action}' -eq 'disable') {{
  $task.Disable()
  Write-Output $task.State.ToString()
}} else {{
  Write-Output $task.State.ToString()
}}
""".strip()
    encoded = base64.b64encode(ps_script.encode("utf-16le")).decode("ascii")
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        res = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
            capture_output=True, text=True, timeout=10, creationflags=flags,
        )
        if res.returncode == 0:
            lines = [ln.strip() for ln in (res.stdout or "").splitlines() if ln.strip()]
            return lines[-1] if lines else None
    except Exception:
        logger.debug("WinRT StartupTask(%s) fallback", action, exc_info=True)
    return None


def startup_registered() -> bool:
    if sys.platform == "win32":
        if _store():
            reg_state = _store_startup_reg_read()
            if reg_state is not None:
                return reg_state
            st = _winrt_startup_task("status")
            if st:
                return st in ("Enabled", "EnabledByPolicy")
            return False
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
                winreg.QueryValueEx(key, RUN_NAME)
                return True
        except OSError:
            return False
    return os.path.isfile(_autostart_file())


def _autostart_file() -> str:
    return os.path.join(os.path.expanduser("~"), ".config", "autostart", "smaran-ai.desktop")


def _store() -> bool:
    from app.content_policy import is_store_edition
    return is_store_edition()


def set_startup(on: bool) -> None:
    if on and not installed():
        raise RuntimeError("Starting with the computer works in the installed app, not when run from source.")
    if sys.platform == "win32":
        if _store():
            action = "enable" if on else "disable"
            st = _winrt_startup_task(action)
            if on:
                if st in ("Enabled", "EnabledByPolicy"):
                    return
                # If DisabledByUser or WinRT unavailable, write the official StartupTask registry state directly
                if _store_startup_reg_set(True):
                    return
                if st == "DisabledByUser":
                    raise RuntimeError("Windows Task Manager blocked startup for SMARAN.AI. Re-enable it once in Task Manager > Startup apps.")
                raise RuntimeError("Could not enable Windows Startup for SMARAN.AI.")
            else:
                if st in ("Disabled", "DisabledByUser", "DisabledByPolicy"):
                    _store_startup_reg_set(False)
                    return
                if _store_startup_reg_set(False):
                    return
                raise RuntimeError("Could not disable Windows Startup for SMARAN.AI.")
        import winreg
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            if on:
                winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, '"%s"' % _executable())
            else:
                try:
                    winreg.DeleteValue(key, RUN_NAME)
                except FileNotFoundError:
                    pass
        return
    path = _autostart_file()
    if on:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("[Desktop Entry]\nType=Application\nName=SMARAN.AI\nExec=\"%s\"\nX-GNOME-Autostart-enabled=true\n"
                     % _executable())
    elif os.path.isfile(path):
        os.remove(path)


# --- keep awake ---------------------------------------------------------------

class _KeepAwake:
    """Holds a 'system required' request on a thread of its own until released."""

    def __init__(self):
        self._stop: Optional[threading.Event] = None

    @property
    def active(self) -> bool:
        return self._stop is not None

    def set(self, on: bool) -> None:
        if sys.platform != "win32":
            if on:
                raise RuntimeError("Keeping the computer awake is available on Windows.")
            return
        if on and not self._stop:
            stop = threading.Event()

            def hold():
                import ctypes
                ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001
                ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
                stop.wait()
                ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS)

            self._stop = stop
            threading.Thread(target=hold, name="keep-awake", daemon=True).start()
        elif not on and self._stop:
            self._stop.set()
            self._stop = None


keep_awake = _KeepAwake()


# --- quick entry hotkey -------------------------------------------------------

_MODS = {"ctrl": 0x0002, "control": 0x0002, "alt": 0x0001, "shift": 0x0004, "win": 0x0008, "meta": 0x0008}
_KEYS = {"space": 0x20, "enter": 0x0D, "tab": 0x09, "esc": 0x1B, "escape": 0x1B, "`": 0xC0}


def parse_hotkey(text: str):
    """'Ctrl+Alt+Space' -> (modifiers, virtual key); ValueError when it cannot be a hotkey."""
    parts = [p.strip().lower() for p in str(text or "").replace(" ", "").split("+") if p.strip()]
    mods, key = 0, None
    for part in parts:
        if part in _MODS:
            mods |= _MODS[part]
        elif part in _KEYS:
            key = _KEYS[part]
        elif len(part) == 1 and part.isalnum():
            key = ord(part.upper())
        elif part.startswith("f") and part[1:].isdigit() and 1 <= int(part[1:]) <= 12:
            key = 0x6F + int(part[1:])
        else:
            raise ValueError("Unknown key '%s' in the shortcut." % part)
    if key is None or not mods:
        raise ValueError("Use a key with Ctrl, Alt, Shift or Win, like Ctrl+Alt+Space.")
    return mods, key


#: Offered, in order, when the chosen shortcut is taken.
#: None of them may be one of SMARAN's own in-app shortcuts
#: (frontend/src/utils/shortcuts.js): a system-wide hotkey swallows the key,
#: so suggesting Ctrl+Alt+S - Open Settings - broke that shortcut.
#: No Space-based shortcut: the Claude desktop app hooks Ctrl+Alt+Space and its
#: Shift variant at a level RegisterHotKey cannot see, so they read as free and
#: then opened Claude (owner's PC, 2026-11-16).
_ALTERNATIVES = ["Ctrl+Alt+J", "Alt+Shift+S", "Ctrl+Alt+K", "Ctrl+Shift+Alt+J"]
#: Defaults that turned out to be taken by other apps; a saved one is moved on.
_RETIRED_SHORTCUTS = {"ctrl+alt+space", "ctrl+shift+alt+space"}


def _is_free(text: str) -> bool:
    """Whether Windows would give this shortcut to SMARAN now (tried and released at once)."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        mods, key = parse_hotkey(text)
        user32 = ctypes.windll.user32
        if user32.RegisterHotKey(None, 0x5A5A, mods | 0x4000, key):
            user32.UnregisterHotKey(None, 0x5A5A)
            return True
    except Exception:  # noqa: BLE001
        pass
    return False


def _bring_to_front() -> None:
    try:
        from app.host_window import bring_to_front
        bring_to_front()
    except Exception:  # noqa: BLE001
        logger.info("Quick Entry could not bring the window forward", exc_info=True)


class _Hotkey:
    """A system-wide shortcut on a thread of its own. One class for every
    shortcut SMARAN holds (Quick Entry, dictation): each gets its own id."""

    def __init__(self, hotkey_id: int = 1, on_press=_bring_to_front, alternatives: bool = True):
        self._thread_id: Optional[int] = None
        self.error = ""
        self._id = hotkey_id
        self._on_press = on_press
        self._alternatives = alternatives

    def set(self, text: str) -> None:
        self.stop()
        if sys.platform != "win32" or not text:
            return
        mods, key = parse_hotkey(text)
        ready = threading.Event()

        def loop():
            import ctypes
            from ctypes import wintypes
            user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
            self._thread_id = kernel32.GetCurrentThreadId()
            if not user32.RegisterHotKey(None, self._id, mods | 0x4000, key):   # 0x4000: no auto-repeat
                # Windows does not say which app holds it. On the owner's PC it
                # was taken while the Claude desktop app (same default) ran. A
                # bare "taken" left nothing to do, so offer one that is free now.
                free = next((c for c in _ALTERNATIVES if c.lower() != text.lower() and _is_free(c)),
                            "") if self._alternatives else ""
                self.error = "Another app is already using %s." % text + (
                    " %s is free right now - click the box and press it." % free if free else "")
                self._thread_id = None
                ready.set()
                return
            self.error = ""
            ready.set()
            msg = wintypes.MSG()
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                if msg.message == 0x0312:   # WM_HOTKEY
                    try:
                        self._on_press()
                    except Exception:  # noqa: BLE001
                        logger.info("Shortcut action failed", exc_info=True)
            user32.UnregisterHotKey(None, self._id)

        threading.Thread(target=loop, name="quick-entry", daemon=True).start()
        ready.wait(3)
        if self.error:
            raise RuntimeError(self.error)

    def stop(self) -> None:
        if self._thread_id and sys.platform == "win32":
            import ctypes
            ctypes.windll.user32.PostThreadMessageW(self._thread_id, 0x0012, 0, 0)   # WM_QUIT
        self._thread_id = None

    @property
    def active(self) -> bool:
        return self._thread_id is not None


hotkey = _Hotkey()


def _dictation_hotkey():
    from app import dictation
    return dictation.hotkey


def _command_hotkey():
    from app import dictation
    return dictation.command_hotkey


def _buddy_hotkey():
    from app import screen_buddy
    return screen_buddy.hotkey


#: The shortcuts that switch a feature on, beside Quick Entry. Saved, checked
#: for clashes and re-applied at start the same way, so a new one is a line here.
_FEATURE_SHORTCUTS = {"dictate_shortcut": _dictation_hotkey, "command_shortcut": _command_hotkey,
                      "buddy_shortcut": _buddy_hotkey}


# --- the whole tab -------------------------------------------------------------

def default_models_dir() -> str:
    return os.path.join(settings.DATA_DIR, "models")


def active_models_dir() -> str:
    """The folder downloads go to in this run (set at start)."""
    return os.path.abspath(os.environ.get("HF_HOME") or default_models_dir())


def model_folder(name: str, legacy: str = "") -> str:
    """A model folder that is not part of the Hugging Face cache (speech to
    text, the offline voice) inside the chosen models folder. They used to be
    fixed to the data folder on C: whatever was chosen. The old place is kept
    while it still holds the files and the new one does not, so nothing is
    downloaded twice before they are moved."""
    chosen = os.path.join(active_models_dir(), name)

    def has_files(path: str) -> bool:
        try:
            return os.path.isdir(path) and any(os.scandir(path))
        except OSError:
            return False

    moved_on = os.path.abspath(legacy or chosen) != os.path.abspath(chosen)
    if moved_on and has_files(legacy) and not has_files(chosen):
        return legacy
    return chosen


def _extra_model_folders(source_hub: str) -> list:
    """(where it is now, its name) for the folders outside the hub."""
    return [(os.path.join(os.path.dirname(source_hub), "faster-whisper"), "faster-whisper"),
            (os.path.join(settings.DATA_DIR, "kokoro"), "kokoro")]


#: Moving the models already downloaded to a newly chosen folder.
move_state: Dict = {"state": "idle", "moved": 0, "total": 0, "current": "", "error": ""}


def _move_models(source_hub: str, target_hub: str) -> None:
    import shutil

    try:
        names = [n for n in os.listdir(source_hub) if n.startswith(("models--", "datasets--"))]
    except OSError:
        names = []
    extras = [(path, name) for path, name in _extra_model_folders(source_hub)
              if os.path.isdir(path) and os.path.abspath(path) != os.path.abspath(
                  os.path.join(os.path.dirname(target_hub), name))]
    move_state.update(state="moving", moved=0, total=len(names) + len(extras), current="", error="")
    os.makedirs(target_hub, exist_ok=True)
    problems = []
    # Speech to text and the offline voice live beside the hub, not in it.
    for path, name in extras:
        move_state["current"] = name
        target = os.path.join(os.path.dirname(target_hub), name)
        try:
            if os.path.exists(target):
                problems.append("%s is already there - left as it was" % name)
            else:
                shutil.move(path, target)
        except OSError as exc:
            problems.append("%s could not be moved (%s) - it is still used from where it was"
                            % (name, exc.strerror or exc))
        move_state["moved"] += 1
    for name in names:
        move_state["current"] = name.replace("models--", "").replace("--", "/")
        target = os.path.join(target_hub, name)
        try:
            if os.path.exists(target):
                problems.append("%s is already there - left as it was" % move_state["current"])
            else:
                shutil.move(os.path.join(source_hub, name), target)
        except OSError as exc:
            problems.append("%s could not be moved (%s)" % (move_state["current"], exc.strerror or exc))
        move_state["moved"] += 1
    move_state.update(state="done", current="", error="; ".join(problems))


def _check_models_dir(path: str) -> str:
    """The folder as it will be used, or raise with a reason a person can act on."""
    path = os.path.abspath(os.path.expandvars(os.path.expanduser(path.strip().strip('"'))))
    if not os.path.isabs(path):
        raise ValueError("Give the full path of a folder, for example D:\\smaran-models.")
    os.makedirs(path, exist_ok=True)
    probe = os.path.join(path, ".smaran-write-test")
    with open(probe, "w", encoding="utf-8") as fh:
        fh.write("ok")
    os.remove(probe)
    return path


def status() -> Dict:
    from app.updates import APP_VERSION

    from app import dictation, everyday, screen_buddy

    prefs = load()
    saved_dir = prefs.get("models_dir") or default_models_dir()
    reg_on = startup_registered()
    if installed():
        prefs["run_on_startup"] = bool(reg_on)
    return {
        **prefs,
        **dictation.status(),
        "buddy_active": screen_buddy.hotkey.active,
        "buddy_error": screen_buddy.hotkey.error,
        "clipboard_history_active": everyday.clipboard_history.active,
        "models_dir_active": active_models_dir(),
        "models_dir_default": default_models_dir(),
        "models_dir_restart_needed": os.path.abspath(saved_dir) != active_models_dir(),
        "models_move": dict(move_state),
        "version": APP_VERSION,           # read live, never from the saved file
        "installed": installed(),
        "platform": sys.platform,
        "startup_registered": reg_on,
        "store_edition": _store(),
        "keep_awake_active": keep_awake.active,
        "quick_entry_active": hotkey.active,
        "quick_entry_error": hotkey.error,
        "supports": {
            "run_on_startup": installed() and sys.platform in ("win32", "linux"),
            "keep_awake": sys.platform == "win32",
            "keep_running": sys.platform == "win32" and installed(),
            "quick_entry": sys.platform == "win32" and installed(),
            "dictate": sys.platform == "win32" and installed(),
            "meetings": sys.platform == "win32",
            "buddy": sys.platform == "win32" and installed(),
            "clipboard_history": True,
        },
    }


def save(update: Dict) -> Dict:
    prefs = load()
    errors = []
    if "run_on_startup" in update:
        want = bool(update["run_on_startup"])
        try:
            set_startup(want)
            prefs["run_on_startup"] = want
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))
    if "keep_running" in update:
        prefs["keep_running"] = bool(update["keep_running"])
        if not prefs["keep_running"]:
            prefs["start_in_tray"] = False   # no tray to start in
    if "start_in_tray" in update:
        if update["start_in_tray"] and not prefs["keep_running"]:
            errors.append("Turn on Keep running when the window is closed first.")
        else:
            prefs["start_in_tray"] = bool(update["start_in_tray"])
    if "buddy_moves_cursor" in update:
        prefs["buddy_moves_cursor"] = bool(update["buddy_moves_cursor"])
    if "dictation_style" in update:
        from app import dictation
        if update["dictation_style"] in dictation.STYLES:
            prefs["dictation_style"] = update["dictation_style"]
        else:
            errors.append("Unknown dictation style.")
    if "dictation_words" in update:
        from app import dictation
        words = [str(w).strip()[:120] for w in update["dictation_words"] or [] if str(w).strip()]
        prefs["dictation_words"] = list(dict.fromkeys(words))[:dictation.MAX_WORDS]
    if "dictation_snippets" in update:
        from app import dictation
        snippets = []
        for item in update["dictation_snippets"] or []:
            say = str((item or {}).get("say", "")).strip()[:80]
            text = str((item or {}).get("text", ""))[:5000]
            if say and text.strip() and all(s["say"].lower() != say.lower() for s in snippets):
                snippets.append({"say": say, "text": text})
        prefs["dictation_snippets"] = snippets[:dictation.MAX_SNIPPETS]
    if "dictation_app_styles" in update:
        from app import dictation
        by_app = {}
        for app_name, style in (update["dictation_app_styles"] or {}).items():
            app_name = str(app_name).strip().lower()
            if re.fullmatch(r"[\w .()+-]{1,60}\.exe", app_name) and style in dictation.STYLES:
                by_app[app_name] = style
        prefs["dictation_app_styles"] = dict(list(by_app.items())[:50])
    if "keep_awake" in update:
        want = bool(update["keep_awake"])
        try:
            keep_awake.set(want)
            prefs["keep_awake"] = want
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))
    if "quick_entry_shortcut" in update:
        text = str(update["quick_entry_shortcut"] or "").strip()
        try:
            if text:
                parse_hotkey(text)
            if installed():
                hotkey.set(text)
            prefs["quick_entry_shortcut"] = text
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))
    for name, hotkey_of in _FEATURE_SHORTCUTS.items():
        if name not in update:
            continue
        text = str(update[name] or "").strip()
        try:
            if text:
                parse_hotkey(text)
                taken = [other for other in ("quick_entry_shortcut", *_FEATURE_SHORTCUTS)
                         if other != name and text.lower() == str(prefs.get(other) or "").lower()]
                if taken:
                    raise ValueError("%s is already used by another SMARAN shortcut. Choose another combination."
                                     % text)
            if installed():
                hotkey_of().set(text)
            prefs[name] = text
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))
    if "clipboard_history" in update:
        want = bool(update["clipboard_history"])
        try:
            from app import everyday
            everyday.clipboard_history.set(want)
            prefs["clipboard_history"] = want
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))
    if "models_dir" in update:
        wanted = str(update["models_dir"] or "").strip()
        try:
            new_dir = _check_models_dir(wanted) if wanted else ""
            old_hub = os.path.join(active_models_dir(), "hub")
            new_hub = os.path.join(new_dir or default_models_dir(), "hub")
            prefs["models_dir"] = new_dir
            # Moved now, used from the next start: models left behind would be
            # downloaded again the first time they are needed.
            if update.get("move_existing") and os.path.abspath(old_hub) != os.path.abspath(new_hub)                     and move_state["state"] != "moving":
                threading.Thread(target=_move_models, args=(old_hub, new_hub),
                                 name="models-move", daemon=True).start()
        except (OSError, ValueError) as exc:
            errors.append("That folder cannot be used: %s" % exc)
    with _lock:
        os.makedirs(os.path.dirname(_path()), exist_ok=True)
        tmp = _path() + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(prefs, fh, indent=2)
        os.replace(tmp, _path())
    return {**status(), "errors": errors}


def apply_at_start() -> None:
    """Re-apply what was saved: the hotkey and the awake request live only as long as the process."""
    prefs = load()
    try:
        if prefs["keep_awake"]:
            keep_awake.set(True)
    except Exception:  # noqa: BLE001
        logger.info("Could not keep the computer awake", exc_info=True)
    try:
        if installed() and prefs["quick_entry_shortcut"]:
            hotkey.set(prefs["quick_entry_shortcut"])
    except Exception:  # noqa: BLE001
        logger.info("Quick Entry shortcut not registered", exc_info=True)
    for name, hotkey_of in _FEATURE_SHORTCUTS.items():
        try:
            if installed() and prefs[name]:
                hotkey_of().set(prefs[name])
        except Exception:  # noqa: BLE001
            logger.info("%s not registered", name, exc_info=True)
    # Clipboard history is started once, by main's startup, from the same
    # setting - not here as well, which ran a second watcher beside it.
