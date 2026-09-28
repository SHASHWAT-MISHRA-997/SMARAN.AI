"""Pictures and video made on someone else's machine, with the keys you have.

The Cloud tabs on Images and Video used to reach one place, Replicate, and
without a Replicate key they offered a link and nothing else - so "cloud" did
not work at all for anybody who had not paid Replicate. Measured on this
machine before writing this:

    NVIDIA  black-forest-labs/flux.1-dev   1344x768 in ~11 s   (the NVIDIA key
                                                                  chat already uses)
    Pollinations, no key                   ~890x665 in ~6 s, watermarked, and
                                           it ignored "watercolour"
    Pollinations, with a free account key  its free-tier image models, and
                                           Amazon Nova Reel for video
    Replicate                              anything it hosts, billed per run

So a provider is offered when it can answer, best first, and each one says what
it costs. Nothing paid is picked by itself: a model that bills is shown as such
and runs only when it is chosen.
"""

from __future__ import annotations

import json
import logging
import os
import random
import time
from typing import Callable, Dict, List, Optional
from urllib import parse

import httpx

logger = logging.getLogger(__name__)

POLLINATIONS = "https://gen.pollinations.ai"
POLLINATIONS_KEYLESS = "https://image.pollinations.ai/prompt/"
POLLINATIONS_KEY_URL = "https://enter.pollinations.ai"
REPLICATE_KEY_URL = "https://replicate.com/account/api-tokens"

SIZES = {"16:9": (1344, 768), "9:16": (768, 1344), "1:1": (1024, 1024), "4:3": (1152, 896), "3:4": (896, 1152)}

_catalog_cache: Dict[str, tuple] = {}


def _key(env: str) -> str:
    return "".join((os.getenv(env) or "").split())


def nvidia_key() -> str:
    return _key("NVIDIA_API_KEY")


def pollinations_key() -> str:
    return _key("POLLINATIONS_API_KEY")


def replicate_key() -> str:
    return _key("REPLICATE_API_TOKEN")


def _pollinations_catalog(kind: str) -> List[Dict]:
    """Pollinations' own model list, cached ten minutes. Never guessed."""
    cached = _catalog_cache.get(kind)
    if cached and time.time() - cached[0] < 600:
        return cached[1]
    try:
        response = httpx.get(f"{POLLINATIONS}/{kind}/models", timeout=15)
        response.raise_for_status()
        models = [m for m in response.json() if isinstance(m, dict) and m.get("name")]
    except Exception as exc:  # noqa: BLE001 - the tab still offers the others
        logger.warning("Pollinations %s models could not be listed: %s", kind, exc)
        models = []
    _catalog_cache[kind] = (time.time(), models)
    return models


def _pollinations_models(kind: str) -> List[Dict]:
    out = []
    for m in _pollinations_catalog(kind):
        if m.get("community") or m.get("paid_only"):
            continue                    # free tier only; paid ones cost pollen you buy
        # The image catalogue also lists video models (Nova Reel appeared in
        # the Images model list); only what makes this kind is offered.
        outputs = m.get("output_modalities") or []
        if outputs and kind not in outputs:
            continue
        health = (m.get("health") or {}).get("status")
        if health not in (None, "healthy", "unknown"):
            continue
        out.append({"id": m["name"], "label": m.get("title") or m["name"], "note": "free daily credit"})
    return out


def providers(kind: str) -> List[Dict]:
    """What can make an image (or a video) here, best first."""
    listed: List[Dict] = []
    if kind == "image":
        listed.append({
            "id": "nvidia", "label": "NVIDIA", "ready": bool(nvidia_key()), "cost": "free",
            "why": "" if nvidia_key() else "Needs your NVIDIA key (free) - the same one chat can use.",
            "key_url": "https://build.nvidia.com/", "key_provider": "nvidia",
            "models": [{"id": "black-forest-labs/flux.1-dev", "label": "FLUX.1-dev",
                        "note": "best quality, about 10 s"}],
        })
    if pollinations_key():
        listed.append({
            "id": "pollinations", "label": "Pollinations", "ready": True, "cost": "free daily credit",
            "why": "", "key_url": POLLINATIONS_KEY_URL, "key_provider": "pollinations",
            "models": _pollinations_models(kind),
        })
    else:
        listed.append({
            "id": "pollinations", "label": "Pollinations", "cost": "free",
            "ready": kind == "image",
            "why": ("" if kind == "image" else
                    "Needs a free Pollinations key: sign in at enter.pollinations.ai, copy the key, paste it here."),
            "key_url": POLLINATIONS_KEY_URL, "key_provider": "pollinations",
            "models": ([{"id": "keyless", "label": "Pollinations basic",
                         "note": "no key; lower quality, with a watermark"}] if kind == "image" else []),
        })
    listed.append({
        "id": "replicate", "label": "Replicate", "ready": bool(replicate_key()), "cost": "paid per run",
        "why": "" if replicate_key() else "Needs a Replicate key; every run is billed to your Replicate account.",
        "key_url": REPLICATE_KEY_URL, "key_provider": "replicate", "models": [],
    })
    return listed


def replicate_models(kind: str) -> List[Dict]:
    from app.video import hosted
    try:
        found = hosted.list_models("text-to-image" if kind == "image" else "text-to-video")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Replicate models could not be listed: %s", exc)
        return []
    return [{"id": m.get("id"), "label": m.get("id"), "note": "paid"} for m in found if m.get("id")]


# ── making it ────────────────────────────────────────────────────────────────

class CloudMediaError(RuntimeError):
    """A failure in words someone can act on. Never carries a key."""


def _describe(status: int, provider: str, body: str) -> str:
    try:
        parsed = json.loads(body)
        detail = parsed.get("detail") or parsed.get("error") or parsed.get("message") or ""
        if isinstance(detail, dict):
            detail = detail.get("message") or json.dumps(detail)[:200]
    except ValueError:
        detail = body[:200]
    if status in (401, 403):
        return f"{provider} did not accept the key. Paste it again below."
    if status == 402:
        return f"{provider}: today's free credit is used up - try again tomorrow, or choose another model."
    if status == 429:
        return f"{provider} is rate-limiting; wait a minute and try again."
    return f"{provider} answered {status}. {str(detail)[:240]}".strip()


def generate_image(provider: str, model: str, prompt: str, aspect: str, out_path: str,
                   note: Callable[[str], None]) -> Dict:
    width, height = SIZES.get(aspect or "1:1", SIZES["1:1"])
    seed = random.randint(1, 2 ** 31 - 1)
    if provider == "nvidia":
        from app import media_router
        entry = next((e for e in media_router.CLOUD_IMAGE_MODELS if e["model"] == model), None) \
            or media_router.CLOUD_IMAGE_MODELS[0]
        note(f"Making it on NVIDIA ({entry['label']})…")
        # NVIDIA's gateway answers 504 now and then on a request that goes
        # through a moment later - measured: fail, then 8.6 s success, same
        # prompt. Three tries before it is called a failure.
        # Measured: about one request in four comes back 504 with
        # "nvcf-status: errored", sometimes several in a row, and the same
        # request succeeds a moment later - so five tries, further apart.
        waits = (3, 5, 8, 10)
        for attempt in range(len(waits) + 1):
            try:
                return media_router._nvidia_image(entry, prompt, width, height, seed, out_path, note)
            except media_router._SourceFailed as exc:  # noqa: SLF001
                if exc.status in (502, 503, 504) and attempt < len(waits):
                    note("NVIDIA was busy; trying again…")
                    time.sleep(waits[attempt])
                    continue
                raise CloudMediaError(f"NVIDIA: {exc}") from None
            except (httpx.TransportError, OSError) as exc:
                # "[Errno 11001] getaddrinfo failed" was shown as the answer
                # when the connection blinked. Tried again, then said plainly.
                if attempt < len(waits):
                    note("The connection dropped; trying again…")
                    time.sleep(waits[attempt])
                    continue
                raise CloudMediaError("Could not reach NVIDIA - check the internet connection and try again.") from exc
    if provider == "pollinations":
        key = pollinations_key()
        if key and model != "keyless":
            note(f"Making it on Pollinations ({model})…")
            url = f"{POLLINATIONS}/image/{parse.quote(prompt[:1800])}"
            params = {"model": model, "width": width, "height": height, "seed": seed}
            headers = {"Authorization": f"Bearer {key}"}
        else:
            note("Making it on Pollinations (basic, no key)…")
            url = POLLINATIONS_KEYLESS + parse.quote(prompt[:1800])
            params = {"width": width, "height": height, "seed": seed, "nologo": "true", "model": "flux"}
            headers = {}
        response = None
        for attempt in range(2):
            try:
                response = httpx.get(url, params=params, headers=headers, timeout=180, follow_redirects=True)
                break
            except (httpx.TransportError, OSError) as exc:
                if attempt:
                    raise CloudMediaError("Could not reach Pollinations - check the internet connection and try again.") from exc
                note("The connection dropped; trying again…")
                time.sleep(3)
        if response.status_code != 200 or not response.headers.get("content-type", "").startswith("image/"):
            raise CloudMediaError(_describe(response.status_code, "Pollinations", response.text))
        ext = ".png" if response.content[:4] == b"\x89PNG" else ".jpg"
        path = os.path.splitext(out_path)[0] + ext
        with open(path, "wb") as handle:
            handle.write(response.content)
        return {"path": path, "width": width, "height": height, "seed": seed}
    if provider == "replicate":
        from app.video import hosted
        if not replicate_key():
            raise CloudMediaError("Save a Replicate key first.")
        url = hosted.generate(prompt, note, model=model,
                              options={"aspect_ratio": aspect, "output_format": "png"}, kind="image")
        raw = out_path + ".download"
        hosted.download(url, raw)
        from PIL import Image
        with Image.open(raw) as img:
            img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB").save(out_path, "PNG")
        os.remove(raw)
        return {"path": out_path}
    raise CloudMediaError("Choose where to make it.")


def generate_video(provider: str, model: str, prompt: str, aspect: str, duration: Optional[int],
                   out_path: str, note: Callable[[str], None],
                   should_stop: Callable[[], bool] = lambda: False) -> Dict:
    if provider == "pollinations":
        key = pollinations_key()
        if not key:
            raise CloudMediaError("Paste a free Pollinations key first (enter.pollinations.ai).")
        note(f"Making it on Pollinations ({model}) - video takes a minute or two…")
        params = {"model": model, "aspectRatio": aspect or "16:9"}
        if duration:
            params["duration"] = int(duration)
        with httpx.stream("GET", f"{POLLINATIONS}/video/{parse.quote(prompt[:1800])}", params=params,
                          headers={"Authorization": f"Bearer {key}"}, timeout=httpx.Timeout(900, connect=30),
                          follow_redirects=True) as response:
            if response.status_code != 200:
                raise CloudMediaError(_describe(response.status_code, "Pollinations", response.read().decode("utf-8", "replace")))
            kind = response.headers.get("content-type", "")
            if not kind.startswith("video/"):
                raise CloudMediaError(f"Pollinations answered with {kind or 'nothing'} instead of a video.")
            with open(out_path, "wb") as handle:
                for chunk in response.iter_bytes():
                    if should_stop():
                        raise CloudMediaError("Stopped.")
                    handle.write(chunk)
        return {"path": out_path}
    if provider == "replicate":
        from app.video import hosted
        if not replicate_key():
            raise CloudMediaError("Save a Replicate key first.")
        url = hosted.generate(prompt, note, model=model,
                              options={"duration": duration, "aspect_ratio": aspect}, should_stop=should_stop)
        note("Finished on Replicate; saving the video here.")
        hosted.download(url, out_path)
        return {"path": out_path}
    raise CloudMediaError("Choose where to make it.")
