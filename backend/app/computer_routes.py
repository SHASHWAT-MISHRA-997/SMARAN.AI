"""/api/computer: SMARAN operates the computer towards a goal, step by step."""

from __future__ import annotations

import asyncio
import json
from typing import Optional

from fastapi import APIRouter, Cookie, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import computer_agent, control_session
from .database import get_db


def get_current_user(request: Request, db: Session = Depends(get_db),
                     session_token: Optional[str] = Cookie(None)):
    from .main import get_current_user as check
    return check(request, db, session_token)


router = APIRouter(prefix="/api/computer", tags=["computer-use"])


class Goal(BaseModel):
    goal: str = Field(..., min_length=2, max_length=2000)


class Said(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    #: A screen question was answered in the last minute and a half, so
    #: "and this button?" is about the same screen.
    screen_followup: bool = False


@router.post("/classify")
def classify(said: Said, _user=Depends(get_current_user)):
    """Is this, said in chat or Speak, something to do (app/act.py)? Deciding
    does nothing by itself: the page then runs it, through /run or the app's
    own controls. `off` says the Capabilities switch forbids the computer."""
    from . import act, control_prefs
    from .main import is_screen_question
    # "Meri screen par kya dikh raha hai?" typed in chat went to a web search:
    # only the Speak path asked this. A question about the screen is answered
    # by looking at it.
    if is_screen_question(said.text, follow_up=said.screen_followup):
        if control_prefs.switched_off():
            return {"kind": "screen", "off": control_prefs.OFF_MESSAGE}
        return {"kind": "screen"}
    got = act.classify(said.text)
    if got and got["kind"] == "computer" and control_prefs.switched_off():
        return {**got, "off": control_prefs.OFF_MESSAGE}
    return got or {"kind": None}


@router.post("/run")
async def run(goal: Goal, _user=Depends(get_current_user)):
    """Stream the run as NDJSON. POST /api/control/stop ends it."""
    token = control_session.begin("Computer use: " + goal.goal[:120], actor="computer-agent")
    queue: asyncio.Queue = asyncio.Queue()

    async def work():
        try:
            await computer_agent.run(goal.goal, queue.put_nowait, token)
        except Exception as exc:  # noqa: BLE001 - shown, not swallowed
            queue.put_nowait({"type": "error", "message": str(exc)[:300]})
        finally:
            control_session.stop(token)
            queue.put_nowait(None)

    async def stream():
        yield json.dumps({"type": "session", "token": token}) + "\n"
        task = asyncio.create_task(work())
        try:
            while True:
                event = await queue.get()
                if event is None:
                    break
                yield json.dumps(event) + "\n"
        finally:
            # The page went away: stop, rather than keep driving the mouse.
            control_session.stop(token)
            await asyncio.wait([task], timeout=5)

    return StreamingResponse(stream(), media_type="application/x-ndjson")
