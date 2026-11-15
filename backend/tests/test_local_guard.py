"""From this machine, dangerous routes need the signed-in window; the rest -
chat, the editor extension, the command line, every Stop - is unchanged."""
import asyncio

import pytest

from app import local_guard


@pytest.mark.parametrize("method, path", [
    ("DELETE", "/api/privacy/clear-all"), ("DELETE", "/api/chat/sessions/abc"), ("DELETE", "/api/memory/clear"),
    ("POST", "/api/terminal/run"), ("POST", "/api/desktop/execute"), ("POST", "/api/computer/run"),
    ("POST", "/api/mcp/servers"), ("POST", "/api/mcp/servers/notion/probe"), ("POST", "/api/plugins/install"),
    ("POST", "/api/plugins/github-reader/tools/x/execute"), ("PUT", "/api/agent/safety"),
    ("PUT", "/api/control/preferences"), ("PUT", "/api/cowork/settings"), ("PUT", "/api/custom-instructions"),
    ("POST", "/api/cloud/save-key"), ("POST", "/api/auth/set-password"), ("POST", "/api/lock/disable"),
    ("POST", "/api/companion/pairing/start"), ("POST", "/api/agent/runs/abc/undo"), ("POST", "/api/dots"),
    ("POST", "/api/dots/x/requests/y"), ("POST", "/api/updates/install"), ("POST", "/api/memory"),
    ("GET", "/api/mail/accounts"), ("GET", "/api/mail/acc1/messages"), ("POST", "/api/mail/acc1/draft"),
    ("POST", "/api/mail/oauth/google/start"), ("POST", "/api/workspace/open"), ("GET", "/api/workspace/file"),
    ("POST", "/api/workspace/propose/write"), ("POST", "/api/office/notepad"), ("POST", "/api/drive/open-folder"),
    ("POST", "/api/orchestrator/runs"),
])
def test_dangerous_routes_need_the_window(method, path):
    assert local_guard.needs_window(method, path)


@pytest.mark.parametrize("method, path", [
    ("POST", "/api/chat"), ("POST", "/api/code/complete"), ("PUT", "/api/code/tasks/1"), ("GET", "/api/auth/me"),
    ("POST", "/api/control/stop"), ("POST", "/api/dots/stop-all"), ("POST", "/api/browse/stop"),
    ("POST", "/api/video/job/1/stop"), ("POST", "/api/auth/login"), ("POST", "/api/auth/recover-questions"),
    ("POST", "/api/lock/verify"), ("POST", "/api/image/generate"), ("GET", "/api/privacy/clear-all"),
    ("POST", "/api/agent/plan"), ("GET", "/"), ("GET", "/api/mail/oauth/google/callback"),
    ("POST", "/api/orchestrator/runs/r1/cancel"),
])
def test_everything_else_is_unchanged(method, path):
    assert not local_guard.needs_window(method, path)


def _call(client, method, path, headers=(), valid=lambda tokens: tokens == ["good"]):
    reached, sent = [], []

    async def app(scope, receive, send):
        reached.append(path)

    async def send(message):
        sent.append(message)
    guard = local_guard.LocalGuard(app, validate=valid)
    scope = {"type": "http", "method": method, "path": path, "client": (client, 5000),
             "headers": [(k.encode(), v.encode()) for k, v in headers]}
    asyncio.run(guard(scope, None, send))
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    return bool(reached), status


def test_a_script_on_this_pc_cannot_wipe_everything():
    assert _call("127.0.0.1", "DELETE", "/api/privacy/clear-all") == (False, 403)
    assert _call("127.0.0.1", "DELETE", "/api/privacy/clear-all", [("cookie", "session_token=stolen?")]) == (False, 403)
    assert _call("127.0.0.1", "DELETE", "/api/privacy/clear-all", [("authorization", "Bearer undefined")]) == (False, 403)


def test_the_signed_in_window_can():
    assert _call("127.0.0.1", "DELETE", "/api/privacy/clear-all", [("cookie", "a=1; session_token=good")])[0]
    assert _call("::1", "PUT", "/api/agent/safety", [("authorization", "Bearer good")])[0]


def test_ordinary_and_remote_requests_pass_through():
    assert _call("127.0.0.1", "POST", "/api/chat")[0]                       # chat, CLI, extension
    assert _call("192.168.1.7", "DELETE", "/api/privacy/clear-all")[0]      # LanGuard's job, not this one


@pytest.mark.real_window_guard
def test_end_to_end_a_request_without_sign_in_is_refused():
    """Through the real app: a program on this PC with no session cannot
    clear everything; the response says what to do."""
    from fastapi.testclient import TestClient
    from app.database import Base, engine
    from app.main import app
    Base.metadata.create_all(bind=engine)
    script = TestClient(app, client=("127.0.0.1", 40000))
    res = script.delete("/api/privacy/clear-all")
    assert res.status_code == 403 and "signed-in SMARAN window" in res.json()["detail"]
    assert script.put("/api/agent/safety", json={"approval_mode": "off"}).status_code == 403
    assert script.post("/api/control/stop", json={}).status_code == 200      # stopping always works


@pytest.mark.real_window_guard
def test_a_session_close_to_expiry_is_renewed_while_the_window_is_used():
    from datetime import datetime, timedelta
    from fastapi.testclient import TestClient
    from app.database import Base, SessionLocal, engine
    from app.main import app
    from app.models import User
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    user = User(username="renew_test_%d" % datetime.now().timestamp(), role="user", is_approved=True,
                session_token="tok-renew-test", session_expires=datetime.now() + timedelta(days=2))
    db.add(user)
    db.commit()
    window = TestClient(app, client=("127.0.0.1", 40001))
    window.cookies.set("session_token", "tok-renew-test")
    res = window.get("/api/auth/me")
    assert "session_token=tok-renew-test" in res.headers.get("set-cookie", "")
    db.refresh(user)
    assert user.session_expires > datetime.now() + timedelta(days=29)
    assert "set-cookie" not in window.get("/api/auth/me").headers           # only when close to expiry
    db.delete(user)
    db.commit()
    db.close()


@pytest.mark.real_window_guard
def test_window_session_requires_existing_valid_token_and_guards_new_routes():
    from datetime import datetime, timedelta
    from fastapi.testclient import TestClient
    from app.database import Base, SessionLocal, engine
    from app.main import app
    from app.models import User

    Base.metadata.create_all(bind=engine)
    script = TestClient(app, client=("127.0.0.1", 40002))

    # Unauthenticated caller must NOT be able to mint an owner token
    r_unauth = script.post("/api/auth/window-session", json={})
    assert r_unauth.status_code == 401
    r_bogus = script.post("/api/auth/window-session", json={"email": "owner@example.com"},
                          headers={"Authorization": "Bearer bogus-token"})
    assert r_bogus.status_code == 401

    # Newly guarded local routes refuse unauthenticated scripts on loopback
    for method, path, body in [
        ("GET", "/api/mail/accounts", None),
        ("GET", "/api/mail/acc1/messages", None),
        ("POST", "/api/workspace/open", {"folder": "."}),
        ("GET", "/api/workspace/file?path=x", None),
        ("POST", "/api/office/notepad", {"text": "hi"}),
        ("POST", "/api/drive/open-folder", {}),
        ("POST", "/api/orchestrator/runs", {"goal": "test"}),
    ]:
        res = script.request(method, path, json=body)
        assert res.status_code == 403, f"Expected 403 for {method} {path}, got {res.status_code}"

    db = SessionLocal()
    user = User(
        username="ws_test_%d" % datetime.now().timestamp(),
        role="user",
        is_approved=True,
        session_token="tok-ws-valid",
        session_expires=datetime.now() + timedelta(days=5),
    )
    db.add(user)
    db.commit()
    try:
        r_ok = script.post("/api/auth/window-session", json={},
                           headers={"Authorization": "Bearer tok-ws-valid"})
        assert r_ok.status_code == 200
        assert r_ok.json().get("access_token") == "tok-ws-valid"
        assert "session_token=tok-ws-valid" in r_ok.headers.get("set-cookie", "")
    finally:
        db.delete(user)
        db.commit()
        db.close()
