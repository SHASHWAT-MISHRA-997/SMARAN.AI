"""Wispr Flow-style cleanup on the PC hotkey: self-corrections, noise, quiet
recordings. The same sentences as frontend/tests/dictation-clean.test.mjs."""
import array
import math

from app import dictation


def test_fillers_stutters_and_full_stop():
    assert dictation.tidy("um so the the meeting is uh tomorrow") == "So the meeting is tomorrow."


def test_self_corrections_keep_what_was_meant():
    assert dictation.tidy("kal 5 baje milte hain, nahi 6 baje") == "Kal 6 baje milte hain."
    assert dictation.tidy("send it to Rahul no wait to Amit") == "Send it to Amit."
    assert dictation.tidy("the price is 200 sorry 250 rupees") == "The price is 250 rupees."
    assert dictation.tidy("book the hall. scratch that. book the garden") == "Book the garden."


def test_ordinary_nahi_is_not_a_correction():
    assert dictation.tidy("main kal nahi aaunga") == "Main kal nahi aaunga."
    assert dictation.tidy("I actually liked it") == "I actually liked it."


def test_noise_is_not_written():
    for heard in ("Thank you for watching!", "[Music]", "♪ ♪", "you"):
        assert dictation.shape(heard, {"dictation_style": "tidy"}) == ("", "")
    assert dictation.shape("Thank you for the help", {})[0] == "Thank you for the help."


def _pcm(samples):
    return array.array("h", samples).tobytes()


def test_a_quiet_room_is_not_sent_to_the_recogniser():
    rate = dictation.RATE
    hum = [int(60 * math.sin(i / 7)) for i in range(rate * 2)]
    assert not dictation.has_speech(_pcm(hum))
    voice = hum[:rate] + [int(6000 * math.sin(i / 3)) for i in range(rate // 2)] + hum[:rate // 2]
    assert dictation.has_speech(_pcm(voice))
    assert dictation.transcribe(_pcm(hum)) is None
