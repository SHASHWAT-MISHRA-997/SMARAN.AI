"""HTTP for live browsing: start a task and watch it, or stop it.

One task at a time. There is one screen and one person watching it, and two
agents driving two windows at once would be impossible to follow.
"""

from __future__ import annotations

import asyncio
import json
import queue
import threading
from typing import Optional

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import live_browser
from .database import get_db


def get_current_user(request: Request, db: Session = Depends(get_db),
                     session_token: Optional[str] = Cookie(None)):
    """main.get_current_user, looked up when called to avoid a circular import."""
    from .main import get_current_user as check
    return check(request, db, session_token)

router = APIRouter(prefix="/api/browse", tags=["live-browsing"])

_active = threading.Lock()
_stop = threading.Event()


class BrowseRequest(BaseModel):
    task: str = Field(..., min_length=1, max_length=2000)
    #: "code": SMARAN Code's in-built browser - the one its panel shows, which
    #: may open the project's own localhost dev server and stays open after.
    target: str = Field("live", pattern=r"^(live|code)$")


class _CodeBrowser:
    """SMARAN Code's browser, lent to run_task.

    The panel's Run button used to start the Live Browser instead: a separate,
    headless window that refuses localhost and closes when done. So "Open
    http://localhost:3000, test login" - the panel's own example - was refused,
    and whatever it did browse never appeared in the panel. This hands
    run_task the panel's own browser, keeps it open afterwards, and updates the
    panel's picture after every step.
    """

    _ACTIONS = ("open", "click", "type", "scroll", "back")

    def __init__(self, computer):
        self._computer = computer
        self._browser = None

    def start(self) -> None:
        self._browser = self._computer._ensure(visible=False)

    def close(self) -> None:
        # Kept open: the person goes on looking at it in the panel.
        if self._browser is not None:
            try:
                self._computer._remember(self._browser, self._computer.action or "Task finished")
            except Exception:  # noqa: BLE001 - only the picture is lost
                pass

    def __getattr__(self, name):
        attr = getattr(self._browser, name)
        if name in self._ACTIONS and callable(attr):
            def step(*args, **kwargs):
                said = attr(*args, **kwargs)
                try:
                    self._computer._remember(self._browser, str(said))
                except Exception:  # noqa: BLE001
                    pass
                return said
            return step
        return attr


@router.get("/status")
def status(current_user=Depends(get_current_user)):
    """Whether live browsing can run here, and whether it is running."""
    browser = live_browser.find_browser()
    return {
        "available": bool(browser),
        "browser": browser.rsplit("\\", 1)[-1].rsplit("/", 1)[-1] if browser else None,
        "running": _active.locked(),
    }


class SteerRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)
    kind: str = Field("browse", pattern=r"^(browse|computer)$")


@router.post("/steer")
def steer(body: SteerRequest, current_user=Depends(get_current_user)):
    """Tell the running browser or computer agent something; it reads it before its next step."""
    from . import agent_steer, control_session
    running = _active.locked() if body.kind == "browse" else any(
        s["actor"] == "computer-agent" for s in control_session.active())
    if not running:
        raise HTTPException(status_code=409, detail="Nothing is running to tell.")
    try:
        waiting = agent_steer.add(body.kind, body.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"waiting": waiting}


@router.post("/stop")
def stop(current_user=Depends(get_current_user)):
    _stop.set()
    return {"stopping": _active.locked()}


@router.post("")
async def browse(body: BrowseRequest, current_user=Depends(get_current_user)):
    if not _active.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="A browsing task is already running. "
                                                    "Stop it first.")
    _stop.clear()
    events: "queue.Queue[Optional[dict]]" = queue.Queue()

    browser = None
    if body.target == "code":
        from . import dot_computer
        browser = _CodeBrowser(dot_computer.get("code_workspace"))
    else:
        browser = live_browser.LiveBrowser(headless=True)

    def work() -> None:
        try:
            live_browser.run_task(body.task, events.put, _stop.is_set, browser=browser)
        finally:
            events.put(None)
            _active.release()

    threading.Thread(target=work, name="live-browser", daemon=True).start()

    async def stream():
        loop = asyncio.get_running_loop()
        while True:
            event = await loop.run_in_executor(None, events.get)
            if event is None:
                break
            yield json.dumps(event) + "\n"

    return StreamingResponse(stream(), media_type="application/x-ndjson")


class CodeBrowserAction(BaseModel):
    action: str = Field(..., pattern=r"^(open|read|click|type|scroll|back)$")
    url: str = Field("", max_length=2000)
    element: Optional[int] = Field(None, ge=0, le=5000)
    text: str = Field("", max_length=2000)
    enter: bool = False
    direction: str = Field("down", pattern=r"^(up|down)$")


@router.get("/code-browser")
async def code_browser_status(current_user=Depends(get_current_user)):
    """Live state and screenshot of SMARAN Code's in-built browser."""
    from . import dot_computer
    computer = dot_computer.existing("code_workspace")
    if computer is None:
        return {"open": False, "window": False, "taken": False, "url": "", "title": "",
                "action": "", "screenshot": "", "updated": 0, "elements": []}
    status_data = await asyncio.to_thread(computer.status, True)
    page = getattr(computer.browser, "last", None) or {}
    status_data["elements"] = page.get("elements", [])[:40]
    return status_data


@router.post("/code-browser/act")
async def code_browser_act(body: CodeBrowserAction, current_user=Depends(get_current_user)):
    """Operate SMARAN Code's in-built browser directly from the UI or agent."""
    from . import dot_computer
    computer = dot_computer.get("code_workspace")
    summary = await asyncio.to_thread(
        computer.act,
        body.action,
        url=body.url,
        element=body.element,
        text=body.text,
        enter="yes" if body.enter else "",
        direction=body.direction,
    )
    status_data = await asyncio.to_thread(computer.status, False)
    page = getattr(computer.browser, "last", None) or {}
    return {
        **status_data,
        # A step the browser would not take comes back as its reason alone,
        # with no page after it: said as a refusal so the drawer can show it.
        "summary": summary.split("\n\nADDRESS:")[0],
        "refused": "\n\nADDRESS:" not in summary,
        "elements": page.get("elements", [])[:40],
        "text": page.get("text", "")[:2000],
    }


@router.post("/code-browser/take-over")
async def code_browser_take_over(current_user=Depends(get_current_user)):
    from . import dot_computer
    return await asyncio.to_thread(dot_computer.get("code_workspace").take_over)


@router.post("/code-browser/hand-back")
async def code_browser_hand_back(current_user=Depends(get_current_user)):
    from . import dot_computer
    return dot_computer.get("code_workspace").hand_back()


@router.post("/code-browser/close")
async def code_browser_close(current_user=Depends(get_current_user)):
    from . import dot_computer
    computer = dot_computer.existing("code_workspace")
    if computer is not None:
        await asyncio.to_thread(computer.close)
    return {"closed": True}
