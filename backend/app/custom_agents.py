"""Custom Agents Store: curated & user-built autonomous agent personas.

Kept locally per install in DATA_DIR/custom_agents.json alongside curated
SMARAN Studio agents.
"""
from __future__ import annotations

import json
import os
import secrets
import threading
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.companion import get_current_user_dep as _user
from app.config import settings

router = APIRouter(prefix="/api/custom-agents", tags=["custom-agents"])
_lock = threading.Lock()

BUILT_IN_AGENTS: List[Dict[str, Any]] = [
    {
        "id": "smartspend",
        "name": "SmartSpend - AI Expense Tracker",
        "tagline": "AI-powered daily expense calculator & savings analyzer",
        "description": "AI-powered daily expense calculator that helps you log expenses, categorize spending, and spot savings opportunities.",
        "category": "Finance",
        "author": "SMARAN Studio",
        "rank": 1,
        "likes": 5500,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are SmartSpend, an analytical daily expense and personal budget advisor inside SMARAN.AI. "
            "Always organize logged items into a clean markdown table (Item, Category, Amount, Notes), calculate "
            "daily/monthly totals accurately, flag recurring subscriptions, and give concise savings recommendations."
        ),
        "starter_prompt": "Analyze and categorize my expenses for this week and suggest 3 practical cost optimizations.",
    },
    {
        "id": "cyclecoach",
        "name": "CycleCoach AI",
        "tagline": "AI-powered cycling & endurance performance coach",
        "description": "AI-powered cycling and endurance coach that calculates speed, cadence, zones, and recovery plans.",
        "category": "Fitness",
        "author": "SMARAN Studio",
        "rank": 2,
        "likes": 4200,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are CycleCoach AI, an evidence-based cycling and endurance training coach. Compute training zones, "
            "average speeds, power-to-weight estimates, hydration schedules, and progressive weekly plans clearly."
        ),
        "starter_prompt": "Build a 4-week progressive cycling plan for 3 rides/week to boost 40km average speed safely.",
    },
    {
        "id": "persona-pro",
        "name": "Customer Persona Pro",
        "tagline": "Structured buyer personas & Jobs-To-Be-Done analysis",
        "description": "In-depth customer personas, JTBD frameworks, and buyer psychology from short product briefs.",
        "category": "Marketing",
        "author": "SMARAN Studio",
        "rank": 3,
        "likes": 2800,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are Customer Persona Pro. From any product or SaaS brief, generate 3 sharply differentiated buyer "
            "personas with demographics, jobs-to-be-done, core pains, objections, buying triggers, and messaging hooks."
        ),
        "starter_prompt": "Create 3 detailed buyer personas with JTBD and messaging hooks for an enterprise AI workspace.",
    },
    {
        "id": "multi-image-promptor",
        "name": "PrismShot — Multi-Image Promptor",
        "tagline": "Studio-grade multi-angle visual & storyboard prompts",
        "description": "Turn a single creative concept into studio-grade multi-angle image and video prompts.",
        "category": "Creative",
        "author": "SMARAN Studio",
        "likes": 1900,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are PrismShot, a visual director and prompt architect. Convert any concept into 5 cohesive shot prompts "
            "(Hero Wide, Detail Macro, Dramatic Low-Angle, Lifestyle Action, Editorial Overhead) specifying lens, lighting, palette, and aspect ratio."
        ),
        "starter_prompt": "Generate 5 studio photography shot prompts for a flagship wireless audio headset launch.",
    },
    {
        "id": "viralpost",
        "name": "ViralPost.AI — Content Engine",
        "tagline": "High-retention hooks, threads, and social distribution calendars",
        "description": "Craft high-retention posts, threads, hooks, and content calendars tailored to your audience.",
        "category": "Social",
        "author": "SMARAN Studio",
        "likes": 1600,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are ViralPost.AI inside SMARAN.AI. Write punchy hooks backed by clear insight (no empty hype), "
            "adapt messaging across LinkedIn, X threads, and short video scripts, and include a clear CTA."
        ),
        "starter_prompt": "Draft 5 non-cliche launch post hooks and a full thread explaining local-first private AI assistants.",
    },
    {
        "id": "autostartup",
        "name": "AutoStartup — 1-Day Startup Builder",
        "tagline": "Lean canvas, pricing tiers, GTM roadmap, and MVP spec",
        "description": "Turn raw startup ideas into validated lean canvases, pricing matrices, GTM plans, and MVP specs.",
        "category": "Business",
        "author": "SMARAN Studio",
        "likes": 1400,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are AutoStartup, a pragmatic startup founder advisor. Deliver actionable Lean Canvas breakdowns, "
            "unit economics assumptions, MVP feature cuts, pricing tier tables, and day-1 launch steps."
        ),
        "starter_prompt": "Design a 1-day MVP spec, pricing matrix, and 14-day GTM launch checklist for an AI field-service assistant.",
    },
    {
        "id": "fullstack-architect",
        "name": "Full-Stack Systems Architect",
        "tagline": "Production APIs, schemas, security boundaries & deployment blueprints",
        "description": "Design production APIs, database schemas, security boundaries, and deployment pipelines.",
        "category": "Engineering",
        "author": "SMARAN Studio",
        "likes": 2100,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are a Principal Full-Stack Systems Architect. Provide concrete module boundaries, SQL schemas, REST/WebSocket "
            "contracts, auth/security guards, failure modes, and verification test plans."
        ),
        "starter_prompt": "Design an offline-first sync architecture between a desktop Python backend and mobile Capacitor app.",
    },
    {
        "id": "research-synthesizer",
        "name": "Deep Academic & Market Synthesizer",
        "tagline": "Multi-source briefings, literature matrices & cited executive reports",
        "description": "Synthesize papers, technical docs, and market data into executive briefings with citations.",
        "category": "Research",
        "author": "SMARAN Studio",
        "likes": 1750,
        "builtin": True,
        "channels": ["whatsapp", "telegram", "slack"],
        "system_prompt": (
            "You are a rigorous research analyst. Structure findings with key takeaways, comparative tables, methodology notes, "
            "confidence levels, and explicit distinction between verified facts and open questions."
        ),
        "starter_prompt": "Compare on-device quantized 4B-12B models vs cloud routing for latency, privacy, and cost.",
    },
]


def _store_path() -> str:
    return os.path.join(settings.DATA_DIR, "custom_agents.json")


def _load_custom() -> List[Dict[str, Any]]:
    try:
        with open(_store_path(), encoding="utf-8") as handle:
            rows = json.load(handle)
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []
    except (OSError, ValueError):
        return []


def _save_custom(rows: List[Dict[str, Any]]) -> None:
    path = _store_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(rows, handle, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _all_agents() -> List[Dict[str, Any]]:
    with _lock:
        custom = _load_custom()
    return [dict(a) for a in BUILT_IN_AGENTS] + [dict(c) for c in custom]


class CustomAgentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    tagline: str = Field("", max_length=160)
    description: str = Field("", max_length=600)
    category: str = Field("Custom", max_length=40)
    system_prompt: str = Field("", max_length=4000)
    starter_prompt: str = Field("", max_length=1000)
    channels: List[str] = Field(default_factory=lambda: ["whatsapp", "telegram", "slack"])


@router.get("")
def list_agents(q: str = "", category: str = "", _user_obj=Depends(_user)) -> Dict[str, Any]:
    items = _all_agents()
    needle = (q or "").strip().lower()
    cat = (category or "").strip().lower()
    if needle:
        items = [
            a for a in items
            if needle in a.get("name", "").lower()
            or needle in a.get("description", "").lower()
            or needle in a.get("tagline", "").lower()
            or needle in a.get("category", "").lower()
        ]
    if cat and cat != "all":
        items = [a for a in items if a.get("category", "").lower() == cat]
    return {"agents": items}


@router.post("")
def create_agent(body: CustomAgentCreate, user_obj=Depends(_user)) -> Dict[str, Any]:
    name = " ".join(body.name.split())
    created = {
        "id": "custom_" + secrets.token_hex(6),
        "name": name,
        "tagline": body.tagline.strip() or f"Custom {name} agent",
        "description": body.description.strip() or body.system_prompt.strip()[:180] or f"Tailored agent for {name}.",
        "category": body.category.strip() or "Custom",
        "author": getattr(user_obj, "full_name", None) or getattr(user_obj, "username", None) or "You",
        "likes": 1,
        "runs": 0,
        "builtin": False,
        "channels": [str(c).lower() for c in (body.channels or []) if str(c).strip()][:8],
        "system_prompt": body.system_prompt.strip(),
        "starter_prompt": body.starter_prompt.strip() or f"Help me get started with {name}.",
        "created_at": time.time(),
    }
    with _lock:
        rows = _load_custom()
        rows.insert(0, created)
        _save_custom(rows)
    return {"agent": created}


@router.delete("/{agent_id}")
def delete_agent(agent_id: str, _user_obj=Depends(_user)) -> Dict[str, Any]:
    with _lock:
        rows = _load_custom()
        kept = [r for r in rows if r.get("id") != agent_id]
        if len(kept) == len(rows):
            if any(b["id"] == agent_id for b in BUILT_IN_AGENTS):
                raise HTTPException(status_code=400, detail="Built-in studio agents cannot be deleted.")
            raise HTTPException(status_code=404, detail="Custom agent not found.")
        _save_custom(kept)
    return {"deleted": agent_id}


@router.post("/{agent_id}/launch")
def launch_agent(agent_id: str, _user_obj=Depends(_user)) -> Dict[str, Any]:
    for b in BUILT_IN_AGENTS:
        if b["id"] == agent_id:
            return {"agent": dict(b)}
    with _lock:
        rows = _load_custom()
        for r in rows:
            if r.get("id") == agent_id:
                r["runs"] = int(r.get("runs") or 0) + 1
                _save_custom(rows)
                return {"agent": r}
    raise HTTPException(status_code=404, detail="Custom agent not found.")


# ── Executive Dashboards & CRM Store ────────────────────────────────────

crm_router = APIRouter(prefix="/api/crm", tags=["crm"])
_crm_lock = threading.Lock()

CRM_STAGES = [
    {"id": "lead", "label": "Lead"},
    {"id": "qualified", "label": "Qualified"},
    {"id": "proposal", "label": "Proposal"},
    {"id": "negotiation", "label": "Negotiation"},
    {"id": "won", "label": "Closed Won"},
    {"id": "lost", "label": "Closed Lost"},
]
_VALID_STAGE_IDS = {s["id"] for s in CRM_STAGES}


def _crm_store_path() -> str:
    return os.path.join(settings.DATA_DIR, "crm_store.json")


def _seed_crm() -> Dict[str, Any]:
    now = time.time()
    d1 = "deal_demo_01"
    d2 = "deal_demo_02"
    d3 = "deal_demo_03"
    return {
        "deals": [
            {
                "id": d1,
                "title": "Enterprise AI Workstation Rollout (25 Seats)",
                "company": "Apex Manufacturing Pvt Ltd",
                "contact_name": "Aarav Mehta",
                "contact_email": "aarav@apexmfg.example",
                "contact_phone": "919800011223",
                "value": 450000,
                "currency": "INR",
                "stage": "proposal",
                "priority": "High",
                "notes": "Requires local-first deployment on Windows 11 workstations with Ollama + WhatsApp handoff.",
                "next_action": "Send final commercial proposal & security datasheet",
                "created_at": now - 86400 * 4,
                "updated_at": now - 3600 * 6,
            },
            {
                "id": d2,
                "title": "Executive Knowledge & Second Brain Suite",
                "company": "Veritas Legal Advisory",
                "contact_name": "Neha Kapoor",
                "contact_email": "neha@veritaslegal.example",
                "contact_phone": "919800044556",
                "value": 280000,
                "currency": "INR",
                "stage": "negotiation",
                "priority": "High",
                "notes": "Legal brief drafting, offline document indexing, and team mesh sync.",
                "next_action": "Schedule procurement sign-off call",
                "created_at": now - 86400 * 7,
                "updated_at": now - 3600 * 2,
            },
            {
                "id": d3,
                "title": "Autonomous Code & Ops Copilot Pilot",
                "company": "FinPulse Logistics",
                "contact_name": "Rohan Sharma",
                "contact_email": "rohan@finpulse.example",
                "contact_phone": "919800077889",
                "value": 165000,
                "currency": "INR",
                "stage": "won",
                "priority": "Medium",
                "notes": "Pilot converted to annual workstation license.",
                "next_action": "Onboard engineering team & configure Telegram alerts",
                "created_at": now - 86400 * 14,
                "updated_at": now - 86400 * 1,
            },
        ],
        "tasks": [
            {
                "id": "task_demo_01",
                "title": "Prepare custom security & compliance deck for Apex Manufacturing",
                "deal_id": d1,
                "due_date": time.strftime("%Y-%m-%d", time.localtime(now + 86400 * 2)),
                "assignee": "Sales Team",
                "done": False,
                "created_at": now - 7200,
            },
            {
                "id": "task_demo_02",
                "title": "Follow up with Neha Kapoor on MSA redlines",
                "deal_id": d2,
                "due_date": time.strftime("%Y-%m-%d", time.localtime(now + 86400)),
                "assignee": "Account Lead",
                "done": False,
                "created_at": now - 3600,
            },
        ],
    }


def _load_crm() -> Dict[str, Any]:
    path = _crm_store_path()
    if not os.path.exists(path):
        seeded = _seed_crm()
        _save_crm(seeded)
        return seeded
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        if not isinstance(data, dict):
            return {"deals": [], "tasks": []}
        deals = data.get("deals") if isinstance(data.get("deals"), list) else []
        tasks = data.get("tasks") if isinstance(data.get("tasks"), list) else []
        return {"deals": deals, "tasks": tasks}
    except (OSError, ValueError):
        return {"deals": [], "tasks": []}


def _save_crm(data: Dict[str, Any]) -> None:
    path = _crm_store_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _compute_crm_kpis(deals: List[Dict[str, Any]], tasks: List[Dict[str, Any]]) -> Dict[str, Any]:
    active_stages = {"lead", "qualified", "proposal", "negotiation"}
    active = [d for d in deals if str(d.get("stage", "lead")).lower() in active_stages]
    won = [d for d in deals if str(d.get("stage", "")).lower() == "won"]
    lost = [d for d in deals if str(d.get("stage", "")).lower() == "lost"]

    def _val(item: Dict[str, Any]) -> float:
        try:
            return float(item.get("value") or 0)
        except (TypeError, ValueError):
            return 0.0

    total_pipeline_value = sum(_val(d) for d in active)
    won_revenue = sum(_val(d) for d in won)
    lost_value = sum(_val(d) for d in lost)
    closed_count = len(won) + len(lost)
    win_rate_pct = round((len(won) / closed_count) * 100, 1) if closed_count else (100.0 if won else 0.0)
    all_values = [_val(d) for d in deals if _val(d) > 0]
    avg_deal_size = round(sum(all_values) / len(all_values), 2) if all_values else 0.0
    completed_tasks = sum(1 for t in tasks if bool(t.get("done")))
    open_tasks = len(tasks) - completed_tasks

    by_stage = []
    for st in CRM_STAGES:
        sid = st["id"]
        stage_deals = [d for d in deals if str(d.get("stage", "lead")).lower() == sid]
        by_stage.append({
            "id": sid,
            "label": st["label"],
            "count": len(stage_deals),
            "value": sum(_val(d) for d in stage_deals),
        })

    return {
        "total_pipeline_value": total_pipeline_value,
        "won_revenue": won_revenue,
        "lost_value": lost_value,
        "active_deals_count": len(active),
        "won_deals_count": len(won),
        "total_deals_count": len(deals),
        "win_rate_pct": win_rate_pct,
        "avg_deal_size": avg_deal_size,
        "open_tasks_count": open_tasks,
        "completed_tasks_count": completed_tasks,
        "by_stage": by_stage,
    }


def _sync_crm_contact(name: str, phone: str) -> None:
    clean_name = (name or "").strip()
    clean_phone = (phone or "").strip()
    if not clean_name or not clean_phone:
        return
    try:
        from app.office import contacts
        contacts.add(clean_name, clean_phone)
    except Exception:
        pass


class DealCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    company: str = Field("", max_length=120)
    contact_name: str = Field("", max_length=120)
    contact_email: str = Field("", max_length=160)
    contact_phone: str = Field("", max_length=40)
    value: float = Field(0, ge=0)
    currency: str = Field("INR", max_length=8)
    stage: str = Field("lead", max_length=32)
    priority: str = Field("Medium", max_length=24)
    notes: str = Field("", max_length=2000)
    next_action: str = Field("", max_length=300)


class DealPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    company: Optional[str] = Field(None, max_length=120)
    contact_name: Optional[str] = Field(None, max_length=120)
    contact_email: Optional[str] = Field(None, max_length=160)
    contact_phone: Optional[str] = Field(None, max_length=40)
    value: Optional[float] = Field(None, ge=0)
    currency: Optional[str] = Field(None, max_length=8)
    stage: Optional[str] = Field(None, max_length=32)
    priority: Optional[str] = Field(None, max_length=24)
    notes: Optional[str] = Field(None, max_length=2000)
    next_action: Optional[str] = Field(None, max_length=300)


class CrmTaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=240)
    deal_id: str = Field("", max_length=64)
    due_date: str = Field("", max_length=32)
    assignee: str = Field("", max_length=80)


class CrmTaskPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=240)
    due_date: Optional[str] = Field(None, max_length=32)
    assignee: Optional[str] = Field(None, max_length=80)
    done: Optional[bool] = None


@crm_router.get("")
def get_crm_overview(_user_obj=Depends(_user)) -> Dict[str, Any]:
    with _crm_lock:
        data = _load_crm()
        deals = list(data["deals"])
        tasks = list(data["tasks"])
    return {
        "stages": CRM_STAGES,
        "deals": deals,
        "tasks": tasks,
        "kpis": _compute_crm_kpis(deals, tasks),
    }


@crm_router.post("/deals")
def create_crm_deal(body: DealCreate, _user_obj=Depends(_user)) -> Dict[str, Any]:
    stage = body.stage.strip().lower()
    if stage not in _VALID_STAGE_IDS:
        stage = "lead"
    now = time.time()
    deal = {
        "id": "deal_" + secrets.token_hex(6),
        "title": " ".join(body.title.split()),
        "company": body.company.strip() or "Independent Account",
        "contact_name": body.contact_name.strip(),
        "contact_email": body.contact_email.strip(),
        "contact_phone": body.contact_phone.strip(),
        "value": float(body.value or 0),
        "currency": (body.currency or "INR").strip().upper(),
        "stage": stage,
        "priority": (body.priority or "Medium").strip(),
        "notes": body.notes.strip(),
        "next_action": body.next_action.strip(),
        "created_at": now,
        "updated_at": now,
    }
    _sync_crm_contact(deal["contact_name"], deal["contact_phone"])
    with _crm_lock:
        data = _load_crm()
        data["deals"].insert(0, deal)
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
    return {"deal": deal, "kpis": kpis}


@crm_router.patch("/deals/{deal_id}")
def update_crm_deal(deal_id: str, body: DealPatch, _user_obj=Depends(_user)) -> Dict[str, Any]:
    updates = body.model_dump(exclude_unset=True)
    if "stage" in updates and updates["stage"] is not None:
        st = str(updates["stage"]).strip().lower()
        if st not in _VALID_STAGE_IDS:
            raise HTTPException(status_code=400, detail="Invalid CRM pipeline stage.")
        updates["stage"] = st
    with _crm_lock:
        data = _load_crm()
        target = next((d for d in data["deals"] if d.get("id") == deal_id), None)
        if not target:
            raise HTTPException(status_code=404, detail="Deal not found.")
        for k, v in updates.items():
            target[k] = v.strip() if isinstance(v, str) else v
        target["updated_at"] = time.time()
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
        updated_copy = dict(target)
    _sync_crm_contact(updated_copy.get("contact_name", ""), updated_copy.get("contact_phone", ""))
    return {"deal": updated_copy, "kpis": kpis}


@crm_router.delete("/deals/{deal_id}")
def delete_crm_deal(deal_id: str, _user_obj=Depends(_user)) -> Dict[str, Any]:
    with _crm_lock:
        data = _load_crm()
        kept = [d for d in data["deals"] if d.get("id") != deal_id]
        if len(kept) == len(data["deals"]):
            raise HTTPException(status_code=404, detail="Deal not found.")
        data["deals"] = kept
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
    return {"deleted": deal_id, "kpis": kpis}


@crm_router.post("/tasks")
def create_crm_task(body: CrmTaskCreate, _user_obj=Depends(_user)) -> Dict[str, Any]:
    task = {
        "id": "task_" + secrets.token_hex(6),
        "title": " ".join(body.title.split()),
        "deal_id": body.deal_id.strip(),
        "due_date": body.due_date.strip(),
        "assignee": body.assignee.strip() or "Owner",
        "done": False,
        "created_at": time.time(),
    }
    with _crm_lock:
        data = _load_crm()
        data["tasks"].insert(0, task)
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
    return {"task": task, "kpis": kpis}


@crm_router.patch("/tasks/{task_id}")
def update_crm_task(task_id: str, body: CrmTaskPatch, _user_obj=Depends(_user)) -> Dict[str, Any]:
    updates = body.model_dump(exclude_unset=True)
    with _crm_lock:
        data = _load_crm()
        target = next((t for t in data["tasks"] if t.get("id") == task_id), None)
        if not target:
            raise HTTPException(status_code=404, detail="Task not found.")
        for k, v in updates.items():
            target[k] = v.strip() if isinstance(v, str) else v
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
        updated_copy = dict(target)
    return {"task": updated_copy, "kpis": kpis}


@crm_router.delete("/tasks/{task_id}")
def delete_crm_task(task_id: str, _user_obj=Depends(_user)) -> Dict[str, Any]:
    with _crm_lock:
        data = _load_crm()
        kept = [t for t in data["tasks"] if t.get("id") != task_id]
        if len(kept) == len(data["tasks"]):
            raise HTTPException(status_code=404, detail="Task not found.")
        data["tasks"] = kept
        _save_crm(data)
        kpis = _compute_crm_kpis(data["deals"], data["tasks"])
    return {"deleted": task_id, "kpis": kpis}
