"""Window changes go through user32, never pywebview's properties.

Setting `window.on_top` from a request thread deadlocked the whole app on the
owner's PC (py-spy, 2026-10-05): WinForms' TopMost waits for the window's
thread while holding the Python lock that thread needs. These tests fail if
any of the calls touches the pywebview window object again."""
import asyncio

import pytest

from app import host_window


class _Untouchable:
    def __getattr__(self, name):
        raise AssertionError(f"pywebview window.{name} used from a request thread")

    def __setattr__(self, name, value):
        raise AssertionError(f"pywebview window.{name} set from a request thread")


class _FakeUser32:
    def __init__(self):
        self.calls = []

    def ShowWindow(self, hwnd, cmd):
        self.calls.append(("ShowWindow", cmd))

    def SetForegroundWindow(self, hwnd):
        self.calls.append(("SetForegroundWindow",))

    def SetWindowPos(self, hwnd, after, x, y, w, h, flags):
        self.calls.append(("SetWindowPos", after, x, y, w, h))


@pytest.fixture
def fake(monkeypatch):
    user32 = _FakeUser32()
    monkeypatch.setattr(host_window, "_window", _Untouchable())
    monkeypatch.setattr(host_window, "_handle", lambda: 4242)
    monkeypatch.setattr(host_window, "_user32", lambda: user32)
    monkeypatch.setattr(host_window, "_rect", lambda hwnd: {"x": 10, "y": 20, "width": 1200, "height": 800})
    monkeypatch.setattr(host_window, "_screen", lambda: {"width": 1920, "height": 1080})
    monkeypatch.setattr(host_window, "_set_corners", lambda rounded: True)
    monkeypatch.setattr(host_window, "_previous", None)
    monkeypatch.setattr(host_window, "_mode", None)
    return user32


def test_bring_to_front_uses_only_user32(fake):
    assert host_window.bring_to_front() == {"ok": True}
    assert fake.calls[0] == ("ShowWindow", 9)
    assert ("SetForegroundWindow",) in fake.calls
    topmost = [c[1] for c in fake.calls if c[0] == "SetWindowPos"]
    assert topmost == [host_window._HWND_TOPMOST, host_window._HWND_NOTOPMOST]


def test_pin_and_unpin_use_only_user32_and_restore_the_old_place(fake):
    pinned = host_window.enter_pip("pip")
    assert pinned["ok"] and pinned["width"] == host_window.PIP_WIDTH
    assert ("SetWindowPos", 0, (1920 - host_window.PIP_WIDTH) // 2, (1080 - host_window.PIP_HEIGHT) // 2,
            host_window.PIP_WIDTH, host_window.PIP_HEIGHT) in fake.calls
    assert host_window.exit_pip()["ok"]
    assert ("SetWindowPos", 0, 10, 20, 1200, 800) in fake.calls


def test_the_endpoint_does_not_hold_the_event_loop(monkeypatch):
    """A window call that never returns must not stop other requests."""
    from app import main
    import threading

    stuck = threading.Event()
    monkeypatch.setattr(host_window, "bring_to_front", lambda: (stuck.wait(30), {"ok": True})[1])

    async def scenario():
        front = asyncio.create_task(main.window_front_endpoint())
        await asyncio.sleep(0.05)
        ticks = 0
        for _ in range(5):          # the loop keeps running while the window call waits
            await asyncio.sleep(0.01)
            ticks += 1
        stuck.set()
        return ticks, await front

    ticks, result = asyncio.run(scenario())
    assert ticks == 5 and result == {"ok": True}
