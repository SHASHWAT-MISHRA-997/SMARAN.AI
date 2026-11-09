"""Sound for a made video: a voice-over and music under it.

The free video models make silent clips, and a silent clip read as
unfinished ("ushmai bhi voices and background audio nahi hai", 2026-11-10).
After the picture is made:

  * a voice-over: a text model writes a few lines for the clip's length, in
    the language of the description, and Microsoft's free neural voices read
    them (the same voices as reading replies aloud; English falls back to
    the offline voice);
  * music: composed for the clip on this computer (app/music_synth.py), so it
    never waits on a cloud quota;

mixed with the voice on top and the music lower, then put on the video. If a
part cannot be made the video keeps what could be - music alone, or the
silent clip - and says which.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import subprocess
import tempfile
from typing import Callable, Optional

logger = logging.getLogger(__name__)
WORDS_PER_SECOND = 2.2


def duration(path: str) -> float:
    """Seconds of a media file, read by ffmpeg."""
    from app.video import continuity
    exe = continuity.ffmpeg_path()
    if not exe:
        return 0.0
    probe = subprocess.run([exe, "-i", path], capture_output=True, text=True, timeout=30,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    found = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", probe.stderr or "")
    if not found:
        return 0.0
    h, m, s = found.groups()
    return int(h) * 3600 + int(m) * 60 + float(s)


async def _script(prompt: str, seconds: float) -> str:
    from app import llm_text
    words = max(6, int(seconds * WORDS_PER_SECOND))
    reply = await asyncio.wait_for(llm_text.ask(
        "You write voice-overs for short videos. Write what a narrator says over the whole video, at most "
        "%d words, in the same language and script as the description (Hindi, Hinglish, English...). "
        "Plain spoken sentences only: no stage directions, no quotes, no labels, no hashtags." % words,
        "The video shows: %s" % prompt), timeout=30)
    text = re.sub(r"[\"*#_]|\[[^\]]*\]|\([^)]*\)", "", reply or "").strip()
    return " ".join(text.split()[:words])


def _voice(text: str, out_path: str) -> Optional[str]:
    """The voice-over as a file, or None when no voice could read it."""
    from app.tts.language import spoken_language
    lang = spoken_language(text, "en")
    try:
        from app import main
        audio = asyncio.run(main._synthesize_neural_speech(text, lang, 1.0, "female"))  # noqa: SLF001
    except Exception as exc:  # noqa: BLE001
        logger.info("voice-over: online voice failed: %s", exc)
        audio = None
    if audio:
        with open(out_path + ".mp3", "wb") as handle:
            handle.write(audio)
        return out_path + ".mp3"
    if lang.startswith("en"):
        try:
            from app.tts import kokoro
            with open(out_path + ".wav", "wb") as handle:
                handle.write(kokoro.synthesize(text, "en", "female"))
            return out_path + ".wav"
        except Exception as exc:  # noqa: BLE001
            logger.info("voice-over: offline voice failed: %s", exc)
    return None


def add(video_path: str, prompt: str, note: Callable[[str], None], narration: bool = True,
        music: bool = True) -> dict:
    """Put a voice-over and music on the video in place. Says what it added."""
    from app import music_synth
    from app.video import continuity

    if not (narration or music) or not continuity.ffmpeg_path():
        return {"narration": False, "music": False}
    seconds = duration(video_path) or 5.0
    work = tempfile.mkdtemp(prefix="smaran-sound-")
    music_path = voice_path = None
    script = ""
    if music:
        note("Composing music for the video…")
        plan = music_synth.guess(prompt)
        with open(os.path.join(work, "music.wav"), "wb") as handle:
            handle.write(music_synth.render(plan, seconds=seconds + 1))
        music_path = os.path.join(work, "music.wav")
    if narration:
        note("Writing and recording the voice-over…")
        try:
            script = asyncio.run(_script(prompt, seconds))
        except Exception as exc:  # noqa: BLE001
            logger.info("voice-over script failed: %s", exc)
        if script:
            voice_path = _voice(script, os.path.join(work, "voice"))
        if not voice_path:
            note("No voice could read the voice-over, so the video has music only.")

    inputs = ["-i", video_path]
    if music_path:
        inputs += ["-i", music_path]
    if voice_path:
        inputs += ["-i", voice_path]
    if music_path and voice_path:
        graph = ("[1:a]volume=0.32[m];[2:a]adelay=350|350,volume=1.15[v];"
                 "[m][v]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]")
    elif music_path:
        graph = "[1:a]volume=0.8[a]"
    elif voice_path:
        graph = "[1:a]adelay=350|350,apad[a]"
    else:
        return {"narration": False, "music": False}
    mixed = os.path.join(work, "with-sound.mp4")
    try:
        continuity._run(inputs + ["-filter_complex", graph, "-map", "0:v", "-map", "[a]", "-c:v", "copy",  # noqa: SLF001
                                  "-c:a", "aac", "-b:a", "160k", "-t", "%.2f" % seconds, mixed],
                        "Adding the sound")
        os.replace(mixed, video_path)
    except Exception as exc:  # noqa: BLE001 - the silent video is still a video
        note("The sound could not be added (%s); the video is silent." % str(exc)[:120])
        return {"narration": False, "music": False}
    return {"narration": bool(voice_path), "music": bool(music_path), "voice_over": script if voice_path else ""}
