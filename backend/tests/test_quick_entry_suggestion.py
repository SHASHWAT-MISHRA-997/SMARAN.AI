"""Quick Entry: a shortcut another app holds is reported with one that is
actually free now, not just 'taken'."""
import sys

import pytest

from app import desktop_prefs


@pytest.mark.skipif(sys.platform != "win32", reason="Windows hotkeys")
def test_taken_shortcut_suggests_a_free_one(monkeypatch):
    import ctypes
    user32 = ctypes.windll.user32
    mods, key = desktop_prefs.parse_hotkey("Ctrl+Alt+J")
    held = user32.RegisterHotKey(None, 0x4242, mods | 0x4000, key)    # this thread holds it, like another app
    try:
        if not held:
            pytest.skip("Ctrl+Alt+J is held by something else on this machine")
        monkeypatch.setattr(desktop_prefs, "_ALTERNATIVES", ["Ctrl+Alt+J", "Ctrl+Shift+Alt+F9"])
        with pytest.raises(RuntimeError) as err:
            desktop_prefs.hotkey.set("Ctrl+Alt+J")
        assert "Another app is already using Ctrl+Alt+J." in str(err.value)
        assert "Ctrl+Shift+Alt+F9 is free right now" in str(err.value)
    finally:
        desktop_prefs.hotkey.stop()
        if held:
            user32.UnregisterHotKey(None, 0x4242)


def test_snipping_tool_shortcut_is_never_suggested():
    assert all("win" not in c.lower() for c in desktop_prefs._ALTERNATIVES)


def test_suggestions_never_take_one_of_smarans_own_shortcuts():
    """Ctrl+Alt+S was suggested - it is Open Settings, and a system-wide
    hotkey would have swallowed it."""
    import re
    from pathlib import Path
    from app import desktop_prefs
    js = (Path(__file__).resolve().parents[2] / "frontend/src/utils/shortcuts.js").read_text(encoding="utf-8")
    own = {k.replace(" ", "").lower() for k in re.findall(r"keys: '([^']*)'", js)}
    assert own, "could not read the in-app shortcuts"
    for alt in desktop_prefs._ALTERNATIVES:
        assert alt.replace(" ", "").lower() not in own, alt
