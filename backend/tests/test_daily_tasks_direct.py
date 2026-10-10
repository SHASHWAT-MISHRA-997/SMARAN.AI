"""Everyday PC tasks tested on the owner's PC (2026-10-11), each now direct
and checked: date and time, Wi-Fi, opening a folder or a common app, a
screenshot - and the honest answers when an app is not installed or was
already open."""
import pytest

from app import pc_direct as d


@pytest.mark.parametrize("goal, facts", [
    ("aaj ki date aur time batao", ["datetime"]), ("what time is it", ["datetime"]), ("kitne baje hain", ["datetime"]),
    ("Wi-Fi kis network se connected hai", ["wifi"]), ("which wifi am i on", ["wifi"]),
    ("how much time will this take", []), ("update windows", []),
])
def test_clock_and_wifi_questions(goal, facts):
    assert d.asked_facts(goal) == facts


def test_wifi_is_described_from_windows_report():
    out = d.describe_facts({"wifi": {"state": "connected", "ssid": "Home", "signal": "86%", "band": "5 GHz"}}, ["wifi"])
    assert out == "Wi-Fi is connected to Home (signal 86%, 5 GHz)."
    assert "not connected" in d.describe_facts({"wifi": {"state": "disconnected"}}, ["wifi"])


@pytest.mark.parametrize("goal, kind, word", [
    ("Downloads folder kholo", "folder", "Downloads"), ("open my documents", "folder", "Documents"),
    ("Calculator kholo", "app", "Calculator"), ("Task Manager kholo", "app", "Task Manager"),
    ("open vs code", "app", "Visual Studio Code"), ("cmd kholo", "app", "Command Prompt"),
])
def test_opening_is_direct(goal, kind, word):
    target = d.open_target(goal)
    assert target[0] == kind and target[2] == word


@pytest.mark.parametrize("goal", [
    "downloads mein kya hai", "notepad kholo aur hello likho", "open the newest file in downloads",
    "move my latest download to desktop", "spotify kholo aur song bajao", "open calculator and work out 2+2",
])
def test_more_than_opening_is_left_to_the_loop(goal):
    assert d.open_target(goal) is None


def test_an_app_already_open_is_open_not_failed(monkeypatch):
    from app.desktop_agent import DesktopAgent
    monkeypatch.setattr(DesktopAgent, "_action_open_application",
                        staticmethod(lambda p: {"success": False, "error": "exited with code 2147500036"}))
    monkeypatch.setattr(d, "_all_window_titles", lambda: ["Task Manager"])
    assert d.open_and_check(("app", "task manager", "Task Manager"), lambda *a, **k: None) == \
        "Task Manager is open (it was already running)."


def test_an_app_that_is_not_installed_is_said_so(monkeypatch):
    from app import desktop_agent
    monkeypatch.setattr(desktop_agent, "_protocol_registered", lambda scheme: False)
    monkeypatch.setattr(desktop_agent.sys, "platform", "win32")
    out = desktop_agent.DesktopAgent._action_open_application({"name": "spotify"})
    assert out["success"] is False and "not installed" in out["error"]


@pytest.mark.parametrize("goal, yes", [("screenshot lo", True), ("take a screenshot", True), ("ss lo", True),
                                       ("screenshot lo aur whatsapp pe bhejo", False),
                                       ("screenshot lo then open paint", False)])
def test_screenshot_is_direct_only_on_its_own(goal, yes):
    assert d.wants_screenshot(goal) is yes
