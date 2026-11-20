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
    return drive.add(to_wav(pcm), name="Podcast - %s.wav" % title, kind="podcast", source=url or topic,
                     meta={"title": title, "hosts": list(HOSTS), "voice": voice, "seconds": round(seconds, 1),
                           "language": language, "transcript": transcript, "sources": material["sources"]})
