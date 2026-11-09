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

from fastapi import APIRouter, Depends, HTTPException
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


class MusicBody(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=1000)
    seconds: int = Field(30, ge=5, le=60)


class PageBody(BaseModel):
    question: str = Field(..., min_length=5, max_length=500)
    mode: str = Field("quick", pattern=r"^(quick|deep)$")


class FindBody(BaseModel):
    request: str = Field(..., min_length=3, max_length=300)


class FetchBody(BaseModel):
    url: str = Field(..., min_length=8, max_length=2000)
    name: str = Field("", max_length=120)


@router.post("/podcast")
async def make_podcast(body: PodcastBody, _u=Depends(_user)):
    from app import podcast
    if not body.topic.strip() and not body.url.strip():
        raise HTTPException(status_code=422, detail="Give a topic or a link.")
    return _run("podcast", lambda emit: podcast.make(body.topic, body.url, body.length, body.language, emit),
                {"title": body.topic or body.url})


@router.get("/music/status")
async def music_status(_u=Depends(_user)):
    from app import music
    return await asyncio.to_thread(music.status)


@router.post("/music")
async def make_music(body: MusicBody, _u=Depends(_user)):
    from app import music
    return _run("music", lambda emit: asyncio.to_thread(music.make, body.prompt, body.seconds, emit),
                {"title": body.prompt[:80]})


@router.post("/music/install")
async def install_music(_u=Depends(_user)):
    """Fetch the offline music model (about 2.4 GB). Only when asked."""
    from app import music

    async def work(emit):
        await asyncio.to_thread(music.install_local, emit)
        return {"installed": True}
    return _run("music-install", work)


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
        found: List[Dict] = await asyncio.to_thread(download_agent.find, body.request)
    except download_agent.DownloadError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"candidates": found}


@router.post("/download/fetch")
async def fetch_download(body: FetchBody, _u=Depends(_user)):
    from app import download_agent
    return _run("download", lambda emit: asyncio.to_thread(download_agent.fetch, body.url, body.name, emit),
                {"title": body.name or body.url[-80:]})
