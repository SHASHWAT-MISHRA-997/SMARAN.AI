"""Looking at the screen and answering a question about it.

"What's on my screen?" needs a model that can see. The first choice is a local
one (Ollama with llava, moondream, gemma3 ...): the screenshot never leaves the
machine. Without one, the question used to end in "install llava" even on a
machine with a working Gemini or OpenAI key - so the providers already set up
in Settings are tried next, and the answer says which model looked, because a
screenshot sent to a provider has left the machine.

Only ever run because someone asked about their screen. Nothing here captures
anything on its own.
"""
from __future__ import annotations

import base64
import io
import logging
from typing import Optional

import httpx

from app.config import settings
from app import site_builder

log = logging.getLogger(__name__)

LOCAL_VISION_HINTS = ("llava", "vl", "vision", "moondream", "bakllava", "minicpm-v", "gemma3")

#: For each provider, substrings of model ids that accept images, best first.
#: Matched against what the provider lists for this key, never assumed.
CLOUD_VISION = {
    "anthropic": ("claude-sonnet", "claude-haiku", "claude-opus", "claude-3"),
    "openai": ("gpt-4.1-mini", "gpt-4o-mini", "gpt-5-mini", "gpt-4.1", "gpt-4o", "gpt-5"),
    "gemini": ("flash-lite", "flash"),
    # OpenRouter's free vision models first: the others are billed to the key.
    "openrouter": ("google/gemma-4", "nemotron-3-nano-omni", "google/gemini-2.5-flash", "google/gemini",
                   "openai/gpt-4o-mini", "meta-llama/llama-4", "qwen/qwen2.5-vl"),

    "groq": ("llama-4-scout", "llama-4-maverick"),

    # On the NVIDIA key's free credits. Listed by NVIDIA for this key and
    # tested with a picture (27 Sep 2026).
    "nvidia": ("llama-4-maverick", "gemma-4", "llama-3.2-90b-vision", "llama-3.2-11b-vision"),
}
#: Listed next to vision models and never able to answer about a picture.
_NOT_FOR_SEEING = ("embed", "tts", "audio", "image-generation", "flash-image", "imagen", "live", "transcribe",
                   "whisper", "moderation", "search", "realtime", "dall-e")

SYSTEM = ("You are looking at a screenshot of the user's computer screen, taken just now. "
          "Answer their question about it directly and briefly - two or three sentences "
          "unless they ask for detail - in the language they asked in. Say what you can "
          "actually see; if something is too small or unclear to read, say so rather than guess.")

# 45 s, not 120: NVIDIA's vision models hung to the full limit twice in a row
# on the owner's PC (2026-10-10) - one Whole-computer step waiting four
# minutes - while the slowest Gemini answer measured that day was 18 s.
_TIMEOUT = httpx.Timeout(45.0, connect=10.0)


def shrink(png_b64: str, max_width: int = 1600) -> tuple[str, str]:
    """A smaller JPEG of the screenshot: (base64, mime type).

    A 4K screen as PNG is several megabytes of base64 - slow to send and over
    some providers' limits. Text stays legible at 1600 px wide.
    """
    try:
        from PIL import Image

        image = Image.open(io.BytesIO(base64.b64decode(png_b64)))
        if image.width > max_width:
            image = image.resize((max_width, round(image.height * max_width / image.width)))
        out = io.BytesIO()
        image.convert("RGB").save(out, format="JPEG", quality=82)
        return base64.b64encode(out.getvalue()).decode("ascii"), "image/jpeg"
    except Exception:  # Pillow missing or an unreadable image: send it as it is
        return png_b64, "image/png"


def pick_cloud_models(provider: str, model_ids: list[str], limit: int = 2) -> list[str]:
    """This provider's models that can see, best first."""
    usable = [m for m in model_ids if not any(bad in m.lower() for bad in _NOT_FOR_SEEING)]
    picked: list[str] = []
    for hint in CLOUD_VISION.get(provider, ()):
        # Free first (OpenRouter marks them ":free"), then the newer version.
        for model in sorted(usable, key=lambda m: (not m.endswith(":free"), -site_builder._version_of(m), m)):
            if hint.lower() in model.lower() and model not in picked:
                picked.append(model)
    return picked[:limit]


_MODEL_LISTS: dict = {}
_MODEL_LIST_TTL = 600.0


def _models_of(provider: str, key: str) -> tuple[list[str], str]:
    """The provider's model list, kept for ten minutes. Asked afresh on every
    look, it cost almost a second per Whole-computer step. Only a list that
    came back is kept; a failure is asked again next time."""
    import hashlib
    import time
    slot = (provider, hashlib.sha256(key.encode()).hexdigest())
    kept = _MODEL_LISTS.get(slot)
    if kept and time.monotonic() - kept[0] < _MODEL_LIST_TTL:
        return kept[1], ""
    model_ids, problem = site_builder._list_models(provider, key)
    if model_ids:
        _MODEL_LISTS[slot] = (time.monotonic(), model_ids)
    return model_ids, problem


def _local_model() -> Optional[str]:
    from app import local_engine
    # Ollama not running: say so at once instead of after Windows' 2 s
    # refused-connection wait, on every screen question.
    if not local_engine.reachable(settings.OLLAMA_URL):
        return None
    try:
        with httpx.Client(timeout=3.0) as client:
            tags = client.get(f"{settings.OLLAMA_URL.rstrip('/')}/api/tags").json()
    except Exception:
        return None
    names = [m.get("name", "") for m in (tags.get("models") or [])]
    # Ollama says what each model can do. Guessing from the name missed
    # gemma4:12b - it sees, and the owner had it installed - and the screen
    # question ended in "install llava". The names are only the fallback for an
    # Ollama too old to report capabilities.
    for name in names:
        try:
            with httpx.Client(timeout=3.0) as client:
                shown = client.post(f"{settings.OLLAMA_URL.rstrip('/')}/api/show", json={"model": name}).json()
        except Exception:
            continue
        if "vision" in (shown.get("capabilities") or []):
            return name
    return next((n for n in names if any(h in n.lower() for h in LOCAL_VISION_HINTS)), None)


#: How long a local model stays loaded after a look. Ollama's own default is
#: five minutes, and loading qwen2.5vl:3b again took 21 s on the owner's
#: RTX 2060 - every camera question after a short pause paid that again.
_KEEP_LOADED = "30m"

#: The wait for a local answer when a cloud model could answer instead. The
#: owner's local model answered in 1.5 s loaded, 21 s cold, and 223 s with
#: LM Studio holding the same 6 GB card (2026-12-11) - the camera question
#: died waiting while a working Gemini key was never asked.
_LOCAL_WAIT_WITH_FALLBACK = 30.0
#: Nothing else to ask: wait as long as it takes.
_LOCAL_WAIT_ALONE = 300.0
#: After a local look runs out of time, how long to go straight to the cloud.
_SLOW_LOCAL_PAUSE = 600.0
_local_slow_until = 0.0


def _ask_local(model: str, question: str, png_b64: str, wait: float = _LOCAL_WAIT_ALONE) -> tuple[str, str]:
    try:
        with httpx.Client(timeout=httpx.Timeout(wait, connect=5.0)) as client:
            response = client.post(f"{settings.OLLAMA_URL.rstrip('/')}/api/chat", json={
                "model": model,
                "messages": [{"role": "system", "content": SYSTEM},
                             {"role": "user", "content": question, "images": [png_b64]}],
                "stream": False,
                "keep_alive": _KEEP_LOADED,
            })
        if response.status_code != 200:
            return "", f"{model} answered HTTP {response.status_code}"
        return ((response.json().get("message") or {}).get("content") or "").strip(), ""
    except httpx.TimeoutException:
        return "", f"{model} gave no answer within {int(wait)} s"
    except Exception as exc:
        return "", f"{model} could not be reached ({str(exc)[:60]})"


def warm() -> dict:
    """Load the local vision model now, before the first picture.

    Called when a camera opens: the model loads while the person points the
    camera, instead of after they ask. Cheap when it is already loaded."""
    model = _local_model()
    if not model:
        return {"model": "", "loaded": False}
    try:
        with httpx.Client(timeout=httpx.Timeout(120.0, connect=5.0)) as client:
            response = client.post(f"{settings.OLLAMA_URL.rstrip('/')}/api/generate",
                                   json={"model": model, "keep_alive": _KEEP_LOADED})
        return {"model": model, "loaded": response.status_code == 200}
    except Exception as exc:  # noqa: BLE001 - only a head start; ask() still works
        log.info("vision warm-up failed: %s", exc)
        return {"model": model, "loaded": False}


def _cloud_options() -> list[tuple[str, str]]:
    """(provider, key) for every provider with a key that has vision models."""
    found = []
    for provider, env_name in site_builder.PROVIDER_ORDER:
        if provider not in CLOUD_VISION:
            continue
        key = site_builder._key_for(env_name)
        if key:
            found.append((provider, key))
    return found


def _ask_cloud(provider: str, model: str, key: str, question: str,
               image_b64: str, mime: str) -> tuple[str, str]:
    endpoint = site_builder._ENDPOINTS[provider]
    try:
        with httpx.Client(timeout=_TIMEOUT) as client:
            if provider == "gemini":
                response = client.post(
                    f"{endpoint}/models/{model}:generateContent",
                    params={"key": key},
                    json={"systemInstruction": {"parts": [{"text": SYSTEM}]},
                          "contents": [{"role": "user", "parts": [
                              {"inline_data": {"mime_type": mime, "data": image_b64}},
                              {"text": question}]}]})
                if response.status_code != 200:
                    return "", f"HTTP {response.status_code}"
                parts = ((response.json().get("candidates") or [{}])[0]
                         .get("content", {}).get("parts") or [])
                return "".join(p.get("text", "") for p in parts).strip(), ""
            if provider == "anthropic":
                response = client.post(
                    f"{endpoint}/messages",
                    headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                    json={"model": model, "max_tokens": 800, "system": SYSTEM,
                          "messages": [{"role": "user", "content": [
                              {"type": "image", "source": {"type": "base64", "media_type": mime,
                                                           "data": image_b64}},
                              {"type": "text", "text": question}]}]})
                if response.status_code != 200:
                    return "", f"HTTP {response.status_code}"
                blocks = response.json().get("content") or []
                return "".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip(), ""
            headers = {"Authorization": f"Bearer {key}"}
            if provider == "openrouter":
                headers.update({"HTTP-Referer": "http://localhost:3003", "X-Title": "SMARAN.AI"})
            response = client.post(
                f"{endpoint}/chat/completions", headers=headers,
                json={"model": model, "max_tokens": 800,
                      "messages": [{"role": "system", "content": SYSTEM},
                                   {"role": "user", "content": [
                                       {"type": "image_url",
                                        "image_url": {"url": f"data:{mime};base64,{image_b64}"}},
                                       {"type": "text", "text": question}]}]})
            if response.status_code != 200:
                return "", f"HTTP {response.status_code}"
            choice = (response.json().get("choices") or [{}])[0]
            return ((choice.get("message") or {}).get("content") or "").strip(), ""
    except Exception as exc:
        return "", f"could not be reached ({str(exc)[:60]})"


def look(question: str, monitor_at=None) -> dict:
    """Screenshot now and ask(). Shared by typing, voice and the screen buddy.

    Adds the screenshot's "width" and "height" (physical pixels) to the result.
    """
    from app.desktop_agent import DesktopAgent

    shot = DesktopAgent._action_take_screenshot({"monitor_at": monitor_at} if monitor_at else {})
    if not shot.get("success") or not shot.get("screenshot_base64"):
        return {"error": "The screen could not be captured: %s" % shot.get("error", "unknown reason")}
    result = ask(question, shot["screenshot_base64"])
    result.update(width=int(shot.get("width") or 0), height=int(shot.get("height") or 0),
                  left=int(shot.get("left") or 0), top=int(shot.get("top") or 0))
    return result


DESCRIBE = ("Describe this picture for someone who cannot see it: what it shows, people, objects, "
            "colours and setting. Then copy out any text in it exactly, under the heading 'Text:'. "
            "Say only what is visible; do not guess.")


def describe(image_b64: str) -> str:
    """What a picture shows, and its text - for a picture attached to a chat
    or a frame of a video. Uses the same models as looking at the screen (a
    local one first, then a cloud key), so it works wherever that does.
    Raises ValueError, with the reason, when no model could see it."""
    result = ask(DESCRIBE, image_b64)
    if result.get("answer"):
        return result["answer"].strip()
    raise ValueError(result.get("error") or "No model that can see pictures is set up.")


def ask(question: str, png_b64: str) -> dict:
    """Answer `question` about the screenshot.

    Returns {"answer", "model", "where"} on success - `where` is "local" or the
    provider - or {"error"} saying what to set up.
    """
    import time
    global _local_slow_until
    cloud = _cloud_options()
    local = _local_model()
    tried: list[str] = []
    # A local model that just ran out of time is skipped for a while when a
    # cloud model can answer: asking it again would only repeat the wait.
    if local and not (cloud and time.monotonic() < _local_slow_until):
        wait = _LOCAL_WAIT_WITH_FALLBACK if cloud else _LOCAL_WAIT_ALONE
        answer, problem = _ask_local(local, question, png_b64, wait)
        if answer:
            _local_slow_until = 0.0
            return {"answer": answer, "model": local, "where": "local"}
        log.info("local vision failed: %s", problem)
        tried.append(f"local/{local}: {problem}")
        if "no answer within" in problem:
            _local_slow_until = time.monotonic() + _SLOW_LOCAL_PAUSE

    image_b64, mime = shrink(png_b64)
    for provider, key in cloud:
        model_ids, problem = _models_of(provider, key)
        for model in pick_cloud_models(provider, model_ids):
            answer, problem = _ask_cloud(provider, model, key, question, image_b64, mime)
            if answer:
                return {"answer": answer, "model": model, "where": provider}
            tried.append(f"{provider}/{model}: {problem}")
        if not model_ids and problem:
            tried.append(f"{provider}: {problem}")

    if tried:
        return {"error": "No model could look at the screen - " + "; ".join(tried[:4]) + "."}
    return {"error": ("I can't see your screen yet: no model that can see is set up. "
                      "Install one in Model Hub (moondream is 1.7 GB, llava:7b 4.7 GB) to keep "
                      "screenshots on this computer, or add a Gemini or OpenAI key in Settings.")}
