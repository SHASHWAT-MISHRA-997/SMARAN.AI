"""Apps that open inside a chat message - OpenAI DevDay 2026's "plugin
extensions", built the SMARAN way.

An app is a small page shown in a sandboxed frame inside the conversation.
The frame has no origin of its own (no `allow-same-origin`), and its page
carries a Content-Security-Policy that forbids every network request, so it
cannot reach SMARAN, the internet, cookies or keys. All it can do is ask the
chat around it - over postMessage - for one of four things:

  state.get / state.set   its own saved data (this person, this app, this card)
  call                    one of the actions this app declares below, and only those
  send                    put text into the chat box for the person to send

The chat checks each request against the app's declaration here before doing
anything, so an app cannot reach an action it did not declare.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db

from app.chat_apps_ui import PAGES
from app.config import settings

router = APIRouter(prefix="/api/apps", tags=["chat-apps"])

MAX_STATE = 256 * 1024
_ID = re.compile(r"^[a-z][a-z0-9-]{1,31}$")
_INSTANCE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")


# ── actions an app may declare ─────────────────────────────────────────────

def _scheduler():
    from app.agent.scheduler import AutomationScheduler
    return AutomationScheduler.get_instance()


def _jobs(_args: Dict) -> Dict:
    scheduler = _scheduler()
    out = []
    for job in scheduler.store.list_jobs():
        data = dict(job.__dict__)
        if job.id in scheduler._active_jobs:  # noqa: SLF001 - same view as /scheduler/jobs
            data["last_status"] = "running"
        out.append({"id": data.get("id"), "name": data.get("name"), "schedule_expr": data.get("schedule_expr"),
                    "task_prompt": data.get("task_prompt"), "enabled": data.get("enabled"),
                    "next_run": data.get("next_run_ts"), "last_run": data.get("last_run_ts"),
                    "last_status": data.get("last_status")})
    return {"jobs": out}


def _create(args: Dict) -> Dict:
    try:
        job = _scheduler().store.add_job(name=str(args.get("name") or "")[:120],
                                          schedule_expr=str(args.get("schedule") or "")[:120],
                                          task_prompt=str(args.get("prompt") or "")[:4000],
                                          target_channel="ui")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"id": job.id}


def _toggle(args: Dict) -> Dict:
    if not _scheduler().store.toggle_job(str(args.get("id") or ""), bool(args.get("enabled"))):
        raise HTTPException(status_code=404, detail="No such job.")
    return {"ok": True}


def _run(args: Dict) -> Dict:
    result = _scheduler().queue_job(str(args.get("id") or ""))
    if result.get("status") == "not_found":
        raise HTTPException(status_code=404, detail="No such job.")
    return {"status": result.get("status")}


APPS: Dict[str, Dict[str, Any]] = {
    "notes": {
        "name": "Notes", "icon": "📝",
        "description": "A notepad inside the chat. It keeps what you write; send any of it into the conversation.",
        "actions": {},
    },
    "tasks": {
        "name": "Tasks", "icon": "✅",
        "description": "A to-do board inside the chat, kept between visits.",
        "actions": {},
    },
    "schedule": {
        "name": "Schedule", "icon": "⏰",
        "description": "Your real SMARAN scheduled jobs: see them, add one, pause, resume or run it now.",
        "actions": {"list_jobs": _jobs, "create_job": _create, "toggle_job": _toggle, "run_job": _run},
    },
}


def _app(app_id: str) -> Dict[str, Any]:
    if not _ID.match(app_id or "") or app_id not in APPS:
        raise HTTPException(status_code=404, detail="No such app.")
    return APPS[app_id]


def current_user(request: Request, db: Session = Depends(get_db),
                 session_token: Optional[str] = Cookie(None)):
    from app.main import get_current_user as check
    return check(request, db, session_token)


def _state_path(user_id: int, app_id: str, instance: str) -> str:
    if not _INSTANCE.match(instance or ""):
        raise HTTPException(status_code=400, detail="Bad card id.")
    folder = os.path.join(settings.DATA_DIR, "chat_apps", str(int(user_id)))
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, f"{app_id}--{instance}.json")


@router.get("")
def list_apps(user=Depends(current_user)) -> Dict[str, List[Dict]]:
    return {"apps": [{"id": k, "name": v["name"], "icon": v["icon"], "description": v["description"],
                      "actions": sorted(v["actions"])} for k, v in APPS.items()]}


@router.get("/{app_id}/page")
def app_page(app_id: str, user=Depends(current_user)) -> Dict[str, str]:
    _app(app_id)
    return {"html": PAGES[app_id]}


@router.get("/{app_id}/state/{instance}")
def get_state(app_id: str, instance: str, user=Depends(current_user)) -> Dict[str, Any]:
    _app(app_id)
    path = _state_path(user.id, app_id, instance)
    if not os.path.isfile(path):
        return {"state": None}
    with open(path, encoding="utf-8") as fh:
        return {"state": json.load(fh)}


class StateBody(BaseModel):
    state: Any


@router.put("/{app_id}/state/{instance}")
def put_state(app_id: str, instance: str, body: StateBody, user=Depends(current_user)) -> Dict[str, Any]:
    _app(app_id)
    raw = json.dumps(body.state, ensure_ascii=False)
    if len(raw.encode("utf-8")) > MAX_STATE:
        raise HTTPException(status_code=413, detail="That is more than an app may keep (256 KB).")
    path = _state_path(user.id, app_id, instance)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(raw)
    os.replace(tmp, path)
    return {"saved": True}


class CallBody(BaseModel):
    action: str = Field(..., max_length=40)
    args: Dict[str, Any] = Field(default_factory=dict)


@router.post("/{app_id}/call")
def call_action(app_id: str, body: CallBody, user=Depends(current_user)) -> Dict[str, Any]:
    app = _app(app_id)
    handler: Callable = app["actions"].get(body.action)
    if not handler:
        raise HTTPException(status_code=403, detail=f"{app['name']} has no action called {body.action!r}.")
    return {"result": handler(body.args)}
