"""Microphone recordings must not pile up in the data folder."""
import os
import time

from app import main


def test_old_recordings_are_swept_and_fresh_ones_kept(tmp_path, monkeypatch):
    monkeypatch.setattr(main.settings, "DATA_DIR", str(tmp_path))
    old = tmp_path / "voice_old.webm"
    fresh = tmp_path / "voice_fresh.webm"
    other = tmp_path / "keep.webm"
    for f in (old, fresh, other):
        f.write_bytes(b"x")
    hour_ago = time.time() - 3600
    os.utime(old, (hour_ago, hour_ago))
    os.utime(other, (hour_ago, hour_ago))

    assert main._sweep_voice_recordings() == 1
    assert not old.exists()
    assert fresh.exists()     # may still be in use by a running transcription
    assert other.exists()     # not ours
