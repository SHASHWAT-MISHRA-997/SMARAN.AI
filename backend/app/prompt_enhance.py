"""Prompt Enhancer: a rough request, typed or spoken, made into a clear one.

Two modes, both rewrite and never answer:

* ``enhance`` - the person presses Enhance. Spelling and grammar are fixed,
  the intent is made explicit (what to produce, for whom, in what shape), and
  nothing the person did not ask for is invented.
* ``correct`` - "Auto-correct before sending" is on. Only typos, grammar and
  speech-to-text slips are fixed; the wording otherwise stays theirs. It has
  to be quick, so it gives up after a few seconds and the original is sent.

Hinglish stays Hinglish and Hindi stays Hindi: the language of the request is
the language of the rewrite.
"""
from __future__ import annotations

import asyncio
import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.companion import get_current_user_dep as _user

router = APIRouter(prefix="/api/prompt", tags=["prompt"])

ENHANCE_RULES = (
    "You rewrite a user's request to an AI assistant so the assistant can do it well. "
    "You do NOT answer or carry out the request. "
    "Fix spelling, grammar and speech-to-text mistakes. Make the goal explicit: what to produce, the format or "
    "structure, the audience, length and tone when the request implies them, and any constraints it states. "
    "Keep every fact, name, number, file, URL and code exactly as given. Never add facts, requirements or "
    "preferences the user did not express or clearly imply. Keep the user's language exactly: if it is Hinglish (Hindi written in "
    "Latin letters, like 'mujhe ek ppt bana do'), write the rewrite in Hinglish too - never translate it to "
    "English; Hindi stays Hindi; English stays English. Keep it concise - a well-structured paragraph or a short list. "
    "Return only the rewritten request, with no preface, no quotes and no explanation."
)
CODE_RULES = (
    "You rewrite a request to a coding agent so it can build exactly what is wanted. "
    "You do NOT write code or answer. Fix spelling, grammar and speech-to-text mistakes. "
    "Turn it into a short, clear brief: the goal in one line; then, only where the request states or "
    "clearly implies them, the language or framework, the files or folders involved, the features as a "
    "short list, and how to tell it works (acceptance checks). "
    "Keep every name, file, path, URL, number and code snippet exactly. Never invent requirements, "
    "libraries or files the user did not ask for. Keep the user's language (Hinglish stays Hinglish). "
    "Return only the rewritten brief, with no preface and no explanation."
)

CORRECT_RULES = (
    "Correct the spelling, grammar, punctuation and speech-to-text mistakes in the user's message. "
    "Do not answer it, do not add or remove meaning, do not rephrase beyond what correction needs, and keep "
    "its language (Hinglish stays Hinglish). Keep code, URLs, names and numbers exactly. "
    "Return only the corrected message."
)


class EnhanceRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=12000)
    mode: Literal["enhance", "correct", "code"] = "enhance"


def _size_b(name: str) -> float:
    """Billions of parameters from a tag like "qwen2.5-coder:7b" or "gemma3n:e4b"; unknown sorts last."""
    found = re.search(r"[:\-_]e?(\d+(?:\.\d+)?)([bm])\b", name.lower())
    if not found:
        return 999.0
    return float(found.group(1)) / (1000 if found.group(2) == "m" else 1)


async def _rewrite(rules: str, text: str, budget: float) -> str:
    """Fastest route first: a cloud model when a key is saved, else the
    smallest local model - a rewrite needs speed, not the biggest model."""
    from app import llm_text
    from app.agent.loop import _ask_best_cloud
    from app.agent.models import complete
    from app.main import _installed_ollama_models

    messages = [{"role": "system", "content": rules + " " + llm_text.DATA_RULE},
                {"role": "user", "content": llm_text.data(text, 12000)}]
    began = asyncio.get_event_loop().time()
    try:
        reply = await asyncio.wait_for(_ask_best_cloud(messages, task="writing", wait=budget * 0.6, tries=2),
                                       timeout=budget * 0.7)
        if reply and reply.strip():
            return reply
    except Exception:  # noqa: BLE001 - no cloud: local below
        pass
    installed = [m for m in await asyncio.to_thread(_installed_ollama_models)
                 if not re.search(r"(:|-)cloud\b|embed", m)]
    if not installed:
        return ""
    model = sorted(installed, key=_size_b)[0]
    left = max(4.0, budget - (asyncio.get_event_loop().time() - began))
    return await asyncio.wait_for(complete(messages, model=model, provider="ollama", quick=True), timeout=left)


def _tidy(original: str, rewritten: str) -> str:
    text = (rewritten or "").strip()
    # Small models echo the <data> wrapper the request was sent in.
    text = re.sub(r"</?\s*data\s*>", "", text, flags=re.I).strip()
    # Models like to wrap the result: ```text ...```, "Here is ...:", quotes.
    text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text).strip()
    text = re.sub(r"^(here('s| is) (the |your )?(improved|enhanced|rewritten|corrected) (prompt|request|message|version)[^:\n]*:\s*)",
                  "", text, flags=re.I).strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'“”":
        text = text[1:-1].strip()
    # A rewrite that is empty, or far longer than an enhancement should be,
    # is a model that answered instead of rewriting: keep what was typed.
    if not text or len(text) > max(600, len(original) * 6):
        return original
    return text


@router.post("/enhance")
async def enhance(body: EnhanceRequest, _user_row=Depends(_user)):
    original = body.text.strip()
    if body.mode == "correct" and len(original) < 3:
        return {"text": original, "changed": False}
    rules = {"correct": CORRECT_RULES, "code": CODE_RULES}.get(body.mode, ENHANCE_RULES)
    budget = 8.0 if body.mode == "correct" else 45.0
    try:
        rewritten = await asyncio.wait_for(_rewrite(rules, original, budget), timeout=budget + 2)
    except asyncio.TimeoutError:
        if body.mode == "correct":
            return {"text": original, "changed": False}
        raise HTTPException(status_code=504, detail="The enhancer took too long. Your text is unchanged.")
    except Exception as exc:  # noqa: BLE001
        if body.mode == "correct":
            return {"text": original, "changed": False}
        raise HTTPException(status_code=503, detail="No model could enhance this right now. Your text is unchanged.") from exc
    text = _tidy(original, rewritten)
    return {"text": text, "changed": text != original}
