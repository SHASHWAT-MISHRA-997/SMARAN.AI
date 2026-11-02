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


@pytest.fixture(autouse=True)
def one_screen(monkeypatch, tmp_path):
    """One 1:1 screen, the pointer at the top left, nothing moved for real."""
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(host_window, "screen_scale", lambda: 1.0)
    monkeypatch.setattr(host_window, "_cursor", lambda: (10, 10))
    monkeypatch.setattr(host_window, "glide_cursor", lambda x, y, seconds=0.35: pytest.fail("moved the pointer"))


def test_ask_looks_at_the_screen_and_shows_the_answer(monkeypatch):
    shown = []
    monkeypatch.setattr("app.screen_vision.look",
                        lambda q, monitor_at=None: {"answer": "That is the Save button. [POINT:100,500]", "model": "m",
                                                    "width": 1000, "height": 800})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: shown.append(point) or True)
    result = screen_buddy.ask("what is this?")
    assert result["phase"] == "answer"
    assert result["answer"] == "That is the Save button."
    assert result["point"] == (100, 400)
    assert shown[-1] == (100, 400)


def test_point_is_placed_in_scaled_screen_coordinates(monkeypatch):
    """At 125% scaling a 2400x1500 screenshot is a 1920x1200 screen."""
    monkeypatch.setattr("app.screen_vision.look",
                        lambda q, monitor_at=None: {"answer": "Here. [POINT:500,500]", "model": "m",
                                                    "width": 2400, "height": 1500})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    monkeypatch.setattr(host_window, "screen_scale", lambda: 1.25)
    assert screen_buddy.ask("where?")["point"] == (960, 600)


def test_the_screen_under_the_pointer_is_the_one_looked_at(monkeypatch):
    """Two monitors: the pointer on the right one (from x=1920). The point
    found on that screenshot lands on that monitor, not the first."""
    seen = {}

    def look(q, monitor_at=None):
        seen["at"] = monitor_at
        return {"answer": "There. [POINT:500,500]", "model": "m", "width": 2560, "height": 1440, "left": 1920, "top": 0}
    monkeypatch.setattr("app.screen_vision.look", look)
    monkeypatch.setattr(host_window, "_cursor", lambda: (2500, 300))
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    assert screen_buddy.ask("what is this?")["point"] == (1920 + 1280, 720)
    assert seen["at"] == (2500, 300)


def test_the_pointer_moves_only_when_asked_for(monkeypatch):
    moved = []
    monkeypatch.setattr("app.screen_vision.look",
                        lambda q, monitor_at=None: {"answer": "Here. [POINT:100,100]", "model": "m", "width": 1000, "height": 1000})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    screen_buddy.ask("where?")                                  # off: the fixture fails if it moves
    desktop_prefs.save({"buddy_moves_cursor": True})
    monkeypatch.setattr(host_window, "glide_cursor", lambda x, y, seconds=0.35: moved.append((x, y)))
    screen_buddy.ask("where?")
    assert moved == [(100, 100)]


def test_screenshot_is_of_the_monitor_with_the_point(monkeypatch):
    """The installed app has no mss: Pillow takes the whole desktop and the
    screen with the point on it is cut out."""
    import builtins
    from PIL import Image, ImageGrab
    from app.desktop_agent import DesktopAgent

    real_import = builtins.__import__
    monkeypatch.setattr(builtins, "__import__",
                        lambda name, *a, **k: (_ for _ in ()).throw(ImportError(name)) if name == "mss" else real_import(name, *a, **k))
    monkeypatch.setattr(host_window, "physical_monitors", lambda: [(0, 0, 1920, 1080), (1920, 0, 4480, 1440)])
    whole = Image.new("RGB", (4480, 1440), "black")
    whole.paste(Image.new("RGB", (2560, 1440), "white"), (1920, 0))
    monkeypatch.setattr(ImageGrab, "grab", lambda all_screens=False, **k: whole if all_screens else whole.crop((0, 0, 1920, 1080)))
    shot = DesktopAgent._action_take_screenshot({"monitor_at": (2500, 300)})
    assert shot["success"] and (shot["width"], shot["height"], shot["left"]) == (2560, 1440, 1920)
    first = DesktopAgent._action_take_screenshot({"monitor_at": (100, 100)})
    assert (first["width"], first["left"]) == (1920, 0)


def test_the_bubble_follows_the_pointer_while_listening(monkeypatch):
    import threading
    moves = []
    screen_buddy._set(phase="listening")

    def move(point):
        moves.append(point)
        if len(moves) >= 3:
            screen_buddy._set(phase="thinking")
        return True
    monkeypatch.setattr(host_window, "move_buddy_near", move)
    worker = threading.Thread(target=screen_buddy._follow)
    worker.start()
    worker.join(5)
    assert not worker.is_alive() and moves == [None, None, None]


def test_vision_problem_is_said_in_the_bubble(monkeypatch):
    monkeypatch.setattr("app.screen_vision.look", lambda q, monitor_at=None: {"error": "No model can see."})
    monkeypatch.setattr(host_window, "show_buddy", lambda point=None: True)
    result = screen_buddy.ask("hello")
    assert result["phase"] == "error" and "No model can see." in result["error"]


def test_empty_question_is_not_sent(monkeypatch):
    monkeypatch.setattr("app.screen_vision.look", lambda q, monitor_at=None: pytest.fail("nothing to ask"))
    assert screen_buddy.ask("   ")["phase"] == "error"


def test_bubble_stays_on_its_monitor():
    first = (0, 0, 1920, 1040)
    assert host_window.buddy_position((10, 10), first, (0, 0)) == (18, 18)
    left, top = host_window.buddy_position((1910, 1035), first, (0, 0))
    assert left == 1920 - host_window.BUDDY_WIDTH and top == 1040 - host_window.BUDDY_HEIGHT
    assert host_window.buddy_position(None, first, (300, 200)) == (308, 208)
    # On a second screen to the right it stays there, not pulled back to the first.
    second = (1920, 0, 4480, 1400)
    assert host_window.buddy_position((1925, 5), second, (0, 0)) == (1933, 13)
    assert host_window.buddy_position((4470, 1390), second, (0, 0))[0] == 4480 - host_window.BUDDY_WIDTH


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
