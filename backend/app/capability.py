"""What this machine can do, decided by looking at it.

Nothing here is configured. The registries record what each model needs and
this compares that against what the hardware reports, so a capability appears
the moment the machine can carry it and is refused with numbers when it
cannot. Moving to a bigger card, or freeing memory, is enough - there is no
setting to find and no build to change.

The refusals matter as much as the offers. "Not supported" tells someone
nothing; "needs 16 GB and this card has 6" tells them exactly what would
change the answer, and whether it is worth changing.
"""

from __future__ import annotations

import logging
import shutil
import time
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

# Re-probing on every request would run nvidia-smi and torch calls in a loop.
# Hardware does not change often, but free VRAM does, so the window is short
# enough to notice a model being unloaded.
_CACHE_SECONDS = 20
_cache: dict = {"at": 0.0, "value": None}


def _tool_present(name: str) -> bool:
    return shutil.which(name) is not None


def _module_present(name: str) -> bool:
    """Whether the module can actually be imported.

    This used to ask find_spec, which only answers whether something is
    findable - and a package whose native extension is missing is perfectly
    findable and still fails on import. That is exactly what happened to
    onnxruntime in the packaged build: its .pyd had been dropped, find_spec
    said yes, and this reported the offline voice and dictation as available
    while both failed the moment they were used.

    Importing costs more than a spec lookup, so the answer is remembered.
    """
    cached = _import_cache.get(name)
    if cached is not None:
        return cached

    import importlib

    try:
        importlib.import_module(name)
        ok = True
    except Exception as exc:
        # Any failure means it cannot be used, which is the question asked -
        # but the reason is recorded rather than dropped. A package that is
        # present and will not import is the hardest kind of problem to find
        # from the outside, and this was silent about exactly that.
        _import_errors[name] = "%s: %s" % (type(exc).__name__, exc)
        logging.getLogger(__name__).warning(
            "%s is present but could not be imported: %s", name, exc)
        ok = False

    _import_cache[name] = ok
    return ok


_import_cache: dict = {}
#: Why an import failed, by module name. Read by the capability report so a
#: bundle that is missing a native piece says which piece.
_import_errors: dict = {}


def _requirement(need_gb: Optional[float], have_gb: float, label: str) -> dict:
    """One capability's verdict, with the numbers that produced it."""
    if need_gb is None:
        return {
            "available": False,
            "reason": "%s publishes no memory requirement, so it is not offered "
                      "rather than guessed at." % label,
            "needs_vram_gb": None,
        }
    if need_gb <= have_gb:
        return {
            "available": True,
            "reason": "%s needs about %.1f GB and %.1f GB is free."
                      % (label, need_gb, have_gb),
            "needs_vram_gb": need_gb,
        }
    return {
        "available": False,
        "reason": "%s needs about %.1f GB; this card has %.1f GB free. A larger "
                  "card enables it with no other change."
                  % (label, need_gb, have_gb),
        "needs_vram_gb": need_gb,
    }


def scan(force: bool = False) -> dict:
    """Look at the machine and decide, fresh or from the short cache."""
    now = time.time()
    if not force and _cache["value"] and now - _cache["at"] < _CACHE_SECONDS:
        return _cache["value"]

    from app.utils import _get_static_gpus, free_vram_gb

    have = free_vram_gb()
    gpus = _get_static_gpus() or []

    caps: Dict[str, dict] = {}

    # --- things that need no model at all -------------------------------
    ffmpeg = _tool_present("ffmpeg")
    for name in ("video-to-images", "video-to-audio", "video-metadata"):
        caps[name] = {
            "available": ffmpeg,
            "reason": "FFmpeg is installed." if ffmpeg else
                      "FFmpeg is not on PATH. It reads the file; nothing here "
                      "works without it.",
            "engine": "ffmpeg",
        }

    # --- speech ---------------------------------------------------------
    onnx = _module_present("onnxruntime")
    g2p = _module_present("g2p_en")
    caps["text-to-speech-offline"] = {
        "available": onnx and g2p,
        "reason": "Kokoro runs on the processor; no GPU is involved. English "
                  "only: the phonemiser here reads the Latin alphabet, so the "
                  "model's Hindi voices are refused rather than mispronounced."
                  if (onnx and g2p) else
                  # Which one, and why. "Needs onnxruntime and g2p-en" was true
                  # and useless: both were installed and one of them would not
                  # import, and this said nothing about which or what happened.
                  "Cannot use the offline voice. " + "; ".join(
                      "%s - %s" % (mod, _import_errors.get(mod, "not installed"))
                      for mod, ok in (("onnxruntime", onnx), ("g2p_en", g2p))
                      if not ok),
        "engine": "kokoro",
    }
    caps["speech-to-text"] = {
        "available": _module_present("faster_whisper"),
        "reason": "faster-whisper is installed." if _module_present("faster_whisper")
                  else "faster-whisper is not installed.",
        "engine": "faster-whisper",
    }

    # --- pictures and video: in the cloud --------------------------------
    # The on-device engine was removed (owner's decision, 2026-11-09); these
    # are made by named cloud services, free (app/media_router.py,
    # app/cloud_media.py).
    for name, how in (("text-to-image", "NVIDIA FLUX with a free key, else FLUX on Hugging Face (no key)."),
                      ("text-to-video", "Wan 2.2 / LTX-Video on Hugging Face (free, no key)."),
                      ("image-to-video", "Wan 2.2 / LTX-Video on Hugging Face (free, no key).")):
        caps[name] = {"available": True, "reason": "Made in the cloud: " + how, "engine": "cloud"}
    caps["image-to-image"] = {"available": False, "engine": None,
                              "reason": "Changing a picture was done on this computer; that engine was removed."}

    # --- capabilities nothing here can serve yet -------------------------
    # Recorded rather than omitted. A machine that meets the figure gets a
    # straight answer instead of silence, and one that does not is told what
    # the gap is.
    caps.setdefault("image-to-3d", _requirement(16.0, have, "TRELLIS"))
    caps["image-to-3d"]["engine"] = None
    caps["image-to-3d"]["note"] = (
        "Its README states 16 GB minimum and that it is tested only on Linux, "
        "and it compiles CUDA submodules at install. Not wired up."
    )

    result = {
        "scanned_at": now,
        "hardware": {"gpus": gpus, "vram_free_gb": have},
        "capabilities": caps,
        "available": sorted(k for k, v in caps.items() if v["available"]),
        "unavailable": sorted(k for k, v in caps.items() if not v["available"]),
        "note": (
            "Decided by looking at this machine, not by configuration. A "
            "capability appears when the hardware can carry it."
        ),
    }
    _cache.update(at=now, value=result)
    return result
