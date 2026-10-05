"""Linux: opening SMARAN.AI again shows a window, and a failed start says why."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import desktop_app  # noqa: E402


def test_a_second_launch_on_linux_opens_a_window_on_the_running_copy(monkeypatch):
    opened = []
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.setattr(desktop_app, "_ensure_standard_streams", lambda: None)
    monkeypatch.setattr(desktop_app, "_prepare_environment", lambda: None)
    monkeypatch.setattr(desktop_app, "_claim_single_instance", lambda: True)
    monkeypatch.setattr(desktop_app, "_existing_instance", lambda: 3003)
    monkeypatch.setattr(desktop_app, "_open_browser_window", lambda url: opened.append(url) or False)
    monkeypatch.setattr(desktop_app.sys, "argv", ["SMARAN.AI"])
    assert desktop_app.main() == 0
    assert opened == ["http://127.0.0.1:3003/"]


def test_a_failed_start_on_linux_shows_a_dialog(monkeypatch):
    ran = []
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    import shutil
    import subprocess
    monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/" + name if name == "zenity" else None)
    monkeypatch.setattr(subprocess, "run", lambda argv, **kw: ran.append(argv))
    desktop_app._report_fatal("The local engine could not start.")
    assert ran and ran[0][0] == "zenity" and "The local engine could not start." in ran[0]
