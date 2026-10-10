"""Settings > Capabilities > Enable Autonomous Computer Use, switched off,
stops every path that drives this computer - not only the ones that went
through DesktopAgent.execute. Whole computer's direct shortcuts and Paint
drawing used to act with it off."""
import asyncio

import pytest

from app import computer_agent, control_prefs, pc_direct


@pytest.fixture
def off(monkeypatch):
    monkeypatch.setattr(control_prefs, "load", lambda: {"computer_use_enabled": False, "confirm_changes": True})
    boom = lambda *a, **k: (_ for _ in ()).throw(AssertionError("acted with the switch off"))  # noqa: E731
    monkeypatch.setattr(pc_direct, "open_uri", boom)
    monkeypatch.setattr(pc_direct, "system_facts", boom)
    monkeypatch.setattr(pc_direct, "write_in_notepad", boom)


def test_whole_computer_refuses_before_anything(off, monkeypatch):
    monkeypatch.setattr(computer_agent, "capture", lambda: (_ for _ in ()).throw(AssertionError("screenshot taken")))
    events = []
    asyncio.run(computer_agent.run("open display settings", events.append, "token"))
    assert events == [{"type": "error", "message": control_prefs.OFF_MESSAGE}]


@pytest.mark.parametrize("goal", ["open night light settings", "what is my RAM", "calculate 2+2 in calculator",
                                  "search youtube for lofi", "downloads mein kya hai",
                                  "write a note saying hi in notepad"])
def test_direct_shortcuts_do_nothing(off, monkeypatch, goal):
    monkeypatch.setattr(pc_direct.sys, "platform", "win32")
    assert pc_direct.handle(goal, [].append) is None


def test_paint_drawing_refused(off, monkeypatch):
    from app import paint_draw
    monkeypatch.setattr(paint_draw.sys, "platform", "win32")
    monkeypatch.setattr(paint_draw, "plan", lambda text: {"subjects": ["a star"], "groups": []})
    monkeypatch.setattr(paint_draw, "_open_paint_maximised", lambda: (_ for _ in ()).throw(AssertionError("opened Paint")))
    out = paint_draw.draw("draw a star")
    assert out == {"success": False, "error": control_prefs.OFF_MESSAGE}


def test_messaging_does_not_open_apps(off, monkeypatch):
    from app.office import messaging
    from app import desktop_agent
    monkeypatch.setattr(desktop_agent, "_browser_open", lambda url: (_ for _ in ()).throw(AssertionError("opened")))
    with pytest.raises(messaging.MessagingError, match="switched off"):
        messaging.whatsapp("+919999999999", "hi")


def test_desktop_actions_refused(off):
    from app.desktop_agent import DesktopAgent
    out = asyncio.run(DesktopAgent.execute("open_url", {"url": "https://example.com"}, confirmed=True))
    assert out.get("success") is False
