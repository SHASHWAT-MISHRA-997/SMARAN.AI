"""End-to-end verification for remaining tabs, Settings endpoints, and active security probes."""
from datetime import datetime, timedelta
import secrets

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def authed_client():
    from app.database import Base, SessionLocal, engine
    from app.main import app, hash_password
    from app.models import User

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    tag = secrets.token_hex(4)
    token = f"tok-tabs-sec-{tag}"
    user = User(
        username=f"tabs_sec_{tag}",
        email=f"tabs_sec_{tag}@example.com",
        password_hash=hash_password("Correct-Horse-99!"),
        role="user",
        is_approved=True,
        email_verified=True,
        session_token=token,
        session_expires=datetime.now() + timedelta(days=5),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    client = TestClient(app, client=("127.0.0.1", 40100))
    client.cookies.set("session_token", token)
    try:
        yield client, user, db
    finally:
        db.expire_all()
        live = db.query(User).filter(User.id == user.id).first()
        if live is not None:
            db.delete(live)
            db.commit()
        db.close()


def test_remaining_tabs_and_settings_endpoints(authed_client):
    client, _user, _db = authed_client

    # Images & Video tabs
    r_img = client.get("/api/image/cloud")
    assert r_img.status_code == 200
    assert "providers" in r_img.json()
    assert client.get("/api/image/job/missing-job-id").status_code == 404

    r_vid = client.get("/api/video/cloud")
    assert r_vid.status_code == 200
    assert "providers" in r_vid.json()
    assert client.get("/api/video/job/missing-job-id").status_code == 404

    # Mail tab: accounts listing, IMAP/SMTP preset, and HTML escaping on OAuth callback error
    r_mail = client.get("/api/mail/accounts")
    assert r_mail.status_code == 200
    r_preset = client.get("/api/mail/preset", params={"address": "person@gmail.com"})
    assert r_preset.status_code == 200
    assert r_preset.json()["preset"]["imap_host"] == "imap.gmail.com"

    from unittest.mock import patch
    from app import mail_client
    ticket = "xss-test-" + secrets.token_hex(4)
    mail_client._oauth_pending[ticket] = {
        "state": ticket,
        "status": "pending",
        "client_id": "cid",
        "verifier": "v",
        "redirect": "http://127.0.0.1/cb",
        "expires": 9999999999,
    }
    try:
        async def boom(*_a, **_kw):
            raise RuntimeError("<script>alert(1)</script>")

        with patch("httpx.AsyncClient.post", side_effect=boom):
            r_cb = client.get("/api/mail/oauth/google/callback", params={
                "state": ticket,
                "code": "fake-code",
            })
        assert r_cb.status_code == 200
        assert "<script>alert(1)</script>" not in r_cb.text
        assert "&lt;script&gt;alert(1)&lt;/script&gt;" in r_cb.text
    finally:
        mail_client._oauth_pending.pop(ticket, None)

    # Dots tab: roles, list, create, update, delete
    assert client.get("/api/dots/roles").status_code == 200
    assert client.get("/api/dots").status_code == 200
    dot_res = client.post("/api/dots", json={
        "name": "Temp Test Dot",
        "goal": "Summarize local test notes.",
        "role": "general",
    })
    assert dot_res.status_code in (200, 201)
    dot_payload = dot_res.json()
    dot_id = (dot_payload.get("dot") or dot_payload).get("id")
    assert dot_id
    try:
        assert client.put(f"/api/dots/{dot_id}", json={"name": "Temp Test Dot Updated"}).status_code == 200
    finally:
        assert client.delete(f"/api/dots/{dot_id}").status_code == 200

    # Drive tab
    assert client.get("/api/drive").status_code == 200
    assert client.get("/api/drive/nonexistent-item/file").status_code == 404

    # Team / Orchestrator tabs
    assert client.get("/api/team/admin").status_code == 200
    assert client.get("/api/orchestrator/roles").status_code == 200
    assert client.get("/api/orchestrator/models").status_code == 200
    assert client.get("/api/orchestrator/runs").status_code == 200

    # Dispatch / Connectors / Gateway / Plugins / Pages / Design / Scheduler tabs
    assert client.get("/api/companion/status").status_code == 200
    assert client.get("/api/companion/devices").status_code == 200
    assert client.get("/api/agent/gateway/status").status_code == 200
    assert client.get("/api/plugins").status_code == 200
    assert client.get("/api/plugins/health").status_code == 200
    assert client.get("/api/pages").status_code == 200
    assert client.get("/api/pages/themes").status_code == 200
    assert client.get("/api/pages/recipes").status_code == 200
    assert client.get("/api/design/projects").status_code == 200
    assert client.get("/api/agent/scheduler/jobs").status_code == 200
    assert client.get("/api/meetings/status").status_code == 200

    # Settings tabs (preferences, cowork, desktop, memory, safety, voice/speech, lock, models)
    for url in [
        "/api/control/preferences",
        "/api/cowork/settings",
        "/api/desktop/settings",
        "/api/memory/preferences",
        "/api/agent/safety",
        "/api/agent/git-preferences",
        "/api/lock/status",
        "/api/speech/gpu",
        "/api/voice/live/status",
        "/api/system/models",
        "/api/models/catalog",
    ]:
        resp = client.get(url)
        assert resp.status_code == 200, f"{url} returned {resp.status_code}: {resp.text}"


def test_active_sql_injection_payloads_never_leak_or_error(authed_client):
    client, _user, db = authed_client
    from app.models import User

    before_count = db.query(User).count()
    payloads = [
        "' OR '1'='1",
        "admin@example.com' OR 1=1 --",
        "'; DROP TABLE users; --",
        "1 UNION SELECT username, session_token FROM users",
    ]
    for p in payloads:
        r_login = client.post("/api/auth/login", json={"email": p, "password": "wrong"})
        assert r_login.status_code in (401, 422)

        r_mem = client.get("/api/memory/search", params={"q": p})
        assert r_mem.status_code == 200

        r_pages = client.get("/api/pages/search", params={"q": p})
        assert r_pages.status_code == 200

        r_sess = client.get(f"/api/chat/sessions/{p}/messages")
        assert r_sess.status_code in (200, 400, 403, 404, 422)
        if r_sess.status_code == 200:
            assert r_sess.json() == []

    db.expire_all()
    assert db.query(User).count() == before_count


def test_active_brute_force_triggers_exponential_backoff_429(authed_client):
    client, user, _db = authed_client

    statuses = []
    for _ in range(5):
        r = client.post("/api/auth/login", json={"email": user.email, "password": "WrongPassword123!"})
        statuses.append(r.status_code)

    assert statuses[:4] == [401, 401, 401, 401]
    assert statuses[4] == 429


def test_active_path_traversal_and_ssrf_probes(authed_client):
    from urllib.parse import quote
    client, _user, _db = authed_client
    from app import live_browser

    for bad_path in ["../../Windows/win.ini", "..\\..\\app\\main.py", "/etc/passwd"]:
        enc = quote(bad_path, safe="")
        r_ws = client.get("/api/workspace/file", params={"path": bad_path})
        assert r_ws.status_code in (400, 403, 404, 422)
        r_drv = client.get(f"/api/drive/{enc}/file")
        assert r_drv.status_code in (400, 403, 404, 422)
        r_img = client.get(f"/api/image/file/{enc}")
        assert r_img.status_code in (400, 403, 404, 422)

    for bad_url in [
        "http://127.0.0.1:3003/api/privacy/clear-all",
        "http://169.254.169.254/latest/meta-data/",
        "http://192.168.1.1/",
        "http://10.0.0.1/",
        "file:///C:/Windows/win.ini",
        "javascript:alert(1)",
    ]:
        with pytest.raises(live_browser.Refused):
            live_browser.check_url(bad_url)
