"""HTTP for making things into the Drive: podcasts, music, research pages and
downloads.

Each one runs as a background job (app/jobs.py), so leaving the screen does
not stop it; the screen follows /api/jobs/<id>/stream. A job's lines are
  {"type": "progress", "text": "..."}   as it goes
  {"type": "done", "item": {...}}       the Drive item it made
  {"type": "error", "message": "..."}   why it could not
"""
from __future__ import annotations

import asyncio
import json
from typing import Awaitable, Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app import jobs

router = APIRouter(prefix="/api/studio", tags=["studio"])

from app.companion import get_current_user_dep as _user  # noqa: E402


def _run(kind: str, work: Callable[[Callable[[str], None]], Awaitable[Dict]], meta: Optional[Dict] = None) -> Dict:
    """Start `work(emit)` as a job; its progress and result become lines."""
    queue: "asyncio.Queue[Optional[str]]" = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def emit(text: str) -> None:
        if text:
            line = json.dumps({"type": "progress", "text": str(text)[:300]})
            loop.call_soon_threadsafe(queue.put_nowait, line)

    async def lines():
        task = asyncio.ensure_future(work(emit))
        try:
            while not task.done() or not queue.empty():
                try:
                    yield await asyncio.wait_for(queue.get(), timeout=0.5)
                except asyncio.TimeoutError:
                    continue
            item = task.result()
            yield json.dumps({"type": "done", "item": item}, default=str)
        except asyncio.CancelledError:
            task.cancel()
            raise
        except Exception as exc:  # noqa: BLE001 - every module raises a message meant for the person
            yield json.dumps({"type": "error", "message": str(exc)[:500]})

    job = jobs.start(kind, lines(), meta or {})
    return {"job_id": job.id}


class PodcastBody(BaseModel):
    topic: str = Field("", max_length=300)
    url: str = Field("", max_length=2000)
    length: str = Field("short", pattern=r"^(short|medium|long)$")
    language: str = Field("English", max_length=40)
    voice_language: Optional[str] = Field(None, max_length=20)


class MusicBody(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=1000)


class PageBody(BaseModel):
    question: str = Field(..., min_length=5, max_length=500)
    mode: str = Field("quick", pattern=r"^(quick|deep)$")


class FindBody(BaseModel):
    request: str = Field(..., min_length=3, max_length=2000)
    include_sources: bool = False


class FetchBody(BaseModel):
    url: str = Field(..., min_length=8, max_length=2000)
    name: str = Field("", max_length=120)


class AudioBody(BaseModel):
    script: str = Field(..., min_length=2, max_length=5000)
    voice: str = Field("female", pattern=r"^(female|male)$")
    language: str = Field("en", max_length=20)
    speed: float = Field(1.0, ge=0.85, le=1.15)
    neural: bool = False
    title: str = Field("", max_length=80)


class ClipBody(BaseModel):
    path: str = Field(..., min_length=1, max_length=1000)
    start_sec: float = Field(0.0, ge=0.0, le=86400.0)
    duration_sec: float = Field(15.0, ge=1.0, le=600.0)
    title: str = Field("", max_length=80)


class TranslateBody(BaseModel):
    text: str = Field(..., min_length=1, max_length=12000)
    source_lang: str = Field("auto", max_length=24)
    target_lang: str = Field("hi", max_length=24)
    tone: str = Field("standard", pattern=r"^(standard|formal|casual|technical|poetic)$")


@router.post("/podcast")
async def make_podcast(body: PodcastBody, _u=Depends(_user)):
    from app import podcast
    if not body.topic.strip() and not body.url.strip():
        raise HTTPException(status_code=422, detail="Give a topic or a link.")
    return _run("podcast", lambda emit: podcast.make(body.topic, body.url, body.length, body.language, emit, voice_language=body.voice_language),
                {"title": body.topic or body.url})


@router.get("/music/status")
async def music_status(_u=Depends(_user)):
    from app import music
    return await asyncio.to_thread(music.status)


@router.post("/music")
async def make_music(body: MusicBody, _u=Depends(_user)):
    from app import music
    return _run("music", lambda emit: asyncio.to_thread(music.make, body.prompt, emit),
                {"title": body.prompt[:80]})


@router.post("/page")
async def make_page(body: PageBody, _u=Depends(_user)):
    from app import research_pages
    return _run("research-page", lambda emit: research_pages.make(body.question, body.mode, emit),
                {"title": body.question[:80]})


@router.post("/download/find")
async def find_download(body: FindBody, _u=Depends(_user)):
    """Candidates only. Nothing is downloaded until one is chosen."""
    from app import download_agent
    try:
        found: List[Dict] = await asyncio.to_thread(download_agent.find, body.request,
                                                   include_sources=body.include_sources)
    except download_agent.DownloadError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"candidates": found}


@router.post("/download/fetch")
async def fetch_download(body: FetchBody, _u=Depends(_user)):
    from app import download_agent
    return _run("download", lambda emit: asyncio.to_thread(download_agent.fetch, body.url, body.name, emit),
                {"title": body.name or body.url[-80:]})


async def _make_audio(script: str, voice: str, language: str, title: str, emit: Callable[[str], None], speed: float, neural: bool) -> Dict:
    from app import drive
    from app.tts import kokoro

    text = " ".join(script.split())
    label = (title or text[:48]).strip() or "Voiceover"
    ext = "wav"
    if neural:
        from app.main import NEURAL_VOICES, _synthesize_neural_speech
        if language not in NEURAL_VOICES:
            raise ValueError("No neural voice is configured for this language.")
        emit("Generating with an online neural voice")
        audio = await _synthesize_neural_speech(text, language, speed, voice)
        if not audio:
            raise RuntimeError("The online voice is unavailable. Please retry.")
        engine = f"Neural voice ({language})"
        ext = "mp3"
    else:
        if language != "en":
            raise ValueError("Offline voiceover supports English. Select the online voice for other languages.")
        emit("Generating voiceover on this computer")
        audio = await asyncio.to_thread(kokoro.synthesize, text, "en", voice, speed)
        engine = f"Kokoro offline (en/{voice})"
    return drive.add(
        audio,
        name=f"Audio - {label[:60]}.{ext}",
        kind="music",
        source=text[:200],
        meta={"prompt": text[:500], "engine": engine, "transcript": text, "voice": voice},
    )


@router.post("/audio")
async def make_audio(body: AudioBody, _u=Depends(_user)):
    return _run(
        "audio",
        lambda emit: _make_audio(body.script, body.voice, body.language, body.title, emit, body.speed, body.neural),
        {"title": body.title or body.script[:60]},
    )


def _make_clip_sync(path: str, start_sec: float, duration_sec: float, title: str, emit: Callable[[str], None]) -> Dict:
    import os
    import subprocess
    import tempfile
    from app import drive
    from app.media.extract import MediaError
    from app.video.continuity import ffmpeg_path

    src = os.path.realpath(path.strip().strip('"'))
    extension = os.path.splitext(src)[1].lower()
    containers = {".mp4": "mov", ".mov": "mov", ".m4v": "mov",
                  ".mkv": "matroska", ".webm": "matroska"}
    if src.startswith(("\\\\", "//")) or extension not in containers:
        raise MediaError("Choose a local MP4, MOV, M4V, MKV, or WebM video.")
    if not os.path.isfile(src):
        raise MediaError(f"Video file not found: {path}")
    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        raise MediaError("FFmpeg is required to trim video on this computer.")
    emit(f"Cutting {duration_sec:.1f}s highlight clip from {start_sec:.1f}s")
    with tempfile.TemporaryDirectory(prefix="smaran-clip-") as out_dir:
        out_path = os.path.join(out_dir, "clip.mp4")
        command = [
            ffmpeg, "-nostdin", "-y", "-ss", f"{start_sec:.3f}", "-protocol_whitelist", "file",
            "-f", containers[extension], "-i", src, "-t", f"{duration_sec:.3f}",
            "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "fast",
            "-c:a", "aac", "-movflags", "+faststart", out_path,
        ]
        result = subprocess.run(command, capture_output=True, text=True, timeout=180)
        if result.returncode != 0 or not os.path.isfile(out_path) or os.path.getsize(out_path) < 512:
            raise MediaError(f"Could not cut a playable clip. Check the file and start time. {result.stderr.strip()[-220:]}")
        label = (title or os.path.splitext(os.path.basename(src))[0])[:60]
        return drive.add(
            name=f"Clip - {label}.mp4",
            kind="file",
            source=os.path.basename(src),
            from_path=out_path,
            meta={"clip": True, "start_sec": start_sec, "duration_sec": duration_sec},
        )


@router.post("/clip")
async def make_clip(body: ClipBody, _u=Depends(_user)):
    return _run(
        "clip",
        lambda emit: asyncio.to_thread(_make_clip_sync, body.path, body.start_sec, body.duration_sec, body.title, emit),
        {"title": body.title or body.path[-60:]},
    )


@router.post("/clip/upload")
async def upload_clip(
    file: UploadFile = File(...),
    start_sec: float = Form(0, ge=0, le=86400),
    duration_sec: float = Form(15, ge=1, le=600),
    _u=Depends(_user),
):
    import tempfile
    from pathlib import Path

    extension = Path(file.filename or "").suffix.lower()
    if extension not in {".mp4", ".mov", ".m4v", ".mkv", ".webm"}:
        raise HTTPException(415, "Choose an MP4, MOV, M4V, MKV or WebM video.")
    directory = tempfile.TemporaryDirectory(prefix="smaran-clip-input-")
    source = Path(directory.name) / ("source" + extension)
    title = Path((file.filename or "Highlight").replace(chr(92), "/")).stem[:80]
    try:
        total = 0
        with source.open("wb") as target:
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > 100 * 1024 * 1024:
                    raise HTTPException(413, "The video exceeds the 100 MB upload limit.")
                target.write(chunk)
        if not total:
            raise HTTPException(422, "The video file is empty.")

        def render(emit):
            try:
                return _make_clip_sync(str(source), start_sec, duration_sec, title, emit)
            finally:
                directory.cleanup()

        return _run("clip", lambda emit: asyncio.to_thread(render, emit), {"title": title})
    except BaseException:
        directory.cleanup()
        raise


@router.post("/translate")
async def translate_studio(body: TranslateBody, _u=Depends(_user)):
    from app import llm_text, translator as _tr

    detected = body.source_lang
    if detected == "auto":
        detected = _tr.detect_language(body.text) or "auto"
    lang_name = _tr.SUPPORTED_LANGUAGES.get(body.target_lang) or _tr.INDIAN_LANGUAGES.get(body.target_lang) or body.target_lang
    translated = ""
    engine = "translator"
    try:
        sys_p = (
            f"You are an expert translator inside SMARAN.AI. Translate the user's text into {lang_name} "
            f"(code: {body.target_lang}) with a {body.tone} tone. Preserve all formatting, code blocks, "
            f"meaning, idioms, and nuance accurately. Output ONLY the translated text."
        )
        candidate = await llm_text.ask(sys_p, body.text)
        if candidate and candidate.strip():
            translated = candidate.strip()
            engine = "ai"
    except Exception:
        translated = ""

    if not translated:
        src = None if body.source_lang == "auto" else body.source_lang
        translated = await asyncio.to_thread(_tr.translate_text, body.text, body.target_lang, src)
        engine = "fallback"

    return {
        "translated": translated,
        "source_lang": detected,
        "target_lang": body.target_lang,
        "tone": body.tone,
        "engine": engine,
    }
