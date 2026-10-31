"""Clipboard history: newest first, no duplicates, capped, private copies skipped."""

import ctypes
import sys
import time

import pytest

from app import clipboard_history as ch
from app.config import settings


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    yield tmp_path


def test_newest_first_and_no_duplicates():
    ch.remember("first")
    ch.remember("second")
    ch.remember("first")
    assert [i["text"] for i in ch.items()] == ["first", "second"]


def test_blank_is_ignored_and_long_text_is_cut():
    ch.remember("   ")
    ch.remember("x" * (ch.MAX_CHARS + 50))
    found = ch.items()
    assert len(found) == 1 and len(found[0]["text"]) == ch.MAX_CHARS


def test_capped(monkeypatch):
    monkeypatch.setattr(ch, "MAX_ITEMS", 3)
    for n in range(5):
        ch.remember("item %d" % n)
    assert [i["text"] for i in ch.items()] == ["item 4", "item 3", "item 2"]


def test_search_delete_clear():
    ch.remember("Namaste duniya")
    ch.remember("hello world")
    assert [i["text"] for i in ch.items("namaste")] == ["Namaste duniya"]
    ch.delete(ch.items("hello")[0]["id"])
    assert [i["text"] for i in ch.items()] == ["Namaste duniya"]
    ch.clear()
    assert ch.items() == []


def test_copy_unknown_id_is_false():
    assert ch.copy("does-not-exist") is False


@pytest.mark.skipif(sys.platform != "win32", reason="Windows clipboard")
def test_private_copies_are_not_read():
    """A password manager's copy carries ExcludeClipboardContentFromMonitorProcessing."""
    original = ch.read_text()
    user32, kernel32 = ch._api()
    try:
        ch.write_text("ordinary text")
        assert ch.read_text() == "ordinary text"

        assert ch._open(user32)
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
        assert ch.read_text() is None
        # A paste that borrows the clipboard still gets it back to restore.
        assert ch.read_text(respect_private=False) == "hunter2"
    finally:
        if original is not None:
            ch.write_text(original)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows clipboard")
def test_watcher_records_and_pause_skips():
    original = ch.read_text()
    try:
        ch.watcher.set(True)
        time.sleep(1.2)
        ch.write_text("watched copy")
        time.sleep(2.5)
        ch.pause(3)
        ch.write_text("smaran's own paste")
        time.sleep(2.5)
        texts = [i["text"] for i in ch.items()]
        assert "watched copy" in texts
        assert "smaran's own paste" not in texts
    finally:
        ch.watcher.set(False)
        if original is not None:
            ch.write_text(original)
