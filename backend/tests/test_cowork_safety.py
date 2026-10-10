"""Settings > Cowork: trusted folders and file renames cannot be used to reach
outside them, and links open in the chosen browser."""
from app import cowork_prefs, desktop_agent
from app.desktop_agent import DesktopAgent


def test_rename_is_a_name_not_a_move(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("x")
    for bad in ["..\\..\\evil.txt", "../evil.txt", "sub/evil.txt", "C:evil.txt", "..", "bad\x00name"]:
        out = DesktopAgent._action_rename_file({"old_path": str(f), "new_name": bad})
        assert out["success"] is False, bad
    assert f.exists()


def test_rename_never_overwrites(tmp_path):
    a, b = tmp_path / "a.txt", tmp_path / "b.txt"
    a.write_text("a")
    b.write_text("keep me")
    out = DesktopAgent._action_rename_file({"old_path": str(a), "new_name": "b.txt"})
    assert out["success"] is False and b.read_text() == "keep me" and a.exists()


def test_trusted_folder_is_checked_on_the_path_the_action_uses(tmp_path, monkeypatch):
    trusted = tmp_path / "trusted"
    trusted.mkdir()
    monkeypatch.setattr(cowork_prefs, "load", lambda: {**cowork_prefs._defaults(), "trusted_folders": [str(trusted)]}
                        if hasattr(cowork_prefs, "_defaults") else {"trusted_folders": [str(trusted)],
                                                                     "dispatch_enabled": True,
                                                                     "preferred_browser": "default",
                                                                     "cowork_files_path": str(trusted)})
    inside = trusted / "x.txt"
    assert desktop_agent._in_trusted_folders("create_folder", {"path": str(inside)})
    escape = str(trusted / ".." / ".." / "Windows")
    assert not desktop_agent._in_trusted_folders("create_folder", {"path": escape})
    assert not desktop_agent._in_trusted_folders("move_file", {"source": str(inside), "destination": ""})
    # deleting is never trusted
    assert not desktop_agent._in_trusted_folders("delete_file", {"path": str(inside)})


def test_direct_links_use_the_preferred_browser(monkeypatch):
    from app import pc_direct
    from app.office import messaging
    opened = []
    monkeypatch.setattr(desktop_agent, "_browser_open", lambda url: opened.append(url) or True)
    monkeypatch.setattr(messaging, "_copy", lambda text: True)
    from app import control_prefs
    monkeypatch.setattr(control_prefs, "load", lambda: {"computer_use_enabled": True, "confirm_changes": True})
    assert pc_direct.open_uri("https://www.youtube.com/results?search_query=x")
    messaging.whatsapp("+919999999999", "hi")
    assert opened == ["https://www.youtube.com/results?search_query=x", "https://wa.me/919999999999?text=hi"]


def test_trusted_folders_cannot_be_too_broad_or_private(tmp_path, monkeypatch):
    import os
    from pathlib import Path
    import pytest
    home = tmp_path / "home"
    (home / "Documents" / "Work").mkdir(parents=True)
    for var in ("USERPROFILE", "HOME"):
        monkeypatch.setenv(var, str(home))
    monkeypatch.setenv("APPDATA", str(home / "AppData" / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(home / "AppData" / "Local"))
    home = Path.home()
    for bad in [home.anchor, str(home.parent), str(home), str(home / "AppData" / "Roaming" / "x"),
                str(home / ".ssh"), os.environ.get("SystemRoot", r"C:\Windows")]:
        with pytest.raises(ValueError):
            cowork_prefs._check_folder(bad)
    work = home / "Documents" / "Work"
    assert cowork_prefs._check_folder(str(work)) == str(work.resolve())


def test_dispatch_off_drops_what_was_queued(monkeypatch):
    from types import SimpleNamespace
    from app import companion
    monkeypatch.setattr(companion, "_device_from_token", lambda db, t: SimpleNamespace(id="dev1"))
    companion._command_queues["dev1"] = [{"id": "1", "action": "notify", "params": {"text": "late"}}]
    monkeypatch.setattr(cowork_prefs, "dispatch_enabled", lambda: False)
    req = SimpleNamespace(headers={"X-Companion-Token": "t"})
    assert companion.collect_commands(req, token="", db=None)["commands"] == []
    assert "dev1" not in companion._command_queues
