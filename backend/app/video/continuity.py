"""ffmpeg helpers for cloud video: the last frame of a clip, joining clips,
reading a clip's size.

Used by "carry this video on" (app/cloud_media.extend_video), which starts a
new cloud clip from the last frame of the one before and joins the two. The
local chain of continuing clips that lived here went with the on-device
engine (owner's decision, 2026-11-09).
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import tempfile
from typing import List, Optional

logger = logging.getLogger(__name__)

_FFMPEG_TIMEOUT = 600


class ContinuityError(RuntimeError):
    """Raised with a message written to be shown to the user."""


def ffmpeg_path() -> Optional[str]:
    """The ffmpeg binary, preferring one the machine already has.

    imageio-ffmpeg is bundled with the app, so this works on a machine with
    no system ffmpeg - which is most Windows machines.
    """
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:  # noqa: BLE001
        logger.warning("no ffmpeg available", exc_info=True)
        return None


def _run(args: List[str], what: str) -> None:
    exe = ffmpeg_path()
    if not exe:
        raise ContinuityError(
            "ffmpeg is not available, so clips cannot be joined. It is bundled "
            "with SMARAN.AI; reinstalling the app restores it."
        )
    try:
        done = subprocess.run(
            [exe, "-hide_banner", "-loglevel", "error", "-y", *args],
            capture_output=True, text=True, timeout=_FFMPEG_TIMEOUT,
        )
    except subprocess.TimeoutExpired as exc:
        raise ContinuityError("%s timed out." % what) from exc
    if done.returncode != 0:
        # ffmpeg's own message is far more useful than anything invented here.
        detail = (done.stderr or "").strip().splitlines()
        raise ContinuityError(
            "%s failed: %s" % (what, detail[-1] if detail else "unknown error")
        )


def last_frame(video_path: str, image_path: str) -> str:
    """Write the final frame of a clip out as a PNG.

    -sseof seeks from the end. Seeking to an absolute time computed from the
    duration is off by a frame often enough to matter, and being off by one
    here shows up as a visible jump at every join.
    """
    _run(
        ["-sseof", "-0.5", "-i", video_path, "-update", "1", "-q:v", "1", image_path],
        "Reading the last frame",
    )
    if not os.path.isfile(image_path):
        raise ContinuityError("Could not read the last frame of the clip.")
    return image_path


def concatenate(parts: List[str], output_path: str) -> str:
    """Join clips end to end without re-encoding where possible.

    The parts come from the same pipeline at the same size and frame rate, so
    the streams are compatible and the concat demuxer can copy them. Copying
    rather than re-encoding avoids a second generation of compression loss on
    material that is already soft.
    """
    if not parts:
        raise ContinuityError("Nothing to join.")
    if len(parts) == 1:
        if os.path.abspath(parts[0]) != os.path.abspath(output_path):
            shutil.copyfile(parts[0], output_path)
        return output_path

    handle, list_file = tempfile.mkstemp(suffix=".txt", text=True)
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as fh:
            for part in parts:
                # The concat demuxer takes this quoting literally; a path with
                # a quote in it has to be escaped or the list silently ends.
                fh.write("file '%s'\n" % os.path.abspath(part).replace("'", r"'\''"))
        _run(
            ["-f", "concat", "-safe", "0", "-i", list_file, "-c", "copy", output_path],
            "Joining the clips",
        )
    finally:
        try:
            os.unlink(list_file)
        except OSError:
            pass
    return output_path


def probe_size(video_path: str) -> tuple:
    """(width, height) of a video file, read from the file itself."""
    import re as _re

    exe = ffmpeg_path()
    if not exe:
        raise ContinuityError("ffmpeg is not available.")
    done = subprocess.run(
        [exe, "-hide_banner", "-i", video_path],
        capture_output=True, text=True, timeout=60,
    )
    found = _re.search(r"Video:.*?,\s*(\d+)x(\d+)", done.stderr or "")
    if not found:
        raise ContinuityError("Could not read the size of %s." % os.path.basename(video_path))
    return int(found.group(1)), int(found.group(2))
