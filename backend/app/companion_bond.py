"""How close you and each character have grown - Grok's companion "affection",
done honestly.

It used to be that every voice call with Amarya or Myra started from nothing:
the call was given a voice and a personality, and none of what SMARAN already
remembered about the person, nor anything said in earlier calls. This keeps,
per person and per character:

- points (0-100): grow with real calls - more for a longer conversation, a
  little for kind words - and fall for rude ones, and slowly with weeks of
  silence;
- the last few things talked about, so the next call can pick them up.

Both go into the call's instructions, so the level changes how she talks, and
the moments are what she remembers. Nothing here is decoration: every number
comes from calls that happened, and the rules are below in plain sight.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Text

from app.database import Base

#: (lowest points, name, how she talks at that level)
LEVELS = (
    (0, "Stranger", "You are still getting to know this person. Be warm and polite, a little reserved; "
                    "do not act familiar or claim a shared history you do not have."),
    (10, "Acquaintance", "You have talked a few times. Be friendly and easy; you may refer to what you "
                         "remember about them, lightly."),
    (30, "Friend", "You are friends. Be relaxed and personal, tease gently when it fits, and bring up "
                   "what you talked about before when it is relevant."),
    (60, "Close friend", "You are close. Be open and caring, notice their mood, ask how the things they "
                         "told you about went, and use their name naturally."),
    (85, "Best friend", "You are best friends. Be completely at ease and affectionate, celebrate their wins, "
                        "comfort them on bad days, and talk like someone who knows them well."),
)

CHARACTERS = {"amarya": "amarya", "myraa": "amarya", "evelyn": "amarya", "myra": "myra", "core": "core"}

KIND = re.compile(r"\b(thank(s| you)|shukriya|dhanyavaad|dhanyavad|love you|miss(ed)? you|you'?re (the )?best|"
                  r"good job|well done|bahut accha|you'?re sweet|i like you)\b", re.I)
RUDE = re.compile(r"\b(shut up|stupid|idiot|useless|bakwas|chup kar|hate you|dumb)\b", re.I)

MAX_MOMENTS = 6


class CompanionBond(Base):
    __tablename__ = "companion_bonds"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    character = Column(String, nullable=False)
    points = Column(Float, nullable=False, default=0.0)
    calls = Column(Integer, nullable=False, default=0)
    seconds = Column(Float, nullable=False, default=0.0)
    last_call = Column(DateTime, nullable=True)
    moments = Column(Text, nullable=True)        # JSON list of {"date", "about"}


def character_of(persona: str) -> str:
    return CHARACTERS.get((persona or "").lower(), "amarya")


def level_for(points: float) -> Dict:
    current = LEVELS[0]
    for entry in LEVELS:
        if points >= entry[0]:
            current = entry
    index = LEVELS.index(current)
    following = LEVELS[index + 1] if index + 1 < len(LEVELS) else None
    return {"name": current[1], "tone": current[2], "floor": current[0],
            "next_name": following[1] if following else None,
            "next_at": following[0] if following else None}


def _get(db, user_id: int, character: str) -> CompanionBond:
    bond = db.query(CompanionBond).filter(CompanionBond.user_id == user_id,
                                          CompanionBond.character == character).first()
    if not bond:
        bond = CompanionBond(user_id=user_id, character=character, points=0.0, calls=0, seconds=0.0)
        db.add(bond)
        db.flush()
    return bond


def _decay(bond: CompanionBond, now: datetime) -> None:
    """One point for each full week without a call, never below zero."""
    if bond.last_call and bond.points > 0:
        weeks = (now - bond.last_call).days // 7
        if weeks > 0:
            bond.points = max(0.0, bond.points - weeks)
            bond.last_call = bond.last_call + timedelta(weeks=weeks)


def _moments(bond: CompanionBond) -> List[Dict]:
    try:
        return json.loads(bond.moments or "[]")
    except ValueError:
        return []


def status(db, user_id: int, persona: str, now: Optional[datetime] = None) -> Dict:
    character = character_of(persona)
    bond = _get(db, user_id, character)
    _decay(bond, now or datetime.now())
    db.commit()
    return {"character": character, "points": round(bond.points, 1), "calls": bond.calls,
            "minutes": round(bond.seconds / 60, 1),
            "last_call": bond.last_call.isoformat() if bond.last_call else None,
            "level": level_for(bond.points), "moments": _moments(bond)}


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
            if len(words) >= 5 and not GREETING.match(sentence.strip()) and not KIND.search(sentence):
                candidates.append(" ".join(words))
    if not candidates:
        return ""
    text = max(candidates, key=len)
    return text[:160] + ("…" if len(text) > 160 else "")


def record_call(db, user_id: int, persona: str, user_lines: List[str], seconds: float,
                now: Optional[datetime] = None) -> Dict:
    """Count a finished call. A call shorter than 20 s or with fewer than two
    things said by the person is not a conversation and changes nothing."""
    now = now or datetime.now()
    character = character_of(persona)
    bond = _get(db, user_id, character)
    _decay(bond, now)
    said = [line for line in user_lines if line and line.strip()]
    if seconds < 20 or len(said) < 2:
        db.commit()
        return {"counted": False, **status(db, user_id, persona, now)}
    gained = 1 + min(2, len(said) // 6)            # 1 to 3 for the conversation itself
    text = " ".join(said)
    gained += min(2, len(KIND.findall(text)))      # up to 2 for kindness
    gained -= 2 * min(2, len(RUDE.findall(text)))  # rudeness costs more than kindness earns
    bond.points = max(0.0, min(100.0, bond.points + gained))
    bond.calls += 1
    bond.seconds += seconds
    bond.last_call = now
    about = _about(said)
    if about:
        moments = _moments(bond) + [{"date": now.strftime("%d %b"), "about": about}]
        bond.moments = json.dumps(moments[-MAX_MOMENTS:], ensure_ascii=False)
    db.commit()
    return {"counted": True, "gained": gained, **status(db, user_id, persona, now)}


def reset(db, user_id: int, persona: str) -> None:
    character = character_of(persona)
    db.query(CompanionBond).filter(CompanionBond.user_id == user_id,
                                   CompanionBond.character == character).delete()
    db.commit()


def call_context(db, user_id: int, persona: str, facts: List[str]) -> str:
    """What goes into the call's instructions: the level's way of talking, what
    SMARAN remembers about the person, and the last calls with this character."""
    info = status(db, user_id, persona)
    lines = [f"YOUR RELATIONSHIP WITH THIS PERSON: {info['level']['name']} "
             f"({info['calls']} earlier calls). {info['level']['tone']}"]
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
