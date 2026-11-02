"""Dictate into any app: press a shortcut, speak, press it again.

The words are written into whichever window is in front - a browser, Word,
Notepad, a chat box - the way Windows' own Win+H does, but understood by
faster-whisper on this machine, so Hindi and Hinglish work and nothing is
uploaded.

Windows only, and only in the installed app (a system-wide hotkey is held by
the process; run from source it would steal the key from the developer's
editor). Off until a shortcut is chosen in Settings -> General.

Recording uses winmm's waveIn through ctypes: it is in every Windows, where
an audio package would be one more native wheel in the installer.
"""
from __future__ import annotations

import ctypes
import logging
import os
import sys
import tempfile
import threading
import time
import wave
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

RATE = 16000            # what the speech model wants; no resampling needed
CHUNK_BYTES = RATE * 2 // 10   # 100 ms of 16-bit mono per buffer
BUFFERS = 8
MAX_SECONDS = 120       # a forgotten recording stops itself

_state: Dict = {"recording": False, "busy": False, "error": "", "last_chars": 0}
_lock = threading.Lock()


# --- recording ----------------------------------------------------------------

class _Recorder:
    """16 kHz mono PCM from the default microphone, collected in memory."""

    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.frames: List[bytes] = []
        self.error = ""

    def start(self) -> None:
        self._stop.clear()
        self.frames = []
        self.error = ""
        ready = threading.Event()
        self._thread = threading.Thread(target=self._run, args=(ready,), name="dictation-mic", daemon=True)
        self._thread.start()
        ready.wait(3)
        if self.error:
            raise RuntimeError(self.error)

    def stop(self) -> bytes:
        self._stop.set()
        if self._thread:
            self._thread.join(5)
        return b"".join(self.frames)

    def _run(self, ready: threading.Event) -> None:
        from ctypes import wintypes

        class WAVEFORMATEX(ctypes.Structure):
            _fields_ = [("wFormatTag", wintypes.WORD), ("nChannels", wintypes.WORD),
                        ("nSamplesPerSec", wintypes.DWORD), ("nAvgBytesPerSec", wintypes.DWORD),
                        ("nBlockAlign", wintypes.WORD), ("wBitsPerSample", wintypes.WORD),
                        ("cbSize", wintypes.WORD)]

        class WAVEHDR(ctypes.Structure):
            pass
        WAVEHDR._fields_ = [("lpData", ctypes.c_void_p), ("dwBufferLength", wintypes.DWORD),
                            ("dwBytesRecorded", wintypes.DWORD), ("dwUser", ctypes.c_size_t),
                            ("dwFlags", wintypes.DWORD), ("dwLoops", wintypes.DWORD),
                            ("lpNext", ctypes.c_void_p), ("reserved", ctypes.c_size_t)]

        WAVE_MAPPER, WHDR_DONE = 0xFFFFFFFF, 0x00000001
        winmm = ctypes.windll.winmm
        fmt = WAVEFORMATEX(1, 1, RATE, RATE * 2, 2, 16, 0)
        handle = ctypes.c_void_p()
        result = winmm.waveInOpen(ctypes.byref(handle), WAVE_MAPPER, ctypes.byref(fmt), 0, 0, 0)
        if result != 0:
            self.error = ("The microphone could not be opened (code %d). Check Windows Settings > "
                          "Privacy > Microphone, and that a microphone is connected." % result)
            ready.set()
            return

        size = ctypes.sizeof(WAVEHDR)
        buffers = [ctypes.create_string_buffer(CHUNK_BYTES) for _ in range(BUFFERS)]
        headers = [WAVEHDR(ctypes.cast(b, ctypes.c_void_p), CHUNK_BYTES, 0, 0, 0, 0, None, 0) for b in buffers]

        def collect(header) -> None:
            if header.dwBytesRecorded:
                self.frames.append(ctypes.string_at(header.lpData, header.dwBytesRecorded))

        try:
            for header in headers:
                winmm.waveInPrepareHeader(handle, ctypes.byref(header), size)
                winmm.waveInAddBuffer(handle, ctypes.byref(header), size)
            winmm.waveInStart(handle)
            ready.set()
            began = time.monotonic()
            while not self._stop.is_set() and time.monotonic() - began < MAX_SECONDS:
                for header in headers:
                    if header.dwFlags & WHDR_DONE:
                        collect(header)
                        header.dwFlags &= ~WHDR_DONE
                        header.dwBytesRecorded = 0
                        winmm.waveInAddBuffer(handle, ctypes.byref(header), size)
                time.sleep(0.02)
            winmm.waveInStop(handle)
            winmm.waveInReset(handle)   # hands back the part-filled buffers
            for header in headers:
                if header.dwFlags & WHDR_DONE:
                    collect(header)
        finally:
            for header in headers:
                winmm.waveInUnprepareHeader(handle, ctypes.byref(header), size)
            winmm.waveInClose(handle)
            ready.set()


_recorder = _Recorder()


def _beep(rising: bool) -> None:
    try:
        import winsound
        winsound.Beep(880 if rising else 520, 90)
    except Exception:  # noqa: BLE001 - a missing sound is not worth failing over
        pass


def _write_wav(pcm: bytes) -> str:
    fd, path = tempfile.mkstemp(prefix="dictation_", suffix=".wav")
    os.close(fd)
    with wave.open(path, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(pcm)
    return path


def transcribe(pcm: bytes) -> Optional[str]:
    """Speech to text for a recording. None when it is too short to be speech
    (under a third of a second: a double press). Used by the screen buddy too."""
    if len(pcm) < RATE * 2 // 3:
        return None
    path = _write_wav(pcm)
    try:
        from app.utils import _transcribe_local_media
        return (_transcribe_local_media(path, "auto", False) or "").strip()
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def _finish(pcm: bytes) -> None:
    """Speech to text, then into the window in front."""
    try:
        text = transcribe(pcm)
        if text is None:
            return
        if not text:
            _state["error"] = "Nothing was heard. Check the microphone and speak a little closer."
            return
        # The window in front never changed: the hotkey does not take focus.
        from app.pc_direct import _paste_text
        _paste_text(text)
        _state.update(error="", last_chars=len(text))
    except Exception as exc:  # noqa: BLE001 - reported in Settings, never raised into the hotkey loop
        logger.warning("dictation failed: %s", exc, exc_info=True)
        _state["error"] = "Dictation failed: %s" % exc
    finally:
        _state["busy"] = False


def toggle() -> None:
    """One press starts, the next stops and writes the words."""
    with _lock:
        if _state["busy"]:
            return
        if not _state["recording"]:
            try:
                _recorder.start()
            except Exception as exc:  # noqa: BLE001
                _state["error"] = str(exc)
                return
            _state.update(recording=True, error="")
            _beep(True)
            return
        _state.update(recording=False, busy=True)
        pcm = _recorder.stop()
        _beep(False)
    threading.Thread(target=_finish, args=(pcm,), name="dictation-write", daemon=True).start()


# --- the shortcut -------------------------------------------------------------

def _make_hotkey():
    """desktop_prefs' shortcut class, on an id of its own, pressing toggle()."""
    from app.desktop_prefs import _Hotkey

    class _DictateHotkey(_Hotkey):
        def stop(self) -> None:
            super().stop()
            # Turning the shortcut off mid-recording closes the microphone.
            if _state["recording"]:
                _recorder.stop()
                _state["recording"] = False

    return _DictateHotkey(hotkey_id=2, on_press=toggle, alternatives=False)


hotkey = _make_hotkey()


def status() -> Dict:
    return {
        "dictate_active": hotkey.active,
        "dictate_error": hotkey.error or _state["error"],
        "dictate_recording": _state["recording"],
        "dictate_busy": _state["busy"],
    }
