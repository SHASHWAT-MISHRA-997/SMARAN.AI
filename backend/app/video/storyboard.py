"""A video that any PC can make, free, with no quota: "Free · any PC".

Free AI video generators all run on somebody's GPU, and the free ones either
cap the day (Hugging Face ZeroGPU) or need a big local GPU (FreeVideo needed
an RTX 3000-series or better, which is why it was removed, 2026-11-22). This
needs neither:

1. the prompt is split into a few scenes;
2. each scene is drawn by AI Horde - a free community GPU network with no key
   and no daily cap (cloud_media._aihorde_image);
3. ffmpeg, which ships with the app, animates them on this computer's
   processor: a slow zoom and pan on each picture, cross-fades between them,
   at the chosen shape and length.

It is honest about what it is - pictures in motion, not AI-generated motion -
and it always produces a video.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
from typing import Callable, Dict, List, Optional

SIZES = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080)}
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


def motion_filter(index: int, seconds: float, width: int, height: int) -> str:
    """A slow zoom (alternating in and out) with a slight drift, per picture."""
    frames = max(1, int(round(seconds * FPS)))
    zoom_in = index % 2 == 0
    zoom = (f"min(1+0.12*on/{frames},1.12)" if zoom_in else f"max(1.12-0.12*on/{frames},1)")
    drift_x = "iw/2-(iw/zoom/2)" + ("+on*0.15" if index % 3 == 1 else "")
    return (f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
            f"crop={width * 2}:{height * 2},"
            f"zoompan=z='{zoom}':x='{drift_x}':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={FPS},"
            f"setsar=1,format=yuv420p")


def build_command(ffmpeg: str, pictures: List[str], aspect: str, seconds: float, out_path: str) -> List[str]:
    """ffmpeg arguments: each picture moving for its share, cross-faded."""
    width, height = SIZES.get(aspect, SIZES["16:9"])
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
    args += ["-filter_complex", ";".join(parts), "-map", f"[{last}]",
             "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", "-t", f"{seconds:.3f}", out_path]
    return args


def generate(prompt: str, aspect: str, duration: Optional[int], out_path: str,
             note: Callable[[str], None], should_stop: Callable[[], bool] = lambda: False,
             draw: Optional[Callable] = None) -> Dict:
    from app import cloud_media
    from app.video.continuity import ffmpeg_path

    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        raise cloud_media.CloudMediaError("ffmpeg is missing from this installation.", retryable=False)
    seconds = float(max(4, min(int(duration or 8), 30)))
    count = 3 if seconds <= 8 else 4
    draw = draw or cloud_media._aihorde_image
    work = tempfile.mkdtemp(prefix="smaran-storyboard-")
    try:
        pictures = []
        for i, scene in enumerate(scenes_from(prompt, count)):
            cloud_media._check_stopped(should_stop)
            note(f"Drawing scene {i + 1} of {count} (AI Horde, free)…")
            made = draw(scene, aspect if aspect in SIZES else "16:9",
                        os.path.join(work, f"scene{i}.png"), note, should_stop, seed=1000 + i)
            pictures.append(made["path"])
        cloud_media._check_stopped(should_stop)
        note("Animating the scenes on this PC…")
        result = subprocess.run(build_command(ffmpeg, pictures, aspect, seconds, out_path),
                                capture_output=True, text=True, timeout=600)
        if result.returncode != 0 or not os.path.isfile(out_path):
            raise cloud_media.CloudMediaError(f"Could not assemble the video: {result.stderr.strip()[:200]}")
        return {"model": "Storyboard · AI Horde pictures animated on this PC", "path": out_path}
    finally:
        shutil.rmtree(work, ignore_errors=True)
