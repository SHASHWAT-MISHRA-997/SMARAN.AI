"""SMARAN Gateway: one OpenAI-compatible API in front of every model you have.

The same idea as AI Fiesta's Mesh API, but running on this computer and free:
any tool that speaks the OpenAI API (an SDK, an editor plugin, a script) points
at ``http://127.0.0.1:<port>/v1`` with a SMARAN gateway key, and SMARAN picks
the model, moves on when one is down, and keeps score.

  GET  /v1/models              "auto", every local Ollama model, every cloud
                               model your saved keys reach
  POST /v1/chat/completions    OpenAI request and response shape; stream=true
                               is answered as server-sent events
  GET  /v1/routing/stats       per-model successes, failures, latency, cooldown

Routing, the Mesh features:
  * ``model: "auto"`` (or ``auto:code``, ``auto:reasoning``...) - the best model
    for the kind of work, from app.model_router.
  * automatic fallback - a model that errors, times out or is rate-limited is
    put in cooldown and the next one answers; failed attempts cost nothing.
  * retries on the next provider, not the same one: a refusal (bad key, no
    credit) rules that provider out for the request.
  * load balancing - candidates of equal standing are rotated, so one free
    provider's rate limit is not hit first every time.
  * observability - every response says how it was routed
    (X-Smaran-Routing-Model / -Attempts / -Fallback), and /v1/routing/stats
    has the running record.
  * a pinned model - name one (``groq/llama-3.3-70b-versatile``,
    ``ollama/qwen2.5-coder:7b``) and it goes first; send
    ``X-Smaran-Fallback: off`` to forbid substitutes.

Keys: made and revoked in Settings (``/api/gateway/keys``). Stored only as a
SHA-256 hash; the key itself is shown once. Each key is rate-limited.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import itertools
import json
import os
import re
import secrets
import threading
import time
import uuid
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app.companion import get_current_user_dep as _user
from app.config import settings

router = APIRouter(tags=["gateway"])

KEY_PREFIX = "smk_"
RATE_PER_MINUTE = 120
ATTEMPT_TIMEOUT_S = 90.0
MAX_ATTEMPTS = 6
_KEYS_FILE = os.path.join(settings.DATA_DIR, "gateway_keys.json")
_lock = threading.Lock()
_hits: Dict[str, List[float]] = {}
_turn = itertools.count()


# --- keys -------------------------------------------------------------------------

def _hash(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def _load_keys() -> List[dict]:
    try:
        with open(_KEYS_FILE, encoding="utf-8") as handle:
            rows = json.load(handle)
        return rows if isinstance(rows, list) else []
    except (OSError, ValueError):
        return []


def _save_keys(rows: List[dict]) -> None:
    os.makedirs(os.path.dirname(_KEYS_FILE), exist_ok=True)
    tmp = _KEYS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(rows, handle, indent=1)
    os.replace(tmp, _KEYS_FILE)


def _check_key(request: Request) -> dict:
    header = request.headers.get("authorization", "")
    key = header[7:].strip() if header.lower().startswith("bearer ") else request.headers.get("x-api-key", "").strip()
    if not key.startswith(KEY_PREFIX):
        raise HTTPException(status_code=401, detail={"code": "unauthorized",
                                                     "message": "Send a SMARAN gateway key: Authorization: Bearer smk_..."})
    digest = _hash(key)
    with _lock:
        rows = _load_keys()
        found = next((row for row in rows if hmac.compare_digest(row.get("hash", ""), digest)), None)
        if not found:
            raise HTTPException(status_code=401, detail={"code": "unauthorized", "message": "Unknown or revoked gateway key."})
        now = time.time()
        recent = [t for t in _hits.get(found["id"], []) if now - t < 60]
        if len(recent) >= RATE_PER_MINUTE:
            raise HTTPException(status_code=429, detail={"code": "rate_limit_exceeded",
                                                         "message": "%d requests per minute per key." % RATE_PER_MINUTE},
                                headers={"Retry-After": "10"})
        recent.append(now)
        _hits[found["id"]] = recent
        found["last_used"] = int(now)
        found["requests"] = int(found.get("requests", 0)) + 1
        _save_keys(rows)
    return found


class NewKey(BaseModel):
    name: str = Field("My gateway key", max_length=60)


@router.get("/api/gateway/keys")
def list_keys(_u=Depends(_user)):
    with _lock:
        return [{k: row.get(k) for k in ("id", "name", "hint", "created", "last_used", "requests")} for row in _load_keys()]


@router.post("/api/gateway/keys")
def create_key(body: NewKey, _u=Depends(_user)):
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    row = {"id": uuid.uuid4().hex[:12], "name": body.name.strip() or "Gateway key", "hash": _hash(key),
           "hint": key[:8] + "…" + key[-4:], "created": int(time.time()), "last_used": None, "requests": 0}
    with _lock:
        rows = _load_keys()
        if len(rows) >= 20:
            raise HTTPException(status_code=400, detail="At most 20 gateway keys. Revoke one first.")
        rows.append(row)
        _save_keys(rows)
    # The only time the key itself is ever returned.
    return {"key": key, **{k: row[k] for k in ("id", "name", "hint", "created")}}


@router.delete("/api/gateway/keys/{key_id}")
def revoke_key(key_id: str, _u=Depends(_user)):
    with _lock:
        rows = _load_keys()
        kept = [row for row in rows if row.get("id") != key_id]
        if len(kept) == len(rows):
            raise HTTPException(status_code=404, detail="No such key.")
        _save_keys(kept)
    return {"revoked": key_id}


# --- candidates --------------------------------------------------------------------

async def _candidates(task: str) -> List[dict]:
    """Cloud routes from saved keys (ranked by app.model_router) then local models."""
    from app import model_router
    from app.main import _auto_cloud_candidates, _auto_route_model, _installed_ollama_models

    try:
        cloud = await _auto_cloud_candidates(task)
    except Exception:  # noqa: BLE001
        cloud = []
    cloud = [c for c in cloud if not (c["provider"] == "openrouter" and c["model"] != "openrouter/free"
                                      and not c["model"].endswith(":free"))]
    ranked, _skipped = model_router.rank(cloud, task)
    try:
        installed = await asyncio.to_thread(_installed_ollama_models)
    except Exception:  # noqa: BLE001
        installed = []
    local = []
    best_local = _auto_route_model(task, installed) if installed else ""
    for name in ([best_local] if best_local else []) + [m for m in installed if m != best_local]:
        if model_router.usable_for_text(name) and not re.search(r"(:|-)cloud\b", name):
            local.append({"provider": "ollama", "model": name, "api_key": ""})
    return _balanced(ranked) + local


def _balanced(routes: List[dict]) -> List[dict]:
    """Rotate the top routes so equal ones share the load."""
    if len(routes) < 2:
        return routes
    head = min(3, len(routes))
    shift = next(_turn) % head
    top = routes[:head]
    return top[shift:] + top[:shift] + routes[head:]


def _split_model(name: str) -> Tuple[str, str]:
    """"groq/llama..." -> ("groq", "llama..."); "ollama/x" or a bare installed name -> ("ollama", x)."""
    from app.main import _CLOUD_PROVIDER_ENV_VARS
    provider, _, rest = (name or "").partition("/")
    if rest and (provider in _CLOUD_PROVIDER_ENV_VARS or provider in ("ollama", "local")):
        return ("ollama" if provider == "local" else provider), rest
    return "ollama", name


# --- the API ------------------------------------------------------------------------

class ChatRequest(BaseModel):
    model: str = "auto"
    messages: List[dict] = Field(..., min_length=1, max_length=400)
    stream: bool = False
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None


@router.get("/v1/models")
async def models(request: Request):
    _check_key(request)
    routes = await _candidates("chat")
    seen, data = set(), [{"id": "auto", "object": "model", "owned_by": "smaran", "is_free": True}]
    for route in routes:
        ident = "%s/%s" % (route["provider"], route["model"])
        if ident in seen:
            continue
        seen.add(ident)
        data.append({"id": ident, "object": "model", "owned_by": route["provider"],
                     "is_free": route["provider"] == "ollama" or route["model"].endswith(":free")})
    return {"object": "list", "data": data}


@router.get("/v1/routing/stats")
def stats(request: Request):
    _check_key(request)
    from app import model_router
    return {"models": model_router.report()}


def _clean_messages(messages: List[dict]) -> List[dict]:
    out = []
    for message in messages:
        role = str(message.get("role") or "user")
        if role not in ("system", "user", "assistant"):
            role = "user"
        content = message.get("content")
        if isinstance(content, list):   # OpenAI content parts: keep the text
            content = "\n".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
        out.append({"role": role, "content": str(content or "")[:200_000]})
    return out


def _resolve_pinned_key(provider: str, model: str, routes: List[dict]) -> str:
    if provider == "ollama":
        return ""
    exact = next((r.get("api_key", "") for r in routes if r["provider"] == provider and r["model"] == model and r.get("api_key")), "")
    if exact:
        return exact
    by_provider = next((r.get("api_key", "") for r in routes if r["provider"] == provider and r.get("api_key")), "")
    if by_provider:
        return by_provider
    from app.main import _CLOUD_PROVIDER_ENV_VARS
    env_name = _CLOUD_PROVIDER_ENV_VARS.get(provider, "")
    key = os.getenv(env_name, "").strip() if env_name else ""
    if not key and provider == "huggingface":
        key = os.getenv("HF_TOKEN", "").strip()
    return key


class GatewayTestRequest(BaseModel):
    model: str = "auto"
    prompt: str = Field(..., min_length=1, max_length=4000)
    allow_fallback: bool = True


async def _execute_completion(messages: List[dict], wanted: str, allow_fallback: bool = True) -> Tuple[str, str, int, float, List[str]]:
    from app import model_router
    from app.agent import models as backends

    prompt = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
    clean_wanted = (wanted or "auto").strip() or "auto"
    task = clean_wanted.split(":", 1)[1] if clean_wanted.startswith("auto:") else model_router.classify(prompt, "chat")
    routes = await _candidates(task)
    if not clean_wanted.startswith("auto"):
        provider, model = _split_model(clean_wanted)
        pinned_key = _resolve_pinned_key(provider, model, routes)
        if provider != "ollama" and not pinned_key:
            raise HTTPException(
                status_code=400,
                detail={"code": "missing_provider_key", "message": f"No API key configured for provider '{provider}'."},
            )
        pinned = {"provider": provider, "model": model, "api_key": pinned_key}
        routes = [pinned] + ([r for r in routes if (r["provider"], r["model"]) != (provider, model)] if allow_fallback else [])
    if not routes:
        raise HTTPException(status_code=503, detail={"code": "no_model_available",
                                                     "message": "No local model is installed and no provider key is saved."})

    attempts, failures, dead = 0, [], set()
    started = time.time()
    for route in routes:
        if attempts >= MAX_ATTEMPTS:
            break
        provider, model = route["provider"], route["model"]
        if provider in dead or (provider != "ollama" and model_router.blocked(provider, model) and len(routes) > 1):
            continue
        attempts += 1
        began = time.time()
        try:
            text = await asyncio.wait_for(
                backends.complete(messages, model=model, provider=provider, api_key=route.get("api_key", ""), attempts=1),
                timeout=ATTEMPT_TIMEOUT_S)
            if not (text or "").strip():
                raise RuntimeError("empty response")
        except asyncio.TimeoutError:
            model_router.record_failure(provider, model, kind="timeout", message="gateway timeout")
            failures.append("%s/%s: timed out" % (provider, model))
            continue
        except Exception as exc:  # noqa: BLE001 - the next model answers
            status = getattr(exc, "status", None)
            kind = model_router.record_failure(provider, model, status=status, message=str(exc))
            if kind in ("billing", "auth"):
                dead.add(provider)
            failures.append("%s/%s: %s" % (provider, model, str(exc)[:120]))
            continue
        model_router.record_success(provider, model, latency_ms=(time.time() - began) * 1000)
        served = "%s/%s" % (provider, model)
        return text, served, attempts, round(time.time() - started, 3), failures
    raise HTTPException(status_code=502, detail={"code": "all_routes_failed",
                                                 "message": "No model answered after %d attempts." % attempts,
                                                 "attempts": failures[:6]})


@router.get("/api/gateway/overview")
async def gateway_overview(_u=Depends(_user)):
    from app import model_router
    routes = await _candidates("chat")
    seen, model_rows = set(), [{"id": "auto", "object": "model", "owned_by": "smaran", "is_free": True}]
    for route in routes:
        ident = "%s/%s" % (route["provider"], route["model"])
        if ident in seen:
            continue
        seen.add(ident)
        model_rows.append({"id": ident, "object": "model", "owned_by": route["provider"],
                           "is_free": route["provider"] == "ollama" or route["model"].endswith(":free")})
    with _lock:
        key_rows = _load_keys()
    return {
        "online": True,
        "rate_limit_per_min": RATE_PER_MINUTE,
        "models": model_rows,
        "stats": model_router.report(),
        "keys_count": len(key_rows),
        "total_requests": sum(int(r.get("requests", 0) or 0) for r in key_rows),
    }


@router.post("/api/gateway/test")
async def gateway_test(body: GatewayTestRequest, _u=Depends(_user)):
    from app import model_router
    messages = [{"role": "user", "content": body.prompt.strip()}]
    text, served, attempts, elapsed_s, _failures = await _execute_completion(
        messages,
        body.model,
        allow_fallback=body.allow_fallback,
    )
    return {
        "ok": True,
        "model": served,
        "reply": text,
        "attempts": attempts,
        "fallback": attempts > 1,
        "latency_ms": round(elapsed_s * 1000),
        "stats": model_router.report(),
    }


@router.post("/v1/chat/completions")
async def chat(body: ChatRequest, request: Request):
    key = _check_key(request)
    messages = _clean_messages(body.messages)
    allow_fallback = request.headers.get("x-smaran-fallback", "on").lower() != "off"
    text, served, attempts, elapsed_s, _failures = await _execute_completion(
        messages,
        (body.model or "auto").strip(),
        allow_fallback=allow_fallback,
    )
    headers = {"X-Smaran-Routing-Model": served, "X-Smaran-Routing-Attempts": str(attempts),
               "X-Smaran-Routing-Fallback": "true" if attempts > 1 else "false",
               "X-Request-Id": "req_" + uuid.uuid4().hex[:16]}
    ident = "chatcmpl-" + uuid.uuid4().hex[:24]
    created = int(time.time())
    if body.stream:
        async def events():
            yield "data: %s\n\n" % json.dumps({"id": ident, "object": "chat.completion.chunk", "created": created,
                                               "model": served, "choices": [{"index": 0, "delta": {"role": "assistant"}}]})
            for start in range(0, len(text), 64):
                yield "data: %s\n\n" % json.dumps({"id": ident, "object": "chat.completion.chunk", "created": created,
                                                   "model": served, "choices": [{"index": 0, "delta": {"content": text[start:start + 64]}}]})
            yield "data: %s\n\n" % json.dumps({"id": ident, "object": "chat.completion.chunk", "created": created,
                                               "model": served, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
            yield "data: [DONE]\n\n"
        return StreamingResponse(events(), media_type="text/event-stream", headers=headers)
    words = lambda value: max(1, len(value) // 4)  # noqa: E731 - estimate, said as such below
    return JSONResponse({
        "id": ident, "object": "chat.completion", "created": created, "model": served,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": sum(words(m["content"]) for m in messages), "completion_tokens": words(text),
                  "total_tokens": sum(words(m["content"]) for m in messages) + words(text), "estimated": True},
        "smaran": {"attempts": attempts, "fallback": attempts > 1, "seconds": round(elapsed_s, 2),
                   "key": key.get("name")},
    }, headers=headers)
