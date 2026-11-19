"""
SMARAN.AI J.A.R.V.I.S. Desktop Agent — Full OS Control Service
================================================================
Tony Stark style desktop automation: open apps, manage files, browser control,
system operations — all via natural language voice/chat commands.

All actions are free, open-source, and use Python stdlib + psutil.
Destructive actions always require user confirmation before execution.
"""
from __future__ import annotations

import asyncio
import base64
import ctypes
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time

from . import control_session
import webbrowser
from urllib.parse import urlencode
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from datetime import datetime

import psutil


#: File actions that may skip the question inside a trusted Cowork folder, and
#: which of their parameters are paths. Deleting is deliberately not here.
_TRUSTED_FILE_ACTIONS = {
    "create_folder": ("path",),
    "rename_file": ("old_path",),
    "move_file": ("source", "destination"),
    "copy_file": ("source", "destination"),
}


def _in_trusted_folders(action_id: str, params: Dict[str, Any]) -> bool:
    """Settings -> Cowork -> Trusted folders: every path of this action is inside one."""
    keys = _TRUSTED_FILE_ACTIONS.get(action_id)
    if not keys or not isinstance(params, dict):
        return False
    try:
        from app import cowork_prefs
        raw = [str(params.get(k, "") or "") for k in keys]
        if not all(r.strip() for r in raw):
            return False
        # Checked on exactly the path the action will use (_safe_path), not a
        # second reading of the text: "downloads" means ~/Downloads to the
        # action and must mean the same here.
        return cowork_prefs.in_trusted_folder(*[str(_safe_path(r)) for r in raw])
    except Exception:  # noqa: BLE001 - when in doubt, ask
        return False


def _protocol_registered(scheme: str) -> bool:
    """Whether an installed app handles links like spotify: (Windows)."""
    if sys.platform != "win32":
        return False
    import winreg
    for hive, key in ((winreg.HKEY_CLASSES_ROOT, scheme + "\\shell\\open\\command"),
                      (winreg.HKEY_CURRENT_USER, "Software\\Classes\\" + scheme + "\\shell\\open\\command")):
        try:
            with winreg.OpenKey(hive, key):
                return True
        except OSError:
            continue
    return False


def _browser_open(url: str) -> bool:
    """Open a link in the browser chosen in Settings -> Cowork, else the system default."""
    try:
        from app import cowork_prefs
        exe = cowork_prefs.browser_command()
    except Exception:  # noqa: BLE001 - a setting must never stop a link opening
        exe = None
    if exe:
        try:
            subprocess.Popen([exe, url])
            return True
        except OSError:
            pass
    return webbrowser.open(url)

import logging
logger = logging.getLogger("smaran.desktop_agent")

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
WIN_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


def _preview(prefix: str, text: str, limit: int) -> str:
    """A one-line summary that only claims to be shortened when it is.

    The clipboard messages appended an ellipsis unconditionally, so a
    two-word clipboard was reported as "Clipboard: hello world...". That
    reads as truncation, and something downstream believed it: an audit run
    restored the clipboard from this field instead of the raw one and wrote
    the decorated, apparently-truncated string back over the real contents.
    """
    if len(text) <= limit:
        return prefix + text
    return prefix + text[:limit] + "..."

SAFE_USER_DIRS = {
    "desktop": Path.home() / "Desktop",
    "documents": Path.home() / "Documents",
    "downloads": Path.home() / "Downloads",
    "pictures": Path.home() / "Pictures",
    "videos": Path.home() / "Videos",
    "music": Path.home() / "Music",
}

# Well-known Windows applications and their launch commands
APP_REGISTRY: Dict[str, List[str]] = {
    # Browsers
    "chrome": ["start", "chrome"],
    "google chrome": ["start", "chrome"],
    "brave": ["start", "brave"],
    "edge": ["start", "msedge"],
    "microsoft edge": ["start", "msedge"],
    "firefox": ["start", "firefox"],
    # Communication
    "whatsapp": ["start", "whatsapp:"],
    "telegram": ["start", "tg:"],
    "discord": ["start", "discord:"],
    "teams": ["start", "msteams:"],
    "microsoft teams": ["start", "msteams:"],
    "zoom": ["start", "zoommtg:"],
    "slack": ["start", "slack:"],
    # Productivity
    "notepad": ["notepad.exe"],
    "calculator": ["calc.exe"],
    "paint": ["mspaint.exe"],
    "word": ["start", "winword"],
    "excel": ["start", "excel"],
    "powerpoint": ["start", "powerpnt"],
    "outlook": ["start", "outlook"],
    # Development
    "vs code": ["code"],
    "vscode": ["code"],
    "visual studio code": ["code"],
    "terminal": ["wt.exe"],
    "windows terminal": ["wt.exe"],
    "cmd": ["cmd.exe"],
    "powershell": ["powershell.exe"],
    # System
    "file explorer": ["explorer.exe"],
    "explorer": ["explorer.exe"],
    "task manager": ["taskmgr.exe"],
    "settings": ["start", "ms-settings:"],
    "control panel": ["control.exe"],
    "snipping tool": ["snippingtool.exe"],
    # Media
    "spotify": ["start", "spotify:"],
    "vlc": ["start", "vlc"],
    "photos": ["start", "ms-photos:"],
}

# Social media & popular URLs
URL_REGISTRY: Dict[str, str] = {
    "youtube": "https://www.youtube.com",
    "instagram": "https://www.instagram.com",
    "facebook": "https://www.facebook.com",
    "twitter": "https://twitter.com",
    "x": "https://x.com",
    "linkedin": "https://www.linkedin.com",
    "reddit": "https://www.reddit.com",
    "github": "https://github.com",
    "whatsapp web": "https://web.whatsapp.com",
    "gmail": "https://mail.google.com",
    "google drive": "https://drive.google.com",
    "google docs": "https://docs.google.com",
    "google sheets": "https://sheets.google.com",
    "google maps": "https://maps.google.com",
    "amazon": "https://www.amazon.in",
    "flipkart": "https://www.flipkart.com",
    "netflix": "https://www.netflix.com",
    "hotstar": "https://www.hotstar.com",
    "spotify": "https://open.spotify.com",
    "pinterest": "https://www.pinterest.com",
    "tiktok": "https://www.tiktok.com",
    "snapchat": "https://www.snapchat.com",
    "threads": "https://www.threads.net",
    "chatgpt": "https://chat.openai.com",
    "gemini": "https://gemini.google.com",
    "claude": "https://claude.ai",
}

# ---------------------------------------------------------------------------
# Action Catalog — Each action has risk level & confirmation requirement
# ---------------------------------------------------------------------------
DESKTOP_ACTION_CATALOG: Dict[str, Dict[str, Any]] = {
    # ---- App & URL Launchers (Safe) ----
    "open_url": {
        "title": "Open URL in browser",
        "description": "Open any website URL in the default browser.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"url": "Full URL to open"},
        "category": "launcher",
    },
    "open_website": {
        "title": "Open a popular website",
        "description": "Open YouTube, Instagram, Gmail, Twitter, etc. by name.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"name": "Website name (e.g. youtube, instagram, gmail)"},
        "category": "launcher",
    },
    "search_youtube": {
        "title": "Search & play on YouTube",
        "description": "Open YouTube and search for a video or topic.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"query": "Search term for YouTube"},
        "category": "launcher",
    },
    "open_youtube_channel": {
        "title": "Open a YouTube Channel",
        "description": "Open a creator's YouTube channel or handle in the browser.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"channel": "Channel name or handle (e.g. Shashwat Mishra Techie)"},
        "category": "launcher",
    },
    "open_application": {
        "title": "Launch a desktop application",
        "description": "Open any installed application (Chrome, VS Code, Notepad, Calculator, etc.).",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"name": "Application name"},
        "category": "launcher",
    },
    "open_folder": {
        "title": "Open a folder in File Explorer",
        "description": "Open a specific folder in Windows File Explorer.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"path": "Folder path (e.g. Desktop, Downloads, or absolute path)"},
        "category": "launcher",
    },
    "compose_email": {
        "title": "Compose an email in Gmail",
        "description": "Open Gmail with a pre-filled compose window.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"to": "Recipient email", "subject": "Email subject (optional)", "body": "Email body (optional)"},
        "category": "communication",
    },

    # ---- File Operations ----
    "list_files": {
        "title": "List files in a directory",
        "description": "Show all files and folders in a directory.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"path": "Directory path"},
        "category": "files",
    },
    "search_files": {
        "title": "Search for files by name",
        "description": "Find files matching a name pattern in a directory.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"query": "File name or pattern", "path": "Search directory (optional)"},
        "category": "files",
    },
    "create_folder": {
        "title": "Create a new folder",
        "description": "Create a new folder at the specified path.",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"path": "Full path for new folder"},
        "category": "files",
    },
    "rename_file": {
        "title": "Rename a file or folder",
        "description": "Rename a file or folder.",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"old_path": "Current file/folder path", "new_name": "New name"},
        "category": "files",
    },
    "move_file": {
        "title": "Move a file or folder",
        "description": "Move a file or folder to a new location.",
        "risk": "medium",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"source": "Source path", "destination": "Destination path"},
        "category": "files",
    },
    "copy_file": {
        "title": "Copy a file or folder",
        "description": "Copy a file or folder to a new location.",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": False,
        "parameters": {"source": "Source path", "destination": "Destination path"},
        "category": "files",
    },
    "delete_file": {
        "title": "Delete a file (move to Recycle Bin)",
        "description": "Move a file to the Recycle Bin. Can be recovered.",
        "risk": "high",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"path": "File path to delete"},
        "category": "files",
    },
    "delete_folder": {
        "title": "Delete a folder (move to Recycle Bin)",
        "description": "Move a folder and its contents to the Recycle Bin.",
        "risk": "high",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"path": "Folder path to delete"},
        "category": "files",
    },

    # ---- System Operations ----
    "empty_recycle_bin": {
        "title": "Empty the Recycle Bin",
        "description": "Permanently delete all items in the Recycle Bin.",
        "risk": "high",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {},
        "category": "system",
    },
    "take_screenshot": {
        "title": "Take a screenshot",
        "description": "Capture the current screen and return the image.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {},
        "category": "system",
    },
    "lock_computer": {
        "title": "Lock the computer",
        "description": "Lock the Windows workstation (requires password to unlock).",
        "risk": "medium",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {},
        "category": "system",
    },
    "list_open_windows": {
        "title": "List open windows",
        "description": "The windows actually on screen and which one is in front. "
                       "Different from the running-applications list, which counts "
                       "processes - a machine has hundreds, nearly all invisible.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {},
        "category": "system",
    },
    "list_running_apps": {
        "title": "List running applications",
        "description": "Show all currently running applications with CPU and memory usage.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {"filter": "Optional process name filter"},
        "category": "system",
    },
    "close_application": {
        "title": "Close an application",
        "description": "Terminate a running application.",
        "risk": "high",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {"name": "Application name to close"},
        "category": "system",
    },
    "get_system_info": {
        "title": "Get full system information",
        "description": "Show CPU, GPU, RAM, Disk, Battery, and OS information.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {},
        "category": "system",
    },
    "get_battery_status": {
        "title": "Get battery status",
        "description": "Show battery percentage and charging state.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {},
        "category": "system",
    },
    "set_volume": {
        "title": "Set system volume",
        "description": "Adjust the system audio volume (0-100).",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": False,
        "parameters": {"level": "Volume level 0-100"},
        "category": "system",
    },
    "get_clipboard": {
        "title": "Read clipboard contents",
        "description": "Read the current text from the system clipboard.",
        "risk": "read_only",
        "changes_system": False,
        "requires_confirmation": False,
        "parameters": {},
        "category": "system",
    },
    "set_clipboard": {
        "title": "Set clipboard text",
        "description": "Copy text to the system clipboard.",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": False,
        "parameters": {"text": "Text to copy to clipboard"},
        "category": "system",
    },
    "flush_dns": {
        "title": "Flush DNS cache",
        "description": "Clear the Windows DNS resolver cache.",
        "risk": "low",
        "changes_system": True,
        "requires_confirmation": True,
        "parameters": {},
        "category": "system",
    },

    # ---- Media, window and input control --------------------------------
    "media_play_pause": {
        "title": "Play or pause media",
        "description": "Send the play/pause key to whatever is playing.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "media_stop": {
        "title": "Stop media",
        "description": "Send the stop key to whatever is playing.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "media_next": {
        "title": "Next track",
        "description": "Skip to the next track.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "media_previous": {
        "title": "Previous track",
        "description": "Go back to the previous track.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "toggle_mute": {
        "title": "Mute or unmute",
        "description": "Toggle the system mute state.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "volume_up": {
        "title": "Volume up",
        "description": "Raise the system volume a step.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "volume_down": {
        "title": "Volume down",
        "description": "Lower the system volume a step.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "media",
    },
    "minimize_all_windows": {
        "title": "Show the desktop",
        "description": "Minimise every window.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "window",
    },
    "switch_window": {
        "title": "Switch window",
        "description": "Move to the next open window.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "window",
    },
    "type_text": {
        "title": "Type text",
        "description": "Type the given text into whatever currently has focus.",
        "risk": "medium", "changes_system": False, "requires_confirmation": True,
        "parameters": {"text": "Text to type"}, "category": "input",
    },
    "mouse_click": {
        "title": "Click mouse",
        "description": "Click at specific screen coordinates or at the current mouse position.",
        "risk": "medium", "changes_system": True, "requires_confirmation": False,
        "parameters": {
            "x": "Optional X screen coordinate",
            "y": "Optional Y screen coordinate",
            "button": "Button: left, right, or double (default left)",
        },
        "category": "input",
    },
    "mouse_scroll": {
        "title": "Scroll mouse",
        "description": "Scroll the active window or cursor position up or down.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {
            "delta": "Scroll amount (positive for up, negative for down; default -120)",
        },
        "category": "input",
    },
    "read_screen_state": {
        "title": "Read current screen and UI state",
        "description": "Observe display bounds, active window title and position, cursor position, and visible open windows.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "take_device_control": {
        "title": "Take active device control",
        "description": "Establish active OS and desktop control session, inspect display bounds, and prepare for user commands.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "press_key": {
        "title": "Press a keyboard key",
        "description": "Press a specific key (enter, space, tab, esc, backspace, etc.) on the active window.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"key": "Key name (enter, esc, space, tab, backspace)"}, "category": "input",
    },
    "get_time": {
        "title": "Current date and time",
        "description": "Report the machine's current date and time.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "list_drives": {
        "title": "List drives",
        "description": "Report each drive with its free and total space.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "get_network_info": {
        "title": "Network status",
        "description": "Report the active network connection.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "create_note": {
        "title": "Save a note",
        "description": "Write a note to a text file in the user's Documents folder.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"text": "Note contents", "name": "Optional file name"},
        "category": "files",
    },
    "sleep_computer": {
        "title": "Sleep the computer",
        "description": "Put the machine to sleep.",
        "risk": "high", "changes_system": True, "requires_confirmation": True,
        "parameters": {}, "category": "power",
    },
    "restart_computer": {
        "title": "Restart the computer",
        "description": "Restart the machine.",
        "risk": "high", "changes_system": True, "requires_confirmation": True,
        "parameters": {}, "category": "power",
    },
    "shutdown_computer": {
        "title": "Shut down the computer",
        "description": "Shut the machine down.",
        "risk": "high", "changes_system": True, "requires_confirmation": True,
        "parameters": {}, "category": "power",
    },
    "check_updates": {
        "title": "Check for system updates",
        "description": "Open the system's update page and start a check for updates.",
        # Asked first like the rest of the power group: a check can start
        # downloads, and the owner wants every system action confirmed.
        "risk": "medium", "changes_system": True, "requires_confirmation": True,
        "parameters": {}, "category": "power",
    },
    "cancel_shutdown": {
        "title": "Cancel a pending shutdown or restart",
        "description": "Abort a shutdown or restart that is counting down.",
        "risk": "low", "changes_system": True, "requires_confirmation": False,
        "parameters": {}, "category": "power",
    },

    # ---- Information (read-only, no API key) ----
    "get_weather": {
        "title": "Get the weather",
        "description": "Current conditions for a city, or for wherever this machine is.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {"city": "City name (optional)"}, "category": "info",
    },
    "get_public_ip": {
        "title": "Get the public IP address",
        "description": "Report the outward-facing IP address of this connection.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },
    "ping_host": {
        "title": "Ping a host",
        "description": "Check whether a host answers and how long it takes.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {"host": "Hostname or IP to ping"}, "category": "info",
    },
    "list_wifi_networks": {
        "title": "List nearby Wi-Fi networks",
        "description": "Show the wireless networks currently in range.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },
    "get_uptime": {
        "title": "Get system uptime",
        "description": "How long this machine has been running since the last boot.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },
    "list_installed_apps": {
        "title": "List installed applications",
        "description": "Show the programs installed on this machine.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },
    "list_startup_apps": {
        "title": "List startup programs",
        "description": "Show what launches automatically when Windows starts.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },

    # ---- System panels ----
    "open_task_manager": {
        "title": "Open Task Manager",
        "description": "Bring up Windows Task Manager.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "launcher",
    },
    "open_settings": {
        "title": "Open Windows Settings",
        "description": "Open the Windows Settings app.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "launcher",
    },
    "open_control_panel": {
        "title": "Open Control Panel",
        "description": "Open the classic Windows Control Panel.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "launcher",
    },
    "open_device_manager": {
        "title": "Open Device Manager",
        "description": "Open Windows Device Manager.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "launcher",
    },
    "open_snipping_tool": {
        "title": "Open the Snipping Tool",
        "description": "Start the Windows screenshot tool.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "launcher",
    },

    # ---- Files ----
    "zip_folder": {
        "title": "Zip a folder",
        "description": "Compress a folder into a .zip archive beside it.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"path": "Folder to compress"}, "category": "files",
    },
    "unzip_file": {
        "title": "Extract a zip archive",
        "description": "Unpack a .zip file into a folder of the same name.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"path": "Archive to extract"}, "category": "files",
    },
    "read_text_file": {
        "title": "Read a text file",
        "description": "Read back the contents of a text file.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {"path": "File to read"}, "category": "files",
    },

    # ---- Appearance & preferences ----
    "set_wallpaper": {
        "title": "Set the desktop wallpaper",
        "description": "Use an image file as the desktop background.",
        "risk": "low", "changes_system": True, "requires_confirmation": False,
        "parameters": {"path": "Image file to use"}, "category": "system",
    },
    "toggle_dark_mode": {
        "title": "Switch between light and dark mode",
        "description": "Flip the Windows app theme.",
        "risk": "low", "changes_system": True, "requires_confirmation": False,
        "parameters": {}, "category": "system",
    },
    "set_launch_at_startup": {
        "title": "Start SMARAN.AI with Windows",
        "description": "Add or remove SMARAN.AI from the Windows startup folder.",
        "risk": "low", "changes_system": True, "requires_confirmation": False,
        "parameters": {"enabled": "true to enable, false to disable"}, "category": "system",
    },
    # Everyday helpers (app/everyday.py)
    "set_reminder": {
        "title": "Set a reminder",
        "description": "Remind me later: 'in 10 minutes', 'at 5 pm', 'kal subah 9 baje'.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"text": "What was said, including the time"}, "category": "productivity",
    },
    "list_reminders": {
        "title": "List reminders",
        "description": "Show the reminders still waiting.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "productivity",
    },
    "cancel_reminder": {
        "title": "Cancel a reminder",
        "description": "Cancel the next reminder, or one by id.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {"id": "Reminder id (optional)"}, "category": "productivity",
    },
    "clipboard_history": {
        "title": "Clipboard history",
        "description": "The last things copied (kept in memory only; passwords and keys are skipped).",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "productivity",
    },
    "clear_clipboard_history": {
        "title": "Clear clipboard history",
        "description": "Forget the copied items SMARAN remembers.",
        "risk": "low", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "productivity",
    },
    "health_check": {
        "title": "PC health check",
        "description": "Why the PC is slow: processor, memory, disk and the programs using them.",
        "risk": "read_only", "changes_system": False, "requires_confirmation": False,
        "parameters": {}, "category": "info",
    },
}


# ---------------------------------------------------------------------------
# Helper: Run a Windows command safely
# ---------------------------------------------------------------------------
def _run_host_cmd(cmd: List[str], *, shell: bool = True, timeout: int = 15) -> Tuple[bool, str]:
    """Run a host command and return (success, output)."""
    try:
        kwargs: Dict[str, Any] = {
            "capture_output": True,
            "text": True,
            "timeout": timeout,
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = WIN_NO_WINDOW
        if shell:
            kwargs["shell"] = True
        result = subprocess.run(cmd, **kwargs)
        output = (result.stdout or "") + (result.stderr or "")
        return result.returncode == 0, output.strip()
    except subprocess.TimeoutExpired:
        return False, "Command timed out"
    except Exception as e:
        return False, str(e)


def _safe_path(path_str: str) -> Path:
    """Resolve a user-provided path, expanding ~ and known folder names."""
    path_str = path_str.strip().strip('"').strip("'")

    # Handle known folder names
    lower = path_str.lower().replace("\\", "/").strip("/")
    if lower in SAFE_USER_DIRS:
        return SAFE_USER_DIRS[lower]

    # Handle ~ expansion
    if path_str.startswith("~"):
        # Resolved like every other path, so "~/../../Windows" is seen for
        # what it is by the trusted-folder check as well as the action.
        return (Path.home() / path_str[2:]).resolve()

    return Path(path_str).resolve()


def _is_safe_path(path: Path) -> bool:
    """Check if a path is within user-safe directories (not system dirs)."""
    home = Path.home()
    safe_roots = [
        home / "Desktop",
        home / "Documents",
        home / "Downloads",
        home / "Pictures",
        home / "Videos",
        home / "Music",
        home / "OneDrive",
        Path("D:/"),
        Path("E:/"),
        Path("F:/"),
    ]
    # Also allow anything under the user's home
    try:
        path.relative_to(home)
        return True
    except ValueError:
        pass

    for root in safe_roots:
        try:
            path.relative_to(root)
            return True
        except ValueError:
            continue

    return False


# ---------------------------------------------------------------------------
# Action Implementations
# ---------------------------------------------------------------------------

# Recent machine actions, newest last. Kept in memory only: this is an audit
# trail for the person at the keyboard, not a persisted record.
_OPERATION_LOG: List[Dict[str, Any]] = []
_OPERATION_LOG_LIMIT = 200


def record_operation(action_id: str, params: Dict[str, Any], result: Dict[str, Any]) -> None:
    """Append one executed action to the operations log."""
    _OPERATION_LOG.append({
        "action": action_id,
        "title": DESKTOP_ACTION_CATALOG.get(action_id, {}).get("title", action_id),
        "category": DESKTOP_ACTION_CATALOG.get(action_id, {}).get("category", "other"),
        "risk": DESKTOP_ACTION_CATALOG.get(action_id, {}).get("risk", "unknown"),
        # Parameter values can contain file paths the user typed; keep them
        # short rather than dropping them, since they are what makes the log
        # readable after the fact.
        "params": {key: str(value)[:120] for key, value in (params or {}).items()},
        "success": bool(result.get("success")),
        "message": str(result.get("message") or result.get("error") or "")[:300],
        "at": datetime.now().isoformat(timespec="seconds"),
    })
    if len(_OPERATION_LOG) > _OPERATION_LOG_LIMIT:
        del _OPERATION_LOG[:-_OPERATION_LOG_LIMIT]


def operation_log(limit: int = 50) -> List[Dict[str, Any]]:
    """Return the most recent operations, newest first."""
    return list(reversed(_OPERATION_LOG[-max(1, min(limit, _OPERATION_LOG_LIMIT)):]))


def clear_operation_log() -> None:
    _OPERATION_LOG.clear()



# App names are words, in any script - "notepad++", "7-zip", "paint.net",
# and Hindi ones too, whose vowel signs a \w class would refuse. What is
# refused instead is everything a shell treats as syntax, and the path
# characters, so a name cannot become a command or a file to run.
_UNSAFE_APP_NAME = re.compile(r'[&|<>^%"`$;()!*?\\/:\x00-\x1f\x7f]')


def _type_unicode(text: str) -> None:
    """Type `text` into the focused window exactly as written (Windows).

    Every character goes as a Unicode key event, so Caps Lock, the keyboard
    layout and an input method cannot change it; a line break is Enter.
    Characters outside the basic plane go as their two UTF-16 halves."""
    from ctypes import wintypes

    INPUT_KEYBOARD, KEYEVENTF_UNICODE, KEYEVENTF_KEYUP, VK_RETURN = 1, 0x0004, 0x0002, 0x0D

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class MOUSEINPUT(ctypes.Structure):   # sizes the union like the real INPUT
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class _U(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _U)]

    def key(vk: int = 0, scan: int = 0, flags: int = 0) -> INPUT:
        return INPUT(INPUT_KEYBOARD, _U(ki=KEYBDINPUT(vk, scan, flags, 0, 0)))

    send = ctypes.windll.user32.SendInput

    def post(events) -> None:
        array = (INPUT * len(events))(*events)
        if send(len(events), array, ctypes.sizeof(INPUT)) != len(events):
            raise OSError("Windows refused the key events (another program may be blocking input).")

    # Key down and key up as separate events, at the pace of quick typing.
    # Sent as bursts, Windows 11 Notepad read keys as held down before their
    # release arrived: "aaaa", "तततत", dropped letters.
    for char in text.replace("\r\n", "\n"):
        if char == "\n":
            post([key(vk=VK_RETURN)]); time.sleep(0.004)
            post([key(vk=VK_RETURN, flags=KEYEVENTF_KEYUP)])
        else:
            data = char.encode("utf-16-le")
            units = [int.from_bytes(data[i:i + 2], "little") for i in range(0, len(data), 2)]
            post([key(scan=unit, flags=KEYEVENTF_UNICODE) for unit in units]); time.sleep(0.004)
            post([key(scan=unit, flags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP) for unit in units])
        time.sleep(0.016)


class _SafeAppName:
    @staticmethod
    def fullmatch(name: str) -> bool:
        return 0 < len(name) <= 80 and not _UNSAFE_APP_NAME.search(name)


_SAFE_APP_NAME = _SafeAppName()

class DesktopAgent:
    """Executes desktop actions on the host Windows machine."""

    @staticmethod
    def catalog() -> List[Dict[str, Any]]:
        """Return the full catalog of available desktop actions."""
        return [{"id": aid, **spec} for aid, spec in DESKTOP_ACTION_CATALOG.items()]

    @staticmethod
    async def execute(action_id: str, params: Dict[str, Any], confirmed: bool = False) -> Dict[str, Any]:
        """Execute a desktop action. Returns result dict."""
        if action_id not in DESKTOP_ACTION_CATALOG:
            return {"success": False, "error": f"Unknown action: {action_id}", "action": action_id}

        spec = DESKTOP_ACTION_CATALOG[action_id]

        # The owner's switch, read from the backend - see app/control_prefs.
        # (It used to be honoured only if the caller sent it along, and none did.)
        from app import control_prefs
        if not control_prefs.load()["computer_use_enabled"] or (
                isinstance(params, dict) and params.get("computer_use_enabled") is False):
            return {
                "success": False,
                "blocked": True,
                "action": action_id,
                "error": "Computer use is switched off. Turn it on in Settings → Capabilities to let SMARAN control this computer.",
            }

        # Execution-time policy enforcement: sm_allow_destructive_actions == 'block'
        if isinstance(params, dict) and params.get("allow_destructive") == "block" and (spec.get("requires_confirmation") or spec.get("changes_system")):
            return {
                "success": False,
                "blocked": True,
                "action": action_id,
                "error": "Destructive system actions are blocked by your security settings.",
            }

        # Check confirmation requirement - the owner may switch it off for
        # ordinary changes; power and high-risk actions always ask.
        if control_prefs.must_confirm(spec) and not confirmed and not _in_trusted_folders(action_id, params):
            return {
                "success": False,
                "requires_confirmation": True,
                "action": action_id,
                "title": spec["title"],
                "description": f"⚠️ This action requires your confirmation: {spec['title']}",
                "params": params,
                "risk": spec["risk"],
            }

        # Checked here, immediately before acting, rather than when the plan was
        # made. A stop pressed part-way through a multi-step task has to land
        # between steps; checked earlier it would be read once and every
        # remaining step would run anyway.
        #
        # It cannot interrupt a step already in flight - nothing in-process can -
        # so what this promises is the honest thing: no further step is taken.
        session = params.get("control_session") if isinstance(params, dict) else None
        if not control_session.is_running(session):
            stopped = {
                "success": False,
                "stopped": True,
                "action": action_id,
                "error": "Control was stopped, so this step was not taken.",
            }
            record_operation(action_id, params, stopped)
            return stopped

        # Dispatch to handler
        handler = getattr(DesktopAgent, f"_action_{action_id}", None)
        if not handler:
            return {"success": False, "error": f"Action handler not implemented: {action_id}"}
        control_session.note_step(session)

        try:
            result = await asyncio.to_thread(handler, params)
            result["action"] = action_id
            record_operation(action_id, params, result)
            return result
        except Exception as e:
            logger.error(f"Desktop action {action_id} failed: {e}")
            failure = {"success": False, "error": str(e), "action": action_id}
            record_operation(action_id, params, failure)
            return failure

    # ---- App & URL Launchers ----

    # How long to let a process settle before deciding whether it survived.
    # Long enough that a program failing on startup - a missing DLL, a refused
    # policy - has exited by the time we look; short enough not to be felt.
    _LAUNCH_SETTLE_SECONDS = 0.6

    @staticmethod
    def _confirm_launch(process, app: str, settle: float = None) -> Dict[str, Any]:
        """Report what was observed after spawning, not that spawning returned.

        Every launcher here previously did `Popen(...)` and returned
        `{"success": True, "message": "Launched X."}` on the next line. That is
        an assumption, not an observation: Popen succeeding means a process was
        created, and says nothing about whether it stayed alive. An application
        blocked by policy, missing a dependency, or refusing to start reported
        exactly the same success as one that opened.

        Three outcomes, kept distinct because they are genuinely different:

        - still running   the strongest evidence available without inspecting
                          windows, and the ordinary case for a real application
        - exited cleanly   normal for a launcher that hands off to an already
                          running instance, so not a failure - but not a
                          confirmation either, and it says so
        - exited badly    a real failure, with the exit code that proves it
        """
        if process is None:
            return {"success": True, "confirmed": False, "app": app,
                    "message": f"Launch requested for {app}; this path cannot confirm it started."}
        try:
            time.sleep(settle if settle is not None else DesktopAgent._LAUNCH_SETTLE_SECONDS)
            code = process.poll()
        except Exception:
            # Polling itself failing tells us nothing about the application.
            return {"success": True, "confirmed": False, "app": app,
                    "message": f"Launch requested for {app}; its state could not be read."}

        if code is None:
            return {"success": True, "confirmed": True, "app": app,
                    "message": f"{app} is running."}
        # explorer.exe hands the window to the Explorer already running and
        # exits with 1 - every time, with the window open. Reported as a
        # failure, the agent tried other ways to open it (owner's PC).
        handed_off = code == 1 and "explorer" in str(app).lower()   # "File Explorer", "explorer.exe"
        if code == 0 or handed_off:
            return {"success": True, "confirmed": False, "app": app,
                    "message": f"{app} was launched and the starter exited; "
                               "it may have handed off to an existing window."}
        return {"success": False, "confirmed": False, "app": app, "exit_code": code,
                "error": f"{app} exited immediately with code {code}."}

    @staticmethod
    def _launch_windows_browser(executable: str, app: str) -> Dict[str, Any]:
        """Start a Windows browser without asking the shell to lie for us.

        These were `Popen("start chrome", shell=True)`. `start` is a cmd
        builtin that returns 0 whether or not it found anything, and the shell
        exits immediately either way - so a machine without Chrome reported
        "Launched Google Chrome." exactly as loudly as one with it.

        Resolving the executable first turns "not installed" into something we
        can actually say, and spawning it directly leaves a process to observe.
        """
        from app import cowork_prefs
        choice = {"msedge": "edge"}.get(executable, executable)
        path = shutil.which(executable) or cowork_prefs.browser_path(choice)
        if not path:
            return {"success": False, "app": app,
                    "error": f"{app} does not appear to be installed on this machine."}
        try:
            process = subprocess.Popen([path], shell=False)
        except OSError as error:
            return {"success": False, "app": app, "error": f"{app} could not be started: {error}"}
        return DesktopAgent._confirm_launch(process, app)

    @staticmethod
    def _action_open_url(params: Dict[str, Any]) -> Dict[str, Any]:
        url = params.get("url", "").strip()
        if not url:
            return {"success": False, "error": "No URL provided."}
        if not url.startswith(("http://", "https://")):
            url = "https://" + url
        if not _browser_open(url):
            return {"success": False, "error": "No browser accepted the URL.", "url": url}
        return {"success": True, "message": "Sent the URL to the browser.", "url": url}

    @staticmethod
    def _action_open_website(params: Dict[str, Any]) -> Dict[str, Any]:
        name = params.get("name", "").strip().lower()
        if not name:
            return {"success": False, "error": "No website name provided."}
        url = URL_REGISTRY.get(name)
        if not url:
            url = f"https://www.{name}.com"
        if not _browser_open(url):
            return {"success": False, "error": "No browser accepted the website.", "url": url}
        return {"success": True, "message": f"Opened {name} in browser.", "url": url}

    @staticmethod
    def _action_open_youtube_channel(params: Dict[str, Any]) -> Dict[str, Any]:
        raw = (params.get("channel") or params.get("query") or "").strip()
        if not raw:
            return {"success": False, "error": "No channel name provided."}
        clean_name = re.sub(r"\b(channel|चैनल|youtube|यूट्यूब)\b", "", raw, flags=re.I).strip()
        channel_name = clean_name or raw
        safe_handle = re.sub(r"\s+", "", channel_name)
        if safe_handle.lower() in ("shashwatmishratechie", "shashwatmishra"):
            url = f"https://www.youtube.com/@{safe_handle}"
        else:
            url = f"https://www.youtube.com/results?search_query={urlencode({'': channel_name})[1:]}&sp=EgIQAg%253D%253D"
        if not _browser_open(url):
            return {"success": False, "error": "No browser accepted the YouTube channel request.", "url": url}
        return {"success": True, "message": f"Opening YouTube channel '{channel_name}'.", "url": url, "is_channel": True}

    @staticmethod
    def _action_search_youtube(params: Dict[str, Any]) -> Dict[str, Any]:
        query = params.get("query", "").strip()
        if not query:
            return {"success": False, "error": "No search query provided."}
        if re.search(r"\b(channel|चैनल)\b", query, re.I):
            return DesktopAgent._action_open_youtube_channel({"channel": query})
        search_url = "https://www.youtube.com/results?" + urlencode({"search_query": query})

        # Open the video, not the list of videos.
        #
        # "play X on youtube" opened the results page and stopped there, so
        # nothing ever played and the user had to find and click the video
        # themselves - which is the one part they asked not to do.
        #
        # The first result's id is read out of the results HTML. No API key is
        # involved, and if anything about that fails - offline, markup changed,
        # request refused - the results page still opens, which is exactly the
        # old behaviour. Playing is an improvement on it, never a replacement
        # that can fail shut.
        video_id = DesktopAgent._first_youtube_video_id(search_url)
        if video_id:
            watch_url = "https://www.youtube.com/watch?v=" + video_id
            if _browser_open(watch_url):
                return {"success": True, "message": f"Playing on YouTube: {query}", "url": watch_url}

        if not _browser_open(search_url):
            return {"success": False, "error": "No browser accepted the YouTube search.", "url": search_url}
        return {"success": True, "message": f"Searching YouTube for: {query}", "url": search_url}

    @staticmethod
    def _first_youtube_video_id(search_url: str) -> Optional[str]:
        """The id of the first video on a results page, or None.

        Kept deliberately small and failure-tolerant: every problem here has
        the same answer, which is to fall back to opening the search page.
        """
        try:
            import re as _re
            import urllib.request

            request = urllib.request.Request(
                search_url,
                # Without a normal user agent YouTube returns a consent
                # interstitial with no results in it.
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
                         "Accept-Language": "en-US,en;q=0.9"},
            )
            with urllib.request.urlopen(request, timeout=8) as response:
                # 2 MB, because the results are further down than they look.
                # At 400 KB this read stopped short every time: the page is
                # about 1.5 MB and the first "videoId" sits around byte
                # 752,000, after the inline scripts and styles. The cap was
                # never reaching the results, so this silently fell back to
                # opening the search page - the exact behaviour it was written
                # to replace.
                body = response.read(2_000_000).decode("utf-8", "ignore")
            # The first occurrence is the top result; ids are exactly 11 chars.
            found = _re.search(r'"videoId":"([A-Za-z0-9_-]{11})"', body)
            return found.group(1) if found else None
        except Exception:  # noqa: BLE001
            return None

    @staticmethod
    def _action_open_application(params: Dict[str, Any]) -> Dict[str, Any]:
        name = params.get("name", "").strip().lower()
        if not name:
            return {"success": False, "error": "No application name provided."}
        # The name is whatever was said, typed, or chosen by a model that may
        # have just read a hostile web page. The last fallback below used to
        # hand it to cmd.exe as `start "" <name>`, and a name with no spaces
        # is not quoted - so "notepad&calc" opened Notepad and then ran calc,
        # and `&` could chain anything at all. App names are words; anything
        # carrying a shell character is refused here before any launcher
        # sees it.
        if not _SAFE_APP_NAME.fullmatch(name):
            return {"success": False,
                    "error": "That does not look like an application name."}

        if sys.platform.startswith("linux"):
            aliases = {
                "chrome": ("google-chrome", "chromium", "chromium-browser"),
                "firefox": ("firefox",),
                "calculator": ("gnome-calculator", "kcalc", "galculator"),
                "terminal": ("x-terminal-emulator", "gnome-terminal", "konsole", "xfce4-terminal"),
                "file explorer": ("nautilus", "dolphin", "thunar"),
                "vs code": ("code", "codium"),
            }
            candidates = aliases.get(name, (name,))
            executable = next((path for candidate in candidates
                               if (path := shutil.which(candidate))), None)
            if not executable:
                return {"success": False, "error": f"No installed executable found for '{name}'."}
            process = subprocess.Popen([executable], shell=False)
            return DesktopAgent._confirm_launch(process, name)

        # Direct Windows known app execution for instant reliable launch
        if sys.platform == "win32":
            try:
                if name in ("notepad", "notepad.exe"):
                    process = subprocess.Popen(["notepad.exe"])
                    return DesktopAgent._confirm_launch(process, "Notepad")
                elif name in ("calculator", "calc", "calc.exe"):
                    process = subprocess.Popen(["calc.exe"])
                    return DesktopAgent._confirm_launch(process, "Calculator")
                elif name in ("paint", "mspaint", "mspaint.exe"):
                    process = subprocess.Popen(["mspaint.exe"])
                    return DesktopAgent._confirm_launch(process, "Paint")
                elif name in ("task manager", "taskmgr", "taskmgr.exe"):
                    process = subprocess.Popen(["taskmgr.exe"])
                    return DesktopAgent._confirm_launch(process, "Task Manager")
                elif name in ("file explorer", "explorer", "my computer"):
                    process = subprocess.Popen(["explorer.exe"])
                    return DesktopAgent._confirm_launch(process, "File Explorer")
                elif name in ("settings", "windows settings"):
                    os.system("start ms-settings:")
                    return {"success": True, "message": "Opened Windows Settings.", "app": "Settings"}
                elif name in ("terminal", "windows terminal", "wt"):
                    process = subprocess.Popen(["wt.exe"])
                    return DesktopAgent._confirm_launch(process, "Terminal")
                elif name in ("cmd", "command prompt"):
                    process = subprocess.Popen(["cmd.exe"])
                    return DesktopAgent._confirm_launch(process, "Command Prompt")
                elif name in ("powershell", "ps"):
                    process = subprocess.Popen(["powershell.exe"])
                    return DesktopAgent._confirm_launch(process, "PowerShell")
                elif name in ("vscode", "vs code", "code", "visual studio code"):
                    code_bin = shutil.which("code") or shutil.which("code.cmd")
                    if code_bin:
                        subprocess.Popen([code_bin])
                    else:
                        os.startfile("code")  # noqa: S606 - fixed app name, no shell
                    return {"success": True, "message": "Launched VS Code.", "app": "VS Code"}
                elif name in ("chrome", "google chrome"):
                    return DesktopAgent._launch_windows_browser("chrome", "Chrome")
                elif name in ("brave", "brave browser"):
                    return DesktopAgent._launch_windows_browser("brave", "Brave")
                elif name in ("edge", "microsoft edge"):
                    return DesktopAgent._launch_windows_browser("msedge", "Edge")
                elif name in ("spotify",):
                    # "start spotify:" reported "Launched Spotify." on a PC with
                    # no Spotify (owner's, 2026-10-11): nothing handles that link.
                    if not _protocol_registered("spotify"):
                        return {"success": False, "app": "Spotify",
                                "error": "Spotify is not installed on this computer."}
                    os.startfile("spotify:")  # noqa: S606 - fixed protocol
                    return {"success": True, "message": "Launched Spotify.", "app": "Spotify"}
                elif name in ("snipping tool", "snip"):
                    os.startfile("ms-screenclip:")  # noqa: S606 - fixed protocol, no shell
                    return {"success": True, "message": "Opened Snipping Tool.", "app": "Snipping Tool"}
            except Exception as e:
                logger.warning(f"Direct app launch exception for {name}: {e}")

        # Check app registry
        cmd = APP_REGISTRY.get(name)
        if cmd:
            try:
                subprocess.Popen(cmd, shell=True)
                return {"success": True, "message": f"Launched {name}.", "app": name}
            except Exception as e:
                return {"success": False, "error": f"Failed to launch {name}: {e}"}

        # Try launching by name directly. os.startfile is ShellExecute - what
        # `start` calls underneath - without cmd.exe in between, so there is
        # no command line for the name to break out of.
        try:
            if sys.platform == "win32":
                os.startfile(name)  # noqa: S606 - validated above, no shell
            else:
                subprocess.Popen([name])
            return {"success": True, "message": f"Launched {name}.", "app": name}
        except Exception as e:
            return {"success": False, "error": f"Could not find or launch '{name}': {e}"}

    @staticmethod
    def _action_open_folder(params: Dict[str, Any]) -> Dict[str, Any]:
        path_str = params.get("path", "").strip()
        if not path_str:
            return {"success": False, "error": "No folder path provided."}

        folder = _safe_path(path_str)
        if not folder.exists():
            return {"success": False, "error": f"Folder not found: {folder}"}
        if sys.platform.startswith("linux"):
            opener = shutil.which("xdg-open")
            if not opener:
                return {"success": False, "error": "xdg-open is unavailable in this desktop session."}
            target = folder if folder.is_dir() else folder.parent
            result = subprocess.run([opener, str(target)], capture_output=True, text=True, timeout=15)
            if result.returncode:
                return {"success": False, "error": "The desktop file manager rejected the folder."}
            return {"success": True, "message": f"Sent {target.name} to the file manager."}
        if not folder.is_dir():
            subprocess.Popen(["explorer.exe", "/select,", str(folder)], creationflags=WIN_NO_WINDOW)
            return {"success": True, "message": f"Opened folder containing {folder.name}."}

        subprocess.Popen(["explorer.exe", str(folder)], creationflags=WIN_NO_WINDOW)
        return {"success": True, "message": f"Opened {folder.name} in File Explorer."}

    @staticmethod
    def _action_compose_email(params: Dict[str, Any]) -> Dict[str, Any]:
        to = params.get("to", "").strip()
        subject = params.get("subject", "").strip()
        body = params.get("body", "").strip()

        gmail_url = "https://mail.google.com/mail/?view=cm"
        if to:
            gmail_url += f"&to={to}"
        if subject:
            gmail_url += f"&su={subject.replace(' ', '+')}"
        if body:
            gmail_url += f"&body={body.replace(' ', '+')}"

        _browser_open(gmail_url)
        return {"success": True, "message": f"Opened Gmail compose{' to ' + to if to else ''}.", "url": gmail_url}

    # ---- File Operations ----

    @staticmethod
    def _action_list_files(params: Dict[str, Any]) -> Dict[str, Any]:
        path_str = params.get("path", "").strip() or "Desktop"
        folder = _safe_path(path_str)

        if not folder.exists():
            return {"success": False, "error": f"Directory not found: {folder}"}
        if not folder.is_dir():
            return {"success": False, "error": f"Not a directory: {folder}"}

        items = []
        try:
            for entry in sorted(folder.iterdir(), key=lambda e: (not e.is_dir(), e.name.lower())):
                try:
                    stat = entry.stat()
                    items.append({
                        "name": entry.name,
                        "type": "folder" if entry.is_dir() else "file",
                        "size_bytes": stat.st_size if entry.is_file() else None,
                        "size_human": _human_size(stat.st_size) if entry.is_file() else None,
                        "modified": datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M"),
                    })
                except (PermissionError, OSError):
                    items.append({"name": entry.name, "type": "unknown", "error": "access denied"})
        except PermissionError:
            return {"success": False, "error": f"Permission denied: {folder}"}

        return {
            "success": True,
            "path": str(folder),
            "total_items": len(items),
            "items": items[:100],  # Limit to 100 items
            "message": f"Found {len(items)} items in {folder.name}.",
        }

    @staticmethod
    def _action_search_files(params: Dict[str, Any]) -> Dict[str, Any]:
        query = params.get("query", "").strip().lower()
        path_str = params.get("path", "").strip() or "Desktop"
        if not query:
            return {"success": False, "error": "No search query provided."}

        search_dir = _safe_path(path_str)
        if not search_dir.exists() or not search_dir.is_dir():
            return {"success": False, "error": f"Search directory not found: {search_dir}"}

        matches = []
        try:
            for entry in search_dir.rglob("*"):
                if query in entry.name.lower():
                    matches.append({
                        "name": entry.name,
                        "path": str(entry),
                        "type": "folder" if entry.is_dir() else "file",
                        "size_human": _human_size(entry.stat().st_size) if entry.is_file() else None,
                    })
                    if len(matches) >= 50:
                        break
        except PermissionError:
            pass

        return {
            "success": True,
            "query": query,
            "total_matches": len(matches),
            "matches": matches,
            "message": f"Found {len(matches)} files matching '{query}'.",
        }

    @staticmethod
    def _action_create_folder(params: Dict[str, Any]) -> Dict[str, Any]:
        path_str = params.get("path", "").strip()
        if not path_str:
            return {"success": False, "error": "No folder path provided."}

        folder = _safe_path(path_str)
        if folder.exists():
            return {"success": False, "error": f"Folder already exists: {folder}"}

        folder.mkdir(parents=True, exist_ok=True)
        return {"success": True, "message": f"Created folder: {folder.name}", "path": str(folder)}

    @staticmethod
    def _action_rename_file(params: Dict[str, Any]) -> Dict[str, Any]:
        old_path = _safe_path(params.get("old_path", ""))
        new_name = params.get("new_name", "").strip()

        if not old_path.exists():
            return {"success": False, "error": f"File/folder not found: {old_path}"}
        if not new_name:
            return {"success": False, "error": "No new name provided."}
        # A name, not a path: "..\..\x" made a rename into a move anywhere -
        # out of a trusted folder without the question that moving asks.
        if (new_name in (".", "..") or any(sep in new_name for sep in ("/", "\\", ":"))
                or any(ord(ch) < 32 for ch in new_name)):
            return {"success": False, "error": "The new name must be a plain file name, without folders."}

        new_path = old_path.parent / new_name
        if new_path.exists():
            # Never over the top of another file (on Linux rename replaces it silently).
            return {"success": False, "error": f"'{new_name}' already exists there - nothing was renamed."}
        old_path.rename(new_path)
        return {"success": True, "message": f"Renamed '{old_path.name}' to '{new_name}'.", "new_path": str(new_path)}

    @staticmethod
    def _action_move_file(params: Dict[str, Any]) -> Dict[str, Any]:
        source = _safe_path(params.get("source", ""))
        dest = _safe_path(params.get("destination", ""))

        if not source.exists():
            return {"success": False, "error": f"Source not found: {source}"}

        shutil.move(str(source), str(dest))
        return {"success": True, "message": f"Moved '{source.name}' to '{dest}'."}

    @staticmethod
    def _action_copy_file(params: Dict[str, Any]) -> Dict[str, Any]:
        source = _safe_path(params.get("source", ""))
        dest = _safe_path(params.get("destination", ""))

        if not source.exists():
            return {"success": False, "error": f"Source not found: {source}"}

        if source.is_dir():
            shutil.copytree(str(source), str(dest))
        else:
            shutil.copy2(str(source), str(dest))
        return {"success": True, "message": f"Copied '{source.name}' to '{dest}'."}

    @staticmethod
    def _action_delete_file(params: Dict[str, Any]) -> Dict[str, Any]:
        path = _safe_path(params.get("path", ""))
        if not path.exists():
            return {"success": False, "error": f"File not found: {path}"}
        if not _is_safe_path(path):
            return {"success": False, "error": "Cannot delete system files. Only user files can be deleted."}

        # Use Windows Shell to move to Recycle Bin (recoverable)
        if sys.platform == "win32":
            try:
                ok, _ = _run_host_cmd(["powershell", "-Command",
                    f"Add-Type -AssemblyName Microsoft.VisualBasic; "
                    f"[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{path}', 'OnlyErrorDialogs', 'SendToRecycleBin')"])
                if ok and not path.exists():
                    return {"success": True, "message": f"Moved '{path.name}' to Recycle Bin."}
            except Exception:
                pass

        # Fallback: regular delete
        try:
            path.unlink()
            return {"success": True, "message": f"Deleted '{path.name}'."}
        except OSError as exc:
            return {"success": False, "error": f"Failed to delete '{path.name}': {exc}"}

    @staticmethod
    def _action_delete_folder(params: Dict[str, Any]) -> Dict[str, Any]:
        path = _safe_path(params.get("path", ""))
        if not path.exists():
            return {"success": False, "error": f"Folder not found: {path}"}
        if not path.is_dir():
            return {"success": False, "error": f"Not a folder: {path}"}
        if not _is_safe_path(path):
            return {"success": False, "error": "Cannot delete system folders."}

        if sys.platform == "win32":
            try:
                ok, _ = _run_host_cmd(["powershell", "-Command",
                    f"Add-Type -AssemblyName Microsoft.VisualBasic; "
                    f"[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('{path}', 'OnlyErrorDialogs', 'SendToRecycleBin')"])
                if ok and not path.exists():
                    return {"success": True, "message": f"Moved folder '{path.name}' to Recycle Bin."}
            except Exception:
                pass

        try:
            shutil.rmtree(str(path), ignore_errors=True)
            if not path.exists():
                return {"success": True, "message": f"Deleted folder '{path.name}'."}
            return {"success": False, "error": f"Could not remove folder '{path.name}'."}
        except OSError as exc:
            return {"success": False, "error": f"Failed to delete folder '{path.name}': {exc}"}

    # ---- System Operations ----

    @staticmethod
    def _action_empty_recycle_bin(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            try:
                ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, 0x00000007)
                return {"success": True, "message": "Recycle Bin emptied successfully."}
            except Exception as e:
                return {"success": False, "error": f"Failed to empty Recycle Bin: {e}"}
        return {"success": False, "error": "Recycle Bin operation only supported on Windows."}

    @staticmethod
    def _action_list_open_windows(params: Dict[str, Any]) -> Dict[str, Any]:
        """The windows actually on screen, and which one is in front.

        list_running_apps answers a different question: it counts processes,
        and a machine has a couple of hundred of those, nearly all invisible.
        Asked "what have I got open", that is not an answer. This walks the
        visible top-level windows and reads their titles, which is what a
        person means by what is open.
        """
        if sys.platform != "win32":
            return {"success": False, "error": "Listing windows is only supported on Windows."}
        try:
            # ctypes itself is imported at the top of the file; see
            # tests/test_names_resolve.py for why it is not imported again here.
            from ctypes import wintypes

            user32 = ctypes.windll.user32
            windows = []
            foreground = user32.GetForegroundWindow()

            def visit(hwnd, _lparam):
                if not user32.IsWindowVisible(hwnd):
                    return True
                length = user32.GetWindowTextLengthW(hwnd)
                if length == 0:
                    return True
                buffer = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buffer, length + 1)
                title = buffer.value.strip()
                if not title:
                    return True

                # The process behind it, so "Chrome" is distinguishable from a
                # document that happens to be called Chrome.
                pid = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                app = ""
                try:
                    app = psutil.Process(pid.value).name()
                except Exception:
                    pass

                windows.append({"title": title, "app": app,
                                "in_front": hwnd == foreground})
                return True

            callback = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p,
                                          ctypes.c_void_p)(visit)
            user32.EnumWindows(callback, 0)

            # Windows keeps several title-bearing shells around that nobody
            # thinks of as open - the desktop itself, the input bar. Naming
            # them as things you have open would be wrong.
            SHELLS = {"Program Manager", "Windows Input Experience",
                      "Settings", "Microsoft Text Input Application"}
            visible = [w for w in windows if w["title"] not in SHELLS]
            front = next((w for w in visible if w["in_front"]), None)

            return {
                "success": True,
                "count": len(visible),
                "in_front": front,
                "windows": visible[:40],
                "message": (
                    ("You are looking at " + front["title"] + ". ") if front else ""
                ) + ("%d windows are open." % len(visible)),
            }
        except Exception as exc:
            return {"success": False, "error": "Could not read the window list: %s" % str(exc)[:120]}

    @staticmethod
    def _action_take_screenshot(params: Dict[str, Any]) -> Dict[str, Any]:
        left = top = 0                     # where this screen starts on the desktop
        try:
            try:
                import mss
                with mss.mss() as sct:
                    monitor = sct.monitors[1]
                    at = params.get("monitor_at")
                    if at:
                        # The screen with this physical point on it (the
                        # cursor's): with two monitors, the one being asked about.
                        monitor = next((m for m in sct.monitors[1:]
                                        if m["left"] <= at[0] < m["left"] + m["width"]
                                        and m["top"] <= at[1] < m["top"] + m["height"]), monitor)
                    img = sct.grab(monitor)
                    left, top = monitor["left"], monitor["top"]
                    from PIL import Image
                    pil_img = Image.frombytes("RGB", img.size, img.bgra, "raw", "BGRX")
            except ImportError:
                # Pillow (what the installed app has: mss is not bundled).
                from PIL import ImageGrab
                at = params.get("monitor_at")
                monitors = []
                if at and sys.platform == "win32":
                    from app import host_window
                    monitors = host_window.physical_monitors()
                target = next((m for m in monitors if m[0] <= at[0] < m[2] and m[1] <= at[1] < m[3]), None)
                if target and len(monitors) > 1:
                    # The whole desktop, then the screen with the point on it:
                    # with two monitors, the one being asked about.
                    whole = ImageGrab.grab(all_screens=True)
                    origin = (min(m[0] for m in monitors), min(m[1] for m in monitors))
                    pil_img = whole.crop((target[0] - origin[0], target[1] - origin[1],
                                          target[2] - origin[0], target[3] - origin[1]))
                    left, top = target[0], target[1]
                else:
                    pil_img = ImageGrab.grab()

            buf = io.BytesIO()
            pil_img.save(buf, format="PNG", optimize=True)
            b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
            return {
                "success": True,
                "message": "Screenshot captured.",
                "screenshot_base64": b64,
                "width": pil_img.width,
                "height": pil_img.height,
                "left": left,
                "top": top,
            }
        except Exception as e:
            return {"success": False, "error": f"Screenshot failed: {e}"}

    @staticmethod
    def _action_lock_computer(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            ctypes.windll.user32.LockWorkStation()
            return {"success": True, "message": "Computer locked."}
        return {"success": False, "error": "Lock only supported on Windows."}

    @staticmethod
    def _action_list_running_apps(params: Dict[str, Any]) -> Dict[str, Any]:
        name_filter = params.get("filter", "").strip().lower()
        apps = []
        seen = set()

        for proc in psutil.process_iter(["pid", "name", "cpu_percent", "memory_info", "status"]):
            try:
                info = proc.info
                pname = info["name"] or ""
                if name_filter and name_filter not in pname.lower():
                    continue
                if pname.lower() in seen:
                    continue
                seen.add(pname.lower())

                mem_mb = round((info.get("memory_info") or type("", (), {"rss": 0})).rss / (1024 * 1024), 1)
                apps.append({
                    "name": pname,
                    "pid": info["pid"],
                    "cpu_percent": info.get("cpu_percent", 0),
                    "memory_mb": mem_mb,
                    "status": info.get("status", ""),
                })
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue

        # Sort by memory usage (top consumers first)
        apps.sort(key=lambda a: a["memory_mb"], reverse=True)
        return {
            "success": True,
            "total_apps": len(apps),
            "apps": apps[:30],
            "message": f"Found {len(apps)} running applications.",
        }

    @staticmethod
    def _action_close_application(params: Dict[str, Any]) -> Dict[str, Any]:
        name = params.get("name", "").strip().lower()
        if not name:
            return {"success": False, "error": "No application name provided."}

        killed = 0
        for proc in psutil.process_iter(["pid", "name"]):
            try:
                pname = (proc.info["name"] or "").lower()
                if name in pname:
                    proc.terminate()
                    killed += 1
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue

        if killed > 0:
            return {"success": True, "message": f"Closed {killed} instance(s) of '{name}'."}
        return {"success": False, "error": f"No running process found matching '{name}'."}

    @staticmethod
    def _action_get_system_info(params: Dict[str, Any]) -> Dict[str, Any]:
        info = {
            "os": f"{platform.system()} {platform.release()} {platform.version()}",
            "hostname": platform.node(),
            "cpu": platform.processor() or "Unknown CPU",
            "cpu_cores": psutil.cpu_count(logical=False),
            "cpu_threads": psutil.cpu_count(logical=True),
            "cpu_usage_percent": psutil.cpu_percent(interval=0.5),
            "ram_total_gb": round(psutil.virtual_memory().total / (1024 ** 3), 2),
            "ram_used_gb": round(psutil.virtual_memory().used / (1024 ** 3), 2),
            "ram_percent": psutil.virtual_memory().percent,
        }

        # Disk
        try:
            disk = psutil.disk_usage("/")
            info["disk_total_gb"] = round(disk.total / (1024 ** 3), 2)
            info["disk_used_gb"] = round(disk.used / (1024 ** 3), 2)
            info["disk_percent"] = disk.percent
        except Exception:
            pass

        # Battery
        try:
            battery = psutil.sensors_battery()
            if battery:
                info["battery_percent"] = battery.percent
                info["battery_plugged"] = battery.power_plugged
        except Exception:
            pass

        # GPU
        try:
            result = subprocess.run(
                ["nvidia-smi", "--query-gpu=name,memory.total,memory.used,temperature.gpu,utilization.gpu",
                 "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=5,
                creationflags=WIN_NO_WINDOW if sys.platform == "win32" else 0,
            )
            if result.returncode == 0 and result.stdout.strip():
                parts = result.stdout.strip().split(",")
                if len(parts) >= 5:
                    info["gpu_name"] = parts[0].strip()
                    info["gpu_vram_total_mb"] = int(parts[1].strip())
                    info["gpu_vram_used_mb"] = int(parts[2].strip())
                    info["gpu_temperature"] = float(parts[3].strip())
                    info["gpu_usage_percent"] = float(parts[4].strip())
        except Exception:
            pass

        return {
            "success": True,
            "system_info": info,
            "message": f"System: {info['os']} | CPU: {info['cpu_usage_percent']}% | RAM: {info['ram_percent']}%",
        }

    @staticmethod
    def _action_get_battery_status(params: Dict[str, Any]) -> Dict[str, Any]:
        try:
            battery = psutil.sensors_battery()
            if battery is None:
                return {"success": True, "message": "No battery detected (desktop PC).", "battery": None}
            return {
                "success": True,
                "battery": {
                    "percent": battery.percent,
                    "plugged_in": battery.power_plugged,
                    "time_remaining_minutes": round(battery.secsleft / 60, 1) if battery.secsleft > 0 else None,
                },
                "message": f"Battery: {battery.percent}% {'(Charging)' if battery.power_plugged else '(On Battery)'}",
            }
        except Exception as e:
            return {"success": False, "error": str(e)}

    @staticmethod
    def _action_set_volume(params: Dict[str, Any]) -> Dict[str, Any]:
        from app.windows_audio import set_volume
        try:
            level = set_volume(params.get("level", 50))
            return {"success": True, "message": f"Volume set to {level}%.", "level": level}
        except (OSError, ValueError, TypeError) as exc:
            return {"success": False, "error": f"Volume control failed: {exc}"}

    @staticmethod
    def _action_get_clipboard(params: Dict[str, Any]) -> Dict[str, Any]:
        # Windows, macOS and Linux (wl-clipboard, xclip or xsel). It said
        # "only supported on Windows" everywhere else.
        from app import everyday
        try:
            text = everyday.read_clipboard().strip()
        except Exception as e:  # noqa: BLE001
            return {"success": False, "error": str(e)}
        return {"success": True, "clipboard_text": text,
                "message": _preview("Clipboard: ", text, 100) if text else "The clipboard is empty."}

    @staticmethod
    def _action_set_clipboard(params: Dict[str, Any]) -> Dict[str, Any]:
        text = params.get("text", "").strip()
        if not text:
            return {"success": False, "error": "No text provided."}
        from app import everyday
        try:
            everyday.write_clipboard(text)
        except Exception as e:  # noqa: BLE001
            return {"success": False, "error": str(e)}
        return {"success": True, "message": _preview("Copied to clipboard: ", text, 50)}

    @staticmethod
    def _action_set_reminder(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        said = str(params.get("text", "")).strip()
        due = everyday.parse_when(said)
        if due is None:
            return {"success": False, "needs": "time",
                    "error": "When should I remind you? Say it with a time - "
                             "'in 10 minutes', 'at 5 pm' or 'kal subah 9 baje'."}
        what = everyday.reminder_text(said)
        item = everyday.reminders().add(what, due)
        return {"success": True, "reminder": item,
                "message": f"Okay - I'll remind you {everyday.describe_due(due)}: {what}."}

    @staticmethod
    def _action_list_reminders(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        items = everyday.reminders().pending()
        if not items:
            return {"success": True, "reminders": [], "message": "No reminders are waiting."}
        lines = [f"- {everyday.describe_due(datetime.fromisoformat(i['due']))}: {i['text']}" for i in items[:10]]
        return {"success": True, "reminders": items,
                "message": f"{len(items)} reminder{'s' if len(items) != 1 else ''} waiting:\n" + "\n".join(lines)}

    @staticmethod
    def _action_cancel_reminder(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        gone = everyday.reminders().cancel(str(params.get("id", "")))
        if not gone:
            return {"success": False, "error": "There is no reminder waiting to cancel."}
        return {"success": True, "message": f"Cancelled: {gone['text']}."}

    @staticmethod
    def _action_clipboard_history(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        if not everyday.clipboard_history.active and not everyday.clipboard_history.items:
            # Switched off in Settings: say so rather than turning it back on.
            return {"success": True, "items": [], "message":
                    "Clipboard history is off. Turn it on in Settings -> General."}
        items = everyday.clipboard_history.snapshot()
        if not items:
            note = everyday.clipboard_history.error or "Nothing copied since SMARAN started."
            return {"success": True, "items": [], "message": note}
        lines = [f"{n}. [{i['at']}] {_preview('', i['text'], 80)}" for n, i in enumerate(items[:15], 1)]
        return {"success": True, "items": items,
                "message": "Recently copied (passwords and keys are never kept):\n" + "\n".join(lines)}

    @staticmethod
    def _action_clear_clipboard_history(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        everyday.clipboard_history.clear()
        return {"success": True, "message": "Clipboard history cleared."}

    @staticmethod
    def _action_health_check(params: Dict[str, Any]) -> Dict[str, Any]:
        from app import everyday
        report = everyday.health_check()
        return {"success": True, "report": report, "message": everyday.health_message(report)}

    @staticmethod
    def _action_flush_dns(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd(["ipconfig", "/flushdns"])
            return {"success": success, "message": output or "DNS cache flushed."}
        return {"success": False, "error": "DNS flush only supported on Windows."}

    # ---- Media, window and input control --------------------------------

    @staticmethod
    def _send_keys(sequence: str, description: str) -> Dict[str, Any]:
        """Send a key sequence to the active desktop via WScript.Shell."""
        if sys.platform != "win32":
            return {"success": False, "error": f"{description} is only supported on Windows."}
        success, output = _run_host_cmd([
            "powershell", "-Command",
            f"(New-Object -ComObject WScript.Shell).SendKeys('{sequence}')",
        ])
        if success:
            return {"success": True, "message": description}
        return {"success": False, "error": output or f"{description} failed."}

    @staticmethod
    def _tap_media_key(vk: int, description: str, repeat: int = 1) -> Dict[str, Any]:
        """Press a media or volume key.

        These were going through SendKeys as "{VOLUME_UP}", "{MEDIA_NEXT_TRACK}"
        and so on. SendKeys has no such codes - its vocabulary is {TAB}, {F1},
        %{TAB} and the like - so every one of the six volume and media actions
        failed with "Value does not fall within the expected range" from
        PowerShell. They had presumably never worked.

        keybd_event takes the actual virtual key code, which is what these keys
        are. It also avoids starting a PowerShell process per keypress.
        """
        if sys.platform != "win32":
            return {"success": False, "error": f"{description} is only supported on Windows."}
        try:
            import ctypes

            user32 = ctypes.windll.user32
            KEYEVENTF_KEYUP = 0x0002
            for _ in range(max(1, repeat)):
                user32.keybd_event(vk, 0, 0, 0)
                user32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
            return {"success": True, "message": description}
        except Exception as exc:
            return {"success": False, "error": f"{description} failed: {exc}"}

    @staticmethod
    def _action_media_play_pause(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._tap_media_key(0xB3, "Toggled playback.")

    @staticmethod
    def _action_media_stop(params: Dict[str, Any]) -> Dict[str, Any]:
        """Stop, not toggle.

        Only play/pause existed, so "band karo" on a paused track started it
        playing again - the opposite of what was asked. 0xB2 is
        VK_MEDIA_STOP, which stops and stays stopped.
        """
        return DesktopAgent._tap_media_key(0xB2, "Stopped playback.")

    @staticmethod
    def _action_media_next(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._tap_media_key(0xB0, "Skipped to the next track.")

    @staticmethod
    def _action_media_previous(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._tap_media_key(0xB1, "Went back a track.")

    @staticmethod
    def _action_toggle_mute(params: Dict[str, Any]) -> Dict[str, Any]:
        from app.windows_audio import set_mute
        raw = params.get("muted")
        muted = None if raw is None else str(raw).lower() in {"true", "1", "yes"}
        try:
            actual = set_mute(muted)
            return {"success": True, "message": "Muted." if actual else "Unmuted.", "muted": actual}
        except OSError as exc:
            return {"success": False, "error": f"Mute control failed: {exc}"}

    @staticmethod
    def _action_volume_up(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._tap_media_key(0xAF, "Turned the volume up.", repeat=3)

    @staticmethod
    def _action_volume_down(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._tap_media_key(0xAE, "Turned the volume down.", repeat=3)

    @staticmethod
    def _action_minimize_all_windows(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "Showing the desktop is only supported on Windows."}
        success, output = _run_host_cmd([
            "powershell", "-Command",
            "(New-Object -ComObject Shell.Application).MinimizeAll()",
        ])
        return {"success": success, "message": "Minimised all windows." if success else "", "error": None if success else output}

    @staticmethod
    def _action_switch_window(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._send_keys("%{TAB}", "Switched window.")

    @staticmethod
    def _action_type_text(params: Dict[str, Any]) -> Dict[str, Any]:
        text = str(params.get("text", "")).strip()
        if not text:
            return {"success": False, "error": "No text was provided to type."}
        if sys.platform.startswith("linux"):
            if os.environ.get("XDG_SESSION_TYPE") == "wayland":
                return {"success": False, "error": "Typing into other applications needs an authorized desktop-control session on Wayland."}
            tool = shutil.which("xdotool")
            if not tool or not os.environ.get("DISPLAY"):
                return {"success": False, "error": "Typing requires an X11 desktop and installed xdotool."}
            result = subprocess.run([tool, "type", "--clearmodifiers", "--file", "-"],
                                    input=text, text=True, capture_output=True, timeout=15)
            return {"success": result.returncode == 0,
                    **({"message": "Text sent to the focused window."} if result.returncode == 0
                       else {"error": "The desktop rejected text input."})}
        if sys.platform == "win32":
            # Each character as itself (SendInput, KEYEVENTF_UNICODE). SendKeys
            # went through the keyboard layout and its state: asked for
            # "SMARAN computer use test" it typed "SMARAN computer USE TEST".
            try:
                _type_unicode(text)
                return {"success": True, "message": f"Typed: {text[:60]}"}
            except Exception as exc:  # noqa: BLE001 - SendKeys below still types
                logger.info("unicode typing failed, using SendKeys: %s", exc)
        # SendKeys treats these as control characters, so they are escaped.
        escaped = "".join("{" + char + "}" if char in "+^%~(){}[]" else char for char in text)
        escaped = escaped.replace("'", "''")
        result = DesktopAgent._send_keys(escaped, f"Typed: {text[:60]}")
        return result

    @staticmethod
    def _action_mouse_click(params: Dict[str, Any]) -> Dict[str, Any]:
        x = params.get("x")
        y = params.get("y")
        button = str(params.get("button", "left")).lower().strip()

        if sys.platform == "win32":
            user32 = ctypes.windll.user32
            if x is not None and y is not None:
                try:
                    ix, iy = int(x), int(y)
                    user32.SetCursorPos(ix, iy)
                except (ValueError, TypeError):
                    return {"success": False, "error": "Invalid x or y coordinates."}

            MOUSEEVENTF_LEFTDOWN = 0x0002
            MOUSEEVENTF_LEFTUP = 0x0004
            MOUSEEVENTF_RIGHTDOWN = 0x0008
            MOUSEEVENTF_RIGHTUP = 0x0010

            if button == "right":
                user32.mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0)
                user32.mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0)
                return {"success": True, "message": "Right click dispatched.", "button": "right"}
            elif button in ("double", "double_click"):
                user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
                time.sleep(0.05)
                user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
                return {"success": True, "message": "Double click dispatched.", "button": "double"}
            else:
                user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
                return {"success": True, "message": "Click dispatched.", "button": "left"}

        elif sys.platform.startswith("linux"):
            if os.environ.get("XDG_SESSION_TYPE") == "wayland":
                return {"success": False, "error": "Mouse control requires an authorized desktop-control session on Wayland."}
            tool = shutil.which("xdotool")
            if not tool or not os.environ.get("DISPLAY"):
                return {"success": False, "error": "Mouse control requires an X11 desktop and installed xdotool."}

            if x is not None and y is not None:
                subprocess.run([tool, "mousemove", str(int(x)), str(int(y))], check=False)

            btn_arg = "3" if button == "right" else "1"
            if button in ("double", "double_click"):
                cmd = [tool, "click", "--repeat", "2", "--delay", "50", "1"]
            else:
                cmd = [tool, "click", btn_arg]
            res = subprocess.run(cmd, capture_output=True, timeout=5)
            return {"success": res.returncode == 0, "button": button, "message": f"{button.capitalize()} clicked via xdotool."}

        return {"success": False, "error": f"Mouse click is not supported on {sys.platform}."}

    @staticmethod
    def _action_mouse_scroll(params: Dict[str, Any]) -> Dict[str, Any]:
        delta = params.get("delta", -120)
        try:
            idelta = int(delta)
        except (ValueError, TypeError):
            idelta = -120

        if sys.platform == "win32":
            MOUSEEVENTF_WHEEL = 0x0800
            ctypes.windll.user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, idelta, 0)
            direction = "up" if idelta > 0 else "down"
            return {"success": True, "message": f"Scrolled {direction}.", "delta": idelta}

        elif sys.platform.startswith("linux"):
            if os.environ.get("XDG_SESSION_TYPE") == "wayland":
                return {"success": False, "error": "Mouse scrolling requires an authorized desktop-control session on Wayland."}
            tool = shutil.which("xdotool")
            if not tool or not os.environ.get("DISPLAY"):
                return {"success": False, "error": "Mouse scrolling requires an X11 desktop and installed xdotool."}
            btn = "4" if idelta > 0 else "5"
            clicks = max(1, abs(idelta) // 120)
            res = subprocess.run([tool, "click", "--repeat", str(clicks), btn], capture_output=True, timeout=5)
            return {"success": res.returncode == 0, "message": f"Scrolled {clicks} units."}

        return {"success": False, "error": f"Mouse scroll is not supported on {sys.platform}."}

    @staticmethod
    def _action_read_screen_state(params: Dict[str, Any]) -> Dict[str, Any]:
        state = {
            "platform": sys.platform,
            "cursor": None,
            "screen_size": None,
            "active_window": None,
            "open_windows_count": 0,
        }
        if sys.platform == "win32":
            from ctypes import wintypes
            user32 = ctypes.windll.user32

            w = user32.GetSystemMetrics(0)
            h = user32.GetSystemMetrics(1)
            state["screen_size"] = {"width": w, "height": h}

            class POINT(ctypes.Structure):
                _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG)]
            pt = POINT()
            if user32.GetCursorPos(ctypes.byref(pt)):
                state["cursor"] = {"x": pt.x, "y": pt.y}

            hwnd = user32.GetForegroundWindow()
            if hwnd:
                length = user32.GetWindowTextLengthW(hwnd)
                buff = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buff, length + 1)
                rect = wintypes.RECT()
                user32.GetWindowRect(hwnd, ctypes.byref(rect))
                state["active_window"] = {
                    "hwnd": hwnd,
                    "title": buff.value,
                    "bounds": {
                        "left": rect.left, "top": rect.top,
                        "right": rect.right, "bottom": rect.bottom,
                        "width": rect.right - rect.left, "height": rect.bottom - rect.top,
                    },
                }

            try:
                open_wins = DesktopAgent._get_open_windows()
                state["open_windows_count"] = len(open_wins)
                state["open_windows"] = [w.get("title") for w in open_wins[:15] if w.get("title")]
            except Exception:
                pass

            return {
                "success": True,
                "state": state,
                "message": f"Screen: {w}x{h}, Active: {state['active_window']['title'] if state['active_window'] else 'None'}",
            }

        elif sys.platform.startswith("linux"):
            if os.environ.get("XDG_SESSION_TYPE") == "wayland":
                return {
                    "success": True,
                    "state": {
                        "platform": "linux",
                        "display_server": "wayland",
                        "note": "Detailed UI coordinates restricted by Wayland security policy.",
                    },
                }
            tool = shutil.which("xdotool")
            if tool and os.environ.get("DISPLAY"):
                res = subprocess.run([tool, "getactivewindow", "getwindowname"], capture_output=True, text=True, timeout=5)
                active_title = res.stdout.strip() if res.returncode == 0 else "Unknown"
                res_cur = subprocess.run([tool, "getmouselocation"], capture_output=True, text=True, timeout=5)
                cur_text = res_cur.stdout.strip() if res_cur.returncode == 0 else ""
                state["active_window"] = {"title": active_title}
                state["raw_cursor"] = cur_text
                return {"success": True, "state": state, "message": f"Active window: {active_title}"}
            return {"success": True, "state": state, "message": "Linux X11 state inspection without xdotool."}

        return {"success": False, "error": f"Screen state inspection not supported on {sys.platform}."}

    @staticmethod
    def _action_take_device_control(params: Dict[str, Any]) -> Dict[str, Any]:
        token = control_session.begin("User activated device control", actor="user")
        screen_res = DesktopAgent._action_read_screen_state({})
        state = screen_res.get("state") or {}
        act_win = state.get("active_window") or {}
        win_title = act_win.get("title") or "Active Desktop"
        scr = state.get("screen_size") or {}
        w = scr.get("width", "")
        h = scr.get("height", "")
        dims = f"{w}x{h}" if w and h else "Display Active"
        return {
            "success": True,
            "session_token": token,
            "state": state,
            "message": f"Device control taken. I have active control of your system ({dims}, Active Window: '{win_title}'). I am ready for your commands: launch apps, click, scroll, type, browse, manage files, adjust volume, or execute system tasks.",
        }

    @staticmethod
    def _action_press_key(params: Dict[str, Any]) -> Dict[str, Any]:
        raw_key = str(params.get("key", "")).lower().strip()
        VK_MAP = {
            "enter": 0x0D,
            "return": 0x0D,
            "esc": 0x1B,
            "escape": 0x1B,
            "space": 0x20,
            "tab": 0x09,
            "backspace": 0x08,
            "up": 0x26,
            "down": 0x28,
            "left": 0x25,
            "right": 0x27,
            "win": 0x5B,
            "windows": 0x5B,
        }
        vk = VK_MAP.get(raw_key)
        if not vk:
            return {"success": False, "error": f"Unsupported or unspecified key: '{raw_key}'."}
        if sys.platform == "win32":
            user32 = ctypes.windll.user32
            KEYEVENTF_KEYUP = 0x0002
            user32.keybd_event(vk, 0, 0, 0)
            time.sleep(0.04)
            user32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
            return {"success": True, "message": f"Pressed {raw_key} key.", "key": raw_key}
        elif sys.platform.startswith("linux"):
            tool = shutil.which("xdotool")
            if tool and os.environ.get("DISPLAY"):
                res = subprocess.run([tool, "key", raw_key], capture_output=True, timeout=5)
                return {"success": res.returncode == 0, "message": f"Pressed {raw_key} via xdotool.", "key": raw_key}
            return {"success": False, "error": "xdotool is required on Linux to simulate key press."}
        return {"success": False, "error": f"Key press not supported on {sys.platform}."}

    @staticmethod
    def _action_get_time(params: Dict[str, Any]) -> Dict[str, Any]:
        now = datetime.now()
        return {
            "success": True,
            "message": now.strftime("It is %I:%M %p on %A, %d %B %Y."),
            "iso": now.isoformat(timespec="seconds"),
        }

    @staticmethod
    def _action_list_drives(params: Dict[str, Any]) -> Dict[str, Any]:
        try:
            import psutil
            entries = []
            for part in psutil.disk_partitions(all=False):
                try:
                    usage = psutil.disk_usage(part.mountpoint)
                except (PermissionError, OSError):
                    continue
                entries.append(
                    f"{part.device.rstrip(chr(92))} "
                    f"{usage.free / 1024 ** 3:.0f} GB free of {usage.total / 1024 ** 3:.0f} GB"
                )
            if not entries:
                return {"success": False, "error": "No readable drives were found."}
            return {"success": True, "message": "; ".join(entries), "drives": entries}
        except Exception as exc:  # noqa: BLE001
            return {"success": False, "error": f"Drive list failed: {exc}"}

    @staticmethod
    def _action_get_network_info(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd([
                "powershell", "-Command",
                "Get-NetConnectionProfile | Select-Object -First 1 -ExpandProperty Name",
            ])
            name = (output or "").strip()
            if success and name:
                return {"success": True, "message": f"Connected to {name}.", "network": name}
            return {"success": False, "error": "No active network connection was reported."}
        return {"success": False, "error": "Network status is only supported on Windows."}

    @staticmethod
    def _action_create_note(params: Dict[str, Any]) -> Dict[str, Any]:
        text = str(params.get("text", "")).strip()
        if not text:
            return {"success": False, "error": "The note is empty."}
        raw_name = str(params.get("name", "")).strip() or f"note-{datetime.now():%Y%m%d-%H%M%S}"
        safe_name = re.sub(r"[^A-Za-z0-9 _-]", "", raw_name)[:60] or "note"
        target = Path.home() / "Documents" / f"{safe_name}.txt"
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
            return {"success": True, "message": f"Saved the note to {target.name} in Documents.", "path": str(target)}
        except OSError as exc:
            return {"success": False, "error": f"The note could not be saved: {exc}"}

    # Power, on every desktop SMARAN ships for. Windows was the only one, so
    # "restart the computer" on Linux answered "only supported on Windows" -
    # on the platform the packages are now built for. The POSIX commands run
    # without a shell: _run_host_cmd's shell=True with a list would run only
    # the first word there.
    #
    # Shutdown and restart keep a delay everywhere, so "cancel shutdown" has
    # time to work. Linux's shutdown counts in whole minutes; one is the least.

    @staticmethod
    def _action_sleep_computer(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"])
        elif sys.platform == "darwin":
            success, output = _run_host_cmd(["pmset", "sleepnow"], shell=False)
        else:
            success, output = _run_host_cmd(["systemctl", "suspend"], shell=False)
        return {"success": success, "message": "Going to sleep." if success else "", "error": None if success else output}

    @staticmethod
    def _action_restart_computer(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd(["shutdown", "/r", "/t", "15"])
            wait = "15 seconds"
        elif sys.platform == "darwin":
            success, output = _run_host_cmd(
                ["osascript", "-e", 'tell application "System Events" to restart'], shell=False)
            return {"success": success, "message": "Restarting now." if success else "",
                    "error": None if success else output}
        else:
            success, output = _run_host_cmd(["shutdown", "-r", "+1"], shell=False)
            wait = "a minute"
        return {
            "success": success,
            "message": f"Restarting in {wait}. Say 'cancel shutdown' to stop it." if success else "",
            "error": None if success else output,
        }

    @staticmethod
    def _action_shutdown_computer(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd(["shutdown", "/s", "/t", "15"])
            wait = "15 seconds"
        elif sys.platform == "darwin":
            success, output = _run_host_cmd(
                ["osascript", "-e", 'tell application "System Events" to shut down'], shell=False)
            return {"success": success, "message": "Shutting down now." if success else "",
                    "error": None if success else output}
        else:
            success, output = _run_host_cmd(["shutdown", "-h", "+1"], shell=False)
            wait = "a minute"
        return {
            "success": success,
            "message": f"Shutting down in {wait}. Say 'cancel shutdown' to stop it." if success else "",
            "error": None if success else output,
        }

    @staticmethod
    def _action_cancel_shutdown(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform == "win32":
            success, output = _run_host_cmd(["shutdown", "/a"])
        elif sys.platform == "darwin":
            return {"success": False, "error": "A Mac restarts at once; there is nothing to cancel."}
        else:
            success, output = _run_host_cmd(["shutdown", "-c"], shell=False)
        # Cancelling fails harmlessly when nothing is scheduled; say so plainly.
        if not success:
            return {"success": True, "message": "There was no shutdown waiting to be cancelled."}
        return {"success": True, "message": "Cancelled the pending shutdown."}

    @staticmethod
    def _action_check_updates(params: Dict[str, Any]) -> Dict[str, Any]:
        """Open the system's own updater, checking. Nothing is installed from here."""
        try:
            if sys.platform == "win32":
                # The "-action" page starts a check as it opens.
                os.startfile("ms-settings:windowsupdate-action")  # type: ignore[attr-defined]
                return {"success": True, "message": "Opened Windows Update. It's checking for updates now."}
            if sys.platform == "darwin":
                success, output = _run_host_cmd(
                    ["open", "x-apple.systempreferences:com.apple.preferences.softwareupdate"], shell=False)
                return {"success": success, "message": "Opened Software Update." if success else "",
                        "error": None if success else output}
            # Linux: whichever graphical updater this desktop has.
            for cmd in (["gnome-software", "--mode=updates"], ["plasma-discover", "--mode", "update"],
                        ["update-manager"], ["mintupdate"]):
                if shutil.which(cmd[0]):
                    subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                     start_new_session=True)
                    return {"success": True, "message": "Opened the software updater. It will check for updates."}
            return {"success": False, "error": "No graphical updater was found on this system."}
        except OSError as exc:
            return {"success": False, "error": f"The updater could not be opened: {exc}"}

    # ---- Information ----

    @staticmethod
    def _action_get_weather(params: Dict[str, Any]) -> Dict[str, Any]:
        """wttr.in is free and needs no key, which keeps this action zero-cost."""
        import urllib.parse
        import urllib.request

        city = str(params.get("city") or "").strip()
        path = urllib.parse.quote(city) if city else ""
        url = f"https://wttr.in/{path}?format=%l:+%C,+%t+(feels+%f),+humidity+%h,+wind+%w"
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
            with urllib.request.urlopen(request, timeout=12) as response:
                summary = response.read().decode("utf-8", errors="replace").strip()
        except Exception as exc:
            return {"success": False, "error": f"The weather service could not be reached: {exc}"}
        if not summary or "Unknown location" in summary:
            return {"success": False, "error": f"No weather was found for '{city or 'this location'}'."}
        return {"success": True, "message": summary, "data": {"summary": summary}}

    @staticmethod
    def _action_get_public_ip(params: Dict[str, Any]) -> Dict[str, Any]:
        import urllib.request

        try:
            with urllib.request.urlopen("https://api.ipify.org", timeout=10) as response:
                address = response.read().decode("ascii", errors="replace").strip()
        except Exception as exc:
            return {"success": False, "error": f"The public IP could not be looked up: {exc}"}
        return {"success": True, "message": f"Your public IP address is {address}.", "data": {"ip": address}}

    @staticmethod
    def _action_ping_host(params: Dict[str, Any]) -> Dict[str, Any]:
        host = str(params.get("host") or "").strip()
        if not host:
            return {"success": False, "error": "Which host should be pinged?"}
        # Only a hostname or IP, never shell metacharacters.
        if not re.fullmatch(r"[A-Za-z0-9._:-]+", host):
            return {"success": False, "error": "That does not look like a hostname or IP address."}
        count_flag = "-n" if sys.platform == "win32" else "-c"
        success, output = _run_host_cmd(["ping", count_flag, "4", host], shell=False, timeout=25)
        if not success:
            return {"success": False, "error": f"{host} did not answer."}
        times = re.findall(r"time[=<]\s*(\d+)\s*ms", output, re.I)
        if times:
            average = sum(int(value) for value in times) / len(times)
            return {
                "success": True,
                "message": f"{host} replied {len(times)} times, averaging {average:.0f} ms.",
                "data": {"host": host, "replies": len(times), "avg_ms": round(average)},
            }
        return {"success": True, "message": f"{host} is reachable.", "data": {"host": host}}

    @staticmethod
    def _action_list_wifi_networks(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        success, output = _run_host_cmd(["netsh", "wlan", "show", "networks"], shell=False, timeout=20)
        if not success:
            return {"success": False, "error": "The wireless networks could not be listed."}
        names = [match.strip() for match in re.findall(r"^SSID\s+\d+\s*:\s*(.+)$", output, re.M) if match.strip()]
        if not names:
            return {"success": True, "message": "No wireless networks are in range.", "data": {"networks": []}}
        listed = ", ".join(names[:10])
        return {
            "success": True,
            "message": f"{len(names)} networks in range: {listed}.",
            "data": {"networks": names},
        }

    @staticmethod
    def _action_get_uptime(params: Dict[str, Any]) -> Dict[str, Any]:
        seconds = int(time.time() - psutil.boot_time())
        days, remainder = divmod(seconds, 86400)
        hours, remainder = divmod(remainder, 3600)
        minutes = remainder // 60
        parts = []
        if days:
            parts.append(f"{days} day{'s' if days != 1 else ''}")
        if hours:
            parts.append(f"{hours} hour{'s' if hours != 1 else ''}")
        parts.append(f"{minutes} minute{'s' if minutes != 1 else ''}")
        phrase = ", ".join(parts)
        booted = datetime.fromtimestamp(psutil.boot_time()).strftime("%d %b %Y at %H:%M")
        return {
            "success": True,
            "message": f"This machine has been up for {phrase}, since {booted}.",
            "data": {"uptime_seconds": seconds, "booted_at": booted},
        }

    @staticmethod
    def _action_list_installed_apps(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        # The registry uninstall keys are far faster than Get-WmiObject here.
        script = (
            "Get-ItemProperty "
            "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*, "
            "HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* "
            "| Where-Object { $_.DisplayName } "
            "| Select-Object -ExpandProperty DisplayName"
        )
        success, output = _run_host_cmd(["powershell", "-NoProfile", "-Command", script], shell=False, timeout=45)
        if not success:
            return {"success": False, "error": "The installed programs could not be listed."}
        names = sorted({line.strip() for line in output.splitlines() if line.strip()})
        return {
            "success": True,
            "message": f"{len(names)} programs are installed.",
            "data": {"apps": names},
        }

    @staticmethod
    def _action_list_startup_apps(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        script = "Get-CimInstance Win32_StartupCommand | Select-Object -ExpandProperty Name"
        success, output = _run_host_cmd(["powershell", "-NoProfile", "-Command", script], shell=False, timeout=30)
        if not success:
            return {"success": False, "error": "The startup programs could not be listed."}
        names = sorted({line.strip() for line in output.splitlines() if line.strip()})
        if not names:
            return {"success": True, "message": "Nothing is set to launch at startup.", "data": {"apps": []}}
        return {
            "success": True,
            "message": f"{len(names)} programs launch at startup: {', '.join(names[:10])}.",
            "data": {"apps": names},
        }

    # ---- System panels ----

    @staticmethod
    def _open_shell_target(command: List[str], label: str) -> Dict[str, Any]:
        success, output = _run_host_cmd(command)
        return {
            "success": success,
            "message": f"Opened {label}." if success else "",
            "error": None if success else output,
        }

    @staticmethod
    def _action_open_task_manager(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._open_shell_target(["taskmgr.exe"], "Task Manager")

    @staticmethod
    def _action_open_settings(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._open_shell_target(["start", "ms-settings:"], "Windows Settings")

    @staticmethod
    def _action_open_control_panel(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._open_shell_target(["control.exe"], "Control Panel")

    @staticmethod
    def _action_open_device_manager(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._open_shell_target(["devmgmt.msc"], "Device Manager")

    @staticmethod
    def _action_open_snipping_tool(params: Dict[str, Any]) -> Dict[str, Any]:
        return DesktopAgent._open_shell_target(["start", "ms-screenclip:"], "the Snipping Tool")

    # ---- Files ----

    @staticmethod
    def _action_zip_folder(params: Dict[str, Any]) -> Dict[str, Any]:
        target = _safe_path(str(params.get("path") or ""))
        if not target.is_dir():
            return {"success": False, "error": f"'{target}' is not a folder."}
        if not _is_safe_path(target):
            return {"success": False, "error": "That folder is outside the areas this agent may touch."}
        archive = shutil.make_archive(str(target), "zip", root_dir=str(target))
        size = Path(archive).stat().st_size
        return {
            "success": True,
            "message": f"Compressed {target.name} to {Path(archive).name} ({_human_size(size)}).",
            "data": {"archive": archive},
        }

    @staticmethod
    def _action_unzip_file(params: Dict[str, Any]) -> Dict[str, Any]:
        archive = _safe_path(str(params.get("path") or ""))
        if not archive.is_file() or archive.suffix.lower() != ".zip":
            return {"success": False, "error": f"'{archive}' is not a .zip file."}
        if not _is_safe_path(archive):
            return {"success": False, "error": "That file is outside the areas this agent may touch."}
        destination = archive.with_suffix("")
        destination.mkdir(exist_ok=True)
        shutil.unpack_archive(str(archive), str(destination))
        count = sum(1 for _ in destination.rglob("*") if _.is_file())
        return {
            "success": True,
            "message": f"Extracted {count} files into {destination.name}.",
            "data": {"destination": str(destination), "files": count},
        }

    @staticmethod
    def _action_read_text_file(params: Dict[str, Any]) -> Dict[str, Any]:
        target = _safe_path(str(params.get("path") or ""))
        if not target.is_file():
            return {"success": False, "error": f"'{target}' is not a file."}
        if not _is_safe_path(target):
            return {"success": False, "error": "That file is outside the areas this agent may read."}
        if target.stat().st_size > 2 * 1024 * 1024:
            return {"success": False, "error": "That file is too large to read out (over 2 MB)."}
        try:
            text = target.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            return {"success": False, "error": f"That file could not be read: {exc}"}
        return {
            "success": True,
            "message": text[:4000],
            "data": {"path": str(target), "characters": len(text)},
        }

    # ---- Appearance & preferences ----

    @staticmethod
    def _action_set_wallpaper(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        image = _safe_path(str(params.get("path") or ""))
        if not image.is_file():
            return {"success": False, "error": f"'{image}' is not an image file."}
        if image.suffix.lower() not in {".jpg", ".jpeg", ".png", ".bmp"}:
            return {"success": False, "error": "Only JPG, PNG and BMP images can be used as wallpaper."}
        # SPI_SETDESKWALLPAPER = 20; the flags write the change through and notify shells.
        changed = ctypes.windll.user32.SystemParametersInfoW(20, 0, str(image), 3)
        if not changed:
            return {"success": False, "error": "Windows refused the wallpaper change."}
        return {"success": True, "message": f"Wallpaper set to {image.name}."}

    @staticmethod
    def _action_toggle_dark_mode(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        import winreg

        key_path = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_READ | winreg.KEY_WRITE) as key:
                current, _ = winreg.QueryValueEx(key, "AppsUseLightTheme")
                new_value = 0 if current else 1
                winreg.SetValueEx(key, "AppsUseLightTheme", 0, winreg.REG_DWORD, new_value)
                winreg.SetValueEx(key, "SystemUsesLightTheme", 0, winreg.REG_DWORD, new_value)
        except OSError as exc:
            return {"success": False, "error": f"The theme could not be changed: {exc}"}
        return {
            "success": True,
            "message": "Switched to light mode." if new_value else "Switched to dark mode.",
            "data": {"light_mode": bool(new_value)},
        }

    @staticmethod
    def _action_set_launch_at_startup(params: Dict[str, Any]) -> Dict[str, Any]:
        if sys.platform != "win32":
            return {"success": False, "error": "This is only supported on Windows."}
        raw = params.get("enabled", True)
        enabled = raw if isinstance(raw, bool) else str(raw).strip().lower() not in {"false", "0", "no", "off"}

        startup = Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
        shortcut = startup / "SMARAN.AI.lnk"

        if not enabled:
            if shortcut.exists():
                shortcut.unlink()
                return {"success": True, "message": "SMARAN.AI will no longer start with Windows."}
            return {"success": True, "message": "SMARAN.AI was already not starting with Windows."}

        # sys.executable is the packaged .exe in a frozen build and the Python
        # interpreter otherwise; only the former is worth pinning to startup.
        target = Path(sys.executable)
        if not getattr(sys, "frozen", False):
            return {
                "success": False,
                "error": "Launch at startup is available in the installed desktop build, not when running from source.",
            }
        script = (
            "$s = (New-Object -ComObject WScript.Shell).CreateShortcut('" + str(shortcut) + "'); "
            "$s.TargetPath = '" + str(target) + "'; "
            "$s.WorkingDirectory = '" + str(target.parent) + "'; "
            "$s.Save()"
        )
        success, output = _run_host_cmd(["powershell", "-NoProfile", "-Command", script], shell=False, timeout=20)
        if not success:
            return {"success": False, "error": f"The startup shortcut could not be created: {output}"}
        return {"success": True, "message": "SMARAN.AI will now start with Windows."}


# ---------------------------------------------------------------------------
# Intent Detection — Maps natural language to desktop actions
# ---------------------------------------------------------------------------

_EVERYDAY_INTENTS = [
    (re.compile(r"\b(?:list|show|my|what\s+are\s+my)\s+reminders\b|\breminders?\s+(?:dikhao|batao|kya\s+hai)\b", re.I), "list_reminders"),
    (re.compile(r"\bcancel\s+(?:the\s+|my\s+)?(?:next\s+)?reminder\b|\breminder\s+(?:cancel|hatao|band)\b", re.I), "cancel_reminder"),
    (re.compile(r"\bclear\s+(?:the\s+)?clipboard\s+history\b|\bclipboard\s+history\s+(?:clear|saaf|hatao)\b", re.I), "clear_clipboard_history"),
    (re.compile(r"\bclipboard\s+history\b|\bwhat\s+(?:did\s+i|have\s+i)\s+copied?\b|\bmaine\s+kya\s+copy\s+kiya\b", re.I), "clipboard_history"),
    (re.compile(r"\b(?:why\s+is\s+(?:my\s+)?(?:pc|computer|laptop|system)\s+(?:so\s+)?(?:slow|lagging|hanging))\b"
                r"|\b(?:pc|computer|laptop|system)\s+(?:slow|hang|lag)\s+(?:kyu|kyon|kyun)\b"
                r"|\b(?:health\s+check|check\s+(?:my\s+)?(?:pc|computer|system)\s+health)\b", re.I), "health_check"),
]

INTENT_PATTERNS: List[Tuple[re.Pattern, str, Dict[str, str]]] = [
    # Disabling startup must precede the positive pattern it contains.
    (re.compile(r"\b(?:don'?t|do not|mat)\s+(?:start|launch|chalao)\s+(?:smaran\s*)?(?:ai\s*)?(?:with|at|pe|par)\s+(?:windows\s+)?startup\b", re.I), "set_launch_at_startup", {"enabled": "false"}),
    # YouTube Channels & Creators
    (re.compile(r"^(.+?)\s+(?:youtube\s+)?(?:channel|चैनल)\s+(?:(?:ko|को)\s+)?(?:kholo|khol\s+do|open\s+karo|open|chalu\s+karo)\b", re.I), "open_youtube_channel", {"channel": "$1"}),
    (re.compile(r"(?:open|kholo|chalu\s+karo)\s+(?:the\s+)?(?:youtube\s+)?(?:channel|चैनल)\s+(?:of\s+|named?\s+)?(.+)", re.I), "open_youtube_channel", {"channel": "$1"}),
    (re.compile(r"(?:open|kholo)\s+(.+?)\s+youtube\s+channel", re.I), "open_youtube_channel", {"channel": "$1"}),
    # YouTube Search & Videos
    # Both orders, because people use both.
    #
    # These two required "youtube" before the thing to play: "play on youtube
    # X", or "youtube par X chalao". Hinglish normally puts the subject first -
    # "ganpati bappa song youtube par play karo" - and English often puts the
    # site last - "play ganpati bappa on youtube". Neither matched, so the
    # request fell through to the plain open-youtube rule below and the user
    # got the home page with nothing searched and nothing playing.
    #
    # Ordered longest-intent-first: the subject-first form has to be tried
    # before the bare "open youtube" rule can claim the sentence.
    (re.compile(
        r"^(?:hey\s+\w+[,\s]+)?(.+?)\s+(?:ko\s+)?(?:youtube|यूट्यूब)\s*(?:pe|par|pr|mein|mai|me|on)?\s*"
        r"(?:pe|par|me)?\s*(?:play|chalao|chala\s*do|bajao|baja\s*do|lagao|laga\s*do|search|dhundo|dikhao|kholo)"
        r"(?:\s+(?:karo|kar\s*do|do|dijiye|de))?\s*$",
        re.I), "search_youtube", {"query": "$1"}),
    (re.compile(
        r"(?:play|chalao|bajao|lagao|search|find|dhundo|dikhao|open|kholo)\s+(?:the\s+|koi\s+)?(.+?)"
        r"\s+(?:on|pe|par|mein)\s+(?:youtube|यूट्यूब)\s*(?:karo|kar\s*do|do)?\s*$",
        re.I), "search_youtube", {"query": "$1"}),
    (re.compile(r"(?:open|play|search|chalao|kholo|dikhao)\s+(?:on\s+)?youtube\s+(.+)", re.I), "search_youtube", {"query": "$1"}),
    (re.compile(r"youtube\s+(?:pe|par|par|mein|mai)\s+(.+?)(?:\s+(?:chalao|play|search|kholo|dikhao))", re.I), "search_youtube", {"query": "$1"}),
    (re.compile(r"(?:open|kholo|start)\s+youtube", re.I), "open_website", {"name": "youtube"}),

    # Instagram
    (re.compile(r"(?:open|kholo)\s+instagram", re.I), "open_website", {"name": "instagram"}),

    # Gmail / Email
    (re.compile(r"(?:compose|send|write|likho|bhejo)\s+(?:an?\s+)?(?:email|mail|gmail)\s+(?:to\s+)?(\S+@\S+)(?:\s+(?:subject|about|regarding)\s+(.+?))?(?:\s+(?:body|message|content)\s+(.+))?$", re.I), "compose_email", {"to": "$1", "subject": "$2", "body": "$3"}),
    (re.compile(r"(?:open|kholo)\s+(?:gmail|email|mail)", re.I), "open_website", {"name": "gmail"}),

    # Social media
    (re.compile(r"(?:open|kholo)\s+(?:facebook|fb)", re.I), "open_website", {"name": "facebook"}),
    (re.compile(r"(?:open|kholo)\s+(?:twitter|x\.com)", re.I), "open_website", {"name": "twitter"}),
    (re.compile(r"(?:open|kholo)\s+linkedin", re.I), "open_website", {"name": "linkedin"}),
    (re.compile(r"(?:open|kholo)\s+reddit", re.I), "open_website", {"name": "reddit"}),
    (re.compile(r"(?:open|kholo)\s+github", re.I), "open_website", {"name": "github"}),
    (re.compile(r"(?:open|kholo)\s+whatsapp", re.I), "open_website", {"name": "whatsapp web"}),
    (re.compile(r"(?:open|kholo)\s+(?:netflix|hotstar|spotify|amazon|flipkart)", re.I), "open_website", {"name": "$0"}),

    # Applications
    (re.compile(r"(?:open|kholo|launch|start|chalao)\s+(?:vs\s*code|vscode|visual\s+studio\s+code)", re.I), "open_application", {"name": "vscode"}),
    (re.compile(r"(?:open|kholo|launch|start)\s+(?:chrome|brave|edge|firefox)", re.I), "open_application", {"name": "$0"}),
    (re.compile(r"(?:open|kholo|launch|start)\s+(?:notepad|calculator|calc|paint|terminal|cmd|powershell)", re.I), "open_application", {"name": "$0"}),
    (re.compile(r"(?:open|kholo|launch|start)\s+(?:task\s*manager)", re.I), "open_application", {"name": "task manager"}),
    (re.compile(r"(?:open|kholo|launch|start)\s+(?:file\s*explorer|explorer|my\s*computer)", re.I), "open_application", {"name": "file explorer"}),
    (re.compile(r"(?:open|kholo|launch|start)\s+settings", re.I), "open_application", {"name": "settings"}),

    # The same applications, said the way Hindi and Hinglish put it: the verb
    # last. Every pattern above needs the verb first, so "Chrome kholo" - which
    # is how the owner actually speaks - matched nothing and fell through to
    # ordinary conversation, while "open Chrome" worked.
    (re.compile(r"\b(?:vs\s*code|vscode|visual\s+studio\s+code)\s+(?:kholo|khol\s+do|chalu\s+karo|start\s+karo|open\s+karo)\b", re.I), "open_application", {"name": "vscode"}),
    (re.compile(r"\b(chrome|brave|edge|firefox|notepad|calculator|calc|paint|terminal|cmd|powershell)\s+(?:kholo|khol\s+do|chalu\s+karo|start\s+karo|open\s+karo)\b", re.I), "open_application", {"name": "$1"}),
    (re.compile(r"\b(?:task\s*manager)\s+(?:kholo|khol\s+do|chalu\s+karo|open\s+karo)\b", re.I), "open_application", {"name": "task manager"}),
    (re.compile(r"\b(?:file\s*explorer|explorer|my\s*computer)\s+(?:kholo|khol\s+do|open\s+karo)\b", re.I), "open_application", {"name": "file explorer"}),
    (re.compile(r"\bsettings\s+(?:kholo|khol\s+do|open\s+karo)\b", re.I), "open_application", {"name": "settings"}),

    # Folders
    (re.compile(r"(?:open|kholo|show|dikhao)\s+(?:my\s+)?(?:desktop|downloads?|documents?|pictures?|videos?|music)\s*(?:folder)?", re.I), "open_folder", {"path": "$0"}),
    (re.compile(r"(?:open|kholo)\s+folder\s+(.+)", re.I), "open_folder", {"path": "$1"}),

    # File operations
    (re.compile(r"(?:list|show|dikhao|batao)\s+(?:all\s+)?files?\s+(?:in|of|inside)\s+(.+)", re.I), "list_files", {"path": "$1"}),
    (re.compile(r"(?:search|find|dhundho|khojo)\s+(?:for\s+)?(?:file|files?)\s+(?:named?\s+)?(.+?)(?:\s+(?:in|inside|from)\s+(.+))?$", re.I), "search_files", {"query": "$1", "path": "$2"}),
    (re.compile(r"(?:create|make|banao)\s+(?:a\s+)?(?:new\s+)?folder\s+(?:named?\s+)?(.+)", re.I), "create_folder", {"path": "$1"}),
    (re.compile(r"(?:delete|remove|hatao|mitao)\s+(?:this\s+)?file\s+(.+)", re.I), "delete_file", {"path": "$1"}),
    (re.compile(r"(?:delete|remove|hatao|mitao)\s+(?:this\s+)?folder\s+(.+)", re.I), "delete_folder", {"path": "$1"}),
    (re.compile(r"(?:rename)\s+(.+?)\s+(?:to|as)\s+(.+)", re.I), "rename_file", {"old_path": "$1", "new_name": "$2"}),

    # System
    (re.compile(r"(?:empty|clear|khali\s+karo|saaf\s+karo)\s+(?:the\s+)?recycle\s*bin", re.I), "empty_recycle_bin", {}),
    # The same sentences, the other way round.
    #
    # Each rule below was written for one word order and only that one. Twenty
    # of twenty-seven ordinary commands reached nothing: "screenshot lo" failed
    # because the verb had to come first, "lock karo" because a noun had to
    # follow, "kitna battery hai" because the question word had to come after
    # "battery". Every action they name already existed and worked - there was
    # simply no sentence that arrived at it.
    #
    # These sit above the originals rather than replacing them, so the orders
    # that already worked keep working.
    (re.compile(r"^(?:please\s+)?(?:screenshot|screen\s*shot)\s*(?:lo|le\s*lo|liya|karo|kar\s*do|please)?[.!?]*$"
                r"|^(?:screen\s*capture|capture\s*screen)\s*(?:karo|kar\s*do|lo)?[.!?]*$",
                re.I), "take_screenshot", {}),
    (re.compile(r"^(?:please\s+)?(?:computer|pc|laptop|screen)?\s*lock\s*(?:karo|kar\s*do|do|kardo)[.!?]*$"
                r"|^(?:please\s+)?lock\s*(?:it|this)?[.!?]*$",
                re.I), "lock_computer", {}),
    (re.compile(r"^(?:please\s+)?(?:computer|pc|laptop)?\s*sleep\s*(?:karo|kar\s*do|do|mode)?[.!?]*$"
                r"|^(?:so\s*ja(?:o)?)\s*(?:computer|pc|laptop)?[.!?]*$",
                re.I), "sleep_computer", {}),
    (re.compile(r"\b(?:kitn[ia]|how\s+much)\s+battery\b|\bbattery\s+kitn[ia]\b|\bbattery\s+bach[ai]\b",
                re.I), "get_battery_status", {}),
    (re.compile(r"\btime\s+kya\s+hua\b|\bkya\s+baja\s+hai\b|\babhi\s+(?:kya\s+)?time\b",
                re.I), "get_time", {}),
    (re.compile(r"\b(?:sab\s+)?window[s]?\s+(?:ko\s+)?minimi[sz]e\s*(?:karo|kar\s*do)?\b"
                r"|\bsab\s+window[s]?\s+(?:band|chhota)\s*karo\b",
                re.I), "minimize_all_windows", {}),
    (re.compile(r"(?:^|\b)(desktop|downloads?|documents?|pictures?|videos?|music)\s+(?:ka\s+)?folder\s+"
                r"(?:kholo|khol\s*do|open\s*karo|dikhao)",
                re.I), "open_folder", {"path": "$1"}),
    (re.compile(r"\b(?:sound|awaz|awaaz|volume)\s+(?:ko\s+)?(?:increase|badha|tez)\w*\s*(?:karo|kar\s*do|do)?\b",
                re.I), "volume_up", {}),
    (re.compile(r"\b(?:sound|awaz|awaaz|volume)\s+(?:ko\s+)?(?:decrease|kam|dhee?ma)\w*\s*(?:karo|kar\s*do|do)?\b",
                re.I), "volume_down", {}),
    (re.compile(r"(?:take|capture|lelo|lo)\s+(?:a\s+)?screenshot", re.I), "take_screenshot", {}),
    (re.compile(r"(?:lock|band\s+karo)\s+(?:my\s+)?(?:computer|pc|laptop|screen)", re.I), "lock_computer", {}),
    # Asked before the running-processes pattern: "what apps do I have open"
    # means the windows in front of you, not the two hundred processes behind
    # them, and the processes pattern would otherwise swallow it.
    (re.compile(r"(?:what|which|kaun\s*sa|konsa|kaunse)\s+(?:.{0,12}\s+)?"
                r"(?:window|windows|screen|screens|tab|tabs|app|apps)\s+"
                r"(?:.{0,14}\s+)?(?:open|khul[ai]|khule)"
                r"|(?:what|which)(?:'s| is| am i)?\s+(?:.{0,10}\s+)?(?:on|looking at)\s+(?:my\s+)?screen"
                r"|(?:show|list|batao|dikhao)\s+(?:me\s+)?(?:my\s+|all\s+)?(?:open\s+)?windows?"
                r"|(?:kya|kaun\s*sa)\s+khula\s+hai", re.I),
     "list_open_windows", {}),
    (re.compile(r"(?:show|list|batao|dikhao)\s+(?:all\s+)?(?:running|active)\s+(?:apps?|applications?|processes?|programs?)", re.I), "list_running_apps", {}),
    (re.compile(r"(?:close|kill|band\s+karo|hatao)\s+(.+)", re.I), "close_application", {"name": "$1"}),
    (re.compile(r"(?:system|device|computer)\s+(?:info|information|details|status)", re.I), "get_system_info", {}),
    (re.compile(r"(?:battery|charge)\s+(?:status|level|percent|kitna)", re.I), "get_battery_status", {}),
    (re.compile(r"(?:set|change)\s+volume\s+(?:to\s+)?(\d+)", re.I), "set_volume", {"level": "$1"}),
    (re.compile(r"(?:volume)\s+(\d+)", re.I), "set_volume", {"level": "$1"}),

    # URL
    (re.compile(r"(?:open|kholo|go\s+to)\s+(https?://\S+)", re.I), "open_url", {"url": "$1"}),
    (re.compile(r"(?:open|kholo|go\s+to)\s+(\S+\.(?:com|org|net|io|dev|in|co|ai)(?:/\S*)?)", re.I), "open_url", {"url": "$1"}),

    # Media playback
    # Stopping, said the way people say it.
    #
    # "stop" was not among the verbs at all, and the noun had to sit directly
    # in front of it, so "band karo", "stop karo", "rok do", "pause karo" and
    # even "stop the music" all missed - eight of ten ordinary phrasings. The
    # noun is optional now, because when something is playing and the user says
    # "band karo" there is nothing else they could mean.
    #
    # Anchored to the start of the sentence, which matters more than it looks:
    # unanchored, "band karo" matched inside "awaz band karo" - turn the sound
    # off - and stopped the track instead of muting, because this rule sits
    # above the mute rules and the first match wins. The noun, when there is
    # one, has to be a media noun.
    (re.compile(
        r"^(?:please\s+)?(?:stop|band|bandh|rok|ruk)\s*(?:karo|kar\s*do|do|dijiye|jao|ja)?[.!?]*$"
        r"|^(?:please\s+)?(?:the\s+)?(?:music|song|gaana|gana|video|media|audio|track)\s+"
        r"(?:ko\s+)?(?:stop|band|bandh|rok)\s*(?:karo|kar\s*do|do)?[.!?]*$"
        r"|^(?:please\s+)?stop\s+(?:the\s+)?(?:music|song|gaana|gana|video|media|audio|track|playback)[.!?]*$",
        re.I), "media_stop", {}),
    (re.compile(
        r"\b(?:pause|resume)\s*(?:karo|kar\s*do|do)?\b(?:\s+(?:the\s+)?(?:music|song|gaana|gana|video|media|audio|track))?"
        r"|\b(?:gaana|gana|video|music)\s*(?:pause|rok)\b|\bplay\s*pause\b",
        re.I), "media_play_pause", {}),
    (re.compile(r"\b(?:pause|resume|play)\s+(?:the\s+)?(?:music|song|video|media)\b|\b(?:gaana|gana|video)\s*(?:rok|chalao|band karo)\b", re.I), "media_play_pause", {}),
    (re.compile(r"\b(?:next|skip)\s+(?:the\s+)?(?:track|song|gaana|gana)\b|\bagla\s+(?:gaana|gana|track)\b", re.I), "media_next", {}),
    (re.compile(r"\b(?:previous|last|pichla)\s+(?:track|song|gaana|gana)\b|\bgo\s+back\s+a\s+track\b", re.I), "media_previous", {}),
    (re.compile(r"^(?:please\s+)?mute(?:\s+(?:the\s+)?(?:system|speakers?|sound|audio|volume))?(?:\s+please)?[.!?]*$", re.I), "toggle_mute", {"muted": "true"}),
    (re.compile(r"^(?:please\s+)?unmute(?:\s+(?:the\s+)?(?:system|speakers?|sound|audio|volume))?(?:\s+please)?[.!?]*$", re.I), "toggle_mute", {"muted": "false"}),
    (re.compile(r"^(?:awaz|awaaz)\s+band\s+karo[.!?]*$", re.I), "toggle_mute", {"muted": "true"}),
    (re.compile(r"^(?:awaz|awaaz)\s+chalu\s+karo[.!?]*$", re.I), "toggle_mute", {"muted": "false"}),
    (re.compile(r"\b(?:volume|awaz|awaaz)\s*(?:up|badhao|tez)\b|\bincrease\s+(?:the\s+)?volume\b|\bturn\s+it\s+up\b", re.I), "volume_up", {}),
    (re.compile(r"\b(?:volume|awaz|awaaz)\s*(?:down|kam)\s*(?:karo)?\b|\bdecrease\s+(?:the\s+)?volume\b|\bturn\s+it\s+down\b", re.I), "volume_down", {}),

    # Windows
    (re.compile(r"\b(?:show|dikhao)\s+(?:the\s+)?desktop\b|\bminimi[sz]e\s+(?:all|everything)\b|\bsab\s+minimize\s+karo\b", re.I), "minimize_all_windows", {}),
    # Device / System Control Session
    (re.compile(
        r"\b(?:control\s+lo\s+apne\s+m(?:ai|e)|apne\s+m(?:ai|e)\s+control\s+lo)\b"
        r"|\b(?:mera\s+|my\s+)?(?:device|laptop|pc|computer|system)\s+(?:ko\s+)?(?:nahi\s+)?control\s*(?:karo|kar\s*do|lo|apne\s+control\s+m(?:ai|e)\s+lo|nahi\s+kar\s+raha|kar\s*raha)?\b"
        r"|\b(?:take\s+)?control\s+(?:of\s+)?(?:my\s+)?(?:device|pc|computer|laptop|system)\b"
        r"|\b(?:take\s+control|control\s*(?:lo|le\s*lo|lelo|karo|kar\s*do))\b"
        r"|\b(?:device|system|pc|laptop)\s+control\b"
        r"|\bkuch\s+control\b",
        re.I), "take_device_control", {}),

    # Mouse, screen and keyboard input
    (re.compile(r"\b(?:double\s*click|do\s+baar\s+click)\s*(?:karo|kar\s*do)?\b", re.I), "mouse_click", {"button": "double"}),
    (re.compile(r"\bright\s*click\s*(?:karo|kar\s*do)?\b", re.I), "mouse_click", {"button": "right"}),
    (re.compile(r"\b(?:mouse\s+)?click\s*(?:karo|kar\s*do|here)?\b", re.I), "mouse_click", {"button": "left"}),
    (re.compile(r"\b(?:scroll\s*down|niche\s+scroll|scroll\s+niche)\s*(?:karo|kar\s*do)?\b", re.I), "mouse_scroll", {"delta": "-240"}),
    (re.compile(r"\b(?:scroll\s*up|upar\s+scroll|scroll\s+upar)\s*(?:karo|kar\s*do)?\b", re.I), "mouse_scroll", {"delta": "240"}),
    (re.compile(r"\b(?:scroll|mouse\s+scroll)\s*(?:karo|kar\s*do)?\b", re.I), "mouse_scroll", {"delta": "-120"}),
    (re.compile(r"\b(?:press|hit|dabao)\s+(?:the\s+)?(enter|esc|escape|space|tab|backspace|windows?)\s*(?:key|button)?\b", re.I), "press_key", {"key": "$1"}),
    (re.compile(r"\b(enter|esc|escape|space|tab|backspace)\s+(?:dabao|press\s*karo)\b", re.I), "press_key", {"key": "$1"}),
    (re.compile(r"\b(?:screen\s+dekho|screen\s+status|screen\s+state|what(?:'s|\s+is)\s+on\s+(?:the\s+|my\s+)?screen)\b", re.I), "read_screen_state", {}),

    # Typing
    (re.compile(r"(?:type|likho|likh do)\s+(?:this\s+)?(?:text\s+)?[\"']?(.+?)[\"']?$", re.I), "type_text", {"text": "$1"}),

    # Information
    (re.compile(r"\bwhat(?:'s| is)\s+the\s+time\b|\bkya\s+(?:time|samay)\s+h(?:ai|ua)\b|\bcurrent\s+(?:time|date)\b|\btime\s+kya\s+hai\b", re.I), "get_time", {}),
    (re.compile(r"\b(?:list|show|dikhao)\s+(?:my\s+)?drives?\b|\bdisk\s+space\b|\bstorage\s+(?:kitna|info)\b", re.I), "list_drives", {}),
    (re.compile(r"\b(?:network|wifi|internet)\s+(?:status|info|name|connected)\b|\bkaunsa\s+wifi\b", re.I), "get_network_info", {}),

    # Notes
    (re.compile(r"(?:note|yaad rakho|save this|likh lo)[:,]?\s+(.+)", re.I), "create_note", {"text": "$1"}),

    # Power (all confirmed before they run)
    # Cancel first: "shutdown cancel karo" must never read as a shutdown.
    (re.compile(r"\bcancel\s+(?:the\s+)?(?:shut\s*down|restart|reboot)\b|\b(?:shut\s*down|restart)\s+(?:cancel|rok\s+do|roko|mat\s+karo)\b", re.I), "cancel_shutdown", {}),
    (re.compile(r"\b(?:sleep|suspend)\s+(?:the\s+|my\s+)?(?:computer|pc|laptop|system)\b"
                r"|\bput\s+(?:the\s+|my\s+)?(?:computer|pc|laptop|system)\s+to\s+sleep\b"
                r"|\b(?:computer|pc|laptop|system)\s+(?:ko\s+)?(?:sula\s+do|sleep\s+(?:mode\s+)?(?:me[in]*\s+)?(?:daal|dal|kar)\s*do)\b", re.I), "sleep_computer", {}),
    (re.compile(r"\brestart\s+(?:the\s+|my\s+)?(?:computer|pc|laptop|system)\b|\breboot\b"
                r"|\b(?:computer|pc|laptop|system)\s+(?:ko\s+)?restart\s*(?:karo|kar\s*do|kardo)\b", re.I), "restart_computer", {}),
    (re.compile(r"\bshut\s*down\s+(?:the\s+|my\s+)?(?:computer|pc|laptop|system)?\b|\bturn\s+off\s+(?:the\s+|my\s+)?(?:computer|pc|laptop|system)\b"
                r"|\b(?:computer|pc|laptop|system)\s+(?:ko\s+)?(?:band|shut\s*down)\s*(?:karo|kar\s*do|kardo)\b", re.I), "shutdown_computer", {}),
    (re.compile(r"\bcheck\s+(?:for\s+)?(?:windows\s+|system\s+|software\s+|os\s+)?updates?\b"
                r"|\b(?:windows\s+|system\s+)?updates?\s+check\s*(?:karo|kar\s*do|kardo)\b"
                r"|\b(?:koi\s+)?(?:windows\s+|system\s+)?update\s+(?:hai|aaya|aya)\s+kya\b"
                r"|\bare\s+there\s+(?:any\s+)?(?:windows\s+|system\s+)?updates\b", re.I), "check_updates", {}),

    # Weather / connectivity (free services, no API key)
    (re.compile(r"\bweather\s+(?:in|at|for|of)\s+([A-Za-zऀ-ॿ .'-]+?)\s*(?:kaisa hai|hai|\?)?$", re.I), "get_weather", {"city": "$1"}),
    (re.compile(r"^([A-Za-zऀ-ॿ .'-]+?)\s+(?:ka|mein|me)\s+(?:mausam|weather)\s+(?:kaisa\s+hai|batao|hai)\b", re.I), "get_weather", {"city": "$1"}),
    (re.compile(r"\b(?:what(?:'s| is)\s+the\s+)?weather\b|\bmausam\s+(?:kaisa\s+hai|batao)\b", re.I), "get_weather", {}),
    (re.compile(r"\b(?:my\s+)?public\s+ip\b|\bwhat(?:'s| is)\s+my\s+ip\b|\bmera\s+ip\b", re.I), "get_public_ip", {}),
    (re.compile(r"\bping\s+([A-Za-z0-9._:-]+)", re.I), "ping_host", {"host": "$1"}),
    (re.compile(r"\b(?:list|show|scan|dikhao)\s+(?:nearby\s+)?wi-?fi\s+networks?\b|\bwifi\s+networks?\s+(?:dikhao|batao)\b", re.I), "list_wifi_networks", {}),
    (re.compile(r"\b(?:system\s+)?uptime\b|\bhow\s+long\s+(?:has\s+)?(?:the\s+)?(?:pc|computer|system)\s+been\s+(?:on|running)\b|\bkitni\s+der\s+se\s+chal\s+raha\b", re.I), "get_uptime", {}),
    (re.compile(r"\b(?:list|show|dikhao)\s+(?:my\s+)?installed\s+(?:apps?|programs?|software)\b|\binstalled\s+apps?\s+(?:dikhao|batao)\b", re.I), "list_installed_apps", {}),
    (re.compile(r"\b(?:list|show|dikhao)\s+startup\s+(?:apps?|programs?|items?)\b|\bstartup\s+programs?\s+(?:dikhao|batao)\b", re.I), "list_startup_apps", {}),

    # System panels
    (re.compile(r"\b(?:open|kholo|show)\s+task\s*manager\b", re.I), "open_task_manager", {}),
    (re.compile(r"\b(?:open|kholo)\s+(?:windows\s+)?settings\b|\bsettings\s+kholo\b", re.I), "open_settings", {}),
    (re.compile(r"\b(?:open|kholo)\s+control\s+panel\b", re.I), "open_control_panel", {}),
    (re.compile(r"\b(?:open|kholo)\s+device\s+manager\b", re.I), "open_device_manager", {}),
    (re.compile(r"\b(?:open|kholo|start)\s+(?:the\s+)?snipping\s+tool\b|\bsnip\s+(?:tool|karo)\b", re.I), "open_snipping_tool", {}),

    # Files
    # These require an explicit "folder"/".zip" marker: a bare "zip <word>"
    # also matches questions like "what is a zip file", which must stay chat.
    (re.compile(r"^(?:zip|compress)\s+(?:the\s+)?folder\s+(.+)$", re.I), "zip_folder", {"path": "$1"}),
    (re.compile(r"^(?:zip|compress)\s+(?:the\s+)?(.+?)\s+folder$", re.I), "zip_folder", {"path": "$1"}),
    (re.compile(r"^(?:unzip|extract)\s+(?:the\s+)?(\S+\.zip)$", re.I), "unzip_file", {"path": "$1"}),
    (re.compile(r"^read\s+(?:the\s+)?(?:text\s+)?file\s+(\S+\.\w{1,5})$", re.I), "read_text_file", {"path": "$1"}),

    # Appearance & preferences
    (re.compile(r"\b(?:set|change)\s+(?:the\s+)?wallpaper\s+(?:to\s+)?(.+)$", re.I), "set_wallpaper", {"path": "$1"}),
    (re.compile(r"\b(?:toggle|switch|change)\s+(?:to\s+)?(?:dark|light)\s+mode\b|\bdark\s+mode\s+(?:on|off|karo)\b", re.I), "toggle_dark_mode", {}),
    (re.compile(r"\b(?:start|launch|open)\s+(?:smaran\s*)?(?:ai\s*)?(?:with|at)\s+(?:windows\s+)?startup\b|\bstartup\s+(?:pe|par)\s+(?:chalu|start)\s+karo\b", re.I), "set_launch_at_startup", {"enabled": "true"}),
]


def detect_desktop_intent(text: str) -> Optional[Dict[str, Any]]:
    """Detect if user text contains a desktop action intent.
    Returns {"action": "action_id", "params": {...}} or None.
    """
    text = text.strip()
    if not text or len(text) < 3:
        return None

    # "What time is it?" is a question in form and an instruction in intent:
    # the filter below drops sentences that open with "what", so the clock -
    # the one thing this computer knows exactly - went to a language model.
    if re.fullmatch(r"(?:what(?:'s| is) the time|what time is it|time (?:kya|kitna) (?:hua|hai|ho gaya)"
                    r"|abhi kitne baje hain|kitne baje hain)(?: now| abhi)?[.?!]*", text, re.I):
        return {"action": "get_time", "params": {}}

    # Everyday helpers - before the filter below, which drops sentences that
    # open with "why" and so dropped "why is my PC so slow". Reminders first and on the whole sentence, so
    # "remind me to open chrome at 5" sets a reminder instead of opening Chrome.
    refusing = re.match(r"^(?:please\s+)?(?:don['’]?t|do\s+not|never)\b", text, re.I)
    if not refusing and re.search(r"\bremind\s+me\b|\byaad\s+dila|\breminder\s+(?:set|lagao|laga|do)\b|\bset\s+(?:a\s+)?reminder\b", text, re.I):
        return {"action": "set_reminder", "params": {"text": text}}
    for pattern, action_id in _EVERYDAY_INTENTS:
        if not refusing and pattern.search(text):
            return {"action": action_id, "params": {}}

    # These are conversation, not instructions to control the desktop. In
    # particular, "do not mute" previously fired the system mute key.
    #
    # The check below is anchored at the start, which catches "do not open
    # chrome" and misses "I do not want you to open chrome" - the refusal is
    # in the middle, and that opened Chrome. is_being_discussed looks at the
    # whole line, and is shared with the browser intents so both refuse the
    # same sentences.
    disabling_startup = INTENT_PATTERNS[0][0].fullmatch(text)
    if not disabling_startup:
        from app.web_intents import is_being_discussed

        if is_being_discussed(text):
            return None
        if re.match(
            r"^(?:please\s+)?(?:don['’]?t|do\s+not|never|why|how|explain|what\s+does)\b",
            text, re.I,
        ):
            return None

    for pattern, action_id, param_template in INTENT_PATTERNS:
        match = pattern.search(text)
        if match:
            params = {}
            for key, template in param_template.items():
                if template.startswith("$"):
                    group_num = int(template[1:]) if template[1:].isdigit() else 0
                    if group_num == 0:
                        # Extract the keyword from the match
                        matched_text = match.group(0)
                        # Extract last word as the app/site name
                        words = matched_text.lower().split()
                        val = words[-1] if words else ""
                    else:
                        try:
                            val = match.group(group_num) or ""
                        except IndexError:
                            val = ""
                    params[key] = val.strip()
                else:
                    params[key] = template

            # Clean empty params
            params = {k: v for k, v in params.items() if v}

            return {"action": action_id, "params": params}

    return None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _human_size(nbytes: int) -> str:
    """Convert bytes to human-readable string."""
    for unit in ["B", "KB", "MB", "GB", "TB"]:
        if abs(nbytes) < 1024.0:
            return f"{nbytes:.1f} {unit}"
        nbytes /= 1024.0
    return f"{nbytes:.1f} PB"
