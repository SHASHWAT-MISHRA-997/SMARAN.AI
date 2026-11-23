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
    provider: str = Field("huggingface", pattern=r"^(huggingface|gemini|storyboard)$")
    model: str = Field("", max_length=160)
    duration: Optional[int] = Field(None, ge=1, le=60)
    aspect_ratio: Optional[str] = Field(None, pattern=r"^\d{1,2}:\d{1,2}$")
    resolution: Optional[str] = Field(None, pattern=r"^(720p|1080p|4k)$")
    #: A voice-over and music under it (app/video/soundtrack.py).
    narration: bool = False
    music: bool = False
    enhance_prompt: bool = False
    auto_fallback: bool = False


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


def _upscale_video_if_needed(video_path: str, resolution: Optional[str], aspect: str, note) -> bool:
    """Upscale an MP4 clip to 1080p/4K cleanly with Lanczos + subtle unsharp when smaller."""
    res_key = (resolution or "").lower()
    if res_key not in ("720p", "1080p", "4k"):
        return False
    from app.video import continuity, storyboard
    if not continuity.ffmpeg_path():
        return False
    size_table = storyboard.RESOLUTION_SIZES.get(res_key, storyboard.SIZES)
    tgt_w, tgt_h = size_table.get(aspect or "16:9", size_table["16:9"])
    try:
        cur_w, cur_h = continuity.probe_size(video_path)
    except Exception:  # noqa: BLE001
        return False
    if cur_w >= tgt_w and cur_h >= tgt_h:
        return False
    note(f"Upscaling video cleanly to {res_key} ({tgt_w}×{tgt_h})…")
    tmp_out = video_path + ".up.mp4"
    vf = (
        f"scale={tgt_w}:{tgt_h}:force_original_aspect_ratio=decrease:flags=lanczos,"
        f"pad={tgt_w}:{tgt_h}:(ow-iw)/2:(oh-ih)/2,"
        f"unsharp=5:5:0.5:5:5:0.0,setsar=1"
    )
    try:
        continuity._run(  # noqa: SLF001
            ["-i", video_path, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
             "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", tmp_out],
            f"Upscaling video to {res_key}",
        )
        os.replace(tmp_out, video_path)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.debug("Video upscale skipped: %s", exc)
        if os.path.isfile(tmp_out):
            try:
                os.unlink(tmp_out)
            except OSError:
                pass
        return False


def _run_cloud(job_id: str, req: CloudRequest, out_path: str, source_image: str = "") -> None:
    from app import cloud_media
    from app.imaging import studio_pipeline

    pending_path = out_path.replace(".mp4", ".pending.mp4")

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    tracker = studio_pipeline.StageTracker(
        _jobs, job_id, _jobs_lock,
        [
            ("research", "Web Research & Scene Plan"),
            ("generate", "Generating Motion / Scenes"),
            ("polish", "HD/4K Render & Audio"),
            ("finalize", "Saving to Library"),
        ],
    )
    tracker.init()

    try:
        cloud_media._check_stopped(stopping)
        active_prompt = req.prompt
        research_sources: list = []
        if getattr(req, "enhance_prompt", False) and req.provider != "gemini" and not source_image:
            tracker.start_stage("research", 8, "Researching visual details & planning scenes…")
            try:
                enriched = studio_pipeline.research_and_enhance_prompt(
                    req.prompt, kind="video", note=note, should_stop=stopping
                )
                research_sources = enriched.get("sources") or []
                tracker.set_sources(research_sources)
                if enriched.get("prompt"):
                    active_prompt = enriched["prompt"]
                tracker.complete_stage("research", 20, "Scene plan ready.")
            except Exception as exc:  # noqa: BLE001
                if stopping() or str(exc) == "Stopped.":
                    raise
                tracker.skip_stage("research")
        else:
            tracker.skip_stage("research")
            tracker.update(12, "Preparing video generation…")

        def _on_storyboard_progress(idx: int, total: int, phase: str) -> None:
            if phase == "render":
                tracker.start_stage("polish", 78, f"Rendering {req.resolution or '720p'} video…")
            else:
                pct = 24 + int((idx / max(1, total)) * 50)
                tracker.start_stage("generate", pct, f"Drawing scene {idx + 1} of {total}…")

        provider = req.provider
        tracker.start_stage("generate", 24, f"Generating video ({provider})…")
        try:
            extra_kwargs = {}
            if provider == "gemini":
                extra_kwargs["resolution"] = req.resolution or "720p"
            elif provider == "storyboard":
                extra_kwargs.update(
                    resolution=req.resolution or "720p",
                    enhance_prompt=getattr(req, "enhance_prompt", False),
                    research=research_sources,
                    on_progress=_on_storyboard_progress,
                )
            generated = cloud_media.generate_video(
                req.provider, req.model, active_prompt, req.aspect_ratio or "16:9",
                req.duration, pending_path, note, should_stop=stopping,
                **({"source_image": source_image} if source_image else {}),
                **extra_kwargs,
            )
        except cloud_media.CloudMediaError:
            # Hugging Face's free GPUs used up or busy: fall back smoothly to Free · any PC
            # (or smooth local photo camera motion when animating a starting photo).
            if req.provider != "huggingface" or stopping():
                raise
            if source_image and not getattr(req, "auto_fallback", False):
                raise
            note("Hugging Face's free GPUs are busy - using Free · any PC instead.")
            provider = "storyboard"
            generated = cloud_media.generate_video(
                "storyboard", "storyboard", active_prompt, req.aspect_ratio or "16:9",
                req.duration, pending_path, note, should_stop=stopping,
                **({"source_image": source_image} if source_image else {}),
                resolution=req.resolution or "720p",
                enhance_prompt=getattr(req, "enhance_prompt", False),
                research=research_sources,
                on_progress=_on_storyboard_progress,
            )

        used_model = (generated or {}).get("model", req.model)
        if stopping():
            return
        if provider == "huggingface":
            tracker.update(68, "Extending clip length…")
            _lengthen(req, pending_path, note, stopping)

        tracker.start_stage("polish", 80, "Polishing resolution & audio…")
        # Every size chosen is the size delivered: the free model renders
        # 768x448, which was labelled "720p" (found 2026-11-23).
        if provider == "huggingface" and not stopping():
            _upscale_video_if_needed(pending_path, req.resolution or "720p", req.aspect_ratio or "16:9", note)
        real_size = None
        try:
            from app.video import continuity as _cont
            real_size = _cont.probe_size(pending_path)
        except Exception:  # noqa: BLE001
            real_size = None

        sound = {}
        if not stopping() and req.provider != "gemini":
            tracker.update(88, "Mixing narration & soundtrack…")
            from app.video import soundtrack
            sound = soundtrack.add(pending_path, req.prompt, note, narration=req.narration, music=req.music)

        tracker.start_stage("finalize", 96, "Saving video to your library…")
        from app.media_library import remember
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            os.replace(pending_path, out_path)
            remember(
                "video", job_id, directory=os.path.dirname(out_path), prompt=req.prompt,
                provider=provider, model=used_model,
            )
            for st in _jobs[job_id].get("stages") or []:
                if st["status"] != "skipped":
                    st["status"] = "done"
            _jobs[job_id].update(
                status="completed", progress=100, stage="Complete", stage_detail="Video ready",
                result={
                    "path": out_path, "model": used_model, "where": provider,
                    "resolution": req.resolution or "720p",
                    **({"width": real_size[0], "height": real_size[1]} if real_size else {}),
                    "research_sources": research_sources,
                    **sound,
                },
            )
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
    from app.imaging import studio_pipeline

    pending_path = out_path.replace(".mp4", ".pending.mp4")

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    tracker = studio_pipeline.StageTracker(
        _jobs, job_id, _jobs_lock,
        [
            ("prepare", "Reading Last Frame"),
            ("generate", "Generating Continuation"),
            ("join", "Joining Clips"),
        ],
    )
    tracker.init()

    try:
        cloud_media._check_stopped(stopping)
        tracker.start_stage("prepare", 15, "Extracting final frame from source clip…")
        tracker.start_stage("generate", 40, "Generating seamless continuation…")
        cloud_media.extend_video(source_path, req.prompt, req.duration, pending_path, note, should_stop=stopping)
        tracker.start_stage("join", 85, "Finalizing extended video…")
        from app.media_library import remember
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            os.replace(pending_path, out_path)
            remember(
                "video", job_id, directory=os.path.dirname(out_path), prompt=req.prompt,
                provider=getattr(req, "provider", "huggingface"), model=getattr(req, "model", ""),
            )
            for st in _jobs[job_id].get("stages") or []:
                if st["status"] != "skipped":
                    st["status"] = "done"
            _jobs[job_id].update(
                status="completed", progress=100, stage="Complete", stage_detail="Extended video ready",
                result={"path": out_path, "extended_from": req.source},
            )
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
    if req.provider not in ("huggingface", "storyboard"):
        raise HTTPException(422, "Photo animation uses Hugging Face motion models or Free · any PC camera motion.")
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
    from app.config import settings
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "video")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {
            "id": job_id, "status": "running", "messages": [], "result": None, "error": None,
            "started": time.time(), "updated": time.time(), "where": "cloud",
            "progress": 0, "stage": "Starting", "stage_detail": "", "stages": [], "research_sources": [],
        }
    threading.Thread(
        target=_run_cloud, args=(job_id, req, os.path.join(out_dir, "%s.mp4" % job_id), source_image),
        daemon=True,
    ).start()
    return {"job_id": job_id, "status": "running"}


from app.media_library import attach as _attach_library
_attach_library(router, 'video', _jobs, _jobs_lock)
