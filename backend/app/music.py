"""Music from a description.

Three engines, tried in order, the one used said plainly in the result:

  * Google Lyria (lyria-3-clip-preview: about 30 seconds) through the Gemini
    key - a licensed model, run by Google. On the free tier it allows no
    music ("limit: 0"): it needs a Gemini plan with billing. When it refuses,
    the next engine is used and the reason is passed on, not hidden.
  * MusicGen on Hugging Face (Meta's own demo): free, no key, on the same
    shared daily GPU allowance as the free video.

  * Composed on this computer (app/music_synth.py): a text model arranges
    the description, numpy plays it. Always available, offline, free - used
    when both cloud engines refuse.

The on-device MusicGen (a 2.4 GB download into the video packages) was removed
with the local media engine (owner's decision, 2026-11-09). The track lands in
the Drive with its description and which engine made it.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import tempfile
import urllib.error
import urllib.request
from typing import Callable, Dict, Tuple

logger = logging.getLogger(__name__)

LYRIA = "lyria-3-clip-preview"
_URL = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent"
Emit = Callable[[str], None]


class MusicError(RuntimeError):
    """A message written to be shown to the person."""


def lyria(prompt: str, timeout: float = 240.0) -> Tuple[bytes, str]:
    """(audio bytes, mime type) from Lyria, or MusicError saying why not."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise MusicError("No Gemini key is saved, so Google's Lyria music model is not available.")
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"responseModalities": ["AUDIO", "TEXT"]}}).encode("utf-8")
    request = urllib.request.Request(_URL % LYRIA, data=body,
                                     headers={"x-goog-api-key": key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.load(response)
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = json.loads(exc.read().decode("utf-8", "replace")).get("error", {}).get("message", "")
        except Exception:  # noqa: BLE001
            pass
        if exc.code == 429 and "limit: 0" in detail:
            raise MusicError("Google's Lyria needs a Gemini plan with billing - on the free tier your key may "
                             "make 0 music requests.") from exc
        if exc.code == 429:
            raise MusicError("Google's Lyria is over its limit for your key right now.") from exc
        raise MusicError("Google's Lyria refused the request (HTTP %s). %s" % (exc.code, detail[:160])) from exc
    except OSError as exc:
        raise MusicError("Google's Lyria could not be reached (%s)." % exc) from exc
    for part in (data.get("candidates") or [{}])[0].get("content", {}).get("parts", []):
        inline = part.get("inlineData")
        if inline and inline.get("data"):
            return base64.b64decode(inline["data"]), str(inline.get("mimeType") or "audio/mpeg")
    raise MusicError("Google's Lyria answered without any audio.")


def _extension(mime: str) -> str:
    mime = mime.lower()
    return ".wav" if "wav" in mime or "l16" in mime or "pcm" in mime else ".ogg" if "ogg" in mime else ".mp3"


def status() -> Dict:
    return {"lyria_key": bool(os.getenv("GEMINI_API_KEY", "").strip()), "free_cloud": "MusicGen on Hugging Face"}


def make(prompt: str, emit: Emit = lambda _t: None) -> Dict:
    from app import cloud_media, drive
    prompt = " ".join(str(prompt or "").split())[:1000]
    if len(prompt) < 3:
        raise MusicError("Describe the music: style, mood, instruments, tempo.")
    title = prompt[:60]
    emit("Asking Google's Lyria")
    try:
        audio, mime = lyria(prompt)
        return drive.add(audio, name="Music - %s%s" % (title, _extension(mime)), kind="music", source=prompt,
                         meta={"prompt": prompt, "engine": "Google Lyria (%s)" % LYRIA})
    except MusicError as why:
        lyria_said = str(why)
    emit("%s Using MusicGen on Hugging Face (free) instead." % lyria_said.rstrip("."))
    folder = tempfile.mkdtemp(prefix="smaran-music-")
    try:
        path = cloud_media.generate_music(prompt, os.path.join(folder, "track.wav"), emit)
    except cloud_media.CloudMediaError as exc:
        # Both cloud engines refused (the usual case on a free account):
        # composed and played on this computer instead - never no music.
        emit("MusicGen could not make it (%s). Composing it on this computer instead." % str(exc)[:140])
        return composed_here(prompt, emit, why_not_cloud="%s %s" % (lyria_said, exc))
    return drive.add(name="Music - %s%s" % (title, os.path.splitext(path)[1]), kind="music", source=prompt,
                     from_path=path, meta={"prompt": prompt, "engine": "MusicGen on Hugging Face (free)",
                                            "why_not_lyria": lyria_said})


def composed_here(prompt: str, emit: Emit = lambda _t: None, why_not_cloud: str = "", seconds: float = 30.0) -> Dict:
    """A track composed and played on this computer (app/music_synth.py)."""
    import asyncio
    from app import drive, music_synth
    emit("Arranging it: tempo, key, chords and instruments from your description")
    try:
        plan = asyncio.run(music_synth.plan(prompt))
    except Exception:  # noqa: BLE001 - the words alone still make a plan
        plan = music_synth.guess(prompt)
    emit("Playing it: %s, %d BPM, %s %s, %s" % (plan["style"], plan["tempo"], plan["key"], plan["scale"],
                                                 ", ".join(plan["instruments"]) + (", rain" if plan.get("rain") else "")))
    audio = music_synth.render(plan, seconds=seconds)
    return drive.add(audio, name="Music - %s.wav" % prompt[:60], kind="music", source=prompt,
                     meta={"prompt": prompt, "engine": "Composed on this computer (SMARAN synthesiser)",
                           "plan": plan, "why_not_cloud": why_not_cloud[:400]})
