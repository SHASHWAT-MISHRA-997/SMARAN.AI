"""HTTP surface for making pictures - in the cloud (app/cloud_media.py).

A job starts and is polled, so a slow service never holds the connection open
in front of the user. The on-device engine (Stable Diffusion) was removed on
the owner's decision (2026-11-09).
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/image", tags=["image"])

_jobs: dict = {}
_jobs_lock = threading.Lock()


def _refuse_if_not_allowed(prompt: str) -> None:
    from app.content_policy import refusal
    why = refusal(prompt)
    if why:
        raise HTTPException(status_code=400, detail=why)


@router.get("/job/{job_id}")
async def job(job_id: str):
    with _jobs_lock:
        record = _jobs.get(job_id)
    if not record:
        raise HTTPException(status_code=404, detail="No such job.")
    return record


@router.get("/file/{job_id}")
async def file(job_id: str):
    """Serve a finished picture.

    The video routes have had this since a job reported "done", gave a path
    on disk, and nothing could hand the file to a browser. Images had the
    same hole and no equivalent route at all, so a picture generated here
    could not be displayed by the app that made it - the only way to see one
    was to open the data folder.

    The id is checked against the pattern the generator produces rather than
    trusted, because it is about to be joined onto a directory path.
    """
    from fastapi.responses import FileResponse
    from app.config import settings

    # job_id, or job_id-1..3 for the other pictures of a set of four.
    if not re.fullmatch(r"[a-f0-9]{12}(-[1-3])?", job_id):
        raise HTTPException(status_code=404, detail="No such image.")
    # PNG or JPEG - whichever the service sent.
    for extension, media_type in ((".png", "image/png"), (".jpg", "image/jpeg")):
        path = os.path.join(settings.DATA_DIR, "images", job_id + extension)
        if os.path.isfile(path):
            return FileResponse(path, media_type=media_type)
    raise HTTPException(status_code=404, detail="That image is not on disk.")


# ---------------------------------------------------------------------------
# Cloud images: FLUX on the free NVIDIA key, or Pollinations - app/cloud_media.py.
# Seconds instead of a local install and a big GPU.
# ---------------------------------------------------------------------------

class CloudImageRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=20000)
    provider: str = Field("nvidia", pattern=r"^(nvidia|pollinations)$")
    model: str = Field("", max_length=160)
    aspect_ratio: Optional[str] = Field(None, pattern=r"^\d{1,2}:\d{1,2}$")
    # Grok Imagine makes four per prompt and has Speed and Quality modes.
    count: int = Field(1, ge=1, le=4)
    quality: str = Field("standard", pattern=r"^(speed|standard|quality)$")


@router.get("/cloud")
async def cloud_status():
    """Every provider that can make a picture here, best first (app/cloud_media.py).

    It used to be Replicate alone, so without a Replicate key the Cloud tab was
    a link and nothing else - while the NVIDIA key already saved could make
    FLUX pictures for free."""
    import asyncio
    from app import cloud_media
    listed = await asyncio.to_thread(cloud_media.providers, "image")
    return {"configured": any(p["ready"] and p["models"] for p in listed), "providers": listed}


def _run_cloud(job_id: str, req: CloudImageRequest, out_path: str) -> None:
    from app import cloud_media

    def note(text: str) -> None:
        with _jobs_lock:
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def make_one(path: str, provider: str, model: str) -> tuple:
        try:
            made = cloud_media.generate_image(provider, model, req.prompt, req.aspect_ratio or "1:1",
                                              path, note, req.quality)
        except cloud_media.CloudMediaError as first:
            # NVIDIA kept failing: made on Pollinations instead, and said so,
            # rather than a busy provider ending in no picture at all.
            if provider != "nvidia":
                raise
            note(f"{first} - making it on Pollinations instead.")
            provider = "pollinations"
            model = "keyless"
            if cloud_media.pollinations_key():
                free = cloud_media._pollinations_models("image")  # noqa: SLF001
                model = free[0]["id"] if free else "keyless"
            made = cloud_media.generate_image(provider, model, req.prompt, req.aspect_ratio or "1:1",
                                              path, note, req.quality)
        return made, provider, model

    files, last_error, used = [], None, (req.provider, req.model)
    worked = None          # where the first picture was made: the rest go straight there
    base, ext = os.path.splitext(out_path)
    failed = []
    # Each one that fails is tried once more at the end: the free servers turn
    # a request away now and then and take the same one seconds later.
    for index in list(range(req.count)) + [None]:
        if index is None:
            if not failed:
                break
            retry, failed = failed, []
        for i in ([index] if index is not None else retry):
            file_id = job_id if i == 0 else f"{job_id}-{i}"
            if req.count > 1:
                note(f"Picture {i + 1} of {req.count}{' (again)' if index is None else ''}…")
            # Once a picture is made, the others skip what failed for it (a
            # down NVIDIA, a used-up key) instead of waiting it out each time.
            provider, model = worked or (req.provider, req.model)
            try:
                made, provider, model = make_one(base.replace(job_id, file_id) + ext, provider, model)
                files.append(file_id)
                used = worked = tuple(made.get("used") or (provider, model))
            except Exception as exc:  # noqa: BLE001 - the others may still work
                last_error = exc
                if index is not None:
                    failed.append(i)
                note(f"Picture {i + 1} was not made: {str(exc)[:200]}")
    files.sort(key=lambda f: int(f.split("-")[1]) if "-" in f else 0)
    with _jobs_lock:
        if files:
            _jobs[job_id].update(status="completed", updated=time.time(),
                                 result={"files": files, "model": used[1], "where": used[0]})
        else:
            _jobs[job_id].update(status="failed", error=str(last_error)[:500], updated=time.time())


@router.post("/cloud/generate")
async def cloud_generate(req: CloudImageRequest):
    _refuse_if_not_allowed(req.prompt)
    from app.config import settings
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time(), "where": "cloud"}
    threading.Thread(target=_run_cloud, args=(job_id, req, os.path.join(out_dir, "%s.png" % job_id)),
                     daemon=True).start()
    return {"job_id": job_id, "status": "running"}


@router.post("/job/{job_id}/stop")
async def stop_job(job_id: str):
    with _jobs_lock:
        record = _jobs.get(job_id)
        if not record:
            raise HTTPException(status_code=404, detail="No such job.")
        record["stop_requested"] = True
    return {"status": "stopping"}
