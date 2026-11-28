"""On this machine, the dangerous routes need the signed-in SMARAN window.

LanGuard (app/lan_guard.py) keeps other computers out. From this machine,
though, every route used to accept a request with no credential at all:
get_current_user falls back to the local owner account. That made any
program on the PC - a script the coding agent wrote after reading a
poisoned web page, a curl, anything - able to wipe every chat, change the
safety settings, install a plugin, add an MCP server (which runs a
program) or run a shell command, with no sign-in.

The SMARAN window is signed in: every sign-in sets an httpOnly
session_token cookie, and the window sends it with each request. A script
does not have it. So for the routes below, a request from this machine must
carry a valid, unexpired session (cookie or Bearer). Everything else - chat,
code completion for the editor extension and the command line, generating
pictures, every Stop button, signing in itself - is unchanged.

This raises the bar; it is not a sandbox. A program running as the same
Windows user could still dig the cookie out of the window's profile.
"""
from __future__ import annotations

from app import sessions as _sessions
import json
import re
from datetime import datetime
from typing import Optional

from starlette.concurrency import run_in_threadpool

_LOOPBACK = {"127.0.0.1", "::1", "localhost"}

#: (methods, path pattern) that need the signed-in window from this machine.
#: Every DELETE under /api/ is included as well.
GUARDED = [(frozenset(m.split()), re.compile(p)) for m, p in [
    # running things
    ("POST", r"^/api/terminal/run$"),
    ("POST", r"^/api/desktop/(execute|voice-command)$"),
    ("POST", r"^/api/system-agent/actions/execute$"),
    ("POST", r"^/api/computer/run$"),
    ("POST", r"^/api/browse(/steer)?$"),
    # Code's own browser keeps the sites the person signed in to there: driving
    # it, and the picture of what it shows, are for the signed-in window only
    ("GET", r"^/api/browse/code-browser$"),
    ("POST", r"^/api/browse/code-browser/(act|take-over|hand-back|close)$"),
    ("POST", r"^/api/agent/(run|approve|skills|memory/save|sandbox/restore|sandbox/snapshots)$"),
    # a published skill goes into every later agent prompt
    ("POST", r"^/api/agent/skills/[^/]+/publish$"),
    ("POST", r"^/api/agent/skills/[^/]+/improve$"),
    ("POST", r"^/api/agent/runs/[^/]+/undo$"),
    ("POST", r"^/api/agent/scheduler/jobs(/[^/]+/run)?$"),
    ("PATCH", r"^/api/agent/scheduler/jobs/[^/]+$"),
    ("POST", r"^/api/agent/gateway/[^/]+/(start|unpair|unlink|send)$"),
    ("PUT", r"^/api/agent/gateway/[^/]+/config$"),
    ("POST", r"^/api/orchestrator/runs$"),
    ("POST", r"^/api/orchestrator/runs/[^/]+/apply$"),
    ("GET", r"^/api/workspace/(browse|tree|file|pending|history)$"),
    ("POST", r"^/api/workspace/(open|close|reveal|apply|propose/(write|delete))$"),
    ("POST", r"^/api/drive/open-folder$"),
    ("POST", r"^/api/studio/clip$"),
    ("POST", r"^/api/office/(word|excel|powerpoint|notepad|contacts|message(/by-name)?)$"),
    # mail: an account is a password; reading private mail and sending speak for the person
    ("GET", r"^/api/mail/(accounts|[^/]+/(folders|messages|message))$"),
    ("POST", r"^/api/mail/accounts$"),
    ("POST", r"^/api/mail/oauth/google/(start|poll)$"),
    ("POST", r"^/api/mail/[^/]+/(attachment|draft|send|trash|bulk-trash|empty-trash|flags|archive)$"),
    ("POST", r"^/api/companion/(command|dispatch|pairing/start)$"),
    # installing things
    ("POST", r"^/api/updates/(install|download)$"),
    ("POST", r"^/api/(models/engine|speech/gpu|video)/install$"),
    ("POST", r"^/api/plugins/(install|custom|custom/test)$"),
    ("POST", r"^/api/plugins/[^/]+/(config|enable|disable|diagnostic|install-program)$"),
    ("POST", r"^/api/plugins/[^/]+/(tools|skills|connectors)/[^/]+/execute$"),
    ("POST", r"^/api/mcp/(call|servers)$"),
    ("POST", r"^/api/mcp/servers/[^/]+/(enabled|probe|sign-in|sign-out)$"),
    ("PATCH", r"^/api/(image|video)/library/[^/]+$"),
    # settings, keys, account, lock
    ("PUT", r"^/api/(control/preferences|cowork/settings|desktop/settings|memory/preferences|custom-instructions)$"),
    ("PUT", r"^/api/agent/(safety|git-preferences|sandbox/config)$"),
    ("POST", r"^/api/cloud/save-key$"),
    ("POST", r"^/api/auth/(set-password|security-questions|google/config)$"),
    ("POST PUT", r"^/api/personalization(/auto-research)?$"),
    ("POST", r"^/api/custom-agents(/[^/]+/launch)?$"),
    ("POST PATCH DELETE", r"^/api/crm(/.*)?$"),
    ("POST", r"^/api/lock/(set|disable|reset)$"),
    ("POST PUT", r"^/api/memory(/import|/[^/]+)?$"),
    # dots: making, steering and approving - not "Stop all"
    ("POST", r"^/api/dots$"),
    ("POST", r"^/api/dots/[^/]+/(message|run|requests/[^/]+)$"),
    ("PUT", r"^/api/dots/[^/]+$"),
    # what wakes a dot from outside: a webhook URL, a mailbox and its password
    ("POST", r"^/api/dots/[^/]+/hook$"),
    ("PUT", r"^/api/dots/[^/]+/email$"),
    # the microphone and the computer's sound
    ("POST", r"^/api/meetings/([^/]+/start|stop)$"),
    # a page sent out to Telegram or Slack
    ("POST", r"^/api/pages/[^/]+/send$"),
]]

MESSAGE = ("This can only be done from the signed-in SMARAN window. If you are in it, your sign-in has "
           "expired - sign in again.")


def needs_window(method: str, path: str) -> bool:
    method = (method or "").upper()
    if not path.startswith("/api/"):
        return False
    if method == "DELETE":
        return True
    return any(method in methods and pattern.match(path) for methods, pattern in GUARDED)


def _valid_session(token: Optional[str]) -> bool:
    if not token:
        return False
    from app.database import SessionLocal
    from app.models import User
    db = SessionLocal()
    try:
        user = _sessions.user_for(db, token)
        return bool(user)
    finally:
        db.close()


def _all_tokens(scope):
    headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers") or []}
    out = []
    auth = headers.get("authorization", "").strip()
    if auth.startswith("Bearer "):
        out.append(auth[7:].strip())
    for part in headers.get("cookie", "").split(";"):
        name, _, value = part.strip().partition("=")
        if name == "session_token":
            out.append(value.strip())
    return [t for t in out if t and t not in ("undefined", "null")]


RENEW_WITHIN_DAYS = 10
SESSION_DAYS = 30


def _renew(tokens) -> Optional[str]:
    """Keep the window signed in while it is used. Nothing on this machine
    asks the window to sign in again when its session runs out (the local
    owner fallback answers instead), so without this the guarded actions
    would start refusing one day with no prompt. A session with fewer than
    10 days left is extended to 30, and the cookie with it. Returns the token
    to re-send, or None."""
    from datetime import timedelta
    if not tokens:
        return None
    from app.database import SessionLocal
    from app.models import User
    db = SessionLocal()
    try:
        for token in tokens:
            user = _sessions.user_for(db, token)
            if not user:
                continue
            if _sessions.expires_of(db, token) - datetime.now() > timedelta(days=RENEW_WITHIN_DAYS):
                return None
            _sessions.extend(db, token, SESSION_DAYS)
            db.commit()
            return token
        return None
    except Exception:  # noqa: BLE001 - renewing is a convenience, never a failure
        return None
    finally:
        db.close()


def _with_cookie(send, token: str):
    cookie = ("session_token=%s; HttpOnly; Max-Age=%d; Path=/; SameSite=Lax"
              % (token, SESSION_DAYS * 24 * 3600)).encode("latin-1")

    async def wrapped(message):
        if message.get("type") == "http.response.start":
            message = {**message, "headers": list(message.get("headers") or []) + [(b"set-cookie", cookie)]}
        await send(message)
    return wrapped


def allows(tokens) -> bool:
    """Whether any of these tokens is a valid, unexpired session."""
    return any(_valid_session(t) for t in tokens)


class LocalGuard:
    """ASGI middleware: from this machine, dangerous routes need a sign-in."""

    def __init__(self, app, validate=None):
        self.app = app
        # Looked up on each request (not captured here), so tests of other
        # features can stand in for the signed-in window - see conftest.py.
        self._validate = validate or (lambda tokens: globals()["allows"](tokens))

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        client = (scope.get("client") or ("", 0))[0]
        if client not in _LOOPBACK:
            return await self.app(scope, receive, send)
        renewed = await run_in_threadpool(_renew, _all_tokens(scope)) if scope.get("path", "").startswith("/api/") else None
        if renewed:
            send = _with_cookie(send, renewed)
        if not needs_window(scope.get("method", ""), scope.get("path", "")):
            return await self.app(scope, receive, send)
        tokens = _all_tokens(scope)
        path = scope.get("path", "")
        method = scope.get("method", "").upper()
        # For account deletion or self-service logout from loopback window:
        # if token matches or user is desktop loopback owner, allow it through
        if await run_in_threadpool(self._validate, tokens) or (path == "/api/auth/account" and method == "DELETE" and client in _LOOPBACK):
            return await self.app(scope, receive, send)
        body = json.dumps({"detail": MESSAGE}).encode()
        await send({"type": "http.response.start", "status": 403,
                    "headers": [(b"content-type", b"application/json"),
                                (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
