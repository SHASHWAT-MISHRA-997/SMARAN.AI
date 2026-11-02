"""Local speech-to-text decodes the recording itself.

faster-whisper 1.2.1, given a path, calls av.open(..., metadata_errors=...),
which PyAV 19 removed: every transcription in the installed app failed with
"open() got an unexpected keyword argument 'metadata_errors'"."""
import subprocess

import numpy as np
import pytest

from app import utils
from app.video import continuity

FF = continuity.ffmpeg_path()


@pytest.mark.skipif(not FF, reason="no ffmpeg here")
def test_decode_gives_16khz_mono_float_samples(tmp_path):
    clip = tmp_path / "tone.mp3"
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    "sine=frequency=440:duration=2:sample_rate=44100", "-ac", "2", str(clip)], check=True)
    audio = utils.decode_for_whisper(str(clip))
    assert audio.dtype == np.float32
    assert 1.9 <= len(audio) / 16000 <= 2.2
    assert 0.02 < float(np.abs(audio).max()) <= 1.0   # ffmpeg's sine is at 1/8 scale


def test_whisper_is_given_samples_not_a_path(monkeypatch, tmp_path):
    given = []

    class Model:
        def transcribe(self, audio, **_kw):
            given.append(audio)
            seg = type("S", (), {"text": " hello", "start": 0.0, "end": 0.5})()
            return [seg], None

    monkeypatch.setattr(utils, "_get_whisper_model", lambda name: Model())
    monkeypatch.setattr(utils, "decode_for_whisper", lambda path: np.zeros(1600, dtype=np.float32))
    clip = tmp_path / "x.wav"
    clip.write_bytes(b"RIFF")
    assert utils._transcribe_local_media(str(clip), "en") == "hello"
    assert given and isinstance(given[0], np.ndarray)
