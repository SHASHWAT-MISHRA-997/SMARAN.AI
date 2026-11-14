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
    Hugging Face Spaces (free GPUs, no key) LTX-Video: text to 704x512 video in
                                           ~17 s. Wan 2.2: a FLUX picture made
                                           to move, 832x608 in ~41 s.

So a provider is offered when it can answer, best first, and each one says what
it costs. Replicate (paid per run) was removed on the owner's request: only
free providers make pictures and video here.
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
HF_KEY_URL = "https://huggingface.co/settings/tokens"

# Free video on Hugging Face's shared GPUs (ZeroGPU). Each is a public Space
# called through its Gradio API; both were run from here before being listed.
# Without a key every visitor shares a small daily GPU allowance; a free
# Hugging Face token (the one chat can use) gives this account its own.
HF_IMAGE_MODELS = [
    {"id": "flux-1-schnell", "label": "FLUX.1-schnell", "note": "fast free FLUX images - no key, no watermark",
     "space": "https://black-forest-labs-flux-1-schnell.hf.space"},
]
HF_VIDEO_MODELS = [
    {"id": "wan-2.2", "label": "Wan 2.2", "note": "best free video - a FLUX picture brought to life, up to 5 s, about a minute",
     "space": "https://zerogpu-aoti-wan2-2-fp8da-aoti-faster.hf.space", "max_seconds": 5},
    {"id": "ltx-video", "label": "LTX-Video", "note": "fastest - straight from text, up to 8 s, about 20 s",
     "space": "https://lightricks-ltx-video-distilled.hf.space", "max_seconds": 8},
]
LTX_SIZES = {"16:9": (768, 448), "9:16": (448, 768), "1:1": (576, 576)}

SIZES = {"16:9": (1344, 768), "9:16": (768, 1344), "1:1": (1024, 1024), "4:3": (1152, 896), "3:4": (896, 1152)}

_catalog_cache: Dict[str, tuple] = {}


def _key(env: str) -> str:
    return "".join((os.getenv(env) or "").split())


def nvidia_key() -> str:
    return _key("NVIDIA_API_KEY")


def pollinations_key() -> str:
    return _key("POLLINATIONS_API_KEY")


def huggingface_key() -> str:
    return _key("HUGGINGFACE_API_KEY")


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
        from app.local_media import provider as local_provider
        local = local_provider()
        if local:
            listed.append(local)
        listed.append({
            "id": "nvidia", "label": "NVIDIA", "ready": bool(nvidia_key()), "cost": "free",
            "why": "" if nvidia_key() else "Needs your NVIDIA key (free) - the same one chat can use.",
            "key_url": "https://build.nvidia.com/", "key_provider": "nvidia",
            "models": [{"id": "black-forest-labs/flux.1-dev", "label": "FLUX.1-dev",
                        "note": "best quality, about 10 s"}],
        })
    hf_models = HF_IMAGE_MODELS if kind == "image" else HF_VIDEO_MODELS
    listed.append({
        "id": "huggingface", "label": "Hugging Face", "ready": True, "cost": "free",
        "why": "", "key_url": HF_KEY_URL, "key_provider": "huggingface",
        # Optional: without one, everyone on this connection shares a few
        # minutes of free GPU a day; a free token gives this account its own.
        "key_optional": True, "has_key": bool(huggingface_key()),
        "models": [{k: m[k] for k in ("id", "label", "note")} for m in hf_models],
    })
    return listed


# ── making it ────────────────────────────────────────────────────────────────

class CloudMediaError(RuntimeError):
    """A failure in words someone can act on. Never carries a key."""
    def __init__(self, message, *, retryable=True, status=None):
        super().__init__(message)
        self.retryable = retryable
        self.status = status


def _check_stopped(should_stop):
    if should_stop and should_stop():
        raise CloudMediaError("Stopped.", retryable=False)


def _cancel_wait(seconds, should_stop):
    if should_stop is None:
        time.sleep(seconds)
        return
    remaining = seconds
    while remaining > 0:
        _check_stopped(should_stop)
        pause = min(0.2, remaining)
        time.sleep(pause)
        remaining -= pause
    _check_stopped(should_stop)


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


#: Speed / Quality, as in Grok Imagine's two modes. On NVIDIA FLUX it is the
#: number of steps (FLUX.1-dev takes up to 50); Pollinations has no steps, so
#: Quality there asks it to enhance the prompt.
QUALITY_STEPS = {"speed": 16, "standard": 28, "quality": 50}


def generate_image(provider: str, model: str, prompt: str, aspect: str, out_path: str,
                   note: Callable[[str], None], quality: str = "standard", allow_watermark: bool = False, image_size: str = "1K", should_stop: Optional[Callable[[], bool]] = None, reference_path=None, reference_strength=.3) -> Dict:
    _check_stopped(should_stop)
    if provider == 'local':
        from app.local_media import generate_image as local_image
        return local_image(model,prompt,aspect,out_path,note,quality,random.randint(1,2**31-1),should_stop,reference_path,reference_strength)
    if reference_path:
        raise CloudMediaError('Reference photos stay on this PC. Choose the local image engine.',retryable=False)
    if provider == "gemini":
        result = _gemini_image(model, prompt, aspect, out_path, note, image_size)
        _check_stopped(should_stop)
        return result
    width, height = SIZES.get(aspect or "1:1", SIZES["1:1"])
    seed = random.randint(1, 2 ** 31 - 1)
    # FLUX and Pollinations take no negative prompt; a "Negative prompt:"
    # section left in would be drawn.
    from app.prompt_fit import split_negative
    prompt, theirs = split_negative(prompt)
    if theirs:
        note("Left the \"Negative prompt\" part out - this model has no way to keep things out, "
             "and it would have drawn them.")
    if provider == "nvidia":
        from app import media_router
        entry = next((e for e in media_router.CLOUD_IMAGE_MODELS if e["model"] == model), None) \
            or media_router.CLOUD_IMAGE_MODELS[0]
        entry = {**entry, "steps": QUALITY_STEPS.get(quality, entry["steps"])}
        note(f"Making it on NVIDIA ({entry['label']})…")
        # One bounded retry for transient gateway errors; never loop forever.
        waits = (3,)
        for attempt in range(len(waits) + 1):
            _check_stopped(should_stop)
            try:
                return media_router._nvidia_image(entry, prompt, width, height, seed, out_path, note,
                    **({'should_stop': should_stop} if should_stop is not None else {}))
            except media_router._SourceFailed as exc:  # noqa: SLF001
                _check_stopped(should_stop)
                if exc.status in (502, 503, 504) and attempt < len(waits):
                    note("NVIDIA was busy; trying again…")
                    _cancel_wait(waits[attempt], should_stop)
                    continue
                raise CloudMediaError(f"NVIDIA: {exc}", retryable=False, status=exc.status) from None
            except (httpx.TransportError, OSError) as exc:
                # "[Errno 11001] getaddrinfo failed" was shown as the answer
                # when the connection blinked. Tried again, then said plainly.
                if attempt < len(waits):
                    note("The connection dropped; trying again…")
                    _cancel_wait(waits[attempt], should_stop)
                    continue
                raise CloudMediaError("Could not reach NVIDIA - check the internet connection and try again.") from exc
    if provider == "huggingface":
        note("Making it with FLUX.1-schnell on Hugging Face (free, no watermark)…")
        steps = 4 if quality != "quality" else 8
        try:
            found = _gradio(HF_IMAGE_MODELS[0]["space"], "infer",
                            [prompt[:1500], seed, True, width, height, steps], should_stop, "FLUX.1-schnell")
            _check_stopped(should_stop)
            ext = ".webp" if ".webp" in found["url"].lower() else ".png"
            path = os.path.splitext(out_path)[0] + ext
            _download(found["url"], path, "FLUX.1-schnell")
            return {"path": path, "width": width, "height": height, "seed": seed,
                    "used": ("huggingface", "flux-1-schnell")}
        except CloudMediaError as exc:
            if (should_stop and should_stop()) or str(exc) == "Stopped.":
                raise
            note("Hugging Face busy; switching to free AI Horde (no watermark)…")
            hw, hh = (576, 320) if aspect == "16:9" else (320, 576) if aspect == "9:16" else (512, 512)
            headers = {"apikey": "0000000000", "Client-Agent": "SMARAN.AI:1.1.55:app"}
            sub = httpx.post("https://aihorde.net/api/v2/generate/async", headers=headers, json={
                "prompt": f"{prompt[:850]} ### blurry, cartoon, anime, illustration, painting, low quality, oversaturated, distorted, watermark, text",
                "params": {"steps": 24, "cfg_scale": 7, "karras": True, "width": hw, "height": hh, "n": 1, "sampler_name": "k_euler_a"},
                "nsfw": False, "censor_nsfw": True,
            }, timeout=30)
            if sub.status_code not in (200, 202):
                raise CloudMediaError(f"Both Hugging Face and AI Horde are busy ({sub.status_code}).") from exc
            job_id = sub.json().get("id")
            if not job_id:
                raise CloudMediaError("AI Horde did not start a job.") from exc
            for _ in range(60):
                _cancel_wait(1.5, should_stop)
                chk = httpx.get(f"https://aihorde.net/api/v2/generate/check/{job_id}", timeout=15).json()
                if chk.get("faulted"):
                    raise CloudMediaError("AI Horde worker faulted.")
                if chk.get("done"):
                    st = httpx.get(f"https://aihorde.net/api/v2/generate/status/{job_id}", timeout=20).json()
                    img_url = (st.get("generations") or [{}])[0].get("img")
                    if not img_url:
                        raise CloudMediaError("AI Horde finished without an image.")
                    path = os.path.splitext(out_path)[0] + ".webp"
                    _download(img_url, path, "AI Horde")
                    return {"path": path, "width": hw, "height": hh, "seed": seed,
                            "used": ("huggingface", "ai-horde-fallback")}
                if chk.get("wait_time"):
                    note(f"AI Horde free queue: ~{chk['wait_time']}s…")
            raise CloudMediaError("AI Horde timed out.") from exc
    if provider == "pollinations":
        return generate_image("huggingface", "flux-1-schnell", prompt, aspect, out_path, note, quality, should_stop=should_stop)
        key = pollinations_key()
        prompt = _fitted(prompt, 1800, "Pollinations", note)
        if key and model != "keyless":
            note(f"Making it on Pollinations ({model})…")
            url = f"{POLLINATIONS}/image/{parse.quote(prompt)}"
            params = {"model": model, "width": width, "height": height, "seed": seed}
            if quality == "quality":
                params["enhance"] = "true"
            headers = {"Authorization": f"Bearer {key}"}
        else:
            note("Making it on Pollinations (basic, no key)…")
            url = POLLINATIONS_KEYLESS + parse.quote(prompt)
            params = {"width": width, "height": height, "seed": seed, "nologo": "true", "model": "flux"}
            if quality == "quality":
                params["enhance"] = "true"
            headers = {}
        response = None
        for attempt in range(3):
            _check_stopped(should_stop)
            try:
                response = httpx.get(url, params=params, headers=headers, timeout=180, follow_redirects=True)
                # The keyless server answers 500 now and then and the same
                # request works seconds later (measured): tried again.
                if response.status_code >= 500 and attempt < 2:
                    note("Pollinations was busy; trying again…")
                    params = {**params, "seed": random.randint(1, 2 ** 31 - 1)}
                    _cancel_wait(3, should_stop)
                    continue
                break
            except (httpx.TransportError, OSError) as exc:
                if attempt:
                    raise CloudMediaError("Could not reach Pollinations - check the internet connection and try again.") from exc
                note("The connection dropped; trying again…")
                _cancel_wait(3, should_stop)
        # Keyless: Pollinations lets one connection make one free picture
        # about every 45 seconds (was 15) and answers 402 with Retry-After to
        # the rest. The time it asks for is waited, then it is asked again.
        if not headers:
            for _wait in range(3):
                if response.status_code not in (402, 429):
                    break
                try:
                    pause = min(90, max(5, int(response.headers.get("retry-after") or 46)))
                except ValueError:
                    pause = 46
                note("Pollinations allows one free picture about every 45 seconds - waiting %d s…" % pause)
                _cancel_wait(pause + 1, should_stop)
                try:
                    response = httpx.get(url, params=params, headers=headers, timeout=180, follow_redirects=True)
                except (httpx.TransportError, OSError) as exc:
                    raise CloudMediaError("Could not reach Pollinations - check the internet connection and try again.") from exc
        # The key's free daily credit used up (402) or the key refused: the
        # keyless picture costs no credit, so it is made that way instead of
        # ending in an error (seen: NVIDIA 504 -> Pollinations 402 -> nothing).
        if headers and response.status_code in (401, 402, 403, 429):
            if not allow_watermark:
                raise CloudMediaError(_describe(response.status_code, 'Pollinations', response.text) + ' A logo-bearing fallback was not used.')
            note(f"{_describe(response.status_code, 'Pollinations', response.text)} Making it without the key…")
            return generate_image("pollinations", "keyless", prompt, aspect, out_path, note, quality, allow_watermark=True, should_stop=should_stop)
        if response.status_code != 200 or not response.headers.get("content-type", "").startswith("image/"):
            raise CloudMediaError(_describe(response.status_code, "Pollinations", response.text), retryable=False, status=response.status_code)
        _check_stopped(should_stop)
        ext = ".png" if response.content[:4] == b"\x89PNG" else ".jpg"
        path = os.path.splitext(out_path)[0] + ext
        with open(path, "wb") as handle:
            handle.write(response.content)
        return {"path": path, "width": width, "height": height, "seed": seed,
                "used": ("pollinations", model if headers else "keyless")}
    raise CloudMediaError("Choose where to make it.")


def _hf_headers() -> Dict[str, str]:
    headers = {"User-Agent": "SMARAN.AI (+https://shashwat-mishra-997.github.io)"}
    if huggingface_key():
        headers["Authorization"] = f"Bearer {huggingface_key()}"
    return headers


def _gradio(space: str, endpoint: str, data: list, should_stop: Callable[[], bool], label: str) -> Dict:
    """Run one call on a public Gradio Space and return its output file."""
    api = f"{space}/gradio_api"
    try:
        started = httpx.post(f"{api}/call/{endpoint}", json={"data": data}, headers=_hf_headers(), timeout=60)
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError(f"Could not reach {label} on Hugging Face - check the internet connection.") from exc
    if started.status_code != 200:
        raise CloudMediaError(_describe(started.status_code, f"{label} (Hugging Face)", started.text))
    event_id = started.json().get("event_id")
    event = ""
    # Heartbeats keep a queued call alive for ever; a busy Space is said so
    # after five minutes instead of the tab spinning (seen: 4+ minutes, nothing).
    deadline = time.time() + 300
    try:
        # A live call sends a heartbeat every few seconds; sixty seconds of
        # nothing means it is not coming (seen: a call that never answered).
        with httpx.stream("GET", f"{api}/call/{endpoint}/{event_id}", headers=_hf_headers(),
                          timeout=httpx.Timeout(60, connect=30)) as stream:
            for line in stream.iter_lines():
                if should_stop and should_stop():
                    raise CloudMediaError("Stopped.")
                if time.time() > deadline:
                    raise CloudMediaError(f"{label} on Hugging Face is queued behind other people - try again in a few minutes.")
                if line.startswith("event:"):
                    event = line[6:].strip()
                    continue
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if event == "error":
                    raise CloudMediaError(_space_error(label, payload))
                if event == "complete":
                    result = json.loads(payload)[0]
                    found = result.get("video") if isinstance(result, dict) and "video" in result else result
                    if not isinstance(found, dict) or not found.get("url"):
                        raise CloudMediaError(f"{label} finished without a file.")
                    return found
    except httpx.ReadTimeout as exc:
        raise CloudMediaError(f"{label} on Hugging Face stopped answering - it is busy or today's free "
                              "GPU time is used up. Try again later.") from exc
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError(f"The connection to {label} dropped - try again.") from exc
    raise CloudMediaError(f"{label} stopped answering before it was ready - try again.")


def _fitted(prompt: str, limit: int, where: str, note: Callable[[str], None]) -> str:
    """The prompt within a provider's length - with a note when it was cut,
    which used to happen without a word."""
    from app.prompt_fit import fit
    text, cut = fit(prompt, limit, where)
    if cut:
        note(cut)
    return text


def _space_error(label: str, payload: str) -> str:
    """Gradio's error, in words. The usual one is the shared daily GPU allowance."""
    try:
        text = json.loads(payload) if payload and payload != "null" else ""
    except ValueError:
        text = payload
    text = str(text or "").strip()
    if "quota" in text.lower():
        hint = ("" if huggingface_key() else
                " A free Hugging Face token (Settings -> AI Provider) gives you your own daily allowance.")
        return f"{label}: today's free GPU time on Hugging Face is used up. {text[:200]}{hint}".strip()
    if not text:
        # Gradio hides the reason. Measured: it is what a used-up daily
        # allowance looks like to a caller without a token.
        hint = (" Your token's daily GPU time may be used up; it refills within a day." if huggingface_key() else
                " Without a token, everyone on your internet connection shares a few minutes of free GPU a day."
                " A free Hugging Face token (read access is enough) gives you your own - paste it under"
                " \"More free videos each day\" in this tab.")
        return (f"{label} on Hugging Face refused this request without a reason. Possible causes include free "
                f"GPU quota, a busy Space, or a provider error. The exact cause is unknown.{hint}")
    return f"{label} on Hugging Face: {text[:300]}"


def _download(url: str, out_path: str, label: str) -> None:
    try:
        response = httpx.get(url, headers=_hf_headers(), timeout=120, follow_redirects=True)
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError(f"{label} made the video but the download dropped - try again.") from exc
    if response.status_code != 200 or len(response.content) < 1000:
        raise CloudMediaError(f"{label} made the video but it could not be downloaded ({response.status_code}).")
    with open(out_path, "wb") as handle:
        handle.write(response.content)


def _upload(space: str, picture: str, label: str) -> str:
    try:
        with open(picture, "rb") as handle:
            uploaded = httpx.post(f"{space}/gradio_api/upload", headers=_hf_headers(), timeout=120,
                                  files={"files": (os.path.basename(picture), handle, "image/png")})
        uploaded.raise_for_status()
        return uploaded.json()[0]
    except Exception as exc:  # noqa: BLE001
        raise CloudMediaError(f"The frame could not be sent to {label} - try again.") from exc


def _animate(entry: Dict, picture: str, prompt: str, seconds: int, negative: str,
             should_stop: Callable[[], bool]) -> Dict:
    """A picture made to move: Wan 2.2, or LTX-Video's image-to-video."""
    remote = _upload(entry["space"], picture, entry["label"])
    frame = {"path": remote, "meta": {"_type": "gradio.FileData"}}
    if entry["id"] == "ltx-video":
        return _gradio(entry["space"], "image_to_video",
                       [prompt[:1500], negative, frame, None, 512, 704, "image-to-video",
                        seconds, 9, 42, True, 1, True], should_stop, entry["label"])
    return _gradio(entry["space"], "generate_video",
                   [frame, prompt[:1500], 6, negative, seconds, 1, 1, 42, True], should_stop, entry["label"])


def extend_video(source_path: str, prompt: str, seconds: Optional[int], out_path: str,
                 note: Callable[[str], None], should_stop: Callable[[], bool] = lambda: False) -> Dict:
    """Carry on from a finished clip's last frame and join the two - like Grok
    Imagine's "extend from frame". Free: Wan 2.2, or LTX-Video when Wan is busy."""
    from app.video import continuity

    if not os.path.isfile(source_path):
        raise CloudMediaError("That video is no longer on this computer.")
    work = os.path.splitext(out_path)[0]
    try:
        still = continuity.last_frame(source_path, work + "-last.png")
    except continuity.ContinuityError as exc:
        raise CloudMediaError(str(exc)) from exc
    negative = "worst quality, inconsistent motion, blurry, jittery, distorted, watermark, text"
    found, last_error = None, None
    for entry in HF_VIDEO_MODELS:
        secs = max(1, min(int(seconds or 4), entry["max_seconds"]))
        note(f"Continuing from the last frame with {entry['label']} on Hugging Face (free)…")
        try:
            found = _animate(entry, still, prompt, secs, negative, should_stop)
            break
        except CloudMediaError as exc:
            if should_stop():
                raise
            last_error = exc
            note(f"{exc}")
    if not found:
        raise last_error or CloudMediaError("No free video model could continue it right now.")
    part = work + "-part.mp4"
    _download(found["url"], part, "the next part")
    note("Joining the two parts…")
    try:
        if continuity.probe_size(source_path) == continuity.probe_size(part):
            continuity.concatenate([source_path, part], out_path)
        else:
            w, h = continuity.probe_size(source_path)
            continuity._run(  # noqa: SLF001 - same ffmpeg wrapper, sizes differ so it re-encodes
                ["-i", source_path, "-i", part, "-filter_complex",
                 f"[1:v]scale={w}:{h},setsar=1[b];[0:v]setsar=1[a];[a][b]concat=n=2:v=1:a=0[v]",
                 "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", out_path],
                "Joining the two parts")
    except continuity.ContinuityError as exc:
        raise CloudMediaError(str(exc)) from exc
    finally:
        for leftover in (part, still):
            try:
                os.remove(leftover)
            except OSError:
                pass
    return {"path": out_path}


def _hf_video(model: str, prompt: str, aspect: str, duration: Optional[int], out_path: str,
              note: Callable[[str], None], should_stop: Callable[[], bool]) -> Dict:
    entry = next((m for m in HF_VIDEO_MODELS if m["id"] == model), HF_VIDEO_MODELS[0])
    asked = int(duration or 4)
    seconds = max(1, min(asked, entry["max_seconds"]))
    if seconds != asked:
        note(f"{entry['label']} makes up to {entry['max_seconds']} s; making {seconds} s.")
    negative = "worst quality, inconsistent motion, blurry, jittery, distorted, watermark, text"
    from app.prompt_fit import split_negative
    prompt, theirs = split_negative(prompt)
    if theirs:
        negative = theirs[:600] + ", " + negative
        note("Kept the \"Negative prompt\" part out of the video, as you meant it.")
    prompt = _fitted(prompt, 1500, entry["label"], note)
    if entry["id"] == "ltx-video":
        width, height = LTX_SIZES.get(aspect or "16:9", LTX_SIZES["16:9"])
        note(f"Making it with {entry['label']} on Hugging Face (free)…")
        found = _gradio(entry["space"], "text_to_video",
                        [prompt[:1500], negative, None, None, height, width, "text-to-video",
                         seconds, 9, 42, True, 1, True], should_stop, entry["label"])
    else:
        # Wan 2.2 brings a picture to life, so the picture comes first - FLUX
        # on the free NVIDIA key, or Pollinations without one.
        note("Painting the first frame (FLUX, free)…")
        start = os.path.splitext(out_path)[0] + "-start.png"
        made = None
        if nvidia_key():
            try:
                made = generate_image("nvidia", "black-forest-labs/flux.1-dev", prompt, aspect or "16:9", start, note)
            except CloudMediaError as exc:
                note(f"{exc} Painting it with FLUX.1-schnell instead…")
        if made is None:
            made = generate_image("huggingface", "flux-1-schnell", prompt, aspect or "16:9", start, note)
        picture = made["path"]
        if should_stop():
            raise CloudMediaError("Stopped.")
        note(f"Bringing it to life with {entry['label']} on Hugging Face (free) - about a minute…")
        found = _animate(entry, picture, prompt, seconds, negative, should_stop)
    note("Saving the video here…")
    _download(found["url"], out_path, entry["label"])
    return {"path": out_path}


def generate_video(provider: str, model: str, prompt: str, aspect: str, duration: Optional[int],
                   out_path: str, note: Callable[[str], None],
                   should_stop: Callable[[], bool] = lambda: False, resolution: str = "720p") -> Dict:
    _check_stopped(should_stop)
    if provider == "gemini":
        return _gemini_video(model, prompt, aspect, duration, out_path, note, should_stop, resolution)
    if provider == "huggingface":
        try:
            return _hf_video(model, prompt, aspect, duration, out_path, note, should_stop)
        except CloudMediaError as exc:
            # The free GPUs are shared: Wan 2.2 asks for the most time and is
            # the first to be refused. LTX-Video needs a fraction of it.
            if model == "ltx-video" or should_stop() or str(exc) == "Stopped.":
                raise
            note(f"{exc} Making it with LTX-Video instead (free)…")
            return _hf_video("ltx-video", prompt, aspect, duration, out_path, note, should_stop)
    if provider == "pollinations":
        key = pollinations_key()
        if not key:
            raise CloudMediaError("Paste a free Pollinations key first (enter.pollinations.ai).")
        prompt = _fitted(prompt, 1800, "Pollinations", note)
        note(f"Making it on Pollinations ({model}) - video takes a minute or two…")
        params = {"model": model, "aspectRatio": aspect or "16:9"}
        if duration:
            params["duration"] = int(duration)
        with httpx.stream("GET", f"{POLLINATIONS}/video/{parse.quote(prompt)}", params=params,
                          headers={"Authorization": f"Bearer {key}"}, timeout=httpx.Timeout(900, connect=30),
                          follow_redirects=True) as response:
            if response.status_code != 200:
                raise CloudMediaError(_describe(response.status_code, "Pollinations", response.read().decode("utf-8", "replace")))
            kind = response.headers.get("content-type", "")
            if not kind.startswith("video/"):
                raise CloudMediaError(f"Pollinations answered with {kind or 'nothing'} instead of a video.")
            with open(out_path, "wb") as handle:
                for chunk in response.iter_bytes():
                    if should_stop and should_stop():
                        raise CloudMediaError("Stopped.")
                    handle.write(chunk)
        return {"path": out_path}
    raise CloudMediaError("Choose where to make it.")


#: Meta's own MusicGen demo on Hugging Face's shared GPUs - free, no key. The
#: same daily allowance as the free video (a token raises it).
MUSICGEN_SPACE = "https://facebook-musicgen.hf.space"


def generate_music(prompt: str, out_path: str, note: Callable[[str], None] = lambda _m: None,
                   should_stop: Callable[[], bool] = lambda: False) -> str:
    """A music clip from a description, made by MusicGen on Hugging Face (free).
    Returns the path of the audio file written."""
    prompt = _fitted(prompt, 1000, "MusicGen", note)
    note("Composing with MusicGen on Hugging Face (free) - the description goes to Hugging Face.")
    found = _gradio(MUSICGEN_SPACE, "predict_batched", [prompt, None], should_stop, "MusicGen")
    ext = os.path.splitext(str(found.get("orig_name") or found.get("path") or ""))[1].lower()
    if ext in (".wav", ".mp3", ".ogg", ".flac"):
        out_path = os.path.splitext(out_path)[0] + ext
    _download(found["url"], out_path, "MusicGen")
    return out_path


def _google_response(response):
    if response.status_code != 200:
        # Provider bodies may contain request details; never echo keys or private prompts.
        messages = {400: "Google rejected these generation settings or the prompt.",
                    401: "Google did not accept the API key.", 403: "Google API access or billing is not enabled.",
                    404: "This Google model is unavailable to this account.",
                    429: "Google API quota or rate limit reached. Check media API quota and billing; a chat key alone does not guarantee media access."}
        raise CloudMediaError(messages.get(response.status_code, "Google generation failed. Please retry later."),
                              retryable=response.status_code >= 500, status=response.status_code)
    return response.json()

def _gemini_image(model, prompt, aspect, out_path, note, image_size):
    if model != "gemini-3.1-flash-image":
        raise CloudMediaError("Choose a supported Gemini image model.")
    key = _key("GEMINI_API_KEY")
    if not key: raise CloudMediaError("Add your Gemini API key first.")
    note("Generating with Google Gemini Image; API billing applies. No Pollinations fallback.")
    data = _google_response(httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": key}, timeout=240,
        json={"contents": [{"parts": [{"text": prompt}]}],
              "generationConfig": {"responseModalities": ["TEXT", "IMAGE"],
                                   "imageConfig": {"aspectRatio": aspect or "1:1", "imageSize": image_size}}}))
    import base64
    for candidate in data.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            raw = part.get("inlineData") or part.get("inline_data") or {}
            if raw.get("mimeType", raw.get("mime_type", "")).startswith("image/") and raw.get("data"):
                # Normalize to PNG to keep stored extension and served MIME accurate.
                import io
                from PIL import Image
                image = Image.open(io.BytesIO(base64.b64decode(raw["data"], validate=True)))
                image.save(out_path, format="PNG")
                return {"path": out_path, "used": ["gemini", model]}
    raise CloudMediaError("Google returned no image. Check the prompt or safety restrictions.")

def _gemini_video(model, prompt, aspect, duration, out_path, note, should_stop, resolution):
    if model != "gemini-omni-1.2-flash":
        raise CloudMediaError("Choose the supported Google native-audio video model.")
    if aspect not in ("16:9", "9:16") or not 3 <= int(duration or 10) <= 15:
        raise CloudMediaError("Google video supports 16:9 or 9:16 and 3–15 seconds.")
    key = _key("GEMINI_API_KEY")
    if not key: raise CloudMediaError("Add your Gemini API key first.")
    if should_stop(): raise CloudMediaError("Stopped.")
    note("Generating video with native audio on Google. Characters and dialogue follow your prompt; API billing applies.")
    data = _google_response(httpx.post("https://generativelanguage.googleapis.com/v1beta/interactions",
        headers={"x-goog-api-key": key}, timeout=900,
        json={"model": model, "input": prompt,
              "response_format": {"type": "video", "aspect_ratio": aspect,
                                  "duration": f"{int(duration or 10)}s", "resolution": resolution}}))
    if should_stop(): raise CloudMediaError("Stopped.")
    import base64
    for step in data.get("steps", []):
        if step.get("type") != "model_output": continue
        for part in step.get("content", []):
            if part.get("type") == "video" and part.get("data"):
                raw = base64.b64decode(part["data"], validate=True)
                if len(raw) < 12 or raw[4:8] != b'ftyp':
                    raise CloudMediaError("Google returned an invalid MP4.")
                with open(out_path, "wb") as handle: handle.write(raw)
                return {"path": out_path, "native_audio": True}
    raise CloudMediaError("Google returned no video. No substitute clip or voice-over was made.")
