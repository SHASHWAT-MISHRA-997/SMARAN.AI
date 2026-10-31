"""Dictation: the recorder writes a valid WAV, a too-short press writes nothing,
and the transcript goes to the paste routine."""

import sys
import wave

import pytest

from app import dictation


def test_wav_is_16k_mono(tmp_path):
    pcm = b"\x00\x01" * dictation.RATE   # one second
    path = dictation._write_wav(pcm)
    try:
        with wave.open(path) as w:
            assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)
            assert w.getnframes() == dictation.RATE
    finally:
        import os
        os.remove(path)


def test_short_press_writes_nothing(monkeypatch):
    pasted = []
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append, raising=False)
    dictation._finish(b"\x00" * 100)
    assert pasted == []
    assert dictation._state["busy"] is False


def test_words_are_pasted(monkeypatch):
    pasted = []
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live: " namaste duniya ")
    monkeypatch.setattr("app.pc_direct._paste_text", pasted.append)
    dictation._finish(b"\x00\x01" * dictation.RATE)
    assert pasted == ["namaste duniya"]
    assert dictation._state["last_chars"] == len("namaste duniya")


def test_silence_says_why(monkeypatch):
    monkeypatch.setattr("app.utils._transcribe_local_media", lambda path, lang, live: "")
    monkeypatch.setattr("app.pc_direct._paste_text", lambda text: pytest.fail("nothing to paste"))
    dictation._finish(b"\x00\x01" * dictation.RATE)
    assert "Nothing was heard" in dictation._state["error"]


@pytest.mark.skipif(sys.platform != "win32", reason="winmm")
def test_microphone_records_or_explains():
    """On a machine with a microphone this records real audio; without one,
    the error names the setting to check instead of a bare code."""
    recorder = dictation._Recorder()
    try:
        recorder.start()
    except RuntimeError as exc:
        assert "Microphone" in str(exc) or "microphone" in str(exc)
        return
    import time
    time.sleep(0.6)
    pcm = recorder.stop()
    assert len(pcm) > dictation.RATE   # over half a second of 16-bit samples
