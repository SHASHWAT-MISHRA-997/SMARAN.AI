"""HTTP surface for making video - in the cloud (app/cloud_media.py).

A request starts a job and returns immediately, so a minute of waiting on
Hugging Face never holds the connection open. The on-device engine (LTX-Video
after a 3 GB PyTorch download) was removed on the owner's decision (2026-11-09).
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, File, Form, UploadFile
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/video", tags=["video"])

_jobs: dict = {}
_jobs_lock = threading.Lock()


def _refuse_if_not_allowed(prompt: str) -> None:
    from app.content_policy import refusal
    why = refusal(prompt)
    if why:
        raise HTTPException(status_code=400, detail=why)


@router.get("/file/{job_id}")
async def file(job_id: str):
    """Serve a finished video.

    A job reported "done" and gave a path on disk, and there was nothing that
    would hand the file to a browser - so a generated video could not be
    played from the app that made it.
    """
    from fastapi.responses import FileResponse
    from app.config import settings

    if not re.fullmatch(r"[a-f0-9]{12}", job_id):
        raise HTTPException(status_code=404, detail="No such video.")
    path = os.path.join(settings.DATA_DIR, "video", "%s.mp4" % job_id)
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="That video is not on disk.")
    return FileResponse(path, media_type="video/mp4")


@router.post("/job/{job_id}/stop")
async def stop(job_id: str):
    """Stop a video job that is still waiting on the cloud."""
    with _jobs_lock:
        record = _jobs.get(job_id)
        if not record:
            raise HTTPException(status_code=404, detail="No such job.")
        if record["status"] != "running":
            return {"status": record["status"]}
        record["stop_requested"] = True
        record.update(status='stopped', updated=time.time(), error=None)
        record["messages"].append("Stopped. No further requests will start; the provider may still finish an already submitted request.")
    return {"status": "stopped"}


@router.get("/job/{job_id}")
async def job(job_id: str):
    with _jobs_lock:
        record = _jobs.get(job_id)
    if not record:
        raise HTTPException(status_code=404, detail="No such job.")
    return record


# ---------------------------------------------------------------------------
# Cloud video: free on Hugging Face (Wan 2.2, LTX-Video) - app/cloud_media.py.
# ---------------------------------------------------------------------------

class CloudRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=20000)
    provider: str = Field("huggingface", pattern=r"^(huggingface|gemini|freevideo)$")
    model: str = Field("", max_length=160)
    duration: Optional[int] = Field(None, ge=1, le=60)
    aspect_ratio: Optional[str] = Field(None, pattern=r"^\d{1,2}:\d{1,2}$")
    resolution: Optional[str] = Field(None, pattern=r"^(720p|1080p|4k)$")
    #: A voice-over and music under it (app/video/soundtrack.py).
    narration: bool = False
    music: bool = False


@router.get("/cloud")
async def cloud_status():
    """Where a video can be made in the cloud (app/cloud_media.py)."""
    import asyncio
    from app import cloud_media
    listed = await asyncio.to_thread(cloud_media.providers, "video")
    return {"configured": any(p["ready"] and p["models"] for p in listed), "providers": listed}


#: The longest video made by joining free clips: each part costs free GPU time.
LONGEST = 15


def _lengthen(req: "CloudRequest", out_path: str, note, stopping) -> None:
    """Carry the clip on from its last frame until it is as long as asked.

    The free models make 5 (Wan 2.2) or 8 (LTX-Video) seconds at a time, so
    a 10 or 15 second video was cut to 4-5 ("khali 4s tak", 2026-11-10).
    Each next part starts from the last frame of the one before and the parts
    are joined. If the free GPU time runs out part way, the video keeps the
    parts that were made and says so.
    """
    from app import cloud_media
    from app.video import soundtrack
    wanted = min(int(req.duration or 0), LONGEST)
    made = soundtrack.duration(out_path)
    part = 1
    while made and wanted and made + 1.0 < wanted and part < 4 and not stopping():
        part += 1
        remaining = int(round(wanted - made))
        note("Part %d: carrying the video on from its last frame (%d s made of %d)…" % (part, int(made), wanted))
        longer = out_path.replace(".mp4", "-longer.mp4")
        try:
            cloud_media.extend_video(out_path, req.prompt, min(remaining, 8), longer, note, should_stop=stopping)
        except cloud_media.CloudMediaError as exc:
            note("Stopped at %d s: %s" % (int(made), exc))
            return
        os.replace(longer, out_path)
        made = soundtrack.duration(out_path)
    if made:
        note("The video is %d seconds long." % round(made))


def _run_cloud(job_id: str, req: CloudRequest, out_path: str, source_image: str = "") -> None:
    from app import cloud_media
    pending_path = out_path.replace('.mp4', '.pending.mp4')

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get('stop_requested'):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    try:
        cloud_media._check_stopped(stopping)
        if req.provider == "freevideo":
            # On this PC with MiniMax H3 (app/freevideo.py). It makes up to a
            # minute itself, with its own sound, so nothing is joined or added.
            from app import freevideo
            try:
                made = freevideo.generate(req.prompt, req.aspect_ratio or "16:9", req.duration or 5,
                                          req.model or "light", pending_path, note, should_stop=stopping)
            except freevideo.FreeVideoError as exc:
                raise cloud_media.CloudMediaError(str(exc), retryable=False) from exc
            if stopping():
                return
            from app.media_library import remember
            with _jobs_lock:
                if _jobs[job_id].get('stop_requested'):
                    return
                os.replace(pending_path, out_path)
                # MiniMax H3 licence: generated content is marked as AI-made.
                remember('video', job_id, directory=os.path.dirname(out_path), prompt=req.prompt,
                         provider='freevideo', model=made["model"] + " · AI-generated")
                _jobs[job_id].update(status="completed", result={"path": out_path, "model": made["model"],
                                                                "where": "this PC", "ai_generated": True})
            return
        generated = cloud_media.generate_video(
            req.provider, req.model, req.prompt, req.aspect_ratio or "16:9",
            req.duration, pending_path, note, should_stop=stopping,
            **({"source_image": source_image} if source_image else {}),
            **({"resolution": req.resolution or "720p"} if req.provider == "gemini" else {}),
        )
        used_model = (generated or {}).get("model", req.model)
        if stopping():
            return
        if req.provider == "huggingface":
            _lengthen(req, pending_path, note, stopping)
        sound = {}
        if not stopping() and req.provider != "gemini":
            from app.video import soundtrack
            sound = soundtrack.add(pending_path, req.prompt, note, narration=req.narration, music=req.music)
        from app.media_library import remember
        with _jobs_lock:
            if _jobs[job_id].get('stop_requested'):
                return
            os.replace(pending_path, out_path)
            remember('video', job_id, directory=os.path.dirname(out_path), prompt=req.prompt, provider=getattr(req, 'provider', 'huggingface'),
                     model=used_model)
            _jobs[job_id].update(status="completed", result={"path": out_path, "model": used_model,
                                                            "where": req.provider, **sound})
    except Exception as exc:  # noqa: BLE001 - the words are the point
        # Asked before taking the lock: stopping() takes it too, and the lock
        # is not re-entrant. Asked inside, every failed cloud video (a spent
        # free GPU allowance, most often) froze here, and with it every video
        # job, until SMARAN was restarted (found with py-spy on the PC).
        state = "stopped" if stopping() else "failed"
        with _jobs_lock:
            _jobs[job_id].update(status=state, error=str(exc)[:500])
    finally:
        if os.path.isfile(pending_path):
            os.unlink(pending_path)
        if source_image:
            try:
                os.unlink(source_image)
            except OSError:
                pass
        with _jobs_lock:
            _jobs[job_id]["updated"] = time.time()


class ExtendRequest(BaseModel):
    source: str = Field(..., pattern=r"^[a-f0-9]{12}$")
    prompt: str = Field(..., min_length=3, max_length=20000)
    duration: Optional[int] = Field(4, ge=1, le=8)


def _run_extend(job_id: str, req: ExtendRequest, source_path: str, out_path: str) -> None:
    from app import cloud_media
    pending_path = out_path.replace('.mp4', '.pending.mp4')

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get('stop_requested'):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    try:
        cloud_media._check_stopped(stopping)
        cloud_media.extend_video(source_path, req.prompt, req.duration, pending_path, note, should_stop=stopping)
        from app.media_library import remember
        with _jobs_lock:
            if _jobs[job_id].get('stop_requested'):
                return
            os.replace(pending_path, out_path)
            remember('video', job_id, directory=os.path.dirname(out_path), prompt=req.prompt, provider=getattr(req, 'provider', 'huggingface'),
                     model=getattr(req, 'model', ''))
            _jobs[job_id].update(status="completed", result={"path": out_path, "extended_from": req.source})
    except Exception as exc:  # noqa: BLE001
        # Asked before taking the lock: stopping() takes it too, and the lock
        # is not re-entrant. Asked inside, every failed cloud video (a spent
        # free GPU allowance, most often) froze here, and with it every video
        # job, until SMARAN was restarted (found with py-spy on the PC).
        state = "stopped" if stopping() else "failed"
        with _jobs_lock:
            _jobs[job_id].update(status=state, error=str(exc)[:500])
    finally:
        if os.path.isfile(pending_path):
            os.unlink(pending_path)
        with _jobs_lock:
            _jobs[job_id]["updated"] = time.time()


@router.post("/cloud/extend")
async def cloud_extend(req: ExtendRequest):
    """Carry a finished video on from its last frame (free, Hugging Face)."""
    _refuse_if_not_allowed(req.prompt)
    from app.config import settings
    out_dir = os.path.join(settings.DATA_DIR, "video")
    source_path = os.path.join(out_dir, req.source + ".mp4")
    if not os.path.isfile(source_path):
        raise HTTPException(status_code=404, detail="That video is no longer on this computer.")
    job_id = uuid.uuid4().hex[:12]
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time(), "where": "cloud"}
    threading.Thread(target=_run_extend, args=(job_id, req, source_path, os.path.join(out_dir, job_id + ".mp4")),
                     daemon=True).start()
    return {"job_id": job_id, "status": "running"}


from app.companion import get_current_user_dep


@router.post("/cloud/animate")
async def cloud_animate(
    file: UploadFile = File(...), options: str = Form(..., max_length=24000),
    _user=Depends(get_current_user_dep),
):
    import asyncio
    import io
    import tempfile

    from PIL import Image, ImageOps

    try:
        req = CloudRequest.model_validate_json(options)
    except ValueError as exc:
        raise HTTPException(422, "Check the video generation settings.") from exc
    if req.provider != "huggingface" or req.resolution in ("1080p", "4k"):
        raise HTTPException(422, "Photo animation uses the free motion models at their native size.")
    _refuse_if_not_allowed(req.prompt)
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Choose a photo up to 10 MB.")

    def prepare():
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 24_000_000:
                raise ValueError("Image dimensions are too large.")
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.thumbnail((1536, 1536))
            output = io.BytesIO()
            image.save(output, format="PNG")
            return output.getvalue()

    try:
        frame = await asyncio.to_thread(prepare)
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Choose a supported JPEG, PNG or WebP photo.") from exc
    with tempfile.NamedTemporaryFile(prefix="smaran-video-frame-", suffix=".png", delete=False) as handle:
        path = handle.name
        handle.write(frame)
    try:
        return await _start_cloud(req, path)
    except BaseException:
        os.unlink(path)
        raise


@router.post("/cloud/generate")
async def cloud_generate(req: CloudRequest):
    return await _start_cloud(req)


async def _start_cloud(req: CloudRequest, source_image: str = ""):
    _refuse_if_not_allowed(req.prompt)
    if req.provider not in ('gemini', 'freevideo') and req.resolution in ('1080p','4k'):
        raise HTTPException(400, 'The free motion model cannot provide the requested resolution. Choose Google native-audio video or change the requested size.')
    from app.config import settings
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "video")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time(), "where": "cloud"}
    threading.Thread(target=_run_cloud, args=(job_id, req, os.path.join(out_dir, "%s.mp4" % job_id), source_image),
                     daemon=True).start()
    return {"job_id": job_id, "status": "running"}


from app.media_library import attach as _attach_library
_attach_library(router, 'video', _jobs, _jobs_lock)
