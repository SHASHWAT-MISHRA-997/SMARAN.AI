"""The fp16 Kokoro model returns NaN for some ordinary sentences; that must
not reach the speaker as silence."""
import numpy as np
import pytest

from app.tts import kokoro


def test_a_nan_sentence_is_spoken_in_halves(monkeypatch):
    def fake(text, voice, speed):
        # The whole sentence fails, as the real model did; halves work.
        return None if len(text.split()) > 6 else np.ones(100, dtype=np.float32) * 0.5

    monkeypatch.setattr(kokoro, "_samples", fake)
    words = "Please remind me to call my mother at seven thirty tomorrow evening.".split()
    out = kokoro._speak_words(words, "af_heart", 1.0, depth=0)
    assert np.isfinite(out).all() and np.abs(out).max() > 0.4
    # Two pieces of speech with a short pause between them.
    assert out.size == 200 + int(kokoro.SAMPLE_RATE * 0.12)


def test_when_nothing_works_it_raises_so_the_online_voice_takes_over(monkeypatch):
    monkeypatch.setattr(kokoro, "_samples", lambda text, voice, speed: None)
    with pytest.raises(kokoro.KokoroError):
        kokoro._speak_words(["Hello", "there"], "af_heart", 1.0, depth=0)
