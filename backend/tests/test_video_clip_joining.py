"""Joining clips and reading a clip's last frame with ffmpeg - what "carry this
video on" (cloud_media.extend_video) is built on. The clips are made here with
lavfi, so the real ffmpeg is exercised."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.video import continuity  # noqa: E402

ffmpeg = continuity.ffmpeg_path()
needs_ffmpeg = pytest.mark.skipif(not ffmpeg, reason="ffmpeg is not available")


def make_clip(path, colour="red", seconds=0.3, size="160x96", fps=24):
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
         "-i", "color=c=%s:s=%s:d=%s:r=%d" % (colour, size, seconds, fps),
         "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)],
        check=True,
    )
    return str(path)


@needs_ffmpeg
def test_clips_are_joined_into_their_total_length(tmp_path):
    parts = [make_clip(tmp_path / ("p%d.mp4" % i), c, 1.0)
             for i, c in enumerate(["red", "green", "blue"])]
    out = str(tmp_path / "joined.mp4")
    continuity.concatenate(parts, out)
    assert os.path.getsize(out) > 0
    probe = subprocess.run([ffmpeg, "-hide_banner", "-i", out],
                           capture_output=True, text=True)
    assert "Duration: 00:00:03" in probe.stderr, (
        "three one-second clips did not produce three seconds"
    )


@needs_ffmpeg
def test_joining_one_clip_is_just_that_clip(tmp_path):
    only = make_clip(tmp_path / "one.mp4", "red", 1.0)
    out = str(tmp_path / "out.mp4")
    continuity.concatenate([only], out)
    assert os.path.getsize(out) == os.path.getsize(only)


@needs_ffmpeg
def test_the_last_frame_is_the_last_frame(tmp_path):
    """The chain depends on this. Off by one shows as a jump at every join."""
    from PIL import Image

    parts = [make_clip(tmp_path / ("p%d.mp4" % i), c, 1.0)
             for i, c in enumerate(["red", "green", "blue"])]
    joined = str(tmp_path / "j.mp4")
    continuity.concatenate(parts, joined)
    still = continuity.last_frame(joined, str(tmp_path / "last.png"))

    image = Image.open(still).convert("RGB")
    red, green, blue = image.getpixel((image.width // 2, image.height // 2))
    assert blue > 200 and red < 60 and green < 60, (
        "the extracted frame is not from the final clip (got %r)" % ((red, green, blue),)
    )


@needs_ffmpeg
def test_joining_nothing_is_an_error_not_an_empty_file(tmp_path):
    with pytest.raises(continuity.ContinuityError):
        continuity.concatenate([], str(tmp_path / "out.mp4"))
