"""Music composed and played on this computer - always available, offline.

The cloud music engines both refuse on a free account: Google's Lyria needs
a Gemini plan with billing, and MusicGen on Hugging Face shares a few
minutes of free GPU a day per connection, used up by mid-day (2026-11-10).
"Music" then failed outright. This makes a real track from the description
every time, with no download and no account:

  1. plan(): a text model turns the description into a composition - tempo,
     key, major or minor, a chord progression, a style, which instruments,
     rain or not. With no model available, words in the description decide
     ("lo-fi", "sad", "fast", "piano", "rain"...).
  2. render(): numpy plays it - piano, pad, bass, pluck melody, strings and a
     drum kit, synthesised from sine partials, envelopes and noise - and
     mixes it to a 44.1 kHz stereo WAV.

It sounds like a small synthesiser band, not a studio recording, and the
result says it was composed here. Nothing is copied from any recording.
"""
from __future__ import annotations

import asyncio
import io
import json
import math
import random
import re
import wave
from typing import Dict, List

import numpy as np

RATE = 44100
NOTE = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6,
        "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
SCALES = {"major": [0, 2, 4, 5, 7, 9, 11], "minor": [0, 2, 3, 5, 7, 8, 10]}
STYLES = ("lofi", "ambient", "pop", "cinematic", "electronic", "acoustic", "classical")
INSTRUMENTS = ("piano", "pad", "bass", "drums", "pluck", "strings")


# --- the plan --------------------------------------------------------------

def guess(prompt: str) -> Dict:
    """A plan from the words alone, used when no text model answers."""
    p = prompt.lower()
    has = lambda *words: any(re.search(r"\b%s" % w, p) for w in words)  # noqa: E731
    style = ("lofi" if has("lo-?fi", "lofi", "chill", "study") else "ambient" if has("ambient", "calm", "relax", "sleep", "meditat")
             else "cinematic" if has("cinematic", "epic", "film", "trailer", "orchestra") else "electronic" if has("edm", "electro", "techno", "house", "synth")
             else "classical" if has("classical", "piano solo") else "acoustic" if has("acoustic", "guitar", "folk") else "pop")
    minor = has("sad", "dark", "melanchol", "emotional", "night", "rain", "mysterious", "tense")
    tempo = (72 if style in ("lofi", "ambient") else 90 if style in ("cinematic", "classical", "acoustic") else 118)
    if has("fast", "energetic", "upbeat", "dance", "party"):
        tempo = 128
    if has("slow", "sleep", "calm"):
        tempo = min(tempo, 70)
    if has("sad", "melanchol", "emotional", "heartbreak", "lonely"):
        tempo = min(tempo, 80)
        if style == "pop" and has("piano"):
            style = "classical"
    instruments = {"lofi": ["piano", "bass", "drums", "pad"], "ambient": ["pad", "pluck", "strings"],
                   "cinematic": ["strings", "pad", "piano", "drums"], "electronic": ["pluck", "bass", "drums", "pad"],
                   "classical": ["piano", "strings"], "acoustic": ["pluck", "bass", "piano"],
                   "pop": ["piano", "bass", "drums", "pluck"]}[style]
    for name in INSTRUMENTS:
        if has(name) and name not in instruments:
            instruments.append(name)
    if has("no drums", "without drums"):
        instruments = [i for i in instruments if i != "drums"]
    return {"tempo": tempo, "key": "A" if minor else "C", "scale": "minor" if minor else "major",
            "progression": [1, 6, 3, 7] if minor else [1, 5, 6, 4], "style": style,
            "instruments": instruments, "rain": has("rain", "storm"), "title": prompt[:60]}


def _clean(plan: Dict, fallback: Dict) -> Dict:
    out = dict(fallback)
    try:
        out["tempo"] = int(min(170, max(55, float(plan.get("tempo", out["tempo"])))))
    except (TypeError, ValueError):
        pass
    key = str(plan.get("key", "")).strip().capitalize()
    if key in NOTE:
        out["key"] = key
    if plan.get("scale") in SCALES:
        out["scale"] = plan["scale"]
    progression = [int(d) for d in plan.get("progression") or [] if str(d).isdigit() and 1 <= int(d) <= 7]
    if 2 <= len(progression) <= 8:
        out["progression"] = progression
    if plan.get("style") in STYLES:
        out["style"] = plan["style"]
    chosen = [i for i in plan.get("instruments") or [] if i in INSTRUMENTS]
    if chosen:
        out["instruments"] = chosen
    if isinstance(plan.get("rain"), bool):
        out["rain"] = plan["rain"]
    if plan.get("title"):
        out["title"] = str(plan["title"])[:60]
    return out


async def plan(prompt: str) -> Dict:
    """The composition for a description, from a text model when one answers."""
    fallback = guess(prompt)
    try:
        from app import llm_text
        # A slow model is not worth minutes: 25 seconds, then the words decide.
        reply = await asyncio.wait_for(llm_text.ask(
            "You arrange music. Reply with JSON only, no prose: {\"title\": short title, \"tempo\": BPM 55-170, "
            "\"key\": one of C C# D Eb E F F# G Ab A Bb B, \"scale\": \"major\" or \"minor\", "
            "\"progression\": 4 scale degrees 1-7, \"style\": one of %s, \"instruments\": a list from %s, "
            "\"rain\": true or false}." % (", ".join(STYLES), ", ".join(INSTRUMENTS)),
            "Music wanted: %s" % prompt), timeout=25)
        found = re.search(r"\{.*\}", reply or "", re.S)
        return _clean(json.loads(found.group(0)), fallback) if found else fallback
    except Exception:  # noqa: BLE001 - the words alone still make a plan
        return fallback


# --- the instruments -------------------------------------------------------

def _freq(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def _env(n: int, attack: float, decay: float) -> np.ndarray:
    t = np.arange(n) / RATE
    rise = np.clip(t / max(attack, 1e-3), 0, 1)
    return rise * np.exp(-t / max(decay, 1e-3))


def _tone(midi: float, seconds: float, partials, attack: float, decay: float, detune: float = 0.0) -> np.ndarray:
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    f = _freq(midi)
    wave_ = np.zeros(n)
    for k, amp in partials:
        wave_ += amp * np.sin(2 * np.pi * f * k * t)
        if detune:
            wave_ += amp * 0.5 * np.sin(2 * np.pi * f * k * (1 + detune) * t)
    return wave_ * _env(n, attack, decay)


VOICE = {
    "piano": dict(partials=[(1, 1), (2, .45), (3, .22), (4, .12), (5, .06)], attack=.004, decay=.9, level=.30),
    "pluck": dict(partials=[(1, 1), (2, .6), (3, .3), (5, .1)], attack=.002, decay=.28, level=.22),
    "pad": dict(partials=[(1, 1), (2, .35), (3, .15)], attack=.6, decay=6.0, level=.10),
    "strings": dict(partials=[(1, 1), (2, .5), (3, .33), (4, .25), (5, .2)], attack=.35, decay=5.0, level=.08),
    "bass": dict(partials=[(1, 1), (2, .3)], attack=.01, decay=.5, level=.34),
}


def _add(track: np.ndarray, sound: np.ndarray, at: float) -> None:
    start = int(at * RATE)
    if start >= len(track):
        return
    end = min(len(track), start + len(sound))
    track[start:end] += sound[: end - start]


def _kick() -> np.ndarray:
    n = int(.35 * RATE)
    t = np.arange(n) / RATE
    pitch = 50 + 90 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * np.exp(-t * 9)


def _snare(rng) -> np.ndarray:
    n = int(.22 * RATE)
    t = np.arange(n) / RATE
    noise = rng.uniform(-1, 1, n)
    return (0.7 * noise * np.exp(-t * 20) + 0.4 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30)) * .6


def _hat(rng) -> np.ndarray:
    n = int(.06 * RATE)
    noise = rng.uniform(-1, 1, n)
    noise = np.diff(noise, prepend=0)          # high-passed
    return noise * np.exp(-np.arange(n) / RATE * 70) * .25


def render(plan_: Dict, seconds: float = 30.0, seed: int = 0) -> bytes:
    """The plan played as a 44.1 kHz stereo WAV."""
    rng = np.random.default_rng(seed or random.randrange(1 << 30))
    beat = 60.0 / plan_["tempo"]
    bar = 4 * beat
    bars = max(2, int(math.ceil(seconds / bar)))
    total = bars * bar + 2.0
    left = np.zeros(int(total * RATE))
    right = np.zeros_like(left)
    root = 48 + NOTE[plan_["key"]]
    scale = SCALES[plan_["scale"]]
    style = plan_["style"]
    instruments = set(plan_["instruments"])
    swing = beat * (0.12 if style == "lofi" else 0)

    def degree(d: int, octave: int = 0) -> int:
        return root + scale[(d - 1) % 7] + 12 * ((d - 1) // 7 + octave)

    def chord(d: int) -> List[int]:
        return [degree(d), degree(d + 2), degree(d + 4)]

    melody_note = 5
    for b in range(bars):
        at = b * bar
        d = plan_["progression"][b % len(plan_["progression"])]
        notes = chord(d)
        if "pad" in instruments:
            for m in notes:
                s = _tone(m + 12, bar + .8, VOICE["pad"]["partials"], .6, 6.0, detune=.003) * VOICE["pad"]["level"]
                _add(left, s, at); _add(right, s * .9, at)
        if "strings" in instruments:
            for m in notes:
                s = _tone(m + 12, bar + .5, VOICE["strings"]["partials"], .35, 5.0, detune=.002) * VOICE["strings"]["level"]
                _add(left, s * .8, at); _add(right, s, at)
        if "piano" in instruments:
            hits = (0, 1.5, 2.5) if style in ("lofi", "pop") else (0, 2) if style in ("cinematic", "ambient") else (0, 1, 2, 3)
            for h in hits:
                for i, m in enumerate(notes):
                    s = _tone(m + 12, 1.6, VOICE["piano"]["partials"], .004, .9) * VOICE["piano"]["level"] / len(notes)
                    pan = .5 + .15 * (i - 1)
                    _add(left, s * (1 - pan) * 2, at + h * beat + (swing if h % 1 else 0))
                    _add(right, s * pan * 2, at + h * beat + (swing if h % 1 else 0))
        if "bass" in instruments:
            for h in (0, 2) if style in ("lofi", "ambient", "cinematic") else (0, 1, 2, 3):
                s = _tone(notes[0] - 12, beat * 1.6, VOICE["bass"]["partials"], .01, .5) * VOICE["bass"]["level"]
                _add(left, s, at + h * beat); _add(right, s, at + h * beat)
        if "pluck" in instruments:
            steps = 8 if style in ("electronic", "pop") else 4
            for k in range(steps):
                if rng.random() < (0.25 if style in ("ambient", "lofi") else 0.15):
                    continue
                melody_note = int(np.clip(melody_note + rng.choice([-2, -1, 0, 1, 1, 2]), 1, 10))
                if rng.random() < .35:      # land on the chord
                    melody_note = d + int(rng.choice([0, 2, 4]))
                s = _tone(degree(melody_note, 1), beat * 1.2, VOICE["pluck"]["partials"], .002, .28) * VOICE["pluck"]["level"]
                when = at + k * bar / steps + (swing if k % 2 else 0)
                _add(left, s * .8, when); _add(right, s, when)
        if "drums" in instruments:
            kicks = (0, 2) if style in ("lofi", "cinematic") else (0, 1, 2, 3)
            for h in kicks:
                _add(left, _kick() * .8, at + h * beat); _add(right, _kick() * .8, at + h * beat)
            if style != "cinematic":
                for h in (1, 3):
                    sn = _snare(rng)
                    _add(left, sn, at + h * beat); _add(right, sn, at + h * beat)
            for k in range(8):
                ht = _hat(rng) * (0.7 if k % 2 else 1)
                _add(left, ht * .8, at + k * beat / 2 + (swing if k % 2 else 0))
                _add(right, ht, at + k * beat / 2 + (swing if k % 2 else 0))
            if style == "cinematic":
                boom = _kick() * 1.2
                _add(left, boom, at); _add(right, boom, at)

    if plan_.get("rain"):
        noise = rng.normal(0, 1, len(left))
        rain = np.convolve(noise, np.ones(6) / 6, mode="same") * .035
        left += rain; right += np.roll(rain, 400)
    if style == "lofi":
        crackle = (rng.random(len(left)) > .9993) * rng.uniform(-.25, .25, len(left))
        left += crackle; right += crackle
        # A gentle low-pass: lo-fi is soft at the top.
        k = np.ones(5) / 5
        left = np.convolve(left, k, mode="same"); right = np.convolve(right, k, mode="same")

    n = int(min(total, seconds + 1.5) * RATE)
    left, right = left[:n], right[:n]
    fade = min(int(2.0 * RATE), n // 4)
    ramp = np.linspace(0, 1, fade)
    for ch in (left, right):
        ch[:fade] *= ramp[: fade]
        ch[-fade:] *= ramp[::-1]
    peak = max(np.abs(left).max(), np.abs(right).max(), 1e-6)
    stereo = np.stack([left, right], axis=1) / peak * 0.89
    pcm = (stereo * 32767).astype("<i2").tobytes()
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    return out.getvalue()
