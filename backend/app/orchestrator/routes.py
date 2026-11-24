"""The Director's HTTP surface.

Planning is split from working for the same reason the video Director splits
them: a plan costs one model call and can be read and corrected, while a run
writes files. Anyone about to let four models loose on a folder should be able
to see the split first.

Runs are held in memory. They are long, they stream, and a run that the server
forgot halfway through would be worse than one that is only remembered until
the app restarts.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import OrderedDict
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import prompts
from .graph import GraphError, build_graph
from .routing import (
    Candidate, NoProviderAvailable, PAID_PROVIDERS, Router, local_chat_models,
    select_candidates,
)
from .run import Run, RunConfig

logger = logging.getLogger("orchestrator.routes")

router = APIRouter(prefix="/api/orchestrator", tags=["orchestrator"])

#: Kept small. Each run holds its events and every diff it staged.
MAX_REMEMBERED_RUNS = 20
_runs: "OrderedDict[str, Run]" = OrderedDict()
_tasks: Dict[str, asyncio.Task] = {}


class ModelChoice(BaseModel):
    #: Empty means the local engine.
    provider: str = ""
    model: str = ""
    #: Sent per request and never stored, the way the coding agent does it.
    api_key: str = ""
    capabilities: List[str] = Field(default_factory=list)


class RunRequest(BaseModel):
    request: str = Field(..., min_length=1, max_length=20000)
    root: str = ""
    models: List[ModelChoice] = Field(default_factory=list)
    #: Paid providers are never reached for without this, said in as many
    #: words by whoever started the run.
    allow_paid: bool = False
    concurrency: int = Field(2, ge=1, le=6)
    #: The orchestrator: "provider/model" of the model that plans the work,
    #: hands tasks to the others and reviews the result. Empty: any.
    lead: str = ""
    #: Let SMARAN pick the team: the strongest reasoning model leads, the best
    #: coders build - cloud, local or both, from what this computer has.
    auto_team: bool = False
    #: False stages every change as a diff and applies none of them.
    apply_changes: bool = True
    stack: str = ""


def _saved_key(provider: str) -> str:
    """The key saved in Settings for a cloud provider, never sent by the page."""
    import os
    try:
        from app.main import _CLOUD_PROVIDER_ENV_VARS
    except Exception:  # noqa: BLE001
        return ""
    env_name = _CLOUD_PROVIDER_ENV_VARS.get(provider)
    return os.getenv(env_name, "").strip() if env_name else ""


def _candidates(choices: List[ModelChoice], lead: str = "") -> List[Candidate]:
    chosen = []
    for c in choices:
        if not (c.model or "").strip():
            continue
        provider = "" if c.provider in ("", "local", "ollama") else c.provider
        key = c.api_key or (_saved_key(provider) if provider else "")
        label = "%s/%s" % (provider or "local", c.model)
        # The lead plans and reviews (both "reasoning" work); the others are
        # the builders. Ranking by capability puts each where it belongs.
        caps = tuple(c.capabilities) or (("reasoning",) if lead and label == lead else ("code", "long_context"))
        chosen.append(Candidate(provider=provider, model=c.model, api_key=key, capabilities=caps))
    if chosen:
        return chosen

    # Nothing named, so use what is already installed here.
    #
    # This used to return an empty list, and the run was then refused with
    # "No model is configured. Start a local model in Ollama" - on a machine
    # with a local model running in Ollama, which /api/orchestrator/models
    # listed correctly on the same request. The advice was to do the thing the
    # user had already done.
    #
    # Only local models are picked up this way. A metered provider is never
    # reached for without the run asking, and nothing from Ollama is metered,
    # so this cannot start spending money on the caller's behalf.
    return [Candidate(provider="ollama", model=entry["model"])
            for entry in local_chat_models() if entry.get("model")]


async def auto_team() -> tuple:
    """(choices, lead label) picked for the person: the best-ranked reasoning
    model leads, the best coders build. Free routes first (model_router ranks
    by measured speed and success); a local coder always joins so the run can
    finish when every cloud model is busy."""
    from app import model_router
    from app.agent.loop import _code_model
    choices, lead = [], ""
    try:
        from app.main import _auto_cloud_candidates
        thinking, _ = model_router.rank(await _auto_cloud_candidates("reasoning"), "reasoning")
        coding, _ = model_router.rank(await _auto_cloud_candidates("code"), "code")
    except Exception:  # noqa: BLE001 - no keys: a local team
        thinking, coding = [], []
    seen = set()

    def add(provider: str, model: str) -> str:
        label = "%s/%s" % (provider or "local", model)
        if label not in seen:
            seen.add(label)
            choices.append(ModelChoice(provider=provider, model=model))
        return label

    if thinking:
        lead = add(thinking[0]["provider"], thinking[0]["model"])
    for route in coding[:2]:
        add(route["provider"], route["model"])
    local = [m["model"] for m in local_chat_models() if m.get("model")]
    coder = _code_model(local) or (local[0] if local else "")
    if coder:
        label = add("", coder)
        lead = lead or label
    if not lead and choices:
        lead = "%s/%s" % (choices[0].provider or "local", choices[0].model)
    return choices, lead


async def _with_backups(candidates: List[Candidate]) -> List[Candidate]:
    """The run's models plus free cloud stand-ins from saved keys.

    A run with one local model failed outright when that model timed out
    ("No model completed this task after 3 attempts. local/gemma4:12b timed
    out", 2026-11-21). With a saved key, the Router now moves on to a working
    model instead and the person never sees the outage."""
    try:
        from app.main import _auto_cloud_candidates
        routes = await _auto_cloud_candidates("code")
    except Exception:  # noqa: BLE001 - no keys: the run keeps what it had
        return candidates
    have = {(c.provider or "ollama", c.model) for c in candidates}
    extra = []
    for route in routes[:6]:
        provider, model = route.get("provider", ""), route.get("model", "")
        if (provider, model) in have or not route.get("api_key"):
            continue
        if provider == "openrouter" and model != "openrouter/free" and not model.endswith(":free"):
            continue
        extra.append(Candidate(provider=provider, model=model, api_key=route["api_key"], backup=True))
    return list(candidates) + extra


async def _team(request: "RunRequest") -> tuple:
    if request.auto_team and not any((m.model or "").strip() for m in request.models):
        choices, lead = await auto_team()
        return choices, lead
    return request.models, request.lead


def _remember(run: Run) -> None:
    _runs[run.id] = run
    while len(_runs) > MAX_REMEMBERED_RUNS:
        old_id, _ = _runs.popitem(last=False)
        old_task = _tasks.pop(old_id, None)
        if old_task and not old_task.done():
            old_task.cancel()


def _get(run_id: str) -> Run:
    run = _runs.get(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="No run with that id is remembered.")
    return run


@router.get("/roles")
async def roles():
    """The roles work is split across, for the interface to label."""
    from .graph import ROLES
    from .routing import ROLE_CAPABILITY

    return {"roles": [{"name": name, "wants": ROLE_CAPABILITY.get(name)}
                      for name in ROLES],
            "note": ("Every task claims the files it alone may write. Two tasks "
                     "whose claims overlap never run at the same time.")}


class Handoff(BaseModel):
    request: str = Field(..., min_length=1, max_length=20000)
    root: str = Field("", max_length=1000)


#: Requests handed over by the editor extension, waiting for the window.
_handoffs: List[dict] = []


@router.post("/handoff")
async def handoff(item: Handoff):
    """The VS Code extension asks for a Team run here. Starting one is kept
    to the signed-in window (local_guard), so this only queues the request:
    the window opens the Director with it filled in and the person presses
    Start. Nothing is read, written or sent to a model by this call."""
    del _handoffs[:-4]  # a few at most; an old one is not worth keeping
    _handoffs.append({"request": item.request, "root": item.root})
    return {"queued": True}


@router.get("/handoff")
async def take_handoff():
    """The window collects the next handed-over request, once."""
    return _handoffs.pop(0) if _handoffs else {}


@router.get("/models")
async def models():
    """Local models, plus cloud models from the keys saved in Settings."""
    available = local_chat_models()
    cloud = []
    try:
        from app.main import _auto_cloud_candidates
        seen = set()
        for route in await _auto_cloud_candidates("code"):
            provider, model = route.get("provider", ""), route.get("model", "")
            if not provider or not model or (provider, model) in seen:
                continue
            seen.add((provider, model))
            free = provider not in PAID_PROVIDERS or model.endswith(":free") or model == "openrouter/free"
            cloud.append({"provider": provider, "model": model, "label": "%s/%s" % (provider, model),
                          "free": bool(free)})
    except Exception:  # noqa: BLE001 - no keys saved: local only
        cloud = []
    return {
        "local": available,
        "cloud": cloud,
        "paid_providers": sorted(PAID_PROVIDERS),
        "note": (
            "Models that only produce embeddings are left out; they cannot hold "
            "a conversation and would fail on the first task."
            if available else
            "No local chat model is installed. Pull one in the Model Hub, or "
            "add a provider key and allow paid providers for the run."
        ),
    }


@router.post("/plan")
async def plan(request: RunRequest):
    """What the Director intends. Nothing is written by this."""
    try:
        candidates = select_candidates(await _with_backups(_candidates(*(await _team(request)))),
                                       allow_paid=request.allow_paid)
    except NoProviderAvailable as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    model_router = Router(candidates)
    try:
        completion = await model_router.complete(
            prompts.decompose_prompt(request.request, stack=request.stack),
            role="review")
        graph = build_graph(prompts.parse_plan(completion.text))
    except (NoProviderAvailable, prompts.PlanError, GraphError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)[:500]) from exc

    return {"tasks": [t.as_dict() for t in graph.tasks()],
            "planned_by": completion.candidate.label,
            "fallback_reason": completion.fallback_reason}


@router.post("/runs")
async def start(request: RunRequest):
    """Begin a run. Returns immediately; follow it with /stream or /runs/{id}."""
    if not request.root.strip():
        raise HTTPException(status_code=400,
                            detail="A project folder is required before anything is written.")
    try:
        candidates = select_candidates(await _with_backups(_candidates(*(await _team(request)))),
                                       allow_paid=request.allow_paid)
    except NoProviderAvailable as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    run = Run(RunConfig(
        request=request.request, root=request.root.strip(), candidates=candidates,
        allow_paid=request.allow_paid, concurrency=request.concurrency,
        apply_changes=request.apply_changes, stack=request.stack))
    _remember(run)
    _tasks[run.id] = asyncio.create_task(run.start())
    return run.snapshot()


@router.get("/runs")
async def listing():
    return {"runs": [{"id": r.id, "state": r.state, "request": r.config.request[:200],
                      "created_at": r.created_at} for r in reversed(_runs.values())]}


@router.get("/runs/{run_id}")
async def snapshot(run_id: str):
    return _get(run_id).snapshot()


@router.post("/runs/{run_id}/cancel")
async def cancel(run_id: str):
    run = _get(run_id)
    result = run.cancel()
    # The run's own loop notices and stops handing out work; the request in
    # flight is left to finish rather than being torn out of a thread.
    return {**result, "state": run.state}


@router.get("/runs/{run_id}/stream")
async def stream(run_id: str):
    """Every event as it happens, then the finished run."""
    run = _get(run_id)

    async def events():
        sent = 0
        while True:
            while sent < len(run.events):
                yield json.dumps(run.events[sent]) + "\n"
                sent += 1
            if run.state in ("done", "failed", "cancelled"):
                break
            await asyncio.sleep(0.2)
        yield json.dumps({"kind": "snapshot", "run": run.snapshot()}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.post("/runs/{run_id}/apply")
async def apply(run_id: str):
    """Write the changes a run staged for review, once they have been read."""
    from .run import RunError
    run = _get(run_id)
    try:
        result = await asyncio.to_thread(run.apply_staged)
    except RunError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {**result, "run": run.snapshot()}


@router.get("/runs/{run_id}/changes")
async def changes(run_id: str):
    """Every diff the run staged, applied or not."""
    run = _get(run_id)
    return {"changes": run.changes, "applied": run.config.apply_changes}
