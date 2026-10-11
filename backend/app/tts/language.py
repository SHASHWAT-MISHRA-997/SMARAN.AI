"""Which language a reply is spoken in: decided by the reply, not the setting.

The voice was chosen from the "response language" setting alone. With it on
English, a Hindi reply was handed to the English voices: Devanagari made the
online English voice fail outright, so the app fell back to Windows' American
"Zira" voice - Hindi in an English accent, which is what the owner heard on
2026-10-11. Hinglish in Latin letters went to Kokoro, which reads it as
English spelling.

Measured that day by speaking a sentence and letting Whisper (Hindi) write
down what it heard, against what was meant (character error rate):

    Devanagari, en-IN voice ........ failed, no audio
    Devanagari, hi-IN Swara ........ 0.000
    Hinglish,   Kokoro ............. 0.189  "namaast ... bhaahat ... saakti"
    Hinglish,   en-IN Neerja ....... 0.000
    Hinglish,   hi-IN Swara ........ 0.028
    Hinglish,   en-US Ava (multi) .. 0.306

So: text in an Indian script is spoken by that language's voice, and Hinglish
by the Indian voice ("hi-latn" in NEURAL_VOICES). English stays on Kokoro.
"""
from __future__ import annotations

import re

# Unicode blocks of the scripts the neural voices speak.
_SCRIPTS = (
    ("deva", 0x0900, 0x097F), ("beng", 0x0980, 0x09FF), ("guru", 0x0A00, 0x0A7F),
    ("gujr", 0x0A80, 0x0AFF), ("taml", 0x0B80, 0x0BFF), ("telu", 0x0C00, 0x0C7F),
    ("knda", 0x0C80, 0x0CFF), ("mlym", 0x0D00, 0x0D7F), ("arab", 0x0600, 0x06FF),
    ("cyrl", 0x0400, 0x04FF),
)
_SCRIPT_LANG = {"beng": "bn", "guru": "pa", "gujr": "gu", "taml": "ta", "telu": "te",
                "knda": "kn", "mlym": "ml", "arab": "ur", "cyrl": "ru"}
# Devanagari is written for Hindi, Marathi and Nepali; the setting says which.
_DEVANAGARI_LANGS = {"hi", "mr", "ne"}

# Words that are Hindi and not English. Short English look-alikes ("main",
# "to", "me", "is", "par") are left out on purpose.
_HINDI_WORDS = frozenset("""
hai hain hoon hun hu ho nahi nahin nhi kya kyun kyu kaise kaisa kaisi aap aapka aapki aapke aapko
tum tumhe tumhara tumhari mujhe mujhko mera meri mere tera teri accha achha acha theek thik haan
bahut bohot bhi aur yeh ye woh wo kar karo karna karte karti karta raha rahi rahe tha thi gaya gayi
sakta sakti sakte chahiye abhi kuch sab kaun kab kahan yahan wahan matlab lekin ka ki ke ko se
mein hum humein hamara apna apni apne jaise waise kitna kitne kitni dekho batao bataiye boliye
namaste dhanyavaad shukriya ji
""".split())
_WORD = re.compile(r"[a-z]+")


def _script_of(ch: str) -> str:
    code = ord(ch)
    for name, lo, hi in _SCRIPTS:
        if lo <= code <= hi:
            return name
    return ""


def looks_hinglish(text: str) -> bool:
    """Hindi written in Latin letters ("aaj mausam accha hai")."""
    words = _WORD.findall((text or "").lower())
    if not words:
        return False
    hits = sum(1 for w in words if w in _HINDI_WORDS)
    return hits >= 2 and hits / len(words) >= 0.2


def spoken_language(text: str, requested: str = "en") -> str:
    """The language code to speak `text` in.

    Returns the requested code unless the text says otherwise: an Indian (or
    Urdu / Russian) script picks that language, and Hinglish asked to be
    spoken as English becomes "hi-latn"."""
    requested = (requested or "en").lower()
    base = requested.split("-")[0]
    counts: dict = {}
    letters = 0
    for ch in text or "":
        if ch.isalpha():
            letters += 1
            script = _script_of(ch)
            if script:
                counts[script] = counts.get(script, 0) + 1
    if counts and letters:
        script, n = max(counts.items(), key=lambda kv: kv[1])
        if n / letters >= 0.3:
            if script == "deva":
                return base if base in _DEVANAGARI_LANGS else "hi"
            return _SCRIPT_LANG[script]
    if base == "en" and looks_hinglish(text):
        return "hi-latn"
    return requested
