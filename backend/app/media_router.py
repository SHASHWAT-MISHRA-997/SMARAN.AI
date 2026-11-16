"""Where a picture is made - always a named cloud service, chosen, not hidden.

  NVIDIA-hosted FLUX.1-dev with a free NVIDIA key - a 1024x1024 photograph in
  about four seconds, then FLUX.1-schnell on Hugging Face, free with no key.

The on-device engine (Stable Diffusion after a 3 GB PyTorch download) was
removed on the owner's decision (2026-11-09): with Windows' Smart App Control
on, Windows refuses those unsigned files. Each result says which service made
it, how long it took, and why any service ahead of it did not. Failures are
recorded in app.model_router, so a service out of credit or refusing the key
is passed over for hours rather than retried on every picture.

Services that charge per image or per second of video (Gemini image models,
Veo) are not used: none are wired to spend money without an explicit opt-in.
"""
from __future__ import annotations

import base64
import logging
import os
import random
import time
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

#: Hosted image models, best first. `steps` is what each is built for.
CLOUD_IMAGE_MODELS = (
    {"provider": "nvidia", "model": "black-forest-labs/flux.1-dev", "label": "FLUX.1-dev (NVIDIA)",
     "steps": 28, "extra": {"cfg_scale": 3.5, "mode": "base"}},
    # FLUX.1-schnell on NVIDIA answered 504 three times in three (2026-09-29);
    # listing it offered a source that never works. Hugging Face serves it.
)

#: Free and keyless - the same service as the Images page (app/cloud_media.py),
#: used when there is no NVIDIA key or NVIDIA fails. It is named wherever it is
#: used: the prompt goes to Hugging Face (or the AI Horde queue when Hugging
#: Face's free GPU is used up). No watermark.
FREE_FLUX_SOURCE = {"provider": "huggingface", "model": "flux-1-schnell", "label": "FLUX.1-schnell (free cloud)",
                    "sends_to": "Hugging Face, or AI Horde"}


def _aspect_of(width: int, height: int) -> str:
    """The nearest shape the free cloud draws."""
    ratio = (width or 1024) / float(height or 1024)
    shapes = {"16:9": 16 / 9, "9:16": 9 / 16, "4:3": 4 / 3, "3:4": 3 / 4, "1:1": 1.0}
    return min(shapes, key=lambda k: abs(shapes[k] - ratio))

NVIDIA_URL = "https://ai.api.nvidia.com/v1/genai/"
NVIDIA_STATUS = "https://api.nvcf.nvidia.com/v2/nvcf/pexec/status/"
CLOUD_TIMEOUT = 150
#: Seconds before retrying a hosted model that had a server error.
RETRY_PAUSE = 3

class MediaError(RuntimeError):
    """Every source failed; the message says what each one did."""


# ---------------------------------------------------------------------------
# Sources
# ---------------------------------------------------------------------------

def _nvidia_key() -> str:
    return (os.getenv("NVIDIA_API_KEY") or "").strip()


def _flux_size(width: int, height: int) -> tuple:
    """FLUX on NVIDIA takes 768-1344 in steps of 64; keep the shape asked for."""
    def fit(value: int) -> int:
        return max(768, min(1344, int(round(value / 64.0)) * 64))
    width, height = int(width or 1024), int(height or 1024)
    scale = 1024.0 / max(width, height) if max(width, height) < 768 else 1.0
    return fit(width * scale), fit(height * scale)


def _nvidia_image(entry: Dict, prompt: str, width: int, height: int, seed: Optional[int],
                  out_path: str, note: Callable[[str], None], should_stop: Callable[[], bool] = lambda: False) -> Dict:
    import httpx

    key = _nvidia_key()
    if not key:
        raise _SourceFailed(None, "No NVIDIA key is saved.", kind="auth")
    w, h = _flux_size(width, height)
    from app.prompt_fit import fit
    prompt, cut = fit(prompt, 1900, "FLUX on NVIDIA")
    if cut:
        note(cut)
    body = {"prompt": prompt, "width": w, "height": h, "steps": entry["steps"],
            # No seed asked for means a new picture each time, not seed 0 forever.
            "seed": int(seed) if seed is not None else random.randint(1, 2 ** 31 - 1), **entry["extra"]}
    headers = {"Authorization": "Bearer " + key, "Accept": "application/json",
               "Content-Type": "application/json", "NVCF-POLL-SECONDS": "5"}
    started = time.time()
    if should_stop():
        raise _SourceFailed(None, "Stopped.", kind="cancelled")
    response = httpx.post(NVIDIA_URL + entry["model"], headers=headers, json=body, timeout=60)
    if response.status_code == 422 and "seed" in response.text and "extra_forbidden" in response.text:
        # NVIDIA's FLUX stopped accepting a seed (2026-11-16): every picture
        # failed with "Extra inputs are not permitted". Asked again without it.
        body.pop("seed", None)
        response = httpx.post(NVIDIA_URL + entry["model"], headers=headers, json=body, timeout=60)
    # NVIDIA queues busy functions and answers 202 with an id to poll.
    request_id = response.headers.get("nvcf-reqid")
    while response.status_code == 202 and time.time() - started < CLOUD_TIMEOUT:
        if should_stop():
            raise _SourceFailed(None, "Stopped.", kind="cancelled")
        note("Waiting for %s…" % entry["label"])
        response = httpx.get(NVIDIA_STATUS + request_id, headers=headers, timeout=60)
    if should_stop():
        raise _SourceFailed(None, "Stopped.", kind="cancelled")
    if response.status_code != 200:
        try:
            detail = response.json().get("detail") or response.json().get("title") or ""
        except ValueError:
            detail = response.text[:200]
        raise _SourceFailed(response.status_code, str(detail)[:200] or "HTTP %s" % response.status_code)
    data = response.json()
    artifact = (data.get("artifacts") or [{}])[0]
    encoded = artifact.get("base64") or data.get("image")
    if artifact.get("finishReason") == "CONTENT_FILTERED":
        raise _SourceFailed(200, "NVIDIA's safety filter declined this prompt.", kind="refused")
    if not encoded:
        raise _SourceFailed(200, "The service answered without an image.", kind="empty")
    raw = base64.b64decode(encoded)
    # NVIDIA returns JPEG; keep the file honest about what it is.
    path = os.path.splitext(out_path)[0] + (".jpg" if raw[:3] == b"\xff\xd8\xff" else ".png")
    if should_stop():
        raise _SourceFailed(None, "Stopped.", kind="cancelled")
    with open(path, "wb") as handle:
        handle.write(raw)
    return {"path": path, "width": w, "height": h, "seed": body.get("seed") or artifact.get("seed"), "steps": body["steps"]}


class _SourceFailed(Exception):
    def __init__(self, status: Optional[int], message: str, kind: Optional[str] = None):
        super().__init__(message)
        self.status = status
        self.kind = kind


def image_sources() -> List[Dict]:
    """Where a picture could be made right now, best first, with each one's status."""
    from app import model_router

    rows: List[Dict] = []
    for entry in CLOUD_IMAGE_MODELS:
        usable, why = bool(_nvidia_key()), ""
        if not usable:
            why = "no NVIDIA key saved"
        else:
            blocked = model_router.blocked(entry["provider"], entry["model"])
            if blocked:
                usable, why = False, model_router.plain_reason(blocked)
        rows.append({"kind": "cloud", **entry, "sends_to": "NVIDIA", "usable": usable, "why": why})
    # The free service is the last resort.
    blocked = model_router.blocked(FREE_FLUX_SOURCE["provider"], FREE_FLUX_SOURCE["model"])
    rows.append({"kind": "cloud", **FREE_FLUX_SOURCE, "usable": not blocked,
                 "why": model_router.plain_reason(blocked) if blocked else ""})
    return rows


def generate_image(prompt: str, out_path: str, *, width: Optional[int] = None,
                   height: Optional[int] = None, seed: Optional[int] = None,
                   progress: Callable[[str], None] = lambda _m: None) -> Dict:
    """Make the picture with the best source that answers, and say which it was."""
    from app import model_router

    sources = image_sources()
    tried: List[str] = [("%s skipped: %s" % (s["label"], s["why"])) for s in sources
                        if not s["usable"] and s["kind"] == "cloud" and s["why"] != "no NVIDIA key saved"]
    usable = [s for s in sources if s["usable"]]
    if not usable:
        reasons = "; ".join("%s: %s" % (s["label"], s["why"]) for s in sources) or "no source is allowed"
        raise MediaError("No image source can run right now - %s." % reasons)

    for source in usable:
        started = time.time()
        try:
            if source["provider"] == "huggingface":
                progress("Making it with %s - the prompt goes to %s." % (source["label"], source["sends_to"]))
                from app import cloud_media
                result = cloud_media.generate_image("huggingface", "flux-1-schnell", prompt,
                                                    _aspect_of(width or 1024, height or 1024), out_path, progress)
            else:
                progress("Making it with %s - the prompt goes to NVIDIA." % source["label"])
                try:
                    result = _nvidia_image(source, prompt, width or 1024, height or 1024, seed,
                                           out_path, progress)
                except _SourceFailed as first:
                    # NVIDIA's hosted FLUX answers 504 "errored" often, and
                    # the same request a few seconds later often succeeds.
                    # One quick retry for a server fault; anything else
                    # (credit, key, a refused prompt) is final.
                    if not (first.status and first.status >= 500):
                        raise
                    # Measured 2026-09-29: about one in four fail, sometimes
                    # several in a row - one retry was not enough, and the
                    # picture fell back to minutes on this PC. Same schedule
                    # as the Cloud tab (app/cloud_media.py).
                    result = None
                    for wait in (RETRY_PAUSE, 5, 8, 10):
                        progress("%s had a server error; trying again." % source["label"])
                        time.sleep(wait)
                        try:
                            result = _nvidia_image(source, prompt, width or 1024, height or 1024, seed,
                                                   out_path, progress)
                            break
                        except _SourceFailed as again:
                            if not (again.status and again.status >= 500):
                                raise
                    if result is None:
                        raise first
        except _SourceFailed as exc:
            if exc.kind == "refused":
                # About this prompt, not the model: another source may draw
                # it, and the model stays in the running for the next one.
                kind = "refused"
            else:
                kind = model_router.record_failure(source["provider"], source["model"], exc.status,
                                                   str(exc), kind=exc.kind if exc.kind in model_router.COOLDOWN else None)
            tried.append("%s: %s" % (source["label"], exc))
            progress("%s did not make it (%s)." % (source["label"], model_router.plain_reason(kind)))
            continue
        except Exception as exc:  # noqa: BLE001 - the next source may still work
            model_router.record_failure(source["provider"], source["model"], None, str(exc),
                                        kind="timeout" if "timed out" in str(exc).lower() else "server")
            tried.append("%s: %s" % (source["label"], exc))
            progress("%s did not make it: %s" % (source["label"], exc))
            continue

        seconds = round(time.time() - started, 1)
        model_router.record_success(source["provider"], source["model"], latency_ms=seconds * 1000)
        return {**result, "prompt": prompt, "model": source["model"], "made_by": source["label"],
                "where": source["kind"], "seconds": seconds,
                "fallback_reason": "; ".join(tried)[:400]}

    raise MediaError("The picture could not be made. " + "; ".join(tried)[:600])
