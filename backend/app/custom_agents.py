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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
        "channels": ["telegram", "slack", "discord", "whatsapp", "line"],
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
    channels: List[str] = Field(default_factory=lambda: ["telegram", "slack", "discord", "whatsapp", "line"])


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
