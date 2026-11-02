"""Screen buddy: the answer, where it points, and where the bubble goes."""

import pytest

from app import desktop_prefs, host_window, screen_buddy
from app.config import settings


def test_point_tag_is_removed_and_scaled_to_the_screen():
    text, point = screen_buddy.split_point("Click Export at the top right. [POINT:900,50]", 1920, 1080)
    assert text == "Click Export at the top right."
    assert point == (1728, 54)


def test_no_tag_means_no_point_and_odd_values_are_clamped():
    assert screen_buddy.split_point("Nothing to point at.", 1920, 1080) == ("Nothing to point at.", None)
    assert screen_buddy.split_point("x [POINT:5000,2000]", 1000, 500)[1] == (1000, 500)


def test_ask_looks_at_the_screen_and_shows_the_answer(monkeypatch):
    shown = []
    monkeypatch.setattr("app.screen_vision.look",
                        lambda q: {"answer": "That is the Save button. [POINT:100,500]", "model": "m",
                                   "width": 1000, "height": 800})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: shown.append(point) or True)
    monkeypatch.setattr(host_window, "_screen", lambda: {"width": 1000, "height": 800})
    result = screen_buddy.ask("what is this?")
    assert result["phase"] == "answer"
    assert result["answer"] == "That is the Save button."
    assert result["point"] == (100, 400)
    assert shown[-1] == (100, 400)


def test_point_is_placed_in_scaled_screen_coordinates(monkeypatch):
    """At 125% scaling a 2400x1500 screenshot is a 1920x1200 screen."""
    monkeypatch.setattr("app.screen_vision.look",
                        lambda q: {"answer": "Here. [POINT:500,500]", "model": "m", "width": 2400, "height": 1500})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    monkeypatch.setattr(host_window, "_screen", lambda: {"width": 1920, "height": 1200})
    assert screen_buddy.ask("where?")["point"] == (960, 600)


def test_vision_problem_is_said_in_the_bubble(monkeypatch):
    monkeypatch.setattr("app.screen_vision.look", lambda q: {"error": "No model can see."})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    result = screen_buddy.ask("hello")
    assert result["phase"] == "error" and "No model can see." in result["error"]


def test_empty_question_is_not_sent(monkeypatch):
    monkeypatch.setattr("app.screen_vision.look", lambda q: pytest.fail("nothing to ask"))
    assert screen_buddy.ask("   ")["phase"] == "error"


def test_bubble_stays_on_screen():
    assert host_window.buddy_position((10, 10), (1920, 1080), (0, 0)) == (18, 18)
    left, top = host_window.buddy_position((1910, 1075), (1920, 1080), (0, 0))
    assert left == 1920 - host_window.BUDDY_WIDTH and top == 1080 - host_window.BUDDY_HEIGHT
    assert host_window.buddy_position(None, (1920, 1080), (300, 200)) == (308, 208)


def test_feature_shortcuts_cannot_share_a_combination(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(desktop_prefs, "installed", lambda: False)
    first = desktop_prefs.save({"dictate_shortcut": "Ctrl+Alt+D"})
    assert first["dictate_shortcut"] == "Ctrl+Alt+D" and not first["errors"]
    clash = desktop_prefs.save({"buddy_shortcut": "Ctrl+Alt+D"})
    assert clash["buddy_shortcut"] == "" and "already used" in clash["errors"][0]
    ok = desktop_prefs.save({"buddy_shortcut": "Ctrl+Alt+A"})
    assert ok["buddy_shortcut"] == "Ctrl+Alt+A" and not ok["errors"]


def test_spoken_question_goes_through_dictation_transcribe(monkeypatch):
    asked = []
    monkeypatch.setattr("app.dictation.transcribe", lambda pcm: "what is this?")
    monkeypatch.setattr(screen_buddy, "ask", asked.append)
    screen_buddy._finish(b"pcm")
    assert asked == ["what is this?"]


def test_a_double_press_closes_the_bubble(monkeypatch):
    closed = []
    monkeypatch.setattr("app.dictation.transcribe", lambda pcm: None)
    monkeypatch.setattr(screen_buddy, "dismiss", lambda: closed.append(True))
    monkeypatch.setattr(screen_buddy, "ask", lambda q: pytest.fail("nothing was said"))
    screen_buddy._finish(b"")
    assert closed == [True]
