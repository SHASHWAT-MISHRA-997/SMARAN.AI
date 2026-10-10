"""The fast path chooses steps from the controls list without a screenshot,
but a "done" from it is always checked by looking at the screen."""
import asyncio
import json

from app import computer_agent as ca
from app import control_session, ui_tree


def _run(monkeypatch, think_replies, check_answer):
    monkeypatch.setattr(ca.sys, "platform", "win32")
    monkeypatch.setattr(ca, "capture", lambda: b"png")
    monkeypatch.setattr(ca, "prepare", lambda png: ("img", 1.0, (1280, 720), "preview"))
    monkeypatch.setattr(ui_tree, "elements", lambda: {"window": "Settings", "elements": [
        {"i": 0, "name": "Apps", "type": "ListItem", "x": 1, "y": 1}]})
    monkeypatch.setattr(ca, "foreground_title", lambda: "Settings")
    monkeypatch.setattr(ca, "shell_in_front", lambda: False)
    monkeypatch.setattr(ca, "risky_windows", lambda: [])
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)

    async def act(step, scale, token=""):
        return {"success": True, "message": "Selected \"Apps\"."}
    monkeypatch.setattr(ca, "act", act)
    # Treat the stand-in "see" as the real one, so the fast path is used.
    looks = []

    def see(question, image):
        looks.append(question)
        return {"answer": check_answer, "model": "vision"}
    monkeypatch.setattr(ca, "_see", see)

    replies = iter(think_replies)

    async def think(prompt):
        return {"answer": json.dumps(next(replies)), "model": "fast"}

    events = []
    control_session.reset_for_tests()
    token = control_session.begin("test")
    try:
        asyncio.run(ca.run("go to Apps", events.append, token, see=see, max_steps=4, think=think))
    finally:
        # A session left running made later safety tests fail when this file
        # ran first.
        control_session.stop(token)
        control_session.reset_for_tests()
    return events, looks


def test_a_confirmed_fast_done_is_reported_as_reached(monkeypatch):
    events, looks = _run(monkeypatch, [{"action": "press", "element": 0}, {"action": "done", "summary": "Apps open"}],
                         '{"visible": true, "evidence": "Apps page"}')
    done = [e for e in events if e["type"] == "done"][0]
    assert not done["summary"].startswith("Not confirmed")
    assert any("checking another assistant" in q for q in looks)     # it looked before saying so


def test_a_fast_done_the_screen_does_not_show_is_not_called_reached(monkeypatch):
    events, _ = _run(monkeypatch, [{"action": "done", "summary": "Apps open"}] * 4,
                     '{"visible": false, "evidence": "still on Home"}')
    assert not any(e["type"] == "done" and not e["summary"].startswith("Not confirmed") for e in events)
