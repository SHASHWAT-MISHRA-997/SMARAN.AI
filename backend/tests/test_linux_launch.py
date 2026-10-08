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


def test_programs_started_by_the_linux_bundle_get_the_system_libraries(monkeypatch):
    """Fedora 44: the browser inherited the bundle's LD_LIBRARY_PATH, loaded its
    old libstdc++ ("GLIBCXX_3.4.30 not found") and the window never opened."""
    import os
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.setattr(desktop_app, "_is_frozen", lambda: True)
    monkeypatch.setenv("LD_LIBRARY_PATH", "/opt/smaran-ai/_internal:/usr/local/lib")
    monkeypatch.setenv("LD_LIBRARY_PATH_ORIG", "/usr/local/lib")
    desktop_app._restore_system_library_path()
    assert os.environ["LD_LIBRARY_PATH"] == "/usr/local/lib"

    monkeypatch.setenv("LD_LIBRARY_PATH", "/opt/smaran-ai/_internal")
    monkeypatch.delenv("LD_LIBRARY_PATH_ORIG")
    desktop_app._restore_system_library_path()
    assert "LD_LIBRARY_PATH" not in os.environ


def test_the_library_path_is_left_alone_off_linux_or_unpacked(monkeypatch):
    import os
    monkeypatch.setenv("LD_LIBRARY_PATH", "/keep/me")
    monkeypatch.setattr(desktop_app.sys, "platform", "win32")
    desktop_app._restore_system_library_path()
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.setattr(desktop_app, "_is_frozen", lambda: False)
    desktop_app._restore_system_library_path()
    assert os.environ["LD_LIBRARY_PATH"] == "/keep/me"
