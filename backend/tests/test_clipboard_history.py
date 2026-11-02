"""Clipboard history (everyday.ClipboardHistory): newest first, no duplicates,
capped, memory only, private copies skipped."""

import ctypes
import sys
import time

import pytest

from app import everyday


@pytest.fixture
def ch():
    return everyday.ClipboardHistory()


def texts(history, query=""):
    return [i["text"] for i in history.snapshot(query)]


def test_newest_first_and_no_duplicates(ch):
    ch.note("first")
    ch.note("second")
    ch.note("first")
    assert texts(ch) == ["first", "second"]


def test_blank_is_ignored_and_long_text_is_cut(ch):
    ch.note("   ")
    ch.note("x" * (ch.MAX_CHARS + 50))
    found = ch.snapshot()
    assert len(found) == 1 and len(found[0]["text"]) == ch.MAX_CHARS


def test_capped(ch, monkeypatch):
    monkeypatch.setattr(ch, "LIMIT", 3)
    for n in range(5):
        ch.note("item %d" % n)
    assert texts(ch) == ["item 4", "item 3", "item 2"]


def test_search_delete_clear(ch):
    ch.note("Namaste duniya")
    ch.note("hello world")
    assert texts(ch, "namaste") == ["Namaste duniya"]
    ch.delete(ch.snapshot("hello")[0]["id"])
    assert texts(ch) == ["Namaste duniya"]
    ch.clear()
    assert ch.snapshot() == []


def test_copy_unknown_id_is_false(ch):
    assert ch.copy("does-not-exist") is False


def test_nothing_is_written_to_disk(ch, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    ch.note("stays in memory")
    assert list(tmp_path.iterdir()) == []


@pytest.mark.skipif(sys.platform != "win32", reason="Windows clipboard")
def test_private_copies_are_not_read():
    """A password manager's copy carries ExcludeClipboardContentFromMonitorProcessing."""
    original = everyday.read_clipboard()
    user32, kernel32 = everyday._win_api()
    try:
        everyday.write_clipboard("ordinary text")
        assert everyday.read_clipboard(respect_private=True) == "ordinary text"

        assert everyday._win_open(user32)
        try:
            user32.EmptyClipboard()
            data = ctypes.create_unicode_buffer("hunter2")
            handle = kernel32.GlobalAlloc(0x0002, ctypes.sizeof(data))
            pointer = kernel32.GlobalLock(handle)
            ctypes.memmove(pointer, data, ctypes.sizeof(data))
            kernel32.GlobalUnlock(handle)
            user32.SetClipboardData(13, handle)
            marker = user32.RegisterClipboardFormatW("ExcludeClipboardContentFromMonitorProcessing")
            user32.SetClipboardData(marker, kernel32.GlobalAlloc(0x0002, 4))
        finally:
            user32.CloseClipboard()
        assert everyday.read_clipboard(respect_private=True) is None
        # A paste that borrows the clipboard still gets it back to restore.
        assert everyday.read_clipboard() == "hunter2"
    finally:
        everyday.write_clipboard(original or None)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows clipboard")
def test_watcher_records_and_pause_skips(ch):
    original = everyday.read_clipboard()
    try:
        ch.set(True)
        time.sleep(1.2)
        everyday.write_clipboard("watched copy")
        time.sleep(2.5)
        ch.pause(3)
        everyday.write_clipboard("smaran's own paste")
        time.sleep(2.5)
        assert "watched copy" in texts(ch)
        assert "smaran's own paste" not in texts(ch)
        ch.set(False)
        time.sleep(1.2)
        assert not ch.active
    finally:
        ch.stop()
        everyday.write_clipboard(original or None)


def test_voice_command_respects_the_settings_switch(monkeypatch):
    from app.desktop_agent import DesktopAgent
    off = everyday.ClipboardHistory()
    monkeypatch.setattr(everyday, "clipboard_history", off)
    result = DesktopAgent._action_clipboard_history({})
    assert "off" in result["message"] and not off.active
    off.note("copied earlier")
    assert DesktopAgent._action_clipboard_history({})["items"][0]["text"] == "copied earlier"
