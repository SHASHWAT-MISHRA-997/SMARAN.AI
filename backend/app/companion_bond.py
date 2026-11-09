"""What Amarya and Myra remember of earlier calls.

Every voice call used to start from nothing. This keeps, per person and per
character, how many calls there have been and the last few things talked
about, so the next call can pick them up ("how did the driving test go?").

There used to be a relationship level here as well, in five named steps,
shown as a badge in Speak and fed to the character as how familiar to act.
The owner had it removed (2026-11-09): no levels, no points, no badge.
The table keeps its name and its old points column so earlier call memories
survive; nothing reads the points any more.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Dict, List, Optional

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Text

from app.database import Base

CHARACTERS = {"amarya": "amarya", "myraa": "amarya", "evelyn": "amarya", "myra": "myra", "core": "core"}

# Thanks and pleasantries say nothing about what a call was about.
PLEASANTRY = re.compile(r"\b(thank(s| you)|shukriya|dhanyavaad|dhanyavad|love you|miss(ed)? you|you'?re (the )?best|"
                        r"good job|well done|bahut accha|you'?re sweet|i like you)\b", re.I)

MAX_MOMENTS = 6


class CompanionBond(Base):
    __tablename__ = "companion_bonds"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    character = Column(String, nullable=False)
    points = Column(Float, nullable=False, default=0.0)   # unused since the levels were removed
    calls = Column(Integer, nullable=False, default=0)
    seconds = Column(Float, nullable=False, default=0.0)
    last_call = Column(DateTime, nullable=True)
    moments = Column(Text, nullable=True)        # JSON list of {"date", "about"}


def character_of(persona: str) -> str:
    return CHARACTERS.get((persona or "").lower(), "amarya")


def _get(db, user_id: int, character: str) -> CompanionBond:
    bond = db.query(CompanionBond).filter(CompanionBond.user_id == user_id,
                                          CompanionBond.character == character).first()
    if not bond:
        bond = CompanionBond(user_id=user_id, character=character, points=0.0, calls=0, seconds=0.0)
        db.add(bond)
        db.flush()
    return bond


def _moments(bond: CompanionBond) -> List[Dict]:
    try:
        return json.loads(bond.moments or "[]")
    except ValueError:
        return []


def status(db, user_id: int, persona: str) -> Dict:
    character = character_of(persona)
    bond = _get(db, user_id, character)
    db.commit()
    return {"character": character, "calls": bond.calls, "minutes": round(bond.seconds / 60, 1),
            "last_call": bond.last_call.isoformat() if bond.last_call else None,
            "moments": _moments(bond)}


GREETING = re.compile(r"^(hi|hello|hey|namaste|good (morning|evening|night)|how are you|kaise ho|bye|ok|okay)\b", re.I)


def _about(user_lines: List[str]) -> str:
    """What the call was about, in the person's own words: the most telling
    thing they said - the longest sentence that is not a greeting or a
    goodbye. (The first sentence was tried and kept "Hi Amarya, how are you
    today?" while the call was about a driving test on Friday.)"""
    candidates = []
    for line in user_lines:
        for sentence in re.split(r"(?<=[.!?])\s*", line.strip()):
            words = sentence.split()
            if len(words) >= 5 and not GREETING.match(sentence.strip()) and not PLEASANTRY.search(sentence):
                candidates.append(" ".join(words))
    if not candidates:
        return ""
    text = max(candidates, key=len)
    return text[:160] + ("…" if len(text) > 160 else "")


def record_call(db, user_id: int, persona: str, user_lines: List[str], seconds: float,
                now: Optional[datetime] = None) -> Dict:
    """Remember a finished call. A call shorter than 20 s or with fewer than
    two things said by the person is not a conversation and changes nothing."""
    now = now or datetime.now()
    character = character_of(persona)
    bond = _get(db, user_id, character)
    said = [line for line in user_lines if line and line.strip()]
    if seconds < 20 or len(said) < 2:
        db.commit()
        return {"counted": False, **status(db, user_id, persona)}
    bond.calls += 1
    bond.seconds += seconds
    bond.last_call = now
    about = _about(said)
    if about:
        moments = _moments(bond) + [{"date": now.strftime("%d %b"), "about": about}]
        bond.moments = json.dumps(moments[-MAX_MOMENTS:], ensure_ascii=False)
    db.commit()
    return {"counted": True, **status(db, user_id, persona)}


def call_context(db, user_id: int, persona: str, facts: List[str]) -> str:
    """What goes into the call's instructions: what SMARAN remembers about the
    person, and the last calls with this character."""
    info = status(db, user_id, persona)
    lines = [f"EARLIER CALLS WITH THIS PERSON: {info['calls']}."]
    if facts:
        lines.append("WHAT YOU KNOW ABOUT THEM (from SMARAN's memory; use it naturally, never recite it):")
        lines += [f"- {fact}" for fact in facts[:12]]
    if info["moments"]:
        lines.append("YOUR LAST CALLS TOGETHER (they said):")
        lines += [f"- {m['date']}: \"{m['about']}\"" for m in info["moments"][-4:]]
        lines.append("If it fits, ask how one of these turned out. Do not invent calls that are not listed.")
    else:
        lines.append("This is your first real call together - do not pretend otherwise.")
    return "\n".join(lines)
