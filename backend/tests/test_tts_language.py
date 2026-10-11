"""The reply decides which voice speaks it: a Hindi reply is not read by an
English voice because the response-language setting says English."""
import asyncio

import pytest

import app.main as main
from app.tts import kokoro
from app.tts.language import looks_hinglish, spoken_language


@pytest.mark.parametrize("text,requested,expected", [
    ("नमस्ते, आज मौसम बहुत अच्छा है।", "en", "hi"),
    ("नमस्कार, तुम्ही कसे आहात?", "mr", "mr"),
    ("કેમ છો? બધું બરાબર છે.", "en", "gu"),
    ("வணக்கம், எப்படி இருக்கீங்க?", "en", "ta"),
    ("আপনি কেমন আছেন?", "en", "bn"),
    ("Namaste, aaj mausam bahut accha hai. Aap kaise hain?", "en", "hi-latn"),
    ("haan bilkul, main abhi kar deti hoon", "en", "hi-latn"),
    ("The weather in Delhi is clear with a high of 33 degrees.", "en", "en"),
    ("Main thing to remember is to save your work.", "en", "en"),
    ("Hello there", "en", "en"),
    ("Bonjour, comment allez-vous ?", "fr", "fr"),
    # Mostly English with one Hindi word stays English.
    ("The Hindi word for water is पानी, used every day by millions.", "en", "en"),
])
def test_spoken_language(text, requested, expected):
    assert spoken_language(text, requested) == expected


def test_english_with_a_couple_of_loanwords_is_not_hinglish():
    assert not looks_hinglish("I had chai and samosa with my friends at the market today.")


def _speak(monkeypatch, text, language="en"):
    online = []

    async def neural(text, lang, speed, gender, pitch_hz=None):
        online.append(lang)
        return b"ID3-online-mp3"

    def offline(text, lang, gender, speed):
        return b"RIFF-kokoro-wav"

    monkeypatch.setattr(main, "_synthesize_neural_speech", neural)
    monkeypatch.setattr(kokoro, "synthesize", offline)
    req = main.SherpaOnnxRequest(text=text, language=language)
    return asyncio.run(main.local_espeak_tts(req, current_user=None)), online


def test_hindi_reply_with_english_setting_gets_the_hindi_voice(monkeypatch):
    res, online = _speak(monkeypatch, "नमस्ते, आप कैसे हैं?")
    assert online == ["hi"] and res.headers["X-SMARAN-TTS-Language"] == "hi"


def test_hinglish_reply_gets_the_indian_voice_not_kokoro(monkeypatch):
    res, online = _speak(monkeypatch, "Haan, aaj mausam bahut accha hai.")
    assert online == ["hi-latn"] and res.headers["X-SMARAN-TTS-Engine"] == "edge-neural"
    assert main.NEURAL_VOICES["hi-latn"]["female"].startswith("en-IN-")


def test_english_reply_still_stays_offline(monkeypatch):
    res, online = _speak(monkeypatch, "The weather is clear today.")
    assert online == [] and res.headers["X-SMARAN-TTS-Engine"] == "kokoro-82m"


def test_a_call_on_the_english_setting_answers_in_the_language_spoken():
    """English in chat means "follow the person"; a call means the same."""
    from app.main import _live_voice_system_prompt
    assert "whatever language the person speaks" in _live_voice_system_prompt("en", "myra")
    assert "Respond in Hindi" in _live_voice_system_prompt("hi", "myra")


def _speak_gemini(monkeypatch, gemini):
    from app.tts import gemini_tts

    async def neural(text, lang, speed, gender, pitch_hz=None):
        return b"ID3-online-mp3"

    monkeypatch.setattr(main, "_synthesize_neural_speech", neural)
    monkeypatch.setattr(kokoro, "synthesize", lambda *a: b"RIFF-kokoro-wav")
    monkeypatch.setattr(gemini_tts, "synthesize", gemini)
    req = main.SherpaOnnxRequest(text="Haan, aaj mausam accha hai.", language="en", engine="gemini")
    return asyncio.run(main.local_espeak_tts(req, current_user=None))


def test_gemini_voice_reads_any_reply_when_chosen(monkeypatch):
    res = _speak_gemini(monkeypatch, lambda text, gender: b"RIFF-gemini")
    assert res.headers["X-SMARAN-TTS-Engine"] == "gemini-tts" and res.body == b"RIFF-gemini"


def test_gemini_voice_failing_still_speaks_and_says_why(monkeypatch):
    from app.tts import gemini_tts

    def fail(text, gender):
        raise gemini_tts.GeminiVoiceUnavailable("HTTP 429 from gemini-3.1-flash-tts-preview")
    res = _speak_gemini(monkeypatch, fail)
    assert res.headers["X-SMARAN-TTS-Engine"] == "edge-neural"
    assert "429" in res.headers["X-SMARAN-TTS-Fallback"]


def test_gemini_voice_needs_a_key(monkeypatch):
    from app.tts import gemini_tts
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(gemini_tts.GeminiVoiceUnavailable):
        gemini_tts.synthesize("hello")
