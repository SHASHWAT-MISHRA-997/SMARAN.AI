"""Text Whisper invents from a quiet room is dropped; real speech is kept."""
import types

from app.utils import _imagined


def seg(no_speech, logprob):
    return types.SimpleNamespace(no_speech_prob=no_speech, avg_logprob=logprob, text="you")


def test_room_noise_text_is_dropped():
    assert _imagined(seg(0.85, -1.4))


def test_quiet_but_real_speech_is_kept():
    assert not _imagined(seg(0.7, -0.4))      # unsure there is speech, sure of the words
    assert not _imagined(seg(0.1, -1.3))      # sure there is speech, unsure of the words


def test_missing_fields_keep_the_text():
    assert not _imagined(types.SimpleNamespace(text="hello"))
