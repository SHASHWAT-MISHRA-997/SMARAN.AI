"""Speak: English is read aloud by Kokoro on this machine, not sent online.

It used to go to Microsoft's online voice whenever there was a connection;
the owner chose the offline voice (2026-10-09)."""
import asyncio

import app.main as main
from app.tts import kokoro


def _speak(monkeypatch, language, kokoro_ok=True):
    online = []

    async def neural(text, lang, speed, gender, pitch_hz=None):
        online.append(text)
        return b"ID3-online-mp3"

    def offline(text, lang, gender, speed):
        if not kokoro_ok:
            raise ValueError("not Latin script")
        return b"RIFF-kokoro-wav"

    monkeypatch.setattr(main, "_synthesize_neural_speech", neural)
    monkeypatch.setattr(kokoro, "synthesize", offline)
    req = main.SherpaOnnxRequest(text="Hello there", language=language)
    res = asyncio.run(main.local_espeak_tts(req, current_user=None))
    return res, online


def test_english_is_spoken_offline_and_nothing_goes_online(monkeypatch):
    res, online = _speak(monkeypatch, "en")
    assert res.headers["X-SMARAN-TTS-Engine"] == "kokoro-82m"
    assert online == []


def test_text_kokoro_cannot_read_still_gets_a_voice(monkeypatch):
    res, online = _speak(monkeypatch, "en", kokoro_ok=False)
    assert res.headers["X-SMARAN-TTS-Engine"] == "edge-neural" and online == ["Hello there"]


def test_other_languages_use_the_online_voice(monkeypatch):
    res, online = _speak(monkeypatch, "hi")
    assert res.headers["X-SMARAN-TTS-Engine"] == "edge-neural" and online
