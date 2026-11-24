"""Install the program a plugin drives, when the person presses Install.

Some plugins are a bridge to a separate open-source program - HyperFrames,
Paperclip, Google's agents-cli. Without that program the plugin cannot start,
and the Plugins page used to say so in a paragraph of orange text that people
read as "broken". A plugin now says how its program is installed
(`INSTALL = {"runner", "args", "program"}`), and the page offers one button.

What it will not do:
  * run anything the plugin did not declare - the command is the runner found
    on PATH plus fixed arguments, never a shell, never text from a request;
  * install the runner itself. Node.js (npm) and uv are separate installers
    the person runs; when one is missing the page says which, with its link.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from typing import Dict, Optional

RUNNERS = {
    "npm": ("Node.js", "https://nodejs.org/en/download"),
    "uv": ("uv", "https://docs.astral.sh/uv/getting-started/installation/"),
    "python": ("Python", "https://www.python.org/downloads/"),
}
TIMEOUT = 1800                 # a big package on a slow line: Paperclip took over 10 minutes


def _runner_path(runner: str) -> Optional[str]:
    from pathlib import Path
    found = shutil.which(runner)
    if found and not (runner == "python" and "WindowsApps" in found):
        return found
    if runner == "uv":
        for candidate in (os.path.join(os.path.expanduser("~"), ".local", "bin", "uv.exe"),
                          os.path.join(os.path.expanduser("~"), ".cargo", "bin", "uv.exe"),
                          os.path.join(os.path.expanduser("~"), ".local", "bin", "uv")):
            if os.path.isfile(candidate):
                return candidate
    if runner == "python":
        if not getattr(sys, "frozen", False) and sys.executable and os.path.isfile(sys.executable):
            return sys.executable
        local_py_base = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Python"
        if local_py_base.is_dir():
            for py_exe in sorted(local_py_base.glob("Python*/python.exe"), reverse=True):
                if py_exe.is_file():
                    return str(py_exe)
        return found
    return None


_PIP_WORKS: Dict[str, bool] = {}


def _usable(runner: str) -> Optional[str]:
    """The runner's path, if it is really there and really works. Python is
    asked to run pip: on a PC without Python, Windows puts a python.exe on
    PATH that only opens the Store."""
    path = _runner_path(runner)
    if not path or runner != "python":
        return path
    if path not in _PIP_WORKS:
        try:
            _PIP_WORKS[path] = subprocess.run([path, "-m", "pip", "--version"], capture_output=True,
                                              timeout=30).returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            _PIP_WORKS[path] = False
    return path if _PIP_WORKS[path] else None


def _ways(spec: Dict):
    """The declared ways to install, best first: {"runner", "args"} each."""
    first = [{"runner": spec["runner"], "args": spec["args"]}] if spec.get("runner") else []
    return [w for w in first + list(spec.get("also") or []) if w.get("runner") in RUNNERS]


def _chosen(spec: Dict) -> Optional[Dict]:
    ways = _ways(spec)
    return next((w for w in ways if _usable(w["runner"])), ways[0] if ways else None)


def info(plugin) -> Optional[Dict]:
    """What the Install button needs to know, or None for a plugin without one."""
    spec = getattr(plugin, "INSTALL", None)
    way = _chosen(spec) if spec else None
    if not way:
        return None
    name, url = RUNNERS[way["runner"]]
    return {"program": spec.get("program", ""), "command": " ".join([way["runner"]] + list(way["args"])),
            "runner": way["runner"], "runner_name": name, "runner_url": url,
            "runner_found": bool(_usable(way["runner"]))}


class InstallError(RuntimeError):
    """A message written to be shown to the person."""


def install(plugin) -> str:
    """Run the plugin's declared install command. Returns what it printed last."""
    details = info(plugin)
    if not details:
        raise InstallError("This plugin has nothing to install.")
    spec = _chosen(getattr(plugin, "INSTALL"))
    runner = _usable(spec["runner"])
    if not runner:
        raise InstallError("%s is needed to install %s, and it is not on this computer. Install %s from %s, "
                           "then press Install again." % (details["runner_name"], details["program"],
                                                         details["runner_name"], details["runner_url"]))
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
    try:
        done = subprocess.run([runner] + list(spec["args"]), capture_output=True, text=True,
                              timeout=TIMEOUT, creationflags=flags)
    except subprocess.TimeoutExpired as exc:
        raise InstallError("Installing %s took longer than %d minutes and was stopped."
                           % (details["program"], TIMEOUT // 60)) from exc
    except OSError as exc:
        raise InstallError("%s could not be started: %s" % (details["runner_name"], exc)) from exc
    output = ((done.stdout or "") + (done.stderr or "")).strip()
    if done.returncode != 0:
        raise InstallError("Installing %s failed: %s" % (details["program"], output[-400:] or "no output"))
    return output[-400:]
