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


@router.get("/svg/{job_id}")
async def svg_file(job_id: str):
    """Serve a companion vector SVG for a generated figure or diagram."""
    from fastapi.responses import FileResponse
    from app.config import settings

    if not re.fullmatch(r"[a-f0-9]{12}(-[1-3])?", job_id):
        raise HTTPException(status_code=404, detail="No such image.")
    path = os.path.join(settings.DATA_DIR, "images", job_id + ".svg")
    if os.path.isfile(path):
        return FileResponse(path, media_type="image/svg+xml")
    raise HTTPException(status_code=404, detail="That SVG is not on disk.")


# ---------------------------------------------------------------------------
# Cloud images: FLUX on the free NVIDIA key, or FLUX on Hugging Face - app/cloud_media.py.
# Seconds instead of a local install and a big GPU.
# ---------------------------------------------------------------------------

class CloudImageRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=20000)
    caption: str = Field("", max_length=80, pattern=r"^[ -~]*$")
    # Every provider cloud_media.providers("image") can list. "huggingface"
    # was missing, so the one provider that needs no key answered 422.
    provider: str = Field("nvidia", pattern=r"^(local|nvidia|aihorde|huggingface|gemini|cloudflare)$")
    model: str = Field("", max_length=160)
    aspect_ratio: Optional[str] = Field(None, pattern=r"^\d{1,2}:\d{1,2}$")
    # Grok Imagine makes four per prompt and has Speed and Quality modes.
    count: int = Field(1, ge=1, le=4)
    image_size: str = Field("1K", pattern=r"^(1K|2K|4K)$")
    allow_watermark: bool = False
    quality: str = Field("standard", pattern=r"^(speed|standard|quality)$")
    reference_id: Optional[str] = Field(None,pattern=r'^[a-f0-9]{64}$')
    reference_strength: float = Field(.3,ge=.15,le=.65)
    mode: str = Field("photo", pattern=r"^(auto|photo|diagram)$")
    dpi: int = Field(0, ge=0, le=600)
    enhance_prompt: bool = False
    auto_fallback: bool = False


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


def _free_image_candidates(primary_provider: str, primary_model: str) -> list:
    """Ordered free image providers for silent fallback: healthy candidates first."""
    from app import cloud_media

    pool = []
    if cloud_media.nvidia_key():
        pool.append(("nvidia", "black-forest-labs/flux.1-dev"))
    cf_acct, cf_tok = cloud_media.cloudflare_credentials()
    if cf_acct and cf_tok:
        pool.append(("cloudflare", "@cf/black-forest-labs/flux-1-schnell"))
    pool.append(("huggingface", "flux-1-schnell"))
    pool.append(("aihorde", "aihorde-flux-schnell"))

    primary = (primary_provider, primary_model or next((m for p, m in pool if p == primary_provider), ""))
    others = [pair for pair in pool if pair[0] != primary_provider]

    def _is_ready(prov: str) -> bool:
        try:
            return cloud_media.media_quota_status(prov).get("status") == "ready"
        except Exception:  # noqa: BLE001
            return True

    healthy_others = [pair for pair in others if _is_ready(pair[0])]
    depleted_others = [pair for pair in others if not _is_ready(pair[0])]
    if _is_ready(primary_provider):
        return [primary, *healthy_others, *depleted_others]
    return [*healthy_others, primary, *depleted_others]


def _run_cloud(job_id: str, req: CloudImageRequest, out_path: str, reference_path=None) -> None:
    from app import cloud_media
    from app.imaging import diagram_studio, studio_pipeline

    def note(text: str) -> None:
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            _jobs[job_id]["messages"].append(text)
            _jobs[job_id]["updated"] = time.time()

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs[job_id].get("stop_requested"))

    mode = getattr(req, "mode", "photo") or "photo"
    is_diagram = (
        not reference_path
        and req.provider != "local"
        and (mode == "diagram" or (mode == "auto" and diagram_studio.is_diagram_prompt(req.prompt)))
    )

    if is_diagram:
        tracker = studio_pipeline.StageTracker(
            _jobs, job_id, _jobs_lock,
            [
                ("research", "Web Research & Analysis"),
                ("plan", "Figure Layout & Typography"),
                ("generate", "Vector SVG Synthesis"),
                ("enhance", "High-DPI Publication Render"),
            ],
        )
        tracker.init()
        pending = os.path.join(os.path.dirname(out_path), job_id + ".pending.png")
        pending_svg = os.path.splitext(pending)[0] + ".svg"
        try:
            made = diagram_studio.generate_diagram(
                req.prompt, req.aspect_ratio or "16:9", pending, note,
                dpi=getattr(req, "dpi", 0), image_size=req.image_size,
                should_stop=stopping, on_stage=tracker.start_stage,
            )
            if req.caption.strip() and not stopping():
                _add_caption(made["path"], req.caption.strip())
            sources = made.get("research_sources") or []
            tracker.set_sources(sources)
            final_png = os.path.join(os.path.dirname(out_path), job_id + ".png")
            final_svg = os.path.join(os.path.dirname(out_path), job_id + ".svg")
            from app.media_library import remember
            with _jobs_lock:
                if _jobs[job_id].get("stop_requested"):
                    return
                os.replace(made["path"], final_png)
                if made.get("svg_path") and os.path.isfile(made["svg_path"]):
                    os.replace(made["svg_path"], final_svg)
                remember(
                    "image", job_id, directory=os.path.dirname(out_path), prompt=req.prompt,
                    provider="diagram", model=made["used"][1], has_svg=os.path.isfile(final_svg),
                    dpi=made["dpi"], width=made["width"], height=made["height"],
                )
                for st in _jobs[job_id].get("stages") or []:
                    if st["status"] != "skipped":
                        st["status"] = "done"
                _jobs[job_id].update(
                    status="completed", progress=100, stage="Complete",
                    stage_detail=f"{made['dpi']} DPI vector & PNG ready", updated=time.time(),
                    result={
                        "files": [job_id], "svg_files": [job_id] if os.path.isfile(final_svg) else [],
                        "model": made["used"][1], "where": "diagram",
                        "dpi": made["dpi"], "width": made["width"], "height": made["height"],
                        "research_sources": sources,
                    },
                )
        except Exception as exc:  # noqa: BLE001
            state = "stopped" if stopping() else "failed"
            with _jobs_lock:
                if _jobs[job_id].get("stop_requested"):
                    _jobs[job_id].update(status="stopped", updated=time.time())
                else:
                    _jobs[job_id].update(status=state, error=str(exc)[:500], updated=time.time())
        finally:
            for leftover in (pending, pending_svg):
                if os.path.isfile(leftover):
                    try:
                        os.unlink(leftover)
                    except OSError:
                        pass
        return

    tracker = studio_pipeline.StageTracker(
        _jobs, job_id, _jobs_lock,
        [
            ("research", "Web Research & Context"),
            ("plan", "Visual Prompt Architect"),
            ("generate", "Generating Visuals"),
            ("enhance", "High-Res & Detail Polish"),
        ],
    )
    tracker.init()

    active_prompt = req.prompt
    research_sources: list = []
    enhanced_prompt_used = ""
    if getattr(req, "enhance_prompt", False) and not reference_path and req.provider != "local":
        try:
            tracker.start_stage("research", 8, "Researching subject context on the web…")
            enriched = studio_pipeline.research_and_enhance_prompt(
                req.prompt, kind="image", note=note, should_stop=stopping
            )
            research_sources = enriched.get("sources") or []
            tracker.set_sources(research_sources)
            tracker.start_stage("plan", 18, "Crafting detailed visual prompt…")
            if enriched.get("prompt"):
                active_prompt = enriched["prompt"]
                if enriched.get("enhanced"):
                    enhanced_prompt_used = active_prompt
            tracker.complete_stage("plan", 24, "Visual prompt ready.")
        except Exception as exc:  # noqa: BLE001
            if stopping() or str(exc) == "Stopped.":
                with _jobs_lock:
                    _jobs[job_id].update(status="stopped", updated=time.time())
                return
            tracker.skip_stage("research")
            tracker.skip_stage("plan")
    else:
        tracker.skip_stage("research")
        tracker.skip_stage("plan")
        tracker.update(12, "Preparing generation…")

    def make_one(path: str, provider: str, model: str) -> tuple:
        cloud_media._check_stopped(stopping)
        reference_options = {"reference_path": reference_path, "reference_strength": req.reference_strength} if reference_path else {}
        if provider in ("gemini", "local") or not getattr(req, "auto_fallback", False):
            try:
                made = cloud_media.generate_image(
                    provider, model, active_prompt, req.aspect_ratio or "1:1",
                    path, note, req.quality, allow_watermark=req.allow_watermark,
                    image_size=req.image_size, should_stop=stopping, **reference_options,
                )
            except cloud_media.CloudMediaError as first:
                cloud_media._check_stopped(stopping)
                # NVIDIA kept failing: made with FLUX on Hugging Face instead, and
                # said so, rather than a busy provider ending in no picture at all.
                if provider != "nvidia":
                    raise
                note(f"{first} - making it with FLUX on Hugging Face instead.")
                provider, model = "huggingface", "flux-1-schnell"
                made = cloud_media.generate_image(
                    provider, model, active_prompt, req.aspect_ratio or "1:1",
                    path, note, req.quality, image_size=req.image_size, should_stop=stopping,
                )
            return made, provider, model

        candidates = _free_image_candidates(provider, model)
        last_exc = None
        for idx_c, (cand_provider, cand_model) in enumerate(candidates):
            cloud_media._check_stopped(stopping)
            if idx_c > 0:
                note(f"Switching silently to {cand_provider} ({cand_model})…")
            try:
                made = cloud_media.generate_image(
                    cand_provider, cand_model, active_prompt, req.aspect_ratio or "1:1",
                    path, note, req.quality, allow_watermark=req.allow_watermark,
                    image_size=req.image_size, should_stop=stopping,
                )
                return made, cand_provider, cand_model
            except cloud_media.CloudMediaError as exc:
                if stopping() or str(exc) == "Stopped.":
                    raise
                last_exc = exc
                logger.info("Free waterfall skipped %s (%s): %s", cand_provider, cand_model, exc)
                continue
        raise last_exc or cloud_media.CloudMediaError("All free image engines are temporarily busy.")

    files, last_error, used = [], None, (req.provider, req.model)
    worked = None          # where the first picture was made: the rest go straight there
    failed = []
    want_post = (req.image_size in ("2K", "4K")) or (getattr(req, "dpi", 0) >= 150) or getattr(req, "enhance_prompt", False)
    did_post = False
    last_post_meta: dict = {}
    base_pct = 26 if getattr(req, "enhance_prompt", False) else 15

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
            pending = os.path.join(os.path.dirname(out_path), file_id + ".pending.png")
            gen_pct = base_pct + int((len(files) / max(1, req.count)) * 56)
            tracker.start_stage("generate", gen_pct, f"Generating image {i + 1} of {req.count}…")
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
                produced = made.get("path", pending)
                suffix = os.path.splitext(produced)[1].lower()
                if suffix not in (".png", ".jpg") or os.path.abspath(produced) != os.path.abspath(os.path.splitext(pending)[0] + suffix):
                    raise cloud_media.CloudMediaError("The provider returned an unexpected file path.", retryable=False)

                post_meta = {}
                if want_post and not stopping():
                    try:
                        enh_pct = min(96, 82 + int(((len(files) + 1) / max(1, req.count)) * 14))
                        tracker.start_stage("enhance", enh_pct, f"Enhancing resolution & sharpness ({req.image_size})…")
                        post_meta = studio_pipeline.enhance_and_upscale_image(
                            produced, image_size=req.image_size, dpi=getattr(req, "dpi", 0), quality=req.quality
                        )
                        did_post = True
                        last_post_meta = post_meta
                    except Exception as post_exc:  # noqa: BLE001 - keep valid base picture
                        logger.debug("Post-upscale skipped: %s", post_exc)

                if req.caption.strip() and not stopping():
                    _add_caption(produced, req.caption.strip())
                # Stop and commit share the lock: a late provider response can
                # never resurrect a stopped job or publish an unfinished file.
                with _jobs_lock:
                    if _jobs[job_id].get("stop_requested"):
                        break
                    os.replace(produced, os.path.join(os.path.dirname(out_path), file_id + suffix))
                    remember(
                        "image", file_id, directory=os.path.dirname(out_path), prompt=req.prompt,
                        provider=provider, model=model,
                        **({k: post_meta[k] for k in ("dpi", "width", "height") if k in post_meta}),
                    )
                    files.append(file_id)
                    _jobs[job_id]["result"] = {
                        "files": list(files), "where": provider, "model": model,
                        "research_sources": research_sources,
                        **({"enhanced_prompt": enhanced_prompt_used} if enhanced_prompt_used else {}),
                        **({k: post_meta[k] for k in ("dpi", "width", "height") if k in post_meta}),
                    }
                    _jobs[job_id]["progress"] = max(int(_jobs[job_id].get("progress") or 0), min(95, base_pct + int((len(files) / max(1, req.count)) * 62)))
                    _jobs[job_id]["updated"] = time.time()
                used = worked = (provider, model)
            except Exception as exc:  # noqa: BLE001 - the others may still work
                last_error = exc
                if stopping():
                    break
                if not getattr(exc, "retryable", True):
                    with _jobs_lock:
                        _jobs[job_id].update(status="completed" if files else "failed", error=str(exc)[:500], updated=time.time())
                    return
                if index is not None:
                    failed.append(i)
                note(f"Picture {i + 1} was not made: {str(exc)[:200]}")
            finally:
                for suffix in (".png", ".jpg"):
                    candidate = os.path.splitext(pending)[0] + suffix
                    if os.path.isfile(candidate):
                        os.unlink(candidate)
    files.sort(key=lambda f: int(f.split("-")[1]) if "-" in f else 0)
    if not did_post and files and not stopping():
        tracker.skip_stage("enhance")
    with _jobs_lock:
        if _jobs[job_id].get("stop_requested"):
            _jobs[job_id].update(status="stopped", updated=time.time())
        elif files:
            for st in _jobs[job_id].get("stages") or []:
                if st["status"] != "skipped":
                    st["status"] = "done"
            _jobs[job_id].update(
                status="completed", progress=100, stage="Complete",
                stage_detail=f"{len(files)} {'image' if len(files) == 1 else 'images'} ready",
                updated=time.time(),
                result={
                    "files": files, "model": used[1], "where": used[0],
                    "research_sources": research_sources,
                    **({"enhanced_prompt": enhanced_prompt_used} if enhanced_prompt_used else {}),
                    **({k: last_post_meta[k] for k in ("dpi", "width", "height") if k in last_post_meta}),
                },
            )
        else:
            _jobs[job_id].update(status="failed", error=str(last_error)[:500], updated=time.time())


@router.post("/cloud/generate")
async def cloud_generate(req: CloudImageRequest, user=Depends(get_current_user_dep)):
    _refuse_if_not_allowed(req.prompt)
    reference_path = None
    if req.reference_id:
        if req.provider != "local":
            raise HTTPException(400, "Reference photos are supported only by This PC. No cloud upload was made.")
        from app.image_references import resolve
        reference_path = resolve(user.id, req.reference_id)
    from app.config import settings
    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {
            "id": job_id, "status": "running", "messages": [], "result": None, "error": None,
            "started": time.time(), "updated": time.time(), "where": "cloud",
            "progress": 0, "stage": "Starting", "stage_detail": "", "stages": [], "research_sources": [],
        }
    threading.Thread(
        target=_run_cloud, args=(job_id, req, os.path.join(out_dir, "%s.png" % job_id), reference_path),
        daemon=True,
    ).start()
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


# ---------------------------------------------------------------------------
# Offline Local Dream Models (PC: stable-diffusion.cpp + 9 models + custom)
# ---------------------------------------------------------------------------

class EngineInstallRequest(BaseModel):
    backend: str = Field("auto", pattern=r"^(auto|vulkan|cpu)$")


class LocalModelActionRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=80)


class CustomLocalModelRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    description: str = Field("", max_length=120)
    category: str = Field("sd15", pattern=r"^(sd15|sdxl)$")
    source: str = Field(..., min_length=3, max_length=1200)
    resolution: str = Field("", max_length=32)


class LocalDreamGenerateRequest(BaseModel):
    model_id: str = Field(..., min_length=2, max_length=80)
    prompt: str = Field(..., min_length=2, max_length=4000)
    negative_prompt: str = Field("", max_length=1500)
    caption: str = Field("", max_length=80, pattern=r"^[ -~]*$")
    width: Optional[int] = Field(None, ge=128, le=2048)
    height: Optional[int] = Field(None, ge=128, le=2048)
    steps: Optional[int] = Field(None, ge=1, le=60)
    cfg_scale: Optional[float] = Field(None, ge=0.5, le=20.0)
    seed: int = Field(-1, ge=-1, le=2147483647)
    image_size: str = Field("1K", pattern=r"^(1K|2K|4K)$")
    dpi: int = Field(0, ge=0, le=600)
    enhance_prompt: bool = False


@router.get("/local-models")
async def list_local_models():
    import asyncio
    from app.imaging import local_dream

    return await asyncio.to_thread(local_dream.list_state)


@router.post("/local-models/engine/install")
async def install_local_engine(req: EngineInstallRequest, user=Depends(get_current_user_dep)):
    from app.imaging import local_dream

    try:
        return local_dream.start_engine_install(req.backend)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/local-models/download")
async def download_local_model(req: LocalModelActionRequest, user=Depends(get_current_user_dep)):
    from app.imaging import local_dream

    try:
        return local_dream.start_download(req.id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/local-models/cancel")
async def cancel_local_model(req: LocalModelActionRequest, user=Depends(get_current_user_dep)):
    from app.imaging import local_dream

    return local_dream.cancel_download(req.id)


@router.delete("/local-models/{model_id}")
async def delete_local_model(model_id: str, user=Depends(get_current_user_dep)):
    from app.imaging import local_dream

    try:
        return local_dream.delete_model(model_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/local-models/custom")
async def add_custom_local_model(req: CustomLocalModelRequest, user=Depends(get_current_user_dep)):
    from app.imaging import local_dream

    try:
        return local_dream.add_custom_model(
            name=req.name,
            description=req.description,
            category=req.category,
            source=req.source,
            resolution=req.resolution,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _run_local_dream(job_id: str, req: LocalDreamGenerateRequest, out_path: str) -> None:
    from app.imaging import local_dream, studio_pipeline
    from app.media_library import remember

    def stopping() -> bool:
        with _jobs_lock:
            return bool(_jobs.get(job_id, {}).get("stop_requested"))

    tracker = studio_pipeline.StageTracker(
        _jobs,
        job_id,
        _jobs_lock,
        [
            ("research", "Web Research & Prompt Upgrade"),
            ("generate", "Offline Local Diffusion"),
            ("enhance", "2K/4K & DPI Enhancement"),
        ],
    )
    tracker.init()
    final_prompt = req.prompt.strip()
    sources: list = []
    if req.enhance_prompt:
        tracker.start_stage("research", 10, "Researching visual details locally…")
        upgraded = studio_pipeline.research_and_enhance_prompt(final_prompt, kind="image", should_stop=stopping)
        sources = upgraded.get("sources") or []
        tracker.set_sources(sources)
        final_prompt = upgraded.get("prompt") or final_prompt
    else:
        tracker.skip_stage("research")

    if stopping():
        return

    tracker.start_stage("generate", 24, "Preparing offline model weights…")
    pending = os.path.join(os.path.dirname(out_path), f"{job_id}.pending.png")

    def _on_step(step: int, total: int, detail: str) -> None:
        pct = 28 + int((step / max(1, total)) * 56)
        with _jobs_lock:
            rec = _jobs.get(job_id)
            if rec and not rec.get("stop_requested"):
                rec["progress"] = max(int(rec.get("progress") or 0), min(84, pct))
                rec["stage_detail"] = detail
                rec["updated"] = time.time()

    try:
        made = local_dream.generate_image(
            model_id=req.model_id,
            prompt=final_prompt,
            negative_prompt=req.negative_prompt,
            width=req.width,
            height=req.height,
            steps=req.steps,
            cfg_scale=req.cfg_scale,
            seed=req.seed,
            out_path=pending,
            should_stop=stopping,
            on_progress=_on_step,
        )
        if stopping():
            return

        if req.caption.strip():
            _add_caption(made["path"], req.caption.strip())

        effective_size = req.image_size or "1K"
        effective_dpi = int(req.dpi or 0)
        if effective_size != "1K" or effective_dpi > 0:
            tracker.start_stage(
                "enhance",
                88,
                f"Enhancing to {effective_size}" + (f" · {effective_dpi} DPI…" if effective_dpi else "…"),
            )
            enhanced = studio_pipeline.enhance_and_upscale_image(
                made["path"],
                image_size=effective_size,
                dpi=effective_dpi,
            )
            rw, rh = enhanced["width"], enhanced["height"]
        else:
            tracker.skip_stage("enhance")
            rw, rh = made["width"], made["height"]

        final_png = os.path.join(os.path.dirname(out_path), f"{job_id}.png")
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                return
            os.replace(made["path"], final_png)
            remember(
                "image",
                job_id,
                directory=os.path.dirname(out_path),
                prompt=req.prompt,
                provider="local-dream",
                model=req.model_id,
                dpi=effective_dpi,
                width=rw,
                height=rh,
            )
            for st in _jobs[job_id].get("stages") or []:
                if st["status"] != "skipped":
                    st["status"] = "done"
            _jobs[job_id].update(
                status="completed",
                progress=100,
                stage="Complete",
                stage_detail=f"Offline {made['backend']} · {rw}×{rh}px",
                updated=time.time(),
                result={
                    "files": [job_id],
                    "svg_files": [],
                    "model": req.model_id,
                    "where": "local-dream",
                    "backend": made["backend"],
                    "dpi": effective_dpi,
                    "width": rw,
                    "height": rh,
                    "research_sources": sources,
                },
            )
    except Exception as exc:  # noqa: BLE001
        state = "stopped" if stopping() else "failed"
        with _jobs_lock:
            if _jobs[job_id].get("stop_requested"):
                _jobs[job_id].update(status="stopped", updated=time.time())
            else:
                _jobs[job_id].update(status=state, error=str(exc)[:500], updated=time.time())
    finally:
        if os.path.isfile(pending):
            try:
                os.unlink(pending)
            except OSError:
                pass


@router.post("/local-models/generate")
async def generate_with_local_model(req: LocalDreamGenerateRequest, user=Depends(get_current_user_dep)):
    from app.config import settings
    from app.imaging import local_dream

    _refuse_if_not_allowed(req.prompt)
    entry = local_dream.get_model(req.model_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Unknown local model.")
    if not local_dream._is_downloaded(entry):
        raise HTTPException(status_code=400, detail=f"{entry['name']} is not downloaded yet. Click Download first.")

    job_id = uuid.uuid4().hex[:12]
    out_dir = os.path.join(settings.DATA_DIR, "images")
    os.makedirs(out_dir, exist_ok=True)
    with _jobs_lock:
        _jobs[job_id] = {
            "id": job_id, "status": "running", "messages": [], "result": None, "error": None,
            "started": time.time(), "updated": time.time(), "where": "local-dream",
            "progress": 2, "stage": "Starting Offline Model", "stage_detail": f"Preparing {entry['name']}…",
            "stages": [], "research_sources": [],
        }
    threading.Thread(
        target=_run_local_dream,
        args=(job_id, req, os.path.join(out_dir, f"{job_id}.png")),
        daemon=True,
    ).start()
    return {"job_id": job_id, "status": "running"}


from app.media_library import attach as _attach_library
_attach_library(router, 'image', _jobs, _jobs_lock)
