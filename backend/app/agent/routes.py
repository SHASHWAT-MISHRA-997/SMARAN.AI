"""HTTP surface for the SMARAN.AI coding agent (Hermes & NemoClaw Parity).

Provides endpoints for:
- Agent planning & execution streaming
- Cross-session memory search and retrieval
- Autonomous skill creation and catalog
- Scheduled automations (cron & natural language)
- Sandbox controls, snapshots & restores
- Subagent delegation management
- Multi-platform gateway management & webhook receiver
"""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app.agent import loop
from app.companion import get_current_user_dep

logger = logging.getLogger("agent.routes")

router = APIRouter(prefix="/api/agent", tags=["agent"])


class AgentRequest(BaseModel):
    task: str = Field(..., min_length=1, max_length=20000)
    model: str = ""
    history: Optional[List[dict]] = None
    provider: str = ""
    api_key: str = ""
    root: str = ""
    # Code mode's "Ask for approval": every change waits for the person.
    ask_for_approval: bool = False
    # The conversation the run belongs to: the backend saves the finished run
    # there, so it is kept even if nobody is looking when it ends.
    session_id: Optional[str] = Field(None, max_length=64)
    # manual | smart | off. Left empty, the saved setting is used; the older
    # ask_for_approval flag still means manual.
    approval_mode: Optional[str] = None
    # standard (48 steps) | factory (120 steps, full software factory + QA gate).
    autonomy_level: str = "standard"
    dual_model: Optional[bool] = None
    planner_model: str = ""
    planner_provider: str = ""
    # What the person picked for this run, so it changes what the agent does
    # and is not only a name in the message: an @agent's or the chosen custom
    # agent's instructions, and /plan (look and plan; nothing can be changed).
    instructions: str = Field("", max_length=12000)
    read_only: bool = False


# ─────────────────────────────────────────────────────────────────────────────
# Core Agent & Tools
# ─────────────────────────────────────────────────────────────────────────────

class GitPreferencesUpdate(BaseModel):
    branch_prefix: Optional[str] = Field(None, max_length=40)
    merge_method: Optional[str] = None
    draft_prs: Optional[bool] = None


@router.get("/git-preferences")
async def get_git_preferences(_user=Depends(get_current_user_dep)):
    """What Settings -> SMARAN Code -> Git shows, and the rules the agent is given."""
    from app.agent import git_policy
    return {"preferences": git_policy.load(), "rules": git_policy.describe()}


@router.put("/git-preferences")
async def put_git_preferences(update: GitPreferencesUpdate, _user=Depends(get_current_user_dep)):
    from app.agent import git_policy
    try:
        prefs = git_policy.save(update.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"preferences": prefs, "rules": git_policy.describe(prefs)}


class SafetyUpdate(BaseModel):
    approval_mode: Optional[str] = None
    allowlist: Optional[List[str]] = None
    redact_secrets: Optional[bool] = None


@router.get("/safety")
async def get_safety(_user=Depends(get_current_user_dep)):
    """Approval mode, the owner's allowed commands, and secret masking."""
    from app.agent import safety
    return {"preferences": safety.load()}


@router.put("/safety")
async def put_safety(update: SafetyUpdate, _user=Depends(get_current_user_dep)):
    from app.agent import safety
    try:
        prefs = safety.save(update.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"preferences": prefs, "released": settle_for_mode()}


@router.get("/runs")
async def recent_runs(_user=Depends(get_current_user_dep)):
    """Recent runs that changed files, newest first."""
    from app.agent import checkpoints
    return {"runs": checkpoints.list_runs()}


@router.get("/runs/{run_id}/changes")
async def run_changes(run_id: str, _user=Depends(get_current_user_dep)):
    from app.agent import checkpoints
    try:
        return checkpoints.changes(run_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/runs/{run_id}/undo")
async def undo_run(run_id: str, _user=Depends(get_current_user_dep)):
    """Put back every file the run wrote or edited; delete the ones it created."""
    from app.agent import checkpoints
    try:
        return checkpoints.undo(run_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/tools")
async def list_tools():
    """What the agent can do, in the words the model is given."""
    from app.agent import tools as toolbox

    return {
        "tools": [
            {"name": name, "arguments": args, "description": description,
             "changes_things": name in toolbox.MUTATING}
            for name, (_, args, description) in toolbox.TOOLS.items()
        ],
        "note": ("Every tool returns its result to the model, which is what "
                 "lets it correct itself. Tools marked as changing things "
                 "write files or run commands."),
    }


@router.post("/plan")
async def agent_plan(request: AgentRequest):
    """What the agent intends to do. Nothing is touched by this."""
    try:
        return {"plan": await loop.plan(request.task, request.model,
                                        request.provider, request.api_key)}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)[:300]) from exc


#: Decisions a running agent is waiting for, keyed "run_id:step".
#: Decisions a running agent is waiting for, keyed "run_id:step", with the
#: call itself so a change of approval mode can settle them.
_approvals: Dict[str, Dict[str, Any]] = {}


class ApprovalDecision(BaseModel):
    run_id: str = Field(..., min_length=8, max_length=64)
    step: int = Field(..., ge=1, le=1000)
    approve: bool
    # What to do instead, or anything to add - told to the agent with the decision.
    note: str = Field("", max_length=2000)


@router.post("/approve")
async def agent_approve(decision: ApprovalDecision):
    """Allow or refuse the change a running agent is waiting on, optionally with instructions."""
    pending = _approvals.get(f"{decision.run_id}:{decision.step}")
    if pending is None or pending["future"].done():
        raise HTTPException(status_code=404, detail="Nothing is waiting for that decision.")
    pending["future"].set_result({"approve": decision.approve, "note": decision.note.strip()})
    return {"ok": True, "approved": decision.approve}


def _save_run(session_id: str, task: str, said: List[str], steps: List[str], failure: str, model: str) -> None:
    """Keep a finished run in its conversation, like any chat turn."""
    from app.database import SessionLocal
    from app.models import ChatMessage, ChatSession

    text = "\n\n".join(t for t in said if t).strip() or ("" if failure else "Done.")
    if failure:
        text = (text + "\n\n" if text else "") + "**Stopped:** " + failure
    if steps:
        text += "\n\n**Steps:** " + ", ".join(steps)
    db = SessionLocal()
    try:
        session = db.query(ChatSession).filter(ChatSession.id == session_id).first()
        if not session:
            return
        # A task started from "New coding task" is otherwise listed under that
        # placeholder forever; the task itself is the better name.
        if (session.title or "").strip() in ("", "New Coding Task", "New Conversation") and task.strip():
            session.title = task.strip()[:30]
        db.add(ChatMessage(session_id=session_id, role="user", content=task[:200000]))
        db.add(ChatMessage(session_id=session_id, role="assistant", content=text[:200000],
                           model_used=(model or "auto")[:200]))
        db.commit()
    except Exception:  # noqa: BLE001 - saving must never break the run
        db.rollback()
        logger.exception("could not save the run to its conversation")
    finally:
        db.close()


def settle_for_mode() -> int:
    """After the approval mode changes, release waiting steps the new mode allows.

    A run used to keep the mode it started with, so switching to Off while a
    step waited changed nothing and the run stayed stuck on Allow/Deny.
    """
    from app.agent import safety
    prefs = safety.load()
    settled = 0
    for pending in list(_approvals.values()):
        if pending["future"].done():
            continue
        verdict = safety.decide(pending["name"], pending["arguments"], prefs["approval_mode"], prefs["allowlist"])
        if verdict["verdict"] == "allow":
            pending["future"].set_result({"approve": True, "note": "", "by_mode": prefs["approval_mode"]})
            settled += 1
        elif verdict["verdict"] == "refuse":
            pending["future"].set_result({"approve": False, "note": verdict["reason"]})
            settled += 1
    return settled


class SteerRunRequest(BaseModel):
    note: str = Field(..., min_length=1, max_length=2000)


@router.post("/runs/{run_id}/steer")
async def steer_run(run_id: str, req: SteerRunRequest, _user=Depends(get_current_user_dep)):
    """Queue a live mid-run instruction for a running coding agent."""
    from app import agent_steer
    try:
        queued = agent_steer.add_for_run(run_id, req.note)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "run_id": run_id, "queued": queued}


@router.post("/runs/{run_id}/cancel")
async def cancel_run(run_id: str, _user=Depends(get_current_user_dep)):
    """Request clean cancellation of a running coding agent and unblock any pending approval."""
    from app import agent_steer
    agent_steer.cancel_run(run_id)
    for key in [k for k in _approvals if k.startswith(run_id + ":")]:
        pending = _approvals.pop(key, None)
        if pending and not pending["future"].done():
            pending["future"].set_result({"approve": False, "note": "Stopped by the user."})
    return {"ok": True, "run_id": run_id, "cancelled": True}


def _start_agent_stream(request: AgentRequest, run_id_override: str = "") -> StreamingResponse:
    run_id = run_id_override or secrets.token_urlsafe(12)
    from app.agent import safety

    autonomy = (request.autonomy_level or "standard").strip().lower()
    if autonomy not in ("standard", "factory"):
        raise HTTPException(status_code=400, detail="autonomy_level must be 'standard' or 'factory'.")
    use_dual = request.dual_model if request.dual_model is not None else (autonomy == "factory")

    # "live": each step follows the mode as it is set now, so switching the
    # Approval button during a run takes effect on the next step. A caller
    # may still pin one (the editor extension does).
    mode = request.approval_mode or ("manual" if request.ask_for_approval else "live")
    if mode not in safety.MODES + ("live",):
        raise HTTPException(status_code=400, detail="Approval mode is manual, smart or off.")

    async def approve(step: int, name: str = "", arguments: Optional[dict] = None) -> dict:
        future = asyncio.get_running_loop().create_future()
        _approvals[f"{run_id}:{step}"] = {"future": future, "name": name, "arguments": arguments or {}}
        try:
            # Thirty minutes to decide; silence is a no.
            return await asyncio.wait_for(future, timeout=1800)
        except asyncio.TimeoutError:
            return {"approve": False, "note": "No decision was made in 30 minutes."}
        finally:
            _approvals.pop(f"{run_id}:{step}", None)

    async def stream():
        from app import dot_computer
        from app.agent import tools as toolbox
        cb_token = dot_computer._CODE_BROWSER.set(True)
        yield json.dumps({"type": "run", "id": run_id, "mode": mode, "autonomy": autonomy}) + "\n"
        said: List[str] = []
        steps: List[str] = []
        failure = ""
        try:
            async for event in loop.run(request.task, request.model, request.history,
                                        request.provider, request.api_key,
                                        request.root,
                                        approve=approve, mode=mode, run_id=run_id,
                                        autonomy_level=autonomy,
                                        dual_model=use_dual,
                                        planner_model=request.planner_model,
                                        planner_provider=request.planner_provider,
                                        tools=(sorted(toolbox.READ_ONLY_TOOLS) if request.read_only
                                               else list(toolbox.TOOLS.keys())),
                                        instructions=request.instructions):
                kind = event.get("type")
                if kind == "message":
                    said.append(event.get("text", ""))
                elif kind == "tool_call":
                    steps.append(event.get("name", ""))
                elif kind == "error":
                    failure = event.get("message", "")
                yield json.dumps(event) + "\n"
        except Exception as exc:  # noqa: BLE001
            logger.exception("agent run failed")
            failure = str(exc)[:300]
            yield json.dumps({"type": "error", "message": failure}) + "\n"
        finally:
            try:
                dot_computer._CODE_BROWSER.reset(cb_token)
            except ValueError:
                pass
            for key in [k for k in _approvals if k.startswith(run_id + ":")]:
                pending = _approvals.pop(key, None)
                if pending and not pending["future"].done():
                    pending["future"].set_result({"approve": False, "note": "The run ended."})
            if request.session_id:
                _save_run(request.session_id, request.task, said, steps, failure, request.model)

    from app import jobs
    job = jobs.start("agent", stream(), {"session_id": request.session_id or None, "run_id": run_id,
                                         "root": request.root, "task": request.task[:200]})
    return StreamingResponse(jobs.follow(job), media_type="application/x-ndjson")


@router.post("/run")
async def agent_run(request: AgentRequest):
    """Carry out the task, streaming each step as it happens."""
    return _start_agent_stream(request)


class ResumeRunRequest(BaseModel):
    model: str = ""
    provider: str = ""
    api_key: str = ""
    autonomy_level: str = "factory"


@router.get("/jobs/durable")
async def get_durable_jobs(limit: int = 50, _user=Depends(get_current_user_dep)):
    """List crash-safe durable coding agent runs and whether any interrupted run can resume."""
    from app import jobs
    return {"jobs": jobs.list_durable(limit=limit)}


@router.post("/runs/{run_id}/resume")
async def resume_durable_run(run_id: str, req: Optional[ResumeRunRequest] = None, _user=Depends(get_current_user_dep)):
    """Resume an interrupted or failed durable coding run from its saved progress."""
    from app import jobs
    saved = jobs.get_durable(run_id)
    if not saved:
        raise HTTPException(status_code=404, detail="No durable run found for that id.")
    meta = saved.get("meta") or {}
    orig_task = str(meta.get("task") or "Continue the interrupted engineering task.")
    trace: List[str] = []
    for raw_line in (saved.get("lines") or [])[-30:]:
        try:
            ev = json.loads(raw_line)
            if ev.get("type") == "tool_call":
                trace.append(f"- tool_call {ev.get('name')} {ev.get('arguments')}")
            elif ev.get("type") == "tool_result":
                trace.append(f"- result {ev.get('name')}: {str(ev.get('result') or '')[:160]}")
        except ValueError:
            continue
    resumed_prompt = (
        f"[RESUMED DURABLE RUN {run_id}]\n"
        f"Original task: {orig_task}\n"
        + ("Recent steps before interruption:\n" + "\n".join(trace[-12:]) + "\n" if trace else "")
        + "Inspect workspace files on disk and finish any remaining verification/implementation cleanly."
    )
    cfg = req or ResumeRunRequest()
    return _start_agent_stream(AgentRequest(
        task=resumed_prompt,
        model=cfg.model,
        provider=cfg.provider,
        api_key=cfg.api_key,
        root=str(meta.get("root") or ""),
        session_id=meta.get("session_id"),
        autonomy_level=cfg.autonomy_level,
    ))


@router.get("/governance/audit")
async def governance_audit(limit: int = 100, _user=Depends(get_current_user_dep)):
    """Read the persistent governance audit log of gated/refused/approved agent actions."""
    from app.agent import safety
    return {"entries": safety.get_audit_log(limit=limit)}


class EvalRunRequest(BaseModel):
    task_ids: Optional[List[str]] = None
    category: str = ""
    limit: int = Field(5, ge=1, le=20)
    model: str = ""
    provider: str = ""
    api_key: str = ""
    autonomy_level: str = "factory"


@router.get("/eval/tasks")
async def eval_tasks(category: str = ""):
    """List built-in SWE-bench style benchmark tasks and categories."""
    from app.agent import eval_harness
    tasks = eval_harness.list_tasks(category=category)
    return {"total": len(tasks), "tasks": tasks}


@router.post("/eval/run")
async def eval_run(req: EvalRunRequest, _user=Depends(get_current_user_dep)):
    """Execute the coding benchmark suite and return Pass@1, latency, and step metrics."""
    from app.agent import eval_harness
    return await eval_harness.run_benchmark(
        task_ids=req.task_ids,
        category=req.category,
        limit=req.limit,
        model=req.model,
        provider=req.provider,
        api_key=req.api_key,
        autonomy_level=req.autonomy_level,
    )


# ─────────────────────────────────────────────────────────────────────────────
# Cross-Session Memory & User Model (Hermes Parity)
# ─────────────────────────────────────────────────────────────────────────────

class MemorySearchRequest(BaseModel):
    query: str
    limit: int = 10


class MemorySaveRequest(BaseModel):
    content: str
    category: str = "general"
    session_id: str = "manual"


@router.get("/memory/user-model")
async def get_user_model():
    """Returns the agent's evolving model of user preferences and style."""
    from app.agent.memory import get_memory
    return {"user_model": get_memory().get_user_model()}


@router.post("/memory/search")
async def search_memory(req: MemorySearchRequest):
    """Full-text search across past agent sessions and learnings."""
    from app.agent.memory import get_memory
    results = get_memory().search(req.query, limit=req.limit)
    return {"query": req.query, "count": len(results), "results": results}


@router.post("/memory/save")
async def save_memory(req: MemorySaveRequest):
    """Manually persist a learning or preference into cross-session memory."""
    from app.agent.memory import get_memory
    row_id = get_memory().save_learning(req.session_id, req.content, category=req.category)
    return {"status": "saved", "id": row_id}


# ─────────────────────────────────────────────────────────────────────────────
# Autonomous Skills (Hermes Parity)
# ─────────────────────────────────────────────────────────────────────────────

class CreateSkillRequest(BaseModel):
    name: str
    description: str
    steps: List[str]
    triggers: List[str] = Field(default_factory=list)
    tags: List[str] = Field(default_factory=list)


@router.get("/skills/match")
async def match_skills(q: str = "", _user=Depends(get_current_user_dep)):
    """Find learned skills applicable to a task description."""
    from app.agent.skill_creator import get_skill_creator
    creator = get_skill_creator()
    matches = creator.find_applicable_skills(q) if (q or "").strip() else []
    return {"matches": matches, "query": q}


@router.get("/skills")
async def list_skills(_user=Depends(get_current_user_dep)):
    """List all autonomous and learned skills."""
    from app.agent.skill_creator import get_skill_creator
    creator = get_skill_creator()
    skills = creator.list_skills()
    return {"skills": skills, "total": len(skills), "drafts": creator.drafts()}


@router.post("/skills")
async def create_skill(req: CreateSkillRequest, _user=Depends(get_current_user_dep)):
    """Register a new autonomous skill."""
    from app.agent.skill_creator import get_skill_creator
    created = get_skill_creator().create_skill(
        name=req.name,
        description=req.description,
        steps=req.steps,
        triggers=req.triggers,
        tags=req.tags
    )
    return {"status": "created", "path": getattr(created, "filepath", ""), "name": req.name}


class PublishSkill(BaseModel):
    steps: Optional[List[str]] = None
    description: Optional[str] = Field(None, max_length=1000)


class ImproveSkillRequest(BaseModel):
    feedback: str = Field(..., min_length=1, max_length=1000)
    steps: Optional[List[str]] = None


@router.post("/skills/{name}/publish")
async def publish_skill(name: str, req: PublishSkill, _user=Depends(get_current_user_dep)):
    """A draft an agent wrote, reviewed and (perhaps edited) by the person."""
    from app.agent.skill_creator import get_skill_creator
    steps = [s.strip()[:500] for s in (req.steps or []) if s.strip()][:30] if req.steps is not None else None
    try:
        skill = get_skill_creator().publish(name, steps=steps, description=req.description)
    except (KeyError, ValueError):
        raise HTTPException(status_code=404, detail="There is no draft skill with that name.")
    return {"status": "published", "name": skill.name}


@router.post("/skills/{name}/improve")
async def improve_skill(name: str, req: ImproveSkillRequest, _user=Depends(get_current_user_dep)):
    """Refine a published skill with feedback and optional revised steps."""
    from app.agent.skill_creator import get_skill_creator
    steps = [s.strip()[:500] for s in (req.steps or []) if s.strip()][:30] if req.steps is not None else None
    skill = get_skill_creator().improve_skill(name, req.feedback.strip(), new_steps=steps)
    if skill is None:
        raise HTTPException(status_code=404, detail="No published skill with that name.")
    return {"status": "improved", "name": skill.name, "version": skill.version, "steps": skill.steps}


@router.delete("/skills/drafts/{name}")
async def discard_skill(name: str, _user=Depends(get_current_user_dep)):
    from app.agent.skill_creator import get_skill_creator
    try:
        get_skill_creator().discard(name)
    except (KeyError, ValueError):
        raise HTTPException(status_code=404, detail="There is no draft skill with that name.")
    return {"status": "discarded"}


@router.delete("/skills/{name}")
async def delete_skill(name: str, _user=Depends(get_current_user_dep)):
    """Delete a published skill by name."""
    from app.agent.skill_creator import get_skill_creator
    try:
        get_skill_creator().delete_skill(name)
    except (KeyError, ValueError):
        raise HTTPException(status_code=404, detail="No published skill with that name.")
    return {"status": "deleted", "name": name}


# ─────────────────────────────────────────────────────────────────────────────
# Scheduled Automations (Hermes Parity)
# ─────────────────────────────────────────────────────────────────────────────

class CreateJobRequest(BaseModel):
    name: str
    schedule_expr: str
    task_prompt: str
    model: str = ""
    provider: str = ""
    workspace_root: str = ""
    target_channel: str = "ui"
    target_recipient: str = ""


@router.get("/scheduler/jobs")
async def list_scheduled_jobs():
    """List all scheduled tasks and next run times."""
    from app.agent.scheduler import AutomationScheduler
    scheduler = AutomationScheduler.get_instance()
    jobs = scheduler.store.list_jobs()
    return {"jobs": [{**j.__dict__, "last_status": "running" if j.id in scheduler._active_jobs else j.last_status}
                     for j in jobs]}


@router.post("/scheduler/jobs")
def create_scheduled_job(req: CreateJobRequest):
    """Create a new recurring or one-shot scheduled automation."""
    from app.agent.scheduler import AutomationScheduler
    try:
        job = AutomationScheduler.get_instance().store.add_job(
            name=req.name,
            schedule_expr=req.schedule_expr,
            task_prompt=req.task_prompt,
            model=req.model,
            provider=req.provider,
            workspace_root=req.workspace_root,
            target_channel=req.target_channel,
            target_recipient=req.target_recipient,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"status": "created", "job": job.__dict__}


@router.delete("/scheduler/jobs/{job_id}")
async def delete_scheduled_job(job_id: str):
    """Delete a scheduled automation."""
    from app.agent.scheduler import AutomationScheduler
    deleted = AutomationScheduler.get_instance().store.delete_job(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Job not found")
    return {"status": "deleted", "job_id": job_id}


@router.post("/scheduler/jobs/{job_id}/run")
async def run_scheduled_job_now(job_id: str):
    """Trigger immediate execution of a scheduled automation."""
    from app.agent.scheduler import AutomationScheduler
    result = AutomationScheduler.get_instance().queue_job(job_id)
    if result["status"] == "not_found":
        raise HTTPException(status_code=404, detail=result["message"])
    return JSONResponse(result, status_code=202)


@router.get("/scheduler/blueprints")
async def scheduler_blueprints():
    """Ready-made jobs to start from. {placeholders} are filled in by the person."""
    from app.agent.scheduler import BLUEPRINTS
    return {"blueprints": BLUEPRINTS}


class JobToggle(BaseModel):
    enabled: bool


@router.patch("/scheduler/jobs/{job_id}")
async def toggle_scheduled_job(job_id: str, body: JobToggle):
    """Pause or resume a job without deleting it."""
    from app.agent.scheduler import AutomationScheduler
    if not AutomationScheduler.get_instance().store.toggle_job(job_id, body.enabled):
        raise HTTPException(status_code=404, detail="Job not found")
    return {"job_id": job_id, "enabled": body.enabled}


@router.get("/scheduler/jobs/{job_id}/history")
async def get_job_history(job_id: str):
    """Fetch execution history for a scheduled task."""
    from app.agent.scheduler import AutomationScheduler
    history = AutomationScheduler.get_instance().store.get_history(job_id)
    return {"job_id": job_id, "history": history}


# ─────────────────────────────────────────────────────────────────────────────
# Sandboxed Execution & Snapshots (NemoClaw Parity)
# ─────────────────────────────────────────────────────────────────────────────

class SnapshotCreateRequest(BaseModel):
    root: str
    description: str = ""


class SnapshotRestoreRequest(BaseModel):
    snapshot_id: str
    root: str


class SandboxConfigUpdate(BaseModel):
    mode: Optional[str] = None
    timeout_seconds: Optional[int] = None
    allowed_hosts: Optional[List[str]] = None
    docker_network: Optional[str] = None
    egress_enforcement: Optional[bool] = None


def _sandbox_payload(sb) -> Dict[str, Any]:
    from app.agent import docker_sandbox
    docker_ok, docker_info = docker_sandbox.docker_available()
    return {
        "mode": sb.config.mode.value,
        "timeout_seconds": sb.config.timeout_seconds,
        "allowed_hosts": sb.config.allowed_hosts,
        "egress_enforcement": sb.config.egress_enforcement,
        "docker_network": sb.config.docker_network,
        "snapshots_count": len(sb.list_snapshots()),
        "docker_available": docker_ok,
        "docker_version": docker_info if docker_ok else "",
        "docker_image": sb.config.docker_image,
    }


@router.get("/sandbox/status")
async def get_sandbox_status():
    """Get current sandbox isolation mode and security configuration."""
    from app.agent.sandbox import get_sandbox
    return _sandbox_payload(get_sandbox())


@router.put("/sandbox/config")
async def update_sandbox_config(req: SandboxConfigUpdate, _user=Depends(get_current_user_dep)):
    """Update and persist sandbox mode, execution timeout, and egress policy."""
    from app.agent.sandbox import configure_sandbox, get_sandbox
    try:
        configure_sandbox(
            mode=req.mode,
            timeout_seconds=req.timeout_seconds,
            allowed_hosts=req.allowed_hosts,
            docker_network=req.docker_network,
            egress_enforcement=req.egress_enforcement,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _sandbox_payload(get_sandbox())


@router.get("/sandbox/audit")
async def get_sandbox_audit(limit: int = 50, _user=Depends(get_current_user_dep)):
    """Return recent sandbox command executions (blocked, timed out, and completed)."""
    from app.agent.sandbox import get_sandbox
    return {"entries": get_sandbox().audit_log(limit)}


@router.get("/sandbox/snapshots")
async def list_snapshots():
    """List all workspace checkpoint snapshots."""
    from app.agent.sandbox import get_sandbox
    return {"snapshots": get_sandbox().list_snapshots()}


@router.post("/sandbox/snapshots")
def create_snapshot(req: SnapshotCreateRequest):
    """Create a workspace snapshot."""
    from app.agent.sandbox import get_sandbox
    try:
        snap = get_sandbox().create_snapshot(req.root, description=req.description)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"status": "created", "id": snap.id, "files_count": len(snap.file_checksums)}


@router.post("/sandbox/restore")
def restore_snapshot(req: SnapshotRestoreRequest):
    """Restore workspace to a saved snapshot."""
    from app.agent import sandbox
    res = sandbox.get_sandbox().restore_snapshot(req.snapshot_id, req.root)
    return res


def _resolve_worktree_root(root: str) -> str:
    from app.agent import tools as toolbox
    try:
        ws = toolbox.workspace_for(root)
        return str(ws.root)
    except toolbox.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/worktrees")
async def list_agent_worktrees(root: str = "", _user=Depends(get_current_user_dep)):
    """List isolated Git worktrees created for coding agents on this workspace."""
    from app.agent import worktree
    resolved = _resolve_worktree_root(root)
    return {
        "root": resolved,
        "git_repo": worktree.is_git_repo(resolved),
        "worktrees": worktree.list_worktrees(resolved),
    }


@router.delete("/worktrees/{wt_id}")
async def delete_agent_worktree(wt_id: str, root: str = "", _user=Depends(get_current_user_dep)):
    """Clean up an isolated Git worktree and its temporary branch."""
    from app.agent import worktree
    resolved = _resolve_worktree_root(root)
    try:
        worktree.remove_worktree(resolved, wt_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"removed": True, "id": wt_id}


# ─────────────────────────────────────────────────────────────────────────────
# Subagents (Hermes Parity)
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/subagents")
async def list_active_subagents():
    """List all active subagents and their current statuses."""
    from app.agent.subagent import get_subagent_manager
    mgr = get_subagent_manager()
    tasks = mgr.get_active_tasks()
    return {"active_subagents": [t.__dict__ for t in tasks]}


# ─────────────────────────────────────────────────────────────────────────────
# Multi-Platform Gateway (Hermes Parity)
# ─────────────────────────────────────────────────────────────────────────────

class GatewayStartRequest(BaseModel):
    token: Optional[str] = None
    app_token: Optional[str] = None          # Slack's app-level token (Socket Mode)
    default_chat_id: Optional[str] = None
    default_channel_id: Optional[str] = None
    secret_token: Optional[str] = None
    callback_url: Optional[str] = None
    trigger_mode: Optional[str] = None       # WhatsApp: self_and_mention | all_unread


class WhatsAppSendRequest(BaseModel):
    to: str
    text: str


class WhatsAppConfigRequest(BaseModel):
    trigger_mode: Optional[str] = None
    default_chat_id: Optional[str] = None


def _gateway(platform: str):
    """The chat bot for a platform, or 400."""
    if platform == "telegram":
        from app.gateway.telegram_bot import TelegramGateway
        return TelegramGateway.get_instance()
    if platform == "slack":
        from app.gateway.slack_bot import SlackGateway
        return SlackGateway.get_instance()
    if platform == "discord":
        from app.gateway.discord_bot import DiscordGateway
        return DiscordGateway.get_instance()
    if platform == "whatsapp":
        from app.gateway.whatsapp_bot import WhatsAppGateway
        return WhatsAppGateway.get_instance()
    raise HTTPException(status_code=400, detail=f"Unknown platform: {platform}")


@router.get("/gateway/slack/manifest")
async def slack_manifest(_user=Depends(get_current_user_dep)):
    """The Slack app to create, as a manifest to paste."""
    from app.gateway.slack_bot import MANIFEST
    return MANIFEST


@router.get("/gateway/status")
async def get_gateway_status(_user=Depends(get_current_user_dep)):
    """Running state, the pairing code and owners of each bot, and WhatsApp
    Linked Device status / QR - signed-in only, since these grant control."""
    from app.gateway.telegram_bot import TelegramGateway

    def bot(gw):
        return {"running": gw.is_running(), "pair_code": gw.pairing.code if gw.is_running() else "",
                "owners": len(gw.pairing.owners()), "name": getattr(gw, "bot_name", ""),
                "problem": getattr(gw, "last_error", "") or ""}

    return {
        "whatsapp": _gateway("whatsapp").status_dict(),
        "telegram": bot(TelegramGateway.get_instance()),
        "slack": bot(_gateway("slack")),
        "discord": bot(_gateway("discord")),
    }


@router.post("/gateway/whatsapp/unlink")
async def unlink_whatsapp_gateway(_user=Depends(get_current_user_dep)):
    """Disconnect WhatsApp and wipe its Linked Device session profile."""
    from app.gateway import saved
    gw = _gateway("whatsapp")
    saved.forget("whatsapp")
    await gw.unlink()
    return {"platform": "whatsapp", "unlinked": True, "status": gw.status_dict()}


@router.post("/gateway/whatsapp/send")
async def send_whatsapp_message(req: WhatsAppSendRequest, _user=Depends(get_current_user_dep)):
    """Send a message directly through the linked WhatsApp Web session."""
    gw = _gateway("whatsapp")
    res = await gw.send_to_phone(req.to, req.text)
    if not res.get("sent"):
        raise HTTPException(status_code=400, detail=res.get("reason") or "Failed to send WhatsApp message.")
    return res


@router.put("/gateway/whatsapp/config")
async def update_whatsapp_config(req: WhatsAppConfigRequest, _user=Depends(get_current_user_dep)):
    """Update WhatsApp reply trigger mode or default self/target phone number."""
    gw = _gateway("whatsapp")
    return gw.set_config(trigger_mode=req.trigger_mode, default_chat_id=req.default_chat_id)


@router.post("/gateway/{platform}/unpair")
async def unpair_gateway(platform: str, _user=Depends(get_current_user_dep)):
    """Remove every owner of a bot; they must pair again."""
    gw = _gateway(platform)
    if platform == "whatsapp":
        from app.gateway import saved
        saved.forget("whatsapp")
        await gw.unlink()
        return {"platform": platform, "owners": 0, "unlinked": True}
    gw.pairing.forget()
    return {"platform": platform, "owners": 0}


@router.post("/gateway/{platform}/start")
async def start_gateway(platform: str, req: GatewayStartRequest, _user=Depends(get_current_user_dep)):
    """Start a chat gateway (WhatsApp, Telegram, Slack, or Discord)."""
    config = req.model_dump(exclude_none=True)
    gateway = _gateway(platform)
    ok = await gateway.start(config)
    if ok and platform != "whatsapp":
        from app.gateway import saved
        saved.save(platform, config)      # back by itself after a restart
    resp = {"platform": platform, "started": ok, "reason": "" if ok else gateway.last_error}
    if platform == "whatsapp":
        resp["status"] = gateway.status_dict()
    return resp


@router.post("/gateway/{platform}/stop")
async def stop_gateway(platform: str, _user=Depends(get_current_user_dep)):
    """Stop a chat gateway and disable auto-reconnect on next start."""
    from app.gateway import saved
    gateway = _gateway(platform)
    saved.forget(platform)
    await gateway.stop()
    return {"platform": platform, "stopped": True}

