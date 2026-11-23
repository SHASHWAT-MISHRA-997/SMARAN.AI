"""Pictures and video made on someone else's machine, with the keys you have.

The Cloud tabs on Images and Video used to reach one place, Replicate, and
without a Replicate key they offered a link and nothing else - so "cloud" did
not work at all for anybody who had not paid Replicate. Measured on this
machine before writing this:

    NVIDIA  black-forest-labs/flux.1-dev   1344x768 in ~11 s   (the NVIDIA key
                                                                  chat already uses)
    Hugging Face Spaces (free GPUs, no key) LTX-Video: text to 704x512 video in
                                           ~17 s. Wan 2.2: a FLUX picture made
                                           to move, 832x608 in ~41 s.

So a provider is offered when it can answer, best first, and each one says what
it costs. Replicate (paid per run) was removed on the owner's request: only
free providers make pictures and video here. Pollinations was removed on the
owner's request too (2026-11-16): its free pictures carried a logo, it allowed
one about every 45 seconds, and pictures already came from FLUX.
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

HF_KEY_URL = "https://huggingface.co/settings/tokens"
_BILLING_URLS = {
    "nvidia": "https://build.nvidia.com/",
    "huggingface": "https://huggingface.co/pricing",
    "gemini": "https://aistudio.google.com/apikey",
    "aihorde": "https://aihorde.net/",
    "cloudflare": "https://dash.cloudflare.com/",
}
_MEDIA_QUOTA_TTL = {"quota_used": 1800, "no_credit": 6 * 3600, "refused": 24 * 3600}
_media_quota: Dict[str, Dict] = {}


def _quota_file() -> str:
    try:
        from app.config import settings
        base = settings.DATA_DIR
    except Exception:  # noqa: BLE001
        base = os.getcwd()
    return os.path.join(base, "media_quota.json")


def _load_media_quota() -> Dict[str, Dict]:
    if not _media_quota:
        try:
            with open(_quota_file(), encoding="utf-8") as handle:
                data = json.load(handle) or {}
                if isinstance(data, dict):
                    _media_quota.update(data)
        except (OSError, ValueError):
            pass
    return _media_quota


def _save_media_quota() -> None:
    try:
        path = _quota_file()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(_media_quota, handle)
    except OSError:
        pass


def record_media_quota(provider: str, state: str, detail: str = "") -> None:
    if not provider or state not in _MEDIA_QUOTA_TTL:
        return
    _load_media_quota()
    _media_quota[provider] = {
        "state": state,
        "detail": (detail or "")[:240],
        "until": time.time() + _MEDIA_QUOTA_TTL[state],
    }
    _save_media_quota()


def clear_media_quota(provider: str) -> None:
    _load_media_quota()
    if _media_quota.pop(provider, None) is not None:
        _save_media_quota()


def media_quota_status(provider: str) -> Dict[str, str]:
    data = _load_media_quota()
    entry = data.get(provider)
    if not isinstance(entry, dict) or float(entry.get("until") or 0) <= time.time():
        if entry:
            clear_media_quota(provider)
        return {"status": "ready", "status_detail": ""}
    return {"status": str(entry.get("state") or "quota_used"), "status_detail": str(entry.get("detail") or "")}

# Free video on Hugging Face's shared GPUs (ZeroGPU). Each is a public Space
# called through its Gradio API; both were run from here before being listed.
# Without a key every visitor shares a small daily GPU allowance; a free
# Hugging Face token (the one chat can use) gives this account its own.
HF_IMAGE_MODELS = [
    # Photographic people, animals and machines: FLUX.1 Krea-dev is trained
    # for realism, FLUX.1-dev is the full model; both at 28 steps. schnell
    # (4 steps) drew blurred faces and toy-like robots (owner, 2026-11-23) and
    # is kept for Speed and as the fallback when the GPU allowance is used up.
    {"id": "flux-1-krea-dev", "label": "FLUX.1 Krea (photoreal)", "note": "most realistic people, animals and products - free",
     "space": "https://black-forest-labs-flux-1-krea-dev.hf.space", "steps": 28, "guidance": 4.5},
    {"id": "flux-1-dev", "label": "FLUX.1-dev", "note": "high quality, free",
     "space": "https://black-forest-labs-flux-1-dev.hf.space", "steps": 28, "guidance": 3.5},
    {"id": "flux-1-schnell", "label": "FLUX.1-schnell", "note": "fastest free FLUX images - no key, no watermark",
     "space": "https://black-forest-labs-flux-1-schnell.hf.space"},
]
CLOUDFLARE_IMAGE_MODELS = [
    {"id": "@cf/black-forest-labs/flux-1-schnell", "label": "FLUX.1-schnell (Cloudflare)",
     "note": "fast free tier · 10k neurons/day"},
    {"id": "@cf/bytedance/stable-diffusion-xl-lightning", "label": "SDXL Lightning (Cloudflare)",
     "note": "ultra-fast free tier"},
]
HF_VIDEO_MODELS = [
    {"id": "wan-2.2", "label": "Wan 2.2", "note": "generates motion from a FLUX starting frame, up to 5 s",
     "space": "https://zerogpu-aoti-wan2-2-fp8da-aoti-faster.hf.space", "max_seconds": 5},
    {"id": "ltx-video", "label": "LTX-Video", "note": "fastest - straight from text, up to 8 s, about 20 s",
     "space": "https://lightricks-ltx-video-distilled.hf.space", "max_seconds": 8},
]
LTX_SIZES = {"16:9": (768, 448), "9:16": (448, 768), "1:1": (576, 576)}

SIZES = {"16:9": (1344, 768), "9:16": (768, 1344), "1:1": (1024, 1024), "4:3": (1152, 896), "3:4": (896, 1152)}



def _app_version() -> str:
    """This build's version, for services that ask who is calling."""
    from app.updates import APP_VERSION
    return APP_VERSION


def _key(env: str) -> str:
    return "".join((os.getenv(env) or "").split())


def nvidia_key() -> str:
    return _key("NVIDIA_API_KEY")


def huggingface_key() -> str:
    return _key("HUGGINGFACE_API_KEY")


def cloudflare_credentials() -> tuple[str, str]:
    """Return (account_id, api_token) for optional Cloudflare Workers AI."""
    acct = _key("CLOUDFLARE_ACCOUNT_ID")
    token = _key("CLOUDFLARE_API_TOKEN")
    if ":" in token:
        left, right = token.split(":", 1)
        return (acct or left.strip()), right.strip()
    return acct, token


def providers(kind: str) -> List[Dict]:
    """What can make an image (or a video) here, best first, with live quota status."""
    listed: List[Dict] = []
    if kind == "image":
        from app.local_media import provider as local_provider
        local = local_provider()
        if local:
            listed.append({**local, "status": "ready", "status_detail": ""})
        nv_ready = bool(nvidia_key())
        nv_q = media_quota_status("nvidia") if nv_ready else {"status": "key_needed", "status_detail": ""}
        listed.append({
            "id": "nvidia", "label": "NVIDIA", "ready": nv_ready, "cost": "free",
            "why": "" if nv_ready else "Needs your NVIDIA key (free, no card) - the same one chat can use.",
            "key_url": "https://build.nvidia.com/", "key_provider": "nvidia",
            "billing_url": _BILLING_URLS["nvidia"],
            **nv_q,
            "models": [{"id": "black-forest-labs/flux.1-dev", "label": "FLUX.1-dev",
                        "note": "best quality, about 10 s"}],
        })
        cf_acct, cf_tok = cloudflare_credentials()
        if cf_acct and cf_tok:
            cf_q = media_quota_status("cloudflare")
            listed.append({
                "id": "cloudflare", "label": "Cloudflare", "ready": True, "cost": "free",
                "why": "", "key_url": "https://dash.cloudflare.com/", "key_provider": "cloudflare",
                "billing_url": _BILLING_URLS["cloudflare"],
                **cf_q,
                "models": [{k: m[k] for k in ("id", "label", "note")} for m in CLOUDFLARE_IMAGE_MODELS],
            })
        listed.append({
            "id": "aihorde", "label": "AI Horde", "ready": True, "cost": "free · no key",
            "why": "", "key_url": _BILLING_URLS["aihorde"], "key_provider": "",
            "billing_url": _BILLING_URLS["aihorde"],
            "status": "ready", "status_detail": "Free community GPUs — no API key, no credit card, no daily ZeroGPU cap.",
            "models": [{"id": "aihorde-flux-schnell", "label": "Community FLUX / SD",
                        "note": "community GPUs · availability and wait times vary"}],
        })
    hf_models = HF_IMAGE_MODELS if kind == "image" else HF_VIDEO_MODELS
    hf_q = media_quota_status("huggingface")
    listed.append({
        "id": "huggingface", "label": "Hugging Face", "ready": True, "cost": "free",
        "why": "", "key_url": HF_KEY_URL, "key_provider": "huggingface",
        "billing_url": _BILLING_URLS["huggingface"],
        "key_optional": True, "has_key": bool(huggingface_key()),
        **hf_q,
        "models": [{k: m[k] for k in ("id", "label", "note")} for m in hf_models],
    })
    if kind == "video":
        # Free on any PC, no quota: AI Horde pictures animated here (video/storyboard.py).
        listed.append({
            "id": "storyboard", "label": "Free · any PC", "ready": True, "cost": "free · no key · no limit",
            "why": "", "key_url": "", "key_provider": "", "billing_url": _BILLING_URLS["aihorde"],
            "status": "ready",
            "status_detail": "Scenes drawn by AI Horde's free community GPUs, animated on this computer. "
                              "Works on every PC with no GPU and no daily limit.",
            "models": [{"id": "storyboard", "label": "Storyboard", "note": "pictures in motion · 4-30 s"}],
        })
    # Prefer FLUX prompt adherence before the community fallback.
    if kind == "image":
        listed[-2], listed[-1] = listed[-1], listed[-2]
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
#: number of steps (FLUX.1-dev takes up to 50); FLUX.1-schnell on Hugging Face takes 4 or 8, so
#: Quality there asks it to enhance the prompt.
QUALITY_STEPS = {"speed": 16, "standard": 28, "quality": 50}


def _aihorde_image(prompt: str, aspect: str, out_path: str, note: Callable[[str], None], should_stop: Optional[Callable[[], bool]], seed: int, used: tuple = ("aihorde", "aihorde-flux-schnell")) -> Dict:
    # SDXL photoreal models at a real size with faces restored: at 576x320
    # with whatever model the volunteers had, faces came out blurred and
    # crooked (owner's screenshot, 2026-11-23). Anonymous requests above a
    # work budget are refused when the Horde is busy ("KudosUpfront"), so the
    # request steps down in size and steps instead of failing.
    headers = {"apikey": "0000000000", "Client-Agent": "SMARAN.AI:%s:app" % _app_version()}
    sizes = {"16:9": [(1024, 576), (896, 512), (768, 448)], "9:16": [(576, 1024), (512, 896), (448, 768)]}
    ladder = list(zip(sizes.get(aspect, [(832, 832), (768, 768), (640, 640)]), (26, 22, 20)))
    negative = ("blurry, out of focus, deformed face, asymmetric eyes, crossed eyes, extra fingers, malformed hands, "
                "extra limbs, cartoon, anime, illustration, painting, toy, plastic, low quality, oversaturated, "
                "distorted, watermark, text")
    sub = None
    for (hw, hh), steps in ladder:
        sub = httpx.post("https://aihorde.net/api/v2/generate/async", headers=headers, json={
            "prompt": f"{prompt[:850]} ### {negative}",
            "params": {"steps": steps, "cfg_scale": 6, "karras": True, "width": hw, "height": hh, "n": 1,
                       "sampler_name": "k_dpmpp_2m", "post_processing": ["CodeFormers"], "facefixer_strength": 0.75},
            "models": ["Juggernaut XL", "DreamShaper XL", "SDXL 1.0"],
            "nsfw": False, "censor_nsfw": True,
        }, timeout=30)
        if sub.status_code in (200, 202):
            break
        if "KudosUpfront" not in sub.text:
            break
    if sub is None or sub.status_code not in (200, 202):
        detail = ""
        try:
            detail = sub.json().get("message", "")[:160]
        except Exception:  # noqa: BLE001
            pass
        raise CloudMediaError(f"AI Horde is busy ({getattr(sub, 'status_code', '?')}). {detail}".strip())
    job_id = sub.json().get("id")
    if not job_id:
        raise CloudMediaError("AI Horde did not start a job.")
    for _ in range(200):          # up to 5 minutes: SDXL + face restoration on volunteer GPUs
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
            path = _as_png(path)
            return {"path": path, "width": hw, "height": hh, "seed": seed,
                    "used": used}
        if chk.get("wait_time") or chk.get("queue_position"):
            # Its own estimate ran to ~700 s while pictures came back in under
            # a minute (2026-11-22): the time actually waited is said instead.
            waited = int((_ + 1) * 1.5)
            note(f"In AI Horde's free queue - {waited} s so far…")
    raise CloudMediaError("AI Horde timed out.")


def generate_image(provider: str, model: str, prompt: str, aspect: str, out_path: str,
                   note: Callable[[str], None], quality: str = "standard", allow_watermark: bool = False, image_size: str = "1K", should_stop: Optional[Callable[[], bool]] = None, reference_path=None, reference_strength=.3) -> Dict:
    _check_stopped(should_stop)
    if provider == 'local':
        from app.local_media import generate_image as local_image
        return local_image(model,prompt,aspect,out_path,note,quality,random.randint(1,2**31-1),should_stop,reference_path,reference_strength)
    if reference_path:
        raise CloudMediaError('Reference photos stay on this PC. Choose the local image engine.',retryable=False)
    from app import realism
    original_prompt = prompt
    prompt = realism.enrich(prompt)
    if provider == "gemini":
        result = _gemini_image(model, prompt, aspect, out_path, note, image_size)
        _check_stopped(should_stop)
        clear_media_quota("gemini")
        return result
    width, height = SIZES.get(aspect or "1:1", SIZES["1:1"])
    seed = random.randint(1, 2 ** 31 - 1)
    # FLUX takes no negative prompt; a "Negative prompt:"
    # section left in would be drawn.
    from app.prompt_fit import split_negative
    prompt, theirs = split_negative(prompt)
    if theirs:
        note("Left the \"Negative prompt\" part out - this model has no way to keep things out, "
             "and it would have drawn them.")
    if provider == "aihorde":
        note("Making it on AI Horde (free community GPUs, no key)…")
        return _aihorde_image(prompt, aspect, out_path, note, should_stop, seed)
    if provider == "cloudflare":
        return _cloudflare_image(model, prompt, aspect, out_path, note, quality, should_stop)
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
                res = media_router._nvidia_image(entry, prompt, width, height, seed, out_path, note,
                    **({'should_stop': should_stop} if should_stop is not None else {}))
                clear_media_quota("nvidia")
                return res
            except media_router._SourceFailed as exc:  # noqa: SLF001
                _check_stopped(should_stop)
                if exc.status in (502, 503, 504) and attempt < len(waits):
                    note("NVIDIA was busy; trying again…")
                    _cancel_wait(waits[attempt], should_stop)
                    continue
                if exc.status in (402, 429):
                    record_media_quota("nvidia", "no_credit" if exc.status == 402 else "quota_used", str(exc))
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
        by_id = {m["id"]: m for m in HF_IMAGE_MODELS}
        if quality == "speed" or model == "flux-1-schnell":
            order = ["flux-1-schnell"]
        elif model in by_id:
            order = [model] + [m for m in ("flux-1-krea-dev", "flux-1-dev", "flux-1-schnell") if m != model]
        else:
            order = ["flux-1-krea-dev", "flux-1-dev", "flux-1-schnell"]
        last = None
        for mid in order:
            entry = by_id[mid]
            label = entry["label"]
            note(f"Making it with {label} on Hugging Face (free, no watermark)…")
            if mid == "flux-1-schnell":
                args = [prompt[:1500], seed, True, width, height, 4 if quality != "quality" else 8]
            else:
                args = [prompt[:1500], seed, True, width, height, entry["guidance"], entry["steps"] + (12 if quality == "quality" else 0)]
            try:
                found = _gradio(entry["space"], "infer", args, should_stop, label)
                _check_stopped(should_stop)
                ext = ".webp" if ".webp" in found["url"].lower() else ".png"
                path = os.path.splitext(out_path)[0] + ext
                _download(found["url"], path, label)
                path = _as_png(path)
                clear_media_quota("huggingface")
                return {"path": path, "width": width, "height": height, "seed": seed,
                        "used": ("huggingface", mid)}
            except CloudMediaError as exc:
                if (should_stop and should_stop()) or str(exc) == "Stopped.":
                    raise
                last = exc
                note("%s Trying the next free model…" % (str(exc).split(". ")[0].rstrip(".") + "."))
        from app import realism
        if realism.needs_strong_model(original_prompt):
            # Owner, 2026-11-23: no blurred or crooked faces, ever. Say so
            # honestly instead of handing over a poor picture.
            raise CloudMediaError(
                "The free photoreal models (FLUX Krea / FLUX.1-dev) are busy or out of shared GPU time, and the backup "
                "engine draws people, animals and machines poorly, so no picture was made. Add a free Hugging Face "
                "token (huggingface.co/settings/tokens) or a free NVIDIA key in Settings > AI Provider, or try again later.")
        note("%s Making it on the free AI Horde instead (no watermark)…" % (str(last).split(". ")[0].rstrip(".") + "."))
        return _aihorde_image(prompt, aspect, out_path, note, should_stop, seed, used=("huggingface", "ai-horde-fallback"))
    raise CloudMediaError("Choose where to make it.")


def _cloudflare_image(model: str, prompt: str, aspect: str, out_path: str,
                      note: Callable[[str], None], quality: str,
                      should_stop: Optional[Callable[[], bool]] = None) -> Dict:
    """Optional Cloudflare Workers AI free-tier image generation (FLUX.1-schnell / SDXL-Lightning)."""
    import base64
    import io
    from PIL import Image

    _check_stopped(should_stop)
    account_id, token = cloudflare_credentials()
    if not account_id or not token:
        raise CloudMediaError("Add your Cloudflare Account ID:Token first.", retryable=False)

    chosen_model = model if any(m["id"] == model for m in CLOUDFLARE_IMAGE_MODELS) else CLOUDFLARE_IMAGE_MODELS[0]["id"]
    width, height = SIZES.get(aspect or "1:1", SIZES["1:1"])
    note(f"Making it on Cloudflare Workers AI ({chosen_model.split('/')[-1]})…")

    payload = {"prompt": prompt[:1500]}
    if "flux" in chosen_model:
        payload["num_steps"] = 4 if quality != "quality" else 8
    else:
        payload.update({"width": width, "height": height})

    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{chosen_model}"
    try:
        resp = httpx.post(url, headers={"Authorization": f"Bearer {token}"}, json=payload, timeout=120)
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError("Could not reach Cloudflare Workers AI - check your internet connection.") from exc

    _check_stopped(should_stop)
    if resp.status_code != 200:
        msg = _describe(resp.status_code, "Cloudflare", resp.text)
        if resp.status_code in (402, 429):
            record_media_quota("cloudflare", "no_credit" if resp.status_code == 402 else "quota_used", msg)
        elif resp.status_code in (401, 403):
            record_media_quota("cloudflare", "refused", msg)
        raise CloudMediaError(msg, retryable=resp.status_code >= 500, status=resp.status_code)

    ctype = (resp.headers.get("content-type") or "").lower()
    if "application/json" in ctype:
        data = resp.json()
        encoded = ((data.get("result") or {}).get("image")) or ""
        if not encoded:
            raise CloudMediaError("Cloudflare returned no image.")
        raw = base64.b64decode(encoded)
    else:
        raw = resp.content

    if len(raw) < 200:
        raise CloudMediaError("Cloudflare returned an empty image.")

    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.convert("RGB").save(out_path, format="PNG")
            w_out, h_out = img.size
    except Exception as exc:  # noqa: BLE001
        raise CloudMediaError("Cloudflare returned unreadable image data.") from exc

    clear_media_quota("cloudflare")
    return {"path": out_path, "width": w_out, "height": h_out, "used": ("cloudflare", chosen_model)}


def _as_png(path: str) -> str:
    """A WebP picture saved again as PNG; anything else is left as it is.

    FLUX on Hugging Face and AI Horde both answer with WebP. The picture
    library, the Drive and the file route keep PNG and JPEG only, so every
    free picture was made and then refused as "an unexpected file path"
    (found 2026-11-15). Returns the path the picture is at now."""
    if not path.lower().endswith(".webp"):
        return path
    from PIL import Image
    target = os.path.splitext(path)[0] + ".png"
    try:
        with Image.open(path) as picture:
            picture.save(target, "PNG")
    except Exception as exc:  # noqa: BLE001 - not a picture at all
        raise CloudMediaError("The picture that came back could not be read.") from exc
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    return target


def _hf_headers() -> Dict[str, str]:
    headers = {"User-Agent": "SMARAN.AI (+https://smaran-ai-os.vercel.app)"}
    if huggingface_key():
        headers["Authorization"] = f"Bearer {huggingface_key()}"
    return headers


def _gradio(space: str, endpoint: str, data: list, should_stop: Callable[[], bool], label: str) -> Dict:
    """Run one call on a public Gradio Space and return its output file."""
    _check_stopped(should_stop)
    api = f"{space}/gradio_api"
    try:
        started = httpx.post(f"{api}/call/{endpoint}", json={"data": data}, headers=_hf_headers(), timeout=60)
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError(f"Could not reach {label} on Hugging Face - check the internet connection.") from exc
    if started.status_code != 200:
        raise CloudMediaError(_describe(started.status_code, f"{label} (Hugging Face)", started.text))
    try:
        response = started.json()
        event_id = response.get("event_id") if isinstance(response, dict) else None
    except ValueError as exc:
        raise CloudMediaError(f"{label} returned an invalid job response.") from exc
    if not isinstance(event_id, str) or not event_id or not event_id.replace("-", "").isalnum():
        raise CloudMediaError(f"{label} did not return a job ID.")
    _check_stopped(should_stop)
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
                _check_stopped(should_stop)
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
                    try:
                        results = json.loads(payload)
                    except ValueError as exc:
                        raise CloudMediaError(f"{label} returned an invalid result.") from exc
                    result = results[0] if isinstance(results, list) and results else None
                    found = result.get("video") if isinstance(result, dict) and "video" in result else result
                    if not isinstance(found, dict) or not isinstance(found.get("url"), str) or not found["url"]:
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
        msg = f"{label}: today's free GPU time on Hugging Face is used up. {text[:200]}{hint}".strip()
        record_media_quota("huggingface", "quota_used", msg)
        return msg
    if not text:
        # A null provider error also occurs during outages. Only mark quota
        # exhausted when the upstream response actually identifies quota.
        hint = ("" if huggingface_key() else
                " Without a token everyone on the internet shares one small free allowance, which runs out most "
                "days - a free Hugging Face token (Settings -> AI Provider) gives you your own and the photoreal models.")
        return (f"{label} on Hugging Face could not finish and did not supply a reason. "
                f"The Space may be busy, unavailable, or out of free GPU time.{hint}")
    return f"{label} on Hugging Face: {text[:300]}"


def _download(url: str, out_path: str, label: str) -> None:
    from urllib.parse import urlparse
    host = (urlparse(url).hostname or "").lower()
    is_hf = host == "huggingface.co" or host.endswith((".huggingface.co", ".hf.space"))
    headers = _hf_headers() if is_hf else {"User-Agent": "SMARAN.AI (+https://smaran-ai-os.vercel.app)"}
    try:
        response = httpx.get(url, headers=headers, timeout=120, follow_redirects=True)
    except (httpx.TransportError, OSError) as exc:
        raise CloudMediaError(f"{label} made it but the download dropped - try again.") from exc
    if response.status_code != 200 or len(response.content) < 1000:
        raise CloudMediaError(f"{label} made it but it could not be downloaded ({response.status_code}).")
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
             should_stop: Callable[[], bool], aspect: str = "") -> Dict:
    """A picture made to move: Wan 2.2, or LTX-Video's image-to-video."""
    _check_stopped(should_stop)
    remote = _upload(entry["space"], picture, entry["label"])
    frame = {"path": remote, "meta": {"_type": "gradio.FileData"}}
    if entry["id"] == "ltx-video":
        width, height = LTX_SIZES.get(aspect, (704, 512))
        return _gradio(entry["space"], "image_to_video",
                       [prompt[:1500], negative, frame, None, height, width, "image-to-video",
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
              note: Callable[[str], None], should_stop: Callable[[], bool],
              source_image: str = "") -> Dict:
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
    if source_image:
        note(f"Animating your starting image with {entry['label']}…")
        found = _animate(entry, source_image, prompt, seconds, negative, should_stop, aspect=aspect)
    elif entry["id"] == "ltx-video":
        width, height = LTX_SIZES.get(aspect or "16:9", LTX_SIZES["16:9"])
        note(f"Making it with {entry['label']} on Hugging Face (free)…")
        found = _gradio(entry["space"], "text_to_video",
                        [prompt[:1500], negative, None, None, height, width, "text-to-video",
                         seconds, 9, 42, True, 1, True], should_stop, entry["label"])
    else:
        # Wan 2.2 brings a picture to life, so the picture comes first - FLUX
        # on the free NVIDIA key, or FLUX.1-schnell on Hugging Face without one.
        note("Painting the first frame (FLUX, free)…")
        start = os.path.splitext(out_path)[0] + "-start.png"
        try:
            made = None
            if nvidia_key():
                try:
                    made = generate_image("nvidia", "black-forest-labs/flux.1-dev", prompt, aspect or "16:9",
                                          start, note, should_stop=should_stop)
                except CloudMediaError as exc:
                    _check_stopped(should_stop)
                    note(f"{exc} Painting it with FLUX.1 Krea instead…")
            if made is None:
                made = generate_image("huggingface", "flux-1-krea-dev", prompt, aspect or "16:9",
                                      start, note, should_stop=should_stop)
            note(f"Bringing it to life with {entry['label']} on Hugging Face (free) - about a minute…")
            found = _animate(entry, made["path"], prompt, seconds, negative, should_stop)
        finally:
            try:
                os.remove(start)
            except FileNotFoundError:
                pass
    _check_stopped(should_stop)
    note("Saving the video here…")
    _download(found["url"], out_path, entry["label"])
    with open(out_path, "rb") as handle:
        is_mp4 = handle.read(8)[4:8] == b"ftyp"
    if not is_mp4:
        os.remove(out_path)
        raise CloudMediaError(f"{entry['label']} returned a file that is not an MP4 video.")
    clear_media_quota("huggingface")
    return {"path": out_path, "model": entry["id"]}


def generate_video(provider: str, model: str, prompt: str, aspect: str, duration: Optional[int],
                   out_path: str, note: Callable[[str], None],
                   should_stop: Callable[[], bool] = lambda: False, resolution: str = "720p",
                   source_image: str = "", enhance_prompt: bool = False,
                   research: Optional[List[Dict]] = None,
                   on_progress: Optional[Callable[[int, int, str], None]] = None) -> Dict:
    _check_stopped(should_stop)
    # The same photographic guidance as pictures (app/realism.py): real
    # anatomy and motion for people and animals, real machines, not toys.
    # Storyboard scenes are pictures, made through generate_image, which adds it.
    # (Google Veo is left as written: it is photoreal already and may carry dialogue.)
    if provider == "huggingface":
        from app import realism
        prompt = realism.enrich(prompt)
    if provider == "storyboard":
        from app.video import storyboard
        if source_image:
            return storyboard.animate_photo(
                source_image, prompt, aspect, duration, out_path, note, should_stop,
                resolution=resolution or "1080p", on_progress=on_progress,
            )
        return storyboard.generate(
            prompt, aspect, duration, out_path, note, should_stop,
            resolution=resolution or "720p", enhance_prompt=enhance_prompt,
            research=research, on_progress=on_progress,
        )
    if provider == "gemini":
        return _gemini_video(model, prompt, aspect, duration, out_path, note, should_stop, resolution)
    if provider == "huggingface":
        chosen = next((entry for entry in HF_VIDEO_MODELS if entry["id"] == model), HF_VIDEO_MODELS[0])
        try:
            return _hf_video(chosen["id"], prompt, aspect, duration, out_path, note, should_stop, **({"source_image": source_image} if source_image else {}))
        except CloudMediaError as exc:
            if not exc.retryable or should_stop() or str(exc) == "Stopped.":
                raise
            alternate = next(entry for entry in HF_VIDEO_MODELS if entry["id"] != chosen["id"])
            note(f"{exc} Trying {alternate['label']} instead (free)…")
            return _hf_video(alternate["id"], prompt, aspect, duration, out_path, note, should_stop, **({"source_image": source_image} if source_image else {}))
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
        msg = messages.get(response.status_code, "Google generation failed. Please retry later.")
        if response.status_code in (429, 402):
            record_media_quota("gemini", "no_credit" if response.status_code == 402 else "quota_used", msg)
        elif response.status_code in (401, 403):
            record_media_quota("gemini", "refused", msg)
        raise CloudMediaError(msg, retryable=response.status_code >= 500, status=response.status_code)
    clear_media_quota("gemini")
    return response.json()

def _gemini_image(model, prompt, aspect, out_path, note, image_size):
    if model != "gemini-3.1-flash-image":
        raise CloudMediaError("Choose a supported Gemini image model.")
    key = _key("GEMINI_API_KEY")
    if not key: raise CloudMediaError("Add your Gemini API key first.")
    note("Generating with Google Gemini Image; API billing applies. No free fallback is used.")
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
