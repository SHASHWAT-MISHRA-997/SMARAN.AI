"""HTTP surface for local image generation.

Shaped like the video routes on purpose: a job starts and is polled, because
even a fast model takes long enough on a modest card that holding the
connection would time out in front of the user.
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

from app.video.hardware import probe

from .engine import ImageError, evaluate, generate, release
from .registry import MODELS, by_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/image", tags=["image"])

_jobs: dict = {}
_jobs_lock = threading.Lock()


class GenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    #: "auto" lets app.media_router pick - NVIDIA-hosted FLUX or this machine,
    #: as Settings allow. A local model id makes it here, with that model.
    model: str = Field("auto")
    width: Optional[int] = Field(None, ge=256, le=1536)
    height: Optional[int] = Field(None, ge=256, le=1536)
    steps: int = Field(28, ge=1, le=100)
    guidance_scale: float = Field(7.0, ge=0, le=20)
    seed: Optional[int] = None
    negative_prompt: Optional[str] = None


class PrefsChange(BaseModel):
    image_source: str


@router.put("/prefs")
async def change_prefs(change: PrefsChange):
    """Automatic, local only, or cloud only - where pictures may be made."""
    from app import media_router
    try:
        prefs = media_router.save_prefs({"image_source": change.image_source})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"prefs": prefs, "sources": media_router.image_sources(prefs=prefs),
            "automatic": media_router.hardware()["automatic"]}


@router.get("/models")
async def models():
    """Every model, with its terms and whether this card can run it."""
    hw = probe()
    rows = []
    for model in MODELS:
        verdict = evaluate(model, hw)
        rows.append({**model.as_dict(), **verdict})
    from app import media_router
    prefs = media_router.load_prefs()
    return {
        "models": rows,
        "sources": media_router.image_sources(prefs=prefs),
        "prefs": prefs,
        "automatic": media_router.hardware()["automatic"],
        "hardware": hw.as_dict(),
        "note": (
            "Downloads are the fp16 weights a pipeline actually fetches, not "
            "the repository total, which counts every precision it holds."
        ),
    }


def _run(job_id: str, req: GenerateRequest, out_path: str) -> None:
    def note(message: str) -> None:
        with _jobs_lock:
            _jobs[job_id]["messages"].append(message)
            _jobs[job_id]["updated"] = time.time()
        logger.info("image job %s: %s", job_id, message)

    try:
        kwargs = dict(
            prompt=req.prompt,
            output_path=out_path,
            model_id=req.model,
            width=req.width,
            height=req.height,
            steps=req.steps,
            guidance_scale=req.guidance_scale,
            seed=req.seed,
            progress=note,
        )
        if req.negative_prompt:
            kwargs["negative_prompt"] = req.negative_prompt
        if req.model == "auto":
            from app import media_router
            result = media_router.generate_image(
                req.prompt, out_path, width=req.width, height=req.height,
                guidance_scale=req.guidance_scale, seed=req.seed,
                negative_prompt=req.negative_prompt, progress=note)
        else:
            from app import media_router
            media_router.free_gpu_for_media(note)
            result = generate(**kwargs)
        # A copy in Settings -> Cowork's files folder, where it can be found.
        from app import cowork_prefs
        final = result.get("path", out_path) if isinstance(result, dict) else out_path
        kept = cowork_prefs.keep_artifact(final, "Images", req.prompt)
        if kept and isinstance(result, dict):
            result = {**result, "saved_copy": kept}
        with _jobs_lock:
            _jobs[job_id].update(status="completed", result=result, updated=time.time())
    except ImageError as exc:
        with _jobs_lock:
            _jobs[job_id].update(status="failed", error=str(exc), updated=time.time())
    except Exception as exc:  # noqa: BLE001 - every failure ends the job, said plainly
        # There were two handlers here, and the first re-raised anything that
        # was not a MediaError - which skips the second, so an unexpected
        # crash left the job "running" for ever and the page spinning.
        from app.media_router import MediaError
        if isinstance(exc, MediaError):
            with _jobs_lock:
                _jobs[job_id].update(status="failed", error=str(exc), updated=time.time())
            return
        logger.exception("image job %s crashed", job_id)
        with _jobs_lock:
            _jobs[job_id].update(
                status="failed", error="Unexpected failure: %s" % exc, updated=time.time()
            )
    finally:
        # Hand the card back; see engine.release().
        release()


@router.post("/generate")
async def start(req: GenerateRequest):
    from app.config import settings

    if req.model == "auto":
        from app import media_router
        if not any(s["usable"] for s in media_router.image_sources()):
            reasons = "; ".join("%s: %s" % (s["label"], s["why"]) for s in media_router.image_sources())
            raise HTTPException(status_code=409, detail="No image source can run right now - %s." % reasons)
    else:
        model = by_id(req.model)
        if not model:
            raise HTTPException(status_code=400, detail="No image model called %r." % req.model)

        # Refuse before starting rather than failing minutes in, and say why.
        verdict = evaluate(model, probe())
        if not verdict["runnable"]:
            raise HTTPException(status_code=409, detail=verdict["reason"])

    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "%s.png" % job_id)

    with _jobs_lock:
        _jobs[job_id] = {
            "id": job_id,
            "status": "running",
            "messages": [],
            "result": None,
            "error": None,
            "started": time.time(),
            "updated": time.time(),
        }

    threading.Thread(target=_run, args=(job_id, req, out_path), daemon=True).start()
    return {"job_id": job_id, "status": "running", "model": req.model}


class EditRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    #: A picture this app made (its job id), or one sent as base64.
    source_job: Optional[str] = Field(None, pattern=r"^[a-f0-9]{12}$")
    image_base64: Optional[str] = Field(None, max_length=16_000_000)
    strength: float = Field(0.6, ge=0.1, le=0.95)
    model: str = "sd15"
    steps: int = Field(30, ge=5, le=80)
    guidance_scale: float = Field(7.0, ge=0, le=20)
    seed: Optional[int] = None


MAX_EDIT_BYTES = 12 * 1024 * 1024


def _source_for_edit(req: EditRequest, job_id: str) -> str:
    """The picture to start from, as a file under DATA_DIR/images."""
    import base64
    from app.config import settings

    folder = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(folder, exist_ok=True)
    if req.source_job:
        for extension in (".png", ".jpg"):
            path = os.path.join(folder, req.source_job + extension)
            if os.path.isfile(path):
                return path
        raise HTTPException(status_code=404, detail="That picture is no longer on this computer.")
    if not req.image_base64:
        raise HTTPException(status_code=400, detail="Send the picture to change.")
    data = req.image_base64.split(",", 1)[-1]          # a data: URL or bare base64
    try:
        raw = base64.b64decode(data, validate=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="That picture could not be read.") from exc
    if len(raw) > MAX_EDIT_BYTES:
        raise HTTPException(status_code=413, detail="That picture is over 12 MB.")
    # A picture, checked by its first bytes rather than trusted: PNG, JPEG, WebP.
    if not (raw.startswith(b"\x89PNG") or raw.startswith(b"\xff\xd8") or raw[8:12] == b"WEBP"):
        raise HTTPException(status_code=400, detail="Only PNG, JPEG or WebP pictures can be changed.")
    path = os.path.join(folder, "%s-source" % job_id)
    with open(path, "wb") as handle:
        handle.write(raw)
    return path


def _run_edit(job_id: str, req: EditRequest, source: str, out_path: str) -> None:
    from .engine import edit

    def note(message: str) -> None:
        with _jobs_lock:
            _jobs[job_id]["messages"].append(message)
            _jobs[job_id]["updated"] = time.time()

    started = time.time()
    try:
        from app import media_router
        media_router.free_gpu_for_media(note)
        result = edit(req.prompt, source, out_path, model_id=req.model, strength=req.strength,
                      steps=req.steps, guidance_scale=req.guidance_scale, seed=req.seed, progress=note)
        result = {**result, "prompt": req.prompt, "made_by": "%s (this computer)" % req.model,
                  "where": "local", "seconds": round(time.time() - started, 1), "edited_from": req.source_job}
        from app import cowork_prefs
        kept = cowork_prefs.keep_artifact(out_path, "Images", req.prompt)
        if kept:
            result["saved_copy"] = kept
        with _jobs_lock:
            _jobs[job_id].update(status="completed", result=result, updated=time.time())
    except Exception as exc:  # noqa: BLE001 - every failure ends the job, said plainly
        if not isinstance(exc, ImageError):
            logger.exception("image edit %s crashed", job_id)
        with _jobs_lock:
            _jobs[job_id].update(status="failed", error=str(exc), updated=time.time())
    finally:
        release()
        if not req.source_job:
            try:
                os.remove(source)
            except OSError:
                pass


@router.post("/edit")
async def start_edit(req: EditRequest):
    """Change a picture by instruction, on this computer (image-to-image).
    Hosted editing (FLUX Kontext) is not offered: NVIDIA's accepts only its own
    sample pictures, checked."""
    from app.config import settings

    model = by_id(req.model)
    if not model:
        raise HTTPException(status_code=400, detail="No image model called %r." % req.model)
    verdict = evaluate(model, probe())
    if not verdict["runnable"]:
        raise HTTPException(status_code=409, detail=verdict["reason"])

    job_id = uuid.uuid4().hex[:12]
    source = _source_for_edit(req, job_id)
    out_path = os.path.join(settings.DATA_DIR, "images", "%s.png" % job_id)
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None,
                         "error": None, "started": time.time(), "updated": time.time()}
    threading.Thread(target=_run_edit, args=(job_id, req, source, out_path), daemon=True).start()
    return {"job_id": job_id, "status": "running", "model": req.model}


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
    # PNG from this machine, JPEG from NVIDIA - whichever was made.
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
    prompt: str = Field(..., min_length=2, max_length=2000)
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


# ---------------------------------------------------------------------------
# ComfyUI on this computer: its checkpoints, or any workflow exported from it.
# ---------------------------------------------------------------------------

class ComfyRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=2000)
    model: str = Field("", max_length=300)
    aspect_ratio: Optional[str] = Field("1:1", pattern=r"^\d{1,2}:\d{1,2}$")
    workflow: str = Field("", max_length=400_000)


@router.get("/comfy")
async def comfy_status():
    import asyncio
    from . import comfy
    return await asyncio.to_thread(comfy.status)


def _run_comfy(job_id: str, req: ComfyRequest, out_path: str) -> None:
    from . import comfy

    def note(text: str) -> None:
        with _jobs_lock:
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    try:
        graph = (comfy.custom_workflow(req.workflow, req.prompt) if req.workflow.strip()
                 else comfy.standard_workflow(req.prompt, req.model, req.aspect_ratio or "1:1"))
        comfy.run(graph, out_path, note, stopping)
        with _jobs_lock:
            _jobs[job_id].update(status="completed", result={"path": out_path, "model": req.model or "workflow",
                                                            "where": "comfyui"}, updated=time.time())
    except Exception as exc:  # noqa: BLE001
        with _jobs_lock:
            _jobs[job_id].update(status="failed", error=str(exc)[:500], updated=time.time())


@router.post("/comfy/generate")
async def comfy_generate(req: ComfyRequest):
    from app.config import settings
    if not req.workflow.strip() and not req.model:
        raise HTTPException(status_code=400, detail="Choose a checkpoint, or paste a workflow.")
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time(), "where": "comfyui"}
    threading.Thread(target=_run_comfy, args=(job_id, req, os.path.join(out_dir, "%s.png" % job_id)),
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
