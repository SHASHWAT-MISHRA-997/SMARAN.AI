"""Keep running when the window is closed: off quits as before; on hides the
window to a tray icon whose Open and Quit work."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import desktop_app  # noqa: E402
from app import desktop_prefs  # noqa: E402


class FakeWindow:
    def __init__(self):
        self.calls = []
        self.handlers = []
        outer = self

        class Events:
            class closing:
                def __iadd__(inner, fn):
                    outer.handlers.append(fn)
                    return inner
            closing = closing()
        self.events = Events()

    def hide(self): self.calls.append("hide")
    def show(self): self.calls.append("show")
    def restore(self): self.calls.append("restore")
    def destroy(self): self.calls.append("destroy")


@pytest.fixture
def win(monkeypatch):
    monkeypatch.setattr(desktop_app.sys, "platform", "win32")
    w = FakeWindow()
    desktop_app._keep_running_on_close(w)
    return w


def test_off_closes_as_before(win, monkeypatch):
    monkeypatch.setattr(desktop_prefs, "load", lambda: {"keep_running": False})
    assert win.handlers[0]() is True and "hide" not in win.calls


def test_on_hides_to_the_tray_and_its_menu_works(win, monkeypatch):
    from app import tray_icon
    made = []

    class FakeTray:
        def __init__(self, on_open, on_quit, tip="", extras=None):
            self.on_open, self.on_quit = on_open, on_quit
            self.extras = extras or []
            made.append(self)
        def show(self, notice=""):
            self.notice = notice
            return True
        def remove(self): self.removed = True
    monkeypatch.setattr(tray_icon, "Tray", FakeTray)
    monkeypatch.setattr(desktop_prefs, "load", lambda: {"keep_running": True})
    assert win.handlers[0]() is False and win.calls == ["hide"]
    assert "Dots, Telegram and scheduled jobs keep working" in made[0].notice
    # Its menu offers voice, quick ask, dictation and the settings.
    labels = [label() if callable(label) else label for label, _ in made[0].extras]
    assert any("voice" in l.lower() for l in labels) and any("Dictate" in l for l in labels)
    made[0].on_open()
    assert win.calls[-2:] == ["show", "restore"]
    made[0].on_quit()
    assert win.calls[-1] == "destroy" and made[0].removed
    assert win.handlers[0]() is True                      # quitting really quits


def test_no_tray_means_close_quits(win, monkeypatch):
    from app import tray_icon

    class NoTray:
        def __init__(self, *a): pass
        def show(self, notice=""): return False
    monkeypatch.setattr(tray_icon, "Tray", NoTray)
    monkeypatch.setattr(desktop_prefs, "load", lambda: {"keep_running": True})
    assert win.handlers[0]() is True and "hide" not in win.calls
