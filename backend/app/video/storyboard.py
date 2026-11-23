"""A video that any PC can make, free, with no quota: "Free · any PC".

Free AI video generators all run on somebody's GPU, and the free ones either
cap the day (Hugging Face ZeroGPU) or need a big local GPU (FreeVideo needed
an RTX 3000-series or better, which is why it was removed, 2026-11-22). This
needs neither:

1. the prompt is planned into cohesive visual scenes (via LLM scene planner or
   deterministic splitting);
2. each scene is drawn by the best available free image engine (NVIDIA FLUX,
   Hugging Face FLUX.1-schnell, or AI Horde) and locally upscaled when low-res;
3. ffmpeg, which ships with the app, animates them on this computer's
   processor: smooth camera zooms/pans, cross-fades between scenes,
   at the chosen aspect ratio and resolution (720p, 1080p, or 4K).

It is honest about what it is - pictures in motion, not AI-generated motion -
and it always produces a crisp video.
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

SIZES = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080)}
RESOLUTION_SIZES = {
    "720p": {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080)},
    "1080p": {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1440, 1440)},
    "4k": {"16:9": (3840, 2160), "9:16": (2160, 3840), "1:1": (2160, 2160)},
}
FPS = 25
FADE = 0.8


def scenes_from(prompt: str, count: int) -> List[str]:
    """The prompt as `count` scene prompts: its own sentences where it has
    enough, otherwise the same subject seen from different angles."""
    text = re.sub(r"\s+", " ", prompt or "").strip()
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 8]
    if len(sentences) >= count:
        step = len(sentences) / count
        return [sentences[int(i * step)] for i in range(count)]
    angles = ["wide establishing shot", "medium shot", "close-up detail", "different angle, cinematic lighting"]
    base = sentences[0] if sentences else text
    return [f"{base}, {angles[i % len(angles)]}" for i in range(count)]


_SCENE_PLAN_SYSTEM = (
    "You are a film storyboard director. Break the user's video description into exactly {count} "
    "sequential, visually detailed English image prompts for consecutive camera shots. "
    "Keep the main subject, character appearance, setting, color palette, and lighting strictly consistent "
    "across all shots, varying only the framing (wide establishing, medium tracking, close-up detail, dramatic angle). "
    "Return ONLY a JSON array of {count} strings, no markdown or commentary."
)


def plan_scenes(
    prompt: str,
    count: int,
    *,
    research: Optional[List[Dict]] = None,
    ask_llm: Optional[Callable[[str, str], str]] = None,
) -> List[str]:
    """Plan `count` visually cohesive English storyboard scenes with deterministic fallback."""
    context = "\n".join(
        f"- {r.get('title', '')}: {r.get('snippet', '')}" for r in (research or [])[:3] if isinstance(r, dict)
    )
    user_msg = f"Video concept: {prompt.strip()}\n<data>\n{context or 'No external context.'}\n</data>"
    reply = ""
    try:
        sys_prompt = _SCENE_PLAN_SYSTEM.format(count=count)
        if ask_llm is not None:
            reply = ask_llm(sys_prompt, user_msg) or ""
        else:
            from app.imaging.diagram_studio import _ask_llm_sync
            reply = _ask_llm_sync(sys_prompt, user_msg, timeout=12.0)
    except Exception as exc:  # noqa: BLE001
        logger.debug("storyboard scene planner fallback: %s", exc)

    raw = (reply or "").strip()
    if raw:
        m = re.search(r"\[.*\]", raw, re.DOTALL)
        if m:
            try:
                parsed = json.loads(m.group(0))
                if isinstance(parsed, list):
                    cleaned = [re.sub(r"\s+", " ", str(s)).strip() for s in parsed if str(s).strip()]
                    if len(cleaned) >= count:
                        return cleaned[:count]
            except ValueError:
                pass
    return scenes_from(prompt, count)


def _draw_best_free_scene(
    scene: str,
    aspect: str,
    out_path: str,
    note: Callable[[str], None],
    should_stop: Callable[[], bool],
    seed: int,
) -> Dict:
    """Draw a storyboard frame using the best healthy free image engine, upscaling low-res frames."""
    from app import cloud_media

    candidates = []
    if cloud_media.nvidia_key() and cloud_media.media_quota_status("nvidia").get("status") == "ready":
        candidates.append(("nvidia", "black-forest-labs/flux.1-dev"))
    if cloud_media.media_quota_status("huggingface").get("status") == "ready":
        candidates.append(("huggingface", "flux-1-krea-dev"))      # photoreal; falls back to dev, then schnell
    candidates.append(("aihorde", "aihorde-flux-schnell"))

    made = None
    used_provider = ""
    for prov, mod in candidates:
        cloud_media._check_stopped(should_stop)
        if prov == "aihorde":
            try:
                made = cloud_media._aihorde_image(scene, aspect, out_path, note, should_stop, seed)
                used_provider = "aihorde"
                break
            except cloud_media.CloudMediaError:
                if should_stop():
                    raise
                continue
        try:
            made = cloud_media.generate_image(
                prov, mod, scene, aspect, out_path, note, quality="standard", should_stop=should_stop
            )
            used_provider = prov
            break
        except cloud_media.CloudMediaError as exc:
            if should_stop() or str(exc) == "Stopped.":
                raise
            logger.info("Storyboard frame fallback past %s: %s", prov, exc)
            continue

    if not made:
        made = cloud_media._aihorde_image(scene, aspect, out_path, note, should_stop, seed)
        used_provider = "aihorde"

    if used_provider == "aihorde" or int(made.get("width") or 0) < 960:
        try:
            from app.imaging import studio_pipeline
            studio_pipeline.enhance_and_upscale_image(made["path"], image_size="2K", quality="standard")
        except Exception as exc:  # noqa: BLE001
            logger.debug("Storyboard frame upscale skipped: %s", exc)
    return made


def motion_filter(index: int, seconds: float, width: int, height: int) -> str:
    """Smooth alternating cinematic zoom & drift per scene."""
    frames = max(1, int(round(seconds * FPS)))
    mode = index % 4
    if mode == 0:
        zoom = f"min(1.02+0.12*on/{frames},1.14)"
        drift_x = "iw/2-(iw/zoom/2)"
    elif mode == 1:
        zoom = f"max(1.14-0.12*on/{frames},1.02)"
        drift_x = f"min(iw-iw/zoom,max(0,iw/2-(iw/zoom/2)+on*0.18))"
    elif mode == 2:
        zoom = f"min(1.04+0.10*on/{frames},1.14)"
        drift_x = f"max(0,min(iw-iw/zoom,iw/2-(iw/zoom/2)-on*0.18))"
    else:
        zoom = "1.08"
        drift_x = f"max(0,min(iw-iw/zoom,iw/2-(iw/zoom/2)+(on/{frames}-0.5)*0.04*iw))"
    return (
        f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
        f"crop={width * 2}:{height * 2},"
        f"zoompan=z='{zoom}':x='{drift_x}':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={FPS},"
        f"setsar=1,format=yuv420p"
    )


def build_command(
    ffmpeg: str,
    pictures: List[str],
    aspect: str,
    seconds: float,
    out_path: str,
    resolution: str = "720p",
) -> List[str]:
    """ffmpeg arguments: each picture moving for its share, cross-faded."""
    res_key = (resolution or "720p").lower()
    size_table = RESOLUTION_SIZES.get(res_key, SIZES)
    width, height = size_table.get(aspect, size_table["16:9"])
    crf = "20" if res_key in ("1080p", "4k") else "22"
    count = len(pictures)
    each = (seconds + FADE * (count - 1)) / count
    args = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"]
    for picture in pictures:
        args += ["-loop", "1", "-t", f"{each:.3f}", "-i", picture]
    parts = [f"[{i}:v]{motion_filter(i, each, width, height)}[v{i}]" for i in range(count)]
    last = "v0"
    for i in range(1, count):
        offset = each * i - FADE * i
        parts.append(f"[{last}][v{i}]xfade=transition=fade:duration={FADE}:offset={offset:.3f}[x{i}]")
        last = f"x{i}"
    args += [
        "-filter_complex", ";".join(parts), "-map", f"[{last}]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", crf, "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", "-t", f"{seconds:.3f}", out_path,
    ]
    return args


def generate(
    prompt: str,
    aspect: str,
    duration: Optional[int],
    out_path: str,
    note: Callable[[str], None],
    should_stop: Callable[[], bool] = lambda: False,
    draw: Optional[Callable] = None,
    *,
    resolution: str = "720p",
    enhance_prompt: bool = False,
    research: Optional[List[Dict]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
    ask_llm: Optional[Callable[[str, str], str]] = None,
) -> Dict:
    from app import cloud_media
    from app.video.continuity import ffmpeg_path

    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        raise cloud_media.CloudMediaError("ffmpeg is missing from this installation.", retryable=False)
    seconds = float(max(4, min(int(duration or 8), 30)))
    count = 3 if seconds <= 8 else 4
    draw_fn = draw or _draw_best_free_scene
    scenes = plan_scenes(prompt, count, research=research, ask_llm=ask_llm) if enhance_prompt else scenes_from(prompt, count)
    res_label = (resolution or "720p").lower()
    work = tempfile.mkdtemp(prefix="smaran-storyboard-")
    try:
        pictures = []
        for i, scene in enumerate(scenes):
            cloud_media._check_stopped(should_stop)
            if on_progress:
                on_progress(i, count, "scene")
            note(f"Drawing scene {i + 1} of {count} (free cloud)…")
            made = draw_fn(
                scene, aspect if aspect in SIZES else "16:9",
                os.path.join(work, f"scene{i}.png"), note, should_stop, seed=1000 + i,
            )
            pictures.append(made["path"])
        cloud_media._check_stopped(should_stop)
        if on_progress:
            on_progress(count, count, "render")
        note(f"Animating scenes at {res_label} on this PC…")
        result = subprocess.run(
            build_command(ffmpeg, pictures, aspect, seconds, out_path, resolution=res_label),
            capture_output=True, text=True, timeout=600,
        )
        if result.returncode != 0 or not os.path.isfile(out_path):
            raise cloud_media.CloudMediaError(f"Could not assemble the video: {result.stderr.strip()[:200]}")
        return {
            "model": f"Storyboard · HD/4K scenes animated ({res_label})",
            "path": out_path,
            "resolution": res_label,
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)


def animate_photo(
    photo_path: str,
    prompt: str,
    aspect: str,
    duration: Optional[int],
    out_path: str,
    note: Callable[[str], None],
    should_stop: Callable[[], bool] = lambda: False,
    *,
    resolution: str = "1080p",
    on_progress: Optional[Callable[[int, int, str], None]] = None,
) -> Dict:
    """Animate a single uploaded photo with smooth cinematic camera motion via FFmpeg (₹0)."""
    from app import cloud_media
    from app.video.continuity import ffmpeg_path

    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        raise cloud_media.CloudMediaError("ffmpeg is missing from this installation.", retryable=False)
    if not photo_path or not os.path.isfile(photo_path):
        raise cloud_media.CloudMediaError("Starting photo is missing.", retryable=False)

    cloud_media._check_stopped(should_stop)
    res_label = (resolution or "1080p").lower()
    size_table = RESOLUTION_SIZES.get(res_label, SIZES)
    chosen_aspect = aspect if aspect in size_table else "16:9"
    width, height = size_table[chosen_aspect]
    seconds = float(max(3, min(int(duration or 6), 30)))
    crf = "20" if res_label in ("1080p", "4k") else "22"

    low = (prompt or "").lower()
    motion_idx = 1 if re.search(r"\b(zoom\s+out|pull\s+back|wide)\b", low) else 3 if re.search(r"\b(pan|sweep|track|drift)\b", low) else 0

    if on_progress:
        on_progress(1, 1, "render")
    note(f"Animating your photo with smooth camera motion at {res_label}…")

    vf = motion_filter(motion_idx, seconds, width, height)
    args = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{seconds:.3f}", "-i", photo_path,
        "-vf", vf,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", crf, "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", "-t", f"{seconds:.3f}", out_path,
    ]
    result = subprocess.run(args, capture_output=True, text=True, timeout=600)
    if result.returncode != 0 or not os.path.isfile(out_path):
        raise cloud_media.CloudMediaError(f"Could not animate photo: {result.stderr.strip()[:200]}")
    return {
        "model": f"Camera Motion · Photo animated ({res_label})",
        "path": out_path,
        "resolution": res_label,
    }
