"""HTTP surface for reading video files.

video-to-images and video-to-text without another model download: FFmpeg takes
the file apart, and the frames go to the vision model already installed.

Describing a video is deliberately split from extracting it. Someone who wants
the frames should not wait on a language model, and someone who wants a
description should not have to ask for the frames first.
"""

from __future__ import annotations

import logging
import os
import shutil
import threading
import time
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.companion import get_current_user_dep
from .extract import MediaError, audio, describe, frames

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/media", tags=["media"])

_jobs: dict = {}
_jobs_lock = threading.Lock()


class PathRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=1000)


class FramesRequest(PathRequest):
    count: int = Field(8, ge=1, le=40)
    width: int = Field(640, ge=128, le=1920)


@router.post("/describe")
async def describe_route(req: PathRequest):
    """What the file is: duration, size, codecs, whether it has audio."""
    try:
        return describe(req.path)
    except MediaError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/frames")
async def frames_route(req: FramesRequest):
    """Sample frames across the whole video and return where they were written."""
    from app.config import settings

    out_dir = os.path.join(settings.DATA_DIR, "frames", uuid.uuid4().hex[:12])
    try:
        written = frames(req.path, out_dir, count=req.count, width=req.width)
    except MediaError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "directory": out_dir,
        "count": len(written),
        "frames": written,
        "note": (
            "Sampled evenly across the whole video, not the first frames: an "
            "opening title card describes nothing about the content."
        ),
    }


@router.post("/audio")
async def audio_route(req: PathRequest):
    """Pull the audio out as 16 kHz mono WAV, ready for transcription."""
    from app.config import settings

    out_dir = os.path.join(settings.DATA_DIR, "audio")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "%s.wav" % uuid.uuid4().hex[:12])
    try:
        audio(req.path, out_path)
    except MediaError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"path": out_path, "sample_rate": 16000, "channels": 1}


@router.post("/cleanup")
async def cleanup(req: PathRequest):
    """Remove a directory this module created.

    Scoped to the data directory on purpose: a path from a caller is not a
    licence to delete anywhere on the disk.
    """
    from app.config import settings

    root = os.path.abspath(settings.DATA_DIR)
    target = os.path.abspath(req.path)
    if not target.startswith(root + os.sep):
        raise HTTPException(
            status_code=400,
            detail="Only paths inside the app's own data directory can be removed.",
        )
    if not os.path.isdir(target):
        raise HTTPException(status_code=404, detail="No such directory.")

    shutil.rmtree(target, ignore_errors=True)
    return {"removed": target}


class StockImportRequest(BaseModel):
    kind: str = Field("image", pattern=r"^(image|video)$")
    download_url: str = Field(..., min_length=10, max_length=1200)
    title: str = Field("Stock media", max_length=200)
    source: str = Field("stock", max_length=40)
    creator: str = Field("", max_length=120)
    license: str = Field("Royalty-Free", max_length=80)
    page_url: str = Field("", max_length=400)


@router.get("/stock/search")
async def stock_search_route(
    q: str = Query(..., min_length=1, max_length=120),
    kind: str = Query("image", pattern=r"^(image|video)$"),
    orientation: str = Query("", max_length=20),
    limit: int = Query(12, ge=1, le=24),
):
    """Search optional royalty-free stock photos and B-roll (Pexels, Pixabay, Commons, Openverse)."""
    import asyncio
    from app.media import stock

    return await asyncio.to_thread(stock.search_stock, q, kind, orientation, limit)


@router.post("/stock/import")
async def stock_import_route(req: StockImportRequest, _user=Depends(get_current_user_dep)):
    """Download a royalty-free stock item into the local library with full attribution."""
    import asyncio
    from app.media import stock

    try:
        return await asyncio.to_thread(
            stock.import_stock_item,
            req.kind, req.download_url, req.title, req.source, req.creator, req.license, req.page_url,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=str(exc)[:300]) from exc
