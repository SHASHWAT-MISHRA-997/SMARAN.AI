"""A podcast from a topic or a link: two hosts talking it through.

  1. What it is about: the page at the link, read; or the topic, researched
     on the web (app/answer_engine.py) with numbered sources.
  2. A script for two hosts, written by a model from that material only -
     every fact from the material, nothing it was not given.
  3. Voices: Gemini's multi-speaker speech, two voices in one recording. With
     no Gemini key, or Gemini over its quota, the offline voice on this
     computer reads it instead (English only), one host each.
  4. One WAV in the Drive, with the transcript and the sources beside it.

The hosts are called Asha and Dev. They are SMARAN's own; nothing here is
copied from anyone else's podcast product.
"""
from __future__ import annotations

import asyncio
import io
import json
import logging
import re
import wave
from typing import Callable, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

HOSTS = ("Asha", "Dev")
VOICES = {"Asha": "Aoede", "Dev": "Orus"}          # Gemini voices
OFFLINE = {"Asha": "female", "Dev": "male"}        # Kokoro, app/tts/kokoro.py
LENGTHS = {"short": 3, "medium": 6, "long": 10}    # minutes
WORDS_PER_MINUTE = 150
RATE = 24000
#: Characters of script per speech request: a long script in one request
#: times out, and a failure then costs only one part.
CHUNK_CHARS = 1800

Emit = Callable[[str], None]


class PodcastError(RuntimeError):
    """A message written to be shown to the person."""


# --- material ----------------------------------------------------------------

def gather(topic: str = "", url: str = "", emit: Emit = lambda _t: None) -> Dict:
    """{"title", "text", "sources": [{"n", "title", "url"}]} to write from."""
    from app import answer_engine
    if url:
        from app.live_browser import Refused, check_url
        try:
            url = check_url(url)
        except Refused as exc:
            raise PodcastError(str(exc)) from exc
        emit("Reading %s" % url)
        text = answer_engine.read_page(url)
        if not text or len(text.strip()) < 200:
            raise PodcastError("That page had too little readable text to talk about.")
        return {"title": topic or url, "text": text[:30000], "sources": [{"n": 1, "title": url, "url": url}]}
    if not topic.strip():
        raise PodcastError("Give a topic or a link.")
    emit("Researching \"%s\" on the web" % topic)
    found = answer_engine.research_retrying(topic, mode="quick")
    sources = found.get("sources") or []
    if not sources:
        raise PodcastError("Nothing useful was found on the web about that. Try other words, or give a link.")
    return {"title": topic, "text": answer_engine.evidence_block(sources)[:30000],
            "sources": [{"n": s.get("n", i + 1), "title": s.get("title", ""), "url": s.get("url", "")}
                        for i, s in enumerate(sources)]}


# --- the script ---------------------------------------------------------------

def parse_script(reply: str) -> List[Tuple[str, str]]:
    """[(host, line)] from the model's reply: a JSON list, or "Name: line" lines."""
    turns: List[Tuple[str, str]] = []
    match = re.search(r"\[[\s\S]*\]", reply or "")
    if match:
        try:
            for row in json.loads(match.group(0)):
                who = str(row.get("speaker") or row.get("host") or "").strip()
                text = " ".join(str(row.get("text") or row.get("line") or "").split())
                if who in HOSTS and text:
                    turns.append((who, text))
        except (ValueError, AttributeError):
            turns = []
    if not turns:
        for line in (reply or "").splitlines():
            # "Asha: ...", "**Asha**: ..." and "**Asha:** ..." all occur.
            m = re.match(r"^\s*\**\s*(%s)\s*\**\s*:\s*\**\s*(.+)$" % "|".join(HOSTS), line)
            if m and m.group(2).strip():
                turns.append((m.group(1), m.group(2).strip()))
    return turns


async def write_script(material: Dict, minutes: int, language: str) -> List[Tuple[str, str]]:
    from app import llm_text
    words = minutes * WORDS_PER_MINUTE
    system = ("You write podcast scripts for two hosts, %s (curious, asks the questions listeners would) and "
              "%s (explains clearly, with examples). Every fact must come from the material given; never add "
              "facts, numbers or names that are not in it. If the material does not say something, the hosts "
              "do not claim it." % HOSTS)
    prompt = ("Write a %d-minute episode (about %d words) about: %s\n"
              "Language: %s. Open with a short welcome naming the topic, end with a short wrap-up.\n"
              "Natural conversation, short turns, no stage directions, no sound effects, no markdown.\n"
              "Reply with ONLY a JSON list: [{\"speaker\": \"%s\", \"text\": \"...\"}, {\"speaker\": \"%s\", "
              "\"text\": \"...\"}, ...]\n\nMaterial:\n%s"
              % (minutes, words, material["title"], language, HOSTS[0], HOSTS[1], llm_text.data(material["text"])))
    turns = parse_script(await llm_text.ask(system, prompt))
    if len(turns) < 4:
        raise PodcastError("The model did not write a usable script. Try again, or another model.")
    return turns


# --- voices -------------------------------------------------------------------

def chunks(turns: List[Tuple[str, str]], limit: int = CHUNK_CHARS) -> List[List[Tuple[str, str]]]:
    out: List[List[Tuple[str, str]]] = [[]]
    size = 0
    for turn in turns:
        if out[-1] and size + len(turn[1]) > limit:
            out.append([])
            size = 0
        out[-1].append(turn)
        size += len(turn[1]) + 8
    return [c for c in out if c]


def _resample(pcm: bytes, rate: int) -> bytes:
    if rate == RATE:
        return pcm
    import numpy as np
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32)
    if not samples.size:
        return b""
    positions = np.linspace(0, samples.size - 1, int(samples.size * RATE / rate))
    return np.interp(positions, np.arange(samples.size), samples).astype("<i2").tobytes()


def _wav_pcm(wav_bytes: bytes) -> Tuple[bytes, int]:
    with wave.open(io.BytesIO(wav_bytes)) as w:
        return w.readframes(w.getnframes()), w.getframerate()


def speak(turns: List[Tuple[str, str]], emit: Emit = lambda _t: None,
          gemini=None, offline=None) -> Tuple[bytes, str]:
    """(PCM at 24 kHz, which voice) for the whole script. `gemini` and
    `offline` are replaceable in tests."""
    from app.tts import gemini_tts, kokoro
    gemini = gemini or gemini_tts.dialogue
    offline = offline or (lambda text, gender: kokoro.synthesize(text, "en", gender))
    pieces = chunks(turns)
    pause = b"\x00\x00" * int(RATE * 0.35)
    out = bytearray()
    used = set()
    for i, piece in enumerate(pieces, 1):
        emit("Recording part %d of %d" % (i, len(pieces)))
        try:
            pcm, rate = gemini(piece, VOICES)
            out += _resample(pcm, rate) + pause
            used.add("Gemini")
            continue
        except Exception as exc:  # noqa: BLE001 - the offline voice takes over
            logger.info("podcast: Gemini voice failed (%s); offline voice", exc)
        try:
            for who, text in piece:
                pcm, rate = _wav_pcm(offline(text, OFFLINE[who]))
                out += _resample(pcm, rate) + pause
            used.add("offline")
        except Exception as exc:  # noqa: BLE001
            raise PodcastError("Neither voice could record it: Gemini did not answer (no key, or over its "
                               "quota) and the offline voice failed (%s). The offline voice reads English "
                               "only." % str(exc)[:160]) from exc
    return bytes(out), " and ".join(sorted(used)) or "none"


def to_wav(pcm: bytes) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    return buffer.getvalue()


# --- the whole thing -------------------------------------------------------------

async def speak_neural(turns, language: str, emit: Emit) -> bytes:
    import av
    from app.main import NEURAL_VOICES, _synthesize_neural_speech

    if language not in NEURAL_VOICES:
        raise PodcastError("No neural voice is configured for this language.")

    def decode(audio):
        converter = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        with av.open(io.BytesIO(audio)) as container:
            frames = [sample.to_ndarray().tobytes()
                      for frame in container.decode(audio=0)
                      for sample in converter.resample(frame)]
            frames.extend(sample.to_ndarray().tobytes() for sample in converter.resample(None))
        return b"".join(frames)

    output = bytearray()
    for index, (host, text) in enumerate(turns, 1):
        emit(f"Recording turn {index} of {len(turns)}")
        audio = await _synthesize_neural_speech(text, language, 1.0, OFFLINE[host])
        if not audio:
            raise PodcastError(f"The online voice was unavailable for turn {index}. Please retry.")
        output.extend(await asyncio.to_thread(decode, audio))
        output.extend(b"\0\0" * int(RATE * 0.35))
    return bytes(output)


_COVER_SKIP = {"the", "a", "an", "and", "or", "of", "on", "in", "to", "for", "with", "your", "our", "my", "own",
               "why", "how", "what", "when", "who", "is", "are", "vs", "versus", "beat", "beats", "plus", "this",
               "that", "it", "its", "from", "into", "about", "machine", "every", "more", "less", "than"}


def _cover_bytes(url: str) -> bytes | None:
    """A photo's bytes, https only and at most 8 MB."""
    import urllib.request
    if not url.startswith("https://"):
        return None
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "SMARAN.AI podcast cover"})
        with urllib.request.urlopen(request, timeout=15) as response:
            data = response.read(8 * 1024 * 1024 + 1)
        return data if len(data) <= 8 * 1024 * 1024 else None
    except Exception:  # noqa: BLE001 - a drawn cover is used instead
        return None


def cover_for(title: str) -> str:
    """Episode artwork, made without asking: a free-licence photo of the
    topic when one is found, else a cover drawn here. Episodes used to be a
    plain purple square until the owner uploaded art by hand (2026-11-21).
    Returns a 320x320 JPEG data URL, the shape /api/drive/{id}/cover stores."""
    import base64
    import colorsys
    import io
    from PIL import Image, ImageDraw, ImageFont, ImageOps

    photo = None
    try:
        from app import slide_media
        # The subject, not the sentence: "Keeping client pipelines ..." found
        # a "Keeping your distance" sign. Verbs in -ing and small words go.
        subject = [w for w in re.findall(r"[A-Za-z][\w'-]+", title or "")
                   if not w.lower().endswith("ing") and w.lower() not in _COVER_SKIP]
        hit = slide_media.find("photo", " ".join(subject[:4])) if subject else None
        data = _cover_bytes((hit or {}).get("url", "")) if hit else None
        if data:
            with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as image:
                if image.width * image.height <= 40_000_000:
                    photo = ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), (320, 320))
    except Exception as exc:  # noqa: BLE001
        logger.info("No cover photo for %r: %s", title, exc)
    if photo is None:
        # Drawn: a gradient seeded from the title, so episodes differ.
        seed = sum(map(ord, title or "SMARAN")) % 360
        top = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(seed / 360, 0.75, 0.55))
        bottom = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(((seed + 60) % 360) / 360, 0.85, 0.18))
        photo = Image.new("RGB", (320, 320))
        draw = ImageDraw.Draw(photo)
        for y in range(320):
            t = y / 319
            draw.line([(0, y), (320, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, bottom)))
        # Soft rings and a sound wave, varied by the title.
        for ring in range(4):
            r = 46 + ring * 26
            draw.ellipse([(160 - r, 100 - r), (160 + r, 100 + r)], outline=tuple(min(255, c + 40) for c in top), width=1)
        import math
        for bar in range(23):
            height = 10 + int(38 * abs(math.sin((bar + seed) * 0.55)) * (1 - abs(bar - 11) / 13))
            x = 50 + bar * 10
            draw.rounded_rectangle([(x, 100 - height), (x + 5, 100 + height)], radius=3, fill=(255, 255, 255))
    # A dark band with the title, readable on any photo.
    canvas = photo.convert("RGBA")
    shade = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle([(0, 200), (320, 320)], fill=(0, 0, 0, 150))
    canvas = Image.alpha_composite(canvas, shade)
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("arialbd.ttf", 20)
        small = ImageFont.truetype("arial.ttf", 13)
    except OSError:
        try:
            font = ImageFont.truetype("DejaVuSans-Bold.ttf", 20)
            small = ImageFont.truetype("DejaVuSans.ttf", 13)
        except OSError:
            font = small = ImageFont.load_default()
    lines, line = [], ""
    for word in (title or "Podcast").split():
        trial = (line + " " + word).strip()
        if draw.textlength(trial, font=font) > 290 and line:
            lines.append(line)
            line = word
        else:
            line = trial
    lines.append(line)
    if len(lines) > 3:
        lines = lines[:3]
        lines[2] = lines[2].rstrip(".,") + "…"
    draw.text((15, 212), "SMARAN PODCAST", font=small, fill=(196, 181, 253))
    y = 232
    for text in lines:
        draw.text((15, y), text, font=font, fill=(255, 255, 255))
        y += 25
    output = io.BytesIO()
    canvas.convert("RGB").save(output, format="JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode("ascii")


async def make(topic: str = "", url: str = "", length: str = "short", language: str = "English",
               emit: Emit = lambda _t: None, *, voice_language: str | None = None) -> Dict:
    from app import drive
    minutes = LENGTHS.get(length, LENGTHS["short"])
    material = await asyncio.to_thread(gather, topic, url, emit)
    emit("Writing the script for %s and %s" % HOSTS)
    turns = await write_script(material, minutes, language)
    if voice_language is not None:
        pcm = await speak_neural(turns, voice_language, emit)
        voice = f"Neural voice ({voice_language})"
    else:
        pcm, voice = await asyncio.to_thread(speak, turns, emit)
    seconds = len(pcm) / 2 / RATE
    title = (topic or material["title"])[:80]
    transcript = "\n".join("%s: %s" % t for t in turns)
    emit("Making the episode artwork")
    try:
        cover = await asyncio.to_thread(cover_for, title)
    except Exception as exc:  # noqa: BLE001 - artwork never fails an episode
        logger.info("Cover failed for %r: %s", title, exc)
        cover = ""
    return drive.add(to_wav(pcm), name="Podcast - %s.wav" % title, kind="podcast", source=url or topic,
                     meta={"title": title, "hosts": list(HOSTS), "voice": voice, "seconds": round(seconds, 1),
                           "language": language, "transcript": transcript, "sources": material["sources"],
                           **({"cover": cover} if cover else {})})
