"""Read a reply aloud in Google's Gemini voice, whatever model wrote it.

The owner asked for every model - local and cloud - to sound like Gemini.
The reply text is the same whichever model answered, so the voice is a
choice made here, not per model. Gemini's speech models take the text and
return 24 kHz 16-bit mono PCM, which is wrapped as WAV.

Measured 2026-10-11 with the owner's key: gemini-3.1-flash-tts-preview and
gemini-2.5-flash-preview-tts both worked, the pro model was over its free
quota (429). A Hindi sentence came back from Whisper word for word. It is
slower than the other voices - about 5 s before a line can start, against
about 1 s - which the setting says. Any failure (no key, quota, network)
raises, and the caller falls back to the usual voices.

Only the text is sent, with the user's own key; nothing is stored.
"""
from __future__ import annotations

import base64
import io
import json
import os
import urllib.error
import urllib.request
import wave

MODELS = ("gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts")
# The same speakers Gemini Live uses for the characters.
VOICES = {"female": "Aoede", "male": "Orus"}
_URL = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent"


class GeminiVoiceUnavailable(RuntimeError):
    pass


def available() -> bool:
    return bool(os.getenv("GEMINI_API_KEY", "").strip())


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(pcm)
    return out.getvalue()


def synthesize(text: str, gender: str = "female", timeout: float = 45.0) -> bytes:
    """WAV bytes of `text` in the Gemini voice, or GeminiVoiceUnavailable."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise GeminiVoiceUnavailable("No Gemini key is set.")
    text = (text or "").strip()[:4000]
    if not text:
        raise GeminiVoiceUnavailable("Nothing to say.")
    body = json.dumps({
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {
                "voiceName": VOICES.get(gender, VOICES["female"])}}},
        },
    }).encode("utf-8")
    pcm, rate = _speak(key, body, timeout)
    return _wav(pcm, rate)


def _speak(key: str, body: bytes, timeout: float):
    """(PCM, sample rate) from the first speech model that answers."""
    last = "no model answered"
    for model in MODELS:
        request = urllib.request.Request(
            _URL % model, data=body,
            headers={"x-goog-api-key": key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                data = json.load(response)
            part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
            pcm = base64.b64decode(part["data"])
            if not pcm:
                raise ValueError("empty audio")
            rate = 24000
            mime = str(part.get("mimeType", ""))
            if "rate=" in mime:
                try:
                    rate = int(mime.split("rate=")[1].split(";")[0].split(",")[0].strip())
                except ValueError:
                    pass
            return pcm, rate
        except urllib.error.HTTPError as exc:
            last = "HTTP %s from %s" % (exc.code, model)
        except Exception as exc:  # noqa: BLE001 - try the next model, then give up
            last = "%s from %s" % (type(exc).__name__, model)
    raise GeminiVoiceUnavailable(last)


def dialogue(turns, voices: dict, timeout: float = 120.0):
    """Two (or more) named speakers in one go - Gemini's multi-speaker voice.

    `turns` is [(speaker, text), ...]; `voices` maps each speaker's name to a
    Gemini voice. Returns (PCM, rate). Measured with the owner's free key on
    2026-11-09: both speech models answered with two distinct voices."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise GeminiVoiceUnavailable("No Gemini key is set.")
    names = list(voices)
    script = "\n".join("%s: %s" % (who, " ".join(str(text).split())) for who, text in turns)
    body = json.dumps({
        "contents": [{"parts": [{"text": "TTS the following conversation between %s:\n%s"
                                         % (" and ".join(names), script)}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"multiSpeakerVoiceConfig": {"speakerVoiceConfigs": [
                {"speaker": who, "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}
                for who, voice in voices.items()]}},
        },
    }).encode("utf-8")
    return _speak(key, body, timeout)
