"""A computer of its own for each dot: a browser, a folder, a terminal - and a
Take over button.

OpenDots gives every specialist its own cloud computer that you can watch and
take over. A SMARAN dot runs on this PC, so its "computer" is made of three
things it owns here:

  * its folder (DATA_DIR/dots/<id>) - files, notes, and where its commands
    run. That already existed (dots.workspace); its file tools cannot leave it.
  * its own browser, with a profile of its own that is KEPT between check-ins
    (DATA_DIR/dot_computers/<id>/browser). Sign in to a site there once, in
    the window, and that dot stays signed in - that dot only. Your everyday
    browser, and every other dot's, are out of its reach. The profile lives
    outside the dot's folder, so its file tools cannot read its own cookies.
  * Take over: the person gets the browser window, visible, and the dot's run
    PAUSES - every tool it calls waits until the person hands back. Time spent
    paused does not count against the check-in's time limit.

While the dot works alone the browser has no window (headless): an agent
checking in every hour should not put windows in front of the person. Taking
over opens the same profile, at the same page, in a real window.

The rules of live_browser.py hold here too: no addresses on this computer or
the local network, no typing of passwords, PINs, one-time codes or card
numbers, and nothing irreversible is pressed - "pay", "send", "delete" are
left for the person, which Take over is for.
"""
from __future__ import annotations

import contextvars
import logging
import os
import re
import shutil
import threading
import time
from typing import Any, Callable, Dict, Optional

from app.config import settings

logger = logging.getLogger(__name__)

_CODE_BROWSER: contextvars.ContextVar[bool] = contextvars.ContextVar("code_browser", default=False)
_ID = re.compile(r"^[A-Za-z0-9_-]{6,32}$")
#: How long a dot waits for the person to hand back before giving up the step.
TAKEOVER_LIMIT = 30 * 60
_SHOT_EVERY = 1.0             # seconds between screenshots taken for the panel


def dot_for(workspace: Any) -> Optional[str]:
    """The id of the dot whose folder this is, or 'code_workspace' in Code mode, else None."""
    root = getattr(workspace, "root", workspace)
    if not root:
        return "code_workspace" if _CODE_BROWSER.get() else None
    try:
        base = os.path.realpath(os.path.join(settings.DATA_DIR, "dots"))
        rel = os.path.relpath(os.path.realpath(str(root)), base)
    except ValueError:                     # another drive on Windows
        return "code_workspace" if _CODE_BROWSER.get() else None
    if _ID.match(rel):
        return rel
    return "code_workspace" if _CODE_BROWSER.get() else None


def profile_dir(dot_id: str) -> str:
    if not _ID.match(dot_id or ""):
        raise ValueError("bad dot id")
    return os.path.join(settings.DATA_DIR, "dot_computers", dot_id, "browser")


class Computer:
    """One dot's browser and its takeover state."""

    def __init__(self, dot_id: str, factory: Optional[Callable[..., Any]] = None) -> None:
        self.dot_id = dot_id
        self._factory = factory
        self.browser = None
        self.lock = threading.RLock()
        self._taken = threading.Event()
        self._taken_at = 0.0
        self._paused_total = 0.0
        self.stale = False            # the person used it: element numbers are old
        self.url = ""
        self.title = ""
        self.action = ""
        self.shot = ""
        self.shot_at = 0.0
        self.updated = 0.0

    # -- the browser ------------------------------------------------------

    def _new_browser(self, visible: bool):
        if self._factory is not None:
            return self._factory(profile=profile_dir(self.dot_id), keep_profile=True, headless=not visible)
        from app.live_browser import LiveBrowser
        return LiveBrowser(
            profile=profile_dir(self.dot_id),
            keep_profile=True,
            headless=not visible,
            allow_local=(self.dot_id == "code_workspace"),
        )

    def _ensure(self, visible: bool = False):
        """A running browser; a visible one when `visible`. Same profile, same page."""
        browser = self.browser
        if browser is not None and not browser.alive():
            browser = self.browser = None
        if browser is not None and visible and getattr(browser, "headless", False):
            # Taking over a dot that was working with no window: the same
            # profile is opened again in a window, at the same page.
            where = self.url
            self._close_browser()
            browser = self.browser = self._new_browser(True)
            browser.start()
            if where.startswith(("http://", "https://")):
                try:
                    browser.open(where)
                except Exception:  # noqa: BLE001 - the window is open either way
                    pass
            return browser
        if browser is None:
            browser = self.browser = self._new_browser(visible)
            browser.start()
        return browser

    def _close_browser(self) -> None:
        browser, self.browser = self.browser, None
        if browser is not None:
            try:
                browser.close()
            except Exception:  # noqa: BLE001
                logger.debug("closing dot browser failed", exc_info=True)

    def _remember(self, browser, action: str) -> None:
        self.action = action
        self.updated = time.time()
        page = getattr(browser, "last", None) or {}
        self.url, self.title = str(page.get("url", self.url)), str(page.get("title", self.title))
        self._screenshot(browser)

    def _screenshot(self, browser) -> None:
        try:
            self.shot = browser.screenshot() or self.shot
            self.shot_at = time.time()
        except Exception:  # noqa: BLE001 - a missing picture never fails a step
            pass

    # -- takeover ---------------------------------------------------------

    @property
    def taken(self) -> bool:
        return self._taken.is_set()

    def take_over(self) -> Dict:
        with self.lock:                       # waits for the dot's current step
            if not self._taken.is_set():
                self._taken_at = time.time()
                self._taken.set()
            browser = self._ensure(visible=True)
            try:
                browser.send("Page.bringToFront")
            except Exception:  # noqa: BLE001
                pass
            self.action = "You have the computer"
            self.updated = time.time()
            self._screenshot(browser)
        return self.status()

    def hand_back(self) -> Dict:
        if self._taken.is_set():
            self._paused_total += time.time() - self._taken_at
            self.stale = True
            self.action = "Handed back"
            self.updated = time.time()
            self._taken.clear()
        return self.status()

    def paused_seconds(self) -> float:
        """All the time the dot has spent waiting for the person, so far."""
        now = time.time()
        return self._paused_total + (now - self._taken_at if self._taken.is_set() else 0.0)

    def wait_turn(self, limit: float = TAKEOVER_LIMIT) -> Optional[str]:
        """Called before every step a dot takes. Returns None to go on, or
        what to tell the model when the person kept the computer too long."""
        if not self._taken.is_set():
            return None
        deadline = time.time() + limit
        while self._taken.is_set() and time.time() < deadline:
            time.sleep(0.5)
        if self._taken.is_set():
            return ("The person has taken over this computer and has not handed it back. Do not use it; "
                    "finish your report with what you have and say you are waiting for them.")
        return None

    # -- the dot's tools ---------------------------------------------------

    def act(self, action: str, **args) -> str:
        from app.live_browser import Refused, _page_for_model
        if self._taken.is_set():
            # wait_turn has already waited; this is the person still holding it.
            return "The person has the computer right now. Wait for them, or finish your report."
        with self.lock:
            try:
                browser = self._ensure(visible=False)
                if action in ("click", "type") and self.stale:
                    return ("The person used this browser while you were paused, so the element numbers you "
                            "had are out of date. Call browser_read first, then use the new numbers.")
                if action == "open":
                    said = browser.open(str(args.get("url", "")))
                elif action == "read":
                    said = "The page as it is now"
                elif action == "click":
                    said = browser.click(args.get("element"))
                elif action == "type":
                    enter = str(args.get("enter", "")).strip().lower() in ("1", "true", "yes", "y")
                    said = browser.type(args.get("element"), str(args.get("text", "")), enter=enter)
                elif action == "scroll":
                    said = browser.scroll(str(args.get("direction", "down")))
                elif action == "back":
                    said = browser.back()
                else:
                    return "There is no browser action %r." % action
                page = browser.snapshot()
                self.stale = False
                self._remember(browser, said)
                return "%s.\n\n%s" % (said.rstrip("."), _page_for_model(page))
            except Refused as exc:
                self.action = str(exc)
                self.updated = time.time()
                return str(exc)

    # -- the panel ---------------------------------------------------------

    def status(self, fresh: bool = False) -> Dict:
        browser = self.browser
        open_ = browser is not None and browser.alive()
        if fresh and open_ and time.time() - self.shot_at > _SHOT_EVERY and self.lock.acquire(timeout=0.2):
            # While the person drives, the picture follows them.
            try:
                try:
                    href = browser.evaluate("location.href")
                    title = browser.evaluate("document.title")
                    self.url, self.title = str(href or self.url), str(title or self.title)
                except Exception:  # noqa: BLE001
                    pass
                self._screenshot(browser)
            finally:
                self.lock.release()
        return {
            "open": open_,
            "window": open_ and not getattr(browser, "headless", False),
            "taken": self._taken.is_set(),
            "url": self.url, "title": self.title, "action": self.action,
            "screenshot": self.shot if open_ else "",
            "updated": self.updated,
            "signed_in_data": os.path.isdir(profile_dir(self.dot_id)),
        }

    def finish_run(self) -> None:
        """A check-in ended. The window closes unless the person has it; the
        profile - sign-ins and all - stays for the next check-in."""
        with self.lock:
            if not self._taken.is_set():
                self._close_browser()

    def close(self) -> None:
        with self.lock:
            if self._taken.is_set():
                self.hand_back()
            self._close_browser()


_computers: Dict[str, Computer] = {}
_registry = threading.Lock()


def get(dot_id: str) -> Computer:
    if not _ID.match(dot_id or ""):
        raise ValueError("bad dot id")
    with _registry:
        computer = _computers.get(dot_id)
        if computer is None:
            computer = _computers[dot_id] = Computer(dot_id)
        return computer


def existing(dot_id: str) -> Optional[Computer]:
    with _registry:
        return _computers.get(dot_id)


def gate(workspace: Any) -> Optional[str]:
    """Before any tool a dot uses: wait while the person has its computer."""
    dot_id = dot_for(workspace)
    if not dot_id:
        return None
    computer = existing(dot_id)
    return computer.wait_turn() if computer is not None else None


def forget(dot_id: str) -> None:
    """Close the dot's browser and delete its profile - every sign-in in it."""
    computer = existing(dot_id)
    if computer is not None:
        computer.close()
    folder = os.path.dirname(profile_dir(dot_id))
    for _ in range(10):
        shutil.rmtree(folder, ignore_errors=True)
        if not os.path.exists(folder):
            break
        time.sleep(0.3)
    with _registry:
        _computers.pop(dot_id, None)


def close_all() -> None:
    with _registry:
        computers = list(_computers.values())
    for computer in computers:
        computer.close()


def tool(workspace: Any, action: str, **args) -> str:
    """The browser tools' entry point: refused outside a dot's own folder or Code agent."""
    dot_id = dot_for(workspace)
    if not dot_id:
        return ("Only dots have a browser of their own. In Code, open pages with the preview, "
                "or ask for Live browsing.")
    return get(dot_id).act(action, **args)
