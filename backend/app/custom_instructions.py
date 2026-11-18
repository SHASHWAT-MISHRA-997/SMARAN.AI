"""Custom instructions: what SMARAN should know about you and how it should reply.

ChatGPT's Custom Instructions, Claude's personal preferences. Kept on this
computer per account (DATA_DIR/custom_instructions.json), so the phone, the
VS Code extension and the CLI all get the same ones - the chat used to read
them from the browser's storage, which nothing ever wrote to.
"""
from __future__ import annotations

import json
import os
import re
import threading
from typing import Any, Dict, List

MAX_CHARS = 2000
_lock = threading.Lock()

TRAIT_PRESETS = [
    "Chatty",
    "Witty",
    "Straight Shooting",
    "Encouraging",
    "Gen Z",
    "Skeptical",
    "Traditional",
    "Forward Thinking",
    "Poetic",
]


def _path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "custom_instructions.json")


def _all() -> Dict[str, str]:
    try:
        with open(_path(), encoding="utf-8") as handle:
            data = json.load(handle)
        return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def load(user_id) -> str:
    with _lock:
        return _all().get(str(user_id), "")


def save(user_id, text: str) -> str:
    text = (text or "").strip()
    if len(text) > MAX_CHARS:
        raise ValueError("Custom instructions can be up to %d characters." % MAX_CHARS)
    with _lock:
        data = _all()
        if text:
            data[str(user_id)] = text
        else:
            data.pop(str(user_id), None)
        path = _path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False)
        os.replace(tmp, path)
    return text


def _p_path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "personalization.json")


def _all_personalization() -> Dict[str, Dict[str, Any]]:
    try:
        with open(_p_path(), encoding="utf-8") as handle:
            data = json.load(handle)
        return {str(k): v for k, v in data.items() if isinstance(v, dict)} if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _default_personalization(user_id, fallback_instructions: str = "") -> Dict[str, Any]:
    return {
        "nickname": "",
        "occupation": "",
        "profile": "",
        "traits": [],
        "trait_text": "",
        "custom_instructions": fallback_instructions,
        "display_language": "English",
        "full_name": "",
        "custom_dictionary": [],
    }


def load_personalization(user_id) -> Dict[str, Any]:
    instr = load(user_id)
    with _lock:
        saved = dict(_all_personalization().get(str(user_id), {}))
    base = _default_personalization(user_id, instr)
    for k, v in saved.items():
        if k in base:
            base[k] = v
    if not base["custom_instructions"] and instr:
        base["custom_instructions"] = instr
    if not isinstance(base["traits"], list):
        base["traits"] = []
    if not isinstance(base["custom_dictionary"], list):
        base["custom_dictionary"] = []
    return base


def save_personalization(user_id, payload: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Personalization payload must be a JSON object.")
    cur = load_personalization(user_id)

    def _clean_str(key: str, limit: int) -> str:
        val = str(payload.get(key) if key in payload else cur.get(key) or "").strip()
        if len(val) > limit:
            raise ValueError(f"{key} can be up to {limit} characters.")
        return val

    instr_raw = payload["custom_instructions"] if "custom_instructions" in payload else (
        payload["instructions"] if "instructions" in payload else cur.get("custom_instructions", "")
    )
    instr = save(user_id, str(instr_raw or ""))

    raw_traits = payload.get("traits", cur.get("traits", []))
    traits: List[str] = []
    if isinstance(raw_traits, list):
        for item in raw_traits[:20]:
            s = " ".join(str(item or "").split())[:40]
            if s and s not in traits:
                traits.append(s)

    raw_dict = payload.get("custom_dictionary", cur.get("custom_dictionary", []))
    custom_dict: List[str] = []
    if isinstance(raw_dict, list):
        for item in raw_dict[:200]:
            s = " ".join(str(item or "").split())[:80]
            if s and s not in custom_dict:
                custom_dict.append(s)

    updated = {
        "nickname": _clean_str("nickname", 80),
        "occupation": _clean_str("occupation", 160),
        "profile": _clean_str("profile", 1000),
        "traits": traits,
        "trait_text": _clean_str("trait_text", 400),
        "custom_instructions": instr,
        "display_language": _clean_str("display_language", 60) or "English",
        "full_name": _clean_str("full_name", 120),
        "custom_dictionary": custom_dict,
    }
    with _lock:
        all_data = _all_personalization()
        all_data[str(user_id)] = updated
        path = _p_path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(all_data, handle, ensure_ascii=False, indent=2)
        os.replace(tmp, path)
    return updated


def load_for_prompt(user_id) -> str:
    p = load_personalization(user_id)
    lines: List[str] = []
    if p.get("nickname"):
        lines.append(f"Preferred name / nickname: {p['nickname']}")
    if p.get("occupation"):
        lines.append(f"User occupation / role: {p['occupation']}")
    if p.get("profile"):
        lines.append(f"User profile: {p['profile']}")
    trait_parts = list(p.get("traits") or [])
    if p.get("trait_text"):
        trait_parts.append(p["trait_text"])
    if trait_parts:
        lines.append("Requested assistant traits: " + ", ".join(trait_parts))
    if p.get("display_language") and p["display_language"].lower() != "english":
        lines.append(f"Preferred display language: {p['display_language']}")
    if p.get("custom_dictionary"):
        lines.append("Custom vocabulary/terms: " + ", ".join(p["custom_dictionary"][:60]))
    if p.get("custom_instructions"):
        lines.append(p["custom_instructions"])
    return "\n".join(lines).strip()


async def auto_research_profile(user_id, db, user_name: str = "") -> Dict[str, Any]:
    """Infer personalization fields from the user's real stored memories and recent messages."""
    from app.models import ChatMessage, ChatSession, UserMemory

    cur = load_personalization(user_id)
    facts = [
        row.fact.strip()
        for row in db.query(UserMemory).filter(UserMemory.user_id == user_id).order_by(UserMemory.id.desc()).limit(40).all()
        if getattr(row, "fact", None) and row.fact.strip()
    ]
    recent_msgs = [
        row.content.strip()
        for row in (
            db.query(ChatMessage)
            .join(ChatSession, ChatMessage.session_id == ChatSession.id)
            .filter(ChatSession.user_id == user_id, ChatMessage.role == "user")
            .order_by(ChatMessage.id.desc())
            .limit(20)
            .all()
        )
        if getattr(row, "content", None) and row.content.strip()
    ]

    inferred: Dict[str, Any] = {}
    evidence_lines = ([f"Memory: {f}" for f in facts] + [f"Prompt: {m[:240]}" for m in recent_msgs])[:35]
    if evidence_lines:
        try:
            from app import llm_text
            sys_p = "Extract user profile details strictly from the provided facts/messages. Return ONLY valid JSON with keys: nickname, occupation, profile, traits (array from Chatty, Witty, Straight Shooting, Encouraging, Gen Z, Skeptical, Traditional, Forward Thinking, Poetic). Leave empty string if unknown."
            raw = await llm_text.ask(sys_p, "\n".join(evidence_lines))
            match = re.search(r"\{[\s\S]*\}", raw or "")
            if match:
                parsed = json.loads(match.group(0))
                if isinstance(parsed, dict):
                    inferred = parsed
        except Exception:
            inferred = {}

    if not inferred and evidence_lines:
        joined = " | ".join(facts or recent_msgs[:5])
        inferred = {
            "nickname": cur.get("nickname") or (user_name.split()[0] if user_name else ""),
            "occupation": cur.get("occupation") or "",
            "profile": cur.get("profile") or ("; ".join(facts[:5]) if facts else joined[:300]),
            "traits": cur.get("traits") or [],
        }

    merged = dict(cur)
    if not merged.get("nickname") and (inferred.get("nickname") or user_name):
        merged["nickname"] = str(inferred.get("nickname") or user_name.split()[0])[:80]
    if not merged.get("occupation") and inferred.get("occupation"):
        merged["occupation"] = str(inferred["occupation"])[:160]
    if not merged.get("profile") and inferred.get("profile"):
        merged["profile"] = str(inferred["profile"])[:1000]
    if isinstance(inferred.get("traits"), list):
        existing_traits = list(merged.get("traits") or [])
        for t in inferred["traits"]:
            s = str(t or "").strip()
            if s in TRAIT_PRESETS and s not in existing_traits:
                existing_traits.append(s)
        merged["traits"] = existing_traits
    if not merged.get("full_name") and user_name:
        merged["full_name"] = user_name[:120]

    return save_personalization(user_id, merged)
