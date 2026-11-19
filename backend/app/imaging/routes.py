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

from fastapi import APIRouter, HTTPException, Depends, File, UploadFile
from pydantic import BaseModel, Field
from app.companion import get_current_user_dep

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
# Cloud images: FLUX on the free NVIDIA key, or FLUX on Hugging Face - app/cloud_media.py.
# Seconds instead of a local install and a big GPU.
# ---------------------------------------------------------------------------

class CloudImageRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=20000)
    caption: str = Field("", max_length=80, pattern=r"^[ -~]*$")
    # Every provider cloud_media.providers("image") can list. "huggingface"
    # was missing, so the one provider that needs no key answered 422.
    provider: str = Field("nvidia", pattern=r"^(local|nvidia|aihorde|huggingface|gemini)$")
    model: str = Field("", max_length=160)
    aspect_ratio: Optional[str] = Field(None, pattern=r"^\d{1,2}:\d{1,2}$")
    # Grok Imagine makes four per prompt and has Speed and Quality modes.
    count: int = Field(1, ge=1, le=4)
    image_size: str = Field("1K", pattern=r"^(1K|2K|4K)$")
    allow_watermark: bool = False
    quality: str = Field("standard", pattern=r"^(speed|standard|quality)$")
    reference_id: Optional[str] = Field(None,pattern=r'^[a-f0-9]{64}$')
    reference_strength: float = Field(.3,ge=.15,le=.65)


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


def _add_caption(path: str, caption: str) -> None:
    from PIL import Image, ImageDraw, ImageFont

    with Image.open(path) as source:
        image = source.convert("RGB")
    draw = ImageDraw.Draw(image)
    padding = max(8, image.width // 35)
    font_size = min(48, max(14, image.width // 20))
    font = ImageFont.load_default(size=font_size)
    while font_size > 8 and draw.textlength(caption, font=font) > image.width - padding * 2:
        font_size -= 1
        font = ImageFont.load_default(size=font_size)
    draw.rectangle((0, image.height - font_size - padding * 2, image.width, image.height), fill="#101116")
    draw.text((padding, image.height - padding), caption, fill="white", font=font, anchor="lb")
    image.save(path)


def _run_cloud(job_id: str, req: CloudImageRequest, out_path: str, reference_path=None) -> None:
    from app import cloud_media

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    def make_one(path: str, provider: str, model: str) -> tuple:
        cloud_media._check_stopped(stopping)
        try:
            reference_options={'reference_path':reference_path,'reference_strength':req.reference_strength} if reference_path else {}
            made = cloud_media.generate_image(provider, model, req.prompt, req.aspect_ratio or "1:1",
                                              path, note, req.quality, allow_watermark=req.allow_watermark, image_size=req.image_size, should_stop=stopping,**reference_options)
        except cloud_media.CloudMediaError as first:
            cloud_media._check_stopped(stopping)
            # NVIDIA kept failing: made with FLUX on Hugging Face instead, and
            # said so, rather than a busy provider ending in no picture at all.
            if provider != "nvidia":
                raise
            note(f"{first} - making it with FLUX on Hugging Face instead.")
            provider, model = "huggingface", "flux-1-schnell"
            made = cloud_media.generate_image(provider, model, req.prompt, req.aspect_ratio or "1:1",
                                              path, note, req.quality, image_size=req.image_size, should_stop=stopping)
        return made, provider, model

    files, last_error, used = [], None, (req.provider, req.model)
    worked = None          # where the first picture was made: the rest go straight there
    base, ext = os.path.splitext(out_path)
    failed = []
    # Each one that fails is tried once more at the end: the free servers turn
    # a request away now and then and take the same one seconds later.
    for index in list(range(req.count)) + [None]:
        if stopping():
            break
        if index is None:
            if not failed:
                break
            retry, failed = failed, []
        for i in ([index] if index is not None else retry):
            if stopping():
                break
            file_id = job_id if i == 0 else f"{job_id}-{i}"
            pending = os.path.join(os.path.dirname(out_path), file_id + '.pending.png')
            if req.count > 1:
                note(f"Picture {i + 1} of {req.count}{' (again)' if index is None else ''}…")
            # Once a picture is made, the others skip what failed for it (a
            # down NVIDIA, a used-up key) instead of waiting it out each time.
            provider, model = worked or (req.provider, req.model)
            try:
                made, provider, model = make_one(pending, provider, model)
                if made.get("used") == ("huggingface", "ai-horde-fallback"):
                    provider, model = "aihorde", "aihorde-flux-schnell"
                from app.media_library import remember
                produced = made.get('path', pending)
                suffix = os.path.splitext(produced)[1].lower()
                if suffix not in ('.png', '.jpg') or os.path.abspath(produced) != os.path.abspath(os.path.splitext(pending)[0] + suffix):
                    raise cloud_media.CloudMediaError('The provider returned an unexpected file path.', retryable=False)
                if req.caption.strip() and not stopping():
                    _add_caption(produced, req.caption.strip())
                # Stop and commit share the lock: a late provider response can
                # never resurrect a stopped job or publish an unfinished file.
                with _jobs_lock:
                    if _jobs[job_id].get('stop_requested'):
                        break
                    os.replace(produced, os.path.join(os.path.dirname(out_path), file_id + suffix))
                    remember('image', file_id, directory=os.path.dirname(out_path), prompt=req.prompt, provider=provider, model=model)
                    files.append(file_id)
                    _jobs[job_id]['result'] = {'files': list(files), 'where': provider, 'model': model}
                used = worked = (provider, model)
            except Exception as exc:  # noqa: BLE001 - the others may still work
                last_error = exc
                if stopping():
                    break
                if not getattr(exc, 'retryable', True):
                    with _jobs_lock:
                        _jobs[job_id].update(status='completed' if files else 'failed', error=str(exc)[:500], updated=time.time())
                    return
                if index is not None:
                    failed.append(i)
                note(f"Picture {i + 1} was not made: {str(exc)[:200]}")
            finally:
                for suffix in ('.png', '.jpg'):
                    candidate = os.path.splitext(pending)[0] + suffix
                    if os.path.isfile(candidate):
                        os.unlink(candidate)
    files.sort(key=lambda f: int(f.split("-")[1]) if "-" in f else 0)
    with _jobs_lock:
        if _jobs[job_id].get('stop_requested'):
            _jobs[job_id].update(status='stopped', updated=time.time())
        elif files:
            _jobs[job_id].update(status="completed", updated=time.time(),
                                 result={"files": files, "model": used[1], "where": used[0]})
        else:
            _jobs[job_id].update(status="failed", error=str(last_error)[:500], updated=time.time())


@router.post("/cloud/generate")
async def cloud_generate(req: CloudImageRequest,user=Depends(get_current_user_dep)):
    _refuse_if_not_allowed(req.prompt)
    from app import cloud_media
    reference_path=None
    if req.reference_id:
        if req.provider!='local':raise HTTPException(400,'Reference photos are supported only by This PC. No cloud upload was made.')
        from app.image_references import resolve
        reference_path=resolve(user.id,req.reference_id)
    if req.image_size != '1K' and req.provider != 'gemini':
        raise HTTPException(400, 'This provider does not support the requested 2K/4K size. Choose Google Gemini or change the requested size.')
    from app.config import settings
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time(), "where": "cloud"}
    threading.Thread(target=_run_cloud, args=(job_id, req, os.path.join(out_dir, "%s.png" % job_id),reference_path),
                     daemon=True).start()
    return {"job_id": job_id, "status": "running"}


@router.post('/reference')
async def upload_reference(file:UploadFile=File(...),user=Depends(get_current_user_dep)):
    import asyncio
    from app import image_references
    data=await file.read(image_references.MAX_BYTES+1)
    return await asyncio.to_thread(image_references.save,user.id,data)


@router.post("/job/{job_id}/stop")
async def stop_job(job_id: str):
    with _jobs_lock:
        record = _jobs.get(job_id)
        if not record:
            raise HTTPException(status_code=404, detail="No such job.")
        if record['status'] != 'running':
            return {'status': record['status']}
        record["stop_requested"] = True
        record.update(status='stopped', updated=time.time(), error=None)
        record['messages'].append('Stopped. No further requests will start; the provider may still finish an already submitted request.')
    return {"status": "stopped"}


from app.media_library import attach as _attach_library
_attach_library(router, 'image', _jobs, _jobs_lock)
