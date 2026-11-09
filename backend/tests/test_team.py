"""A team on this PC: team accounts reach the Team space and nothing else,
invites work once and expire, guessing is cut off, and a teammate signing in
never becomes the owner of this computer. (A full run against a real server
over the Wi-Fi address passed 27/27 checks; see the 1.1.36 notes.)"""
import asyncio
import time

import pytest

from app import team
from app.lan_guard import LanGuard


def guard(path, client="192.168.1.50", role=True, loopback_role=None, headers=None):
    reached, sent = [], []

    async def app(scope, receive, send):
        reached.append(scope["path"])

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": "GET", "path": path, "client": (client, 5000), "query_string": b"",
             "headers": headers if headers is not None else [(b"cookie", b"session_token=s")]}
    asyncio.run(LanGuard(app, validate=lambda p, s: role, team_role=lambda s: loopback_role)(scope, None, send))
    return bool(reached), (sent[0]["status"] if sent else 200)


@pytest.mark.parametrize("path", ["/api/terminal/run", "/api/agent/run", "/api/dots", "/api/drive", "/api/sessions",
                                  "/api/mail/accounts", "/api/settings", "/ws/voice/live"])
def test_a_team_account_reaches_nothing_but_the_team_space(path):
    assert guard(path, role="member") == (False, 403)
    assert guard(path, role="viewer") == (False, 403)


def test_a_team_account_reaches_the_team_space_and_sign_in():
    assert guard("/api/team/space", role="member") == (True, 200)
    assert guard("/api/auth/me", role="viewer") == (True, 200)


def test_the_owner_and_paired_devices_are_unchanged():
    assert guard("/api/terminal/run", role=True) == (True, 200)
    assert guard("/api/terminal/run", role=False) == (False, 401)


def test_a_team_session_on_this_pc_is_limited_too():
    assert guard("/api/dots", client="127.0.0.1", loopback_role="member") == (False, 403)
    assert guard("/api/team/space", client="127.0.0.1", loopback_role="member") == (True, 200)
    assert guard("/api/dots", client="127.0.0.1", loopback_role=None) == (True, 200)      # the owner


def test_joining_needs_no_session_but_only_join_is_open():
    assert guard("/api/team/join", headers=[]) == (True, 200)
    assert guard("/api/team/invite/ABCDEFGH", headers=[]) == (True, 200)
    assert guard("/api/team/space", headers=[], role=False) == (False, 401)


@pytest.fixture
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(team.settings, "DATA_DIR", str(tmp_path))
    team._attempts.clear()


def test_an_invite_works_once(data):
    invite = team.make_invite("member", by=1)
    assert len(invite["code"]) == 10 and not set(invite["code"]) & set("01IOL5S2Z8B")
    assert team.take_invite(invite["code"].lower(), "1.2.3.4", lambda role: 5) == "member"
    with pytest.raises(PermissionError):
        team.take_invite(invite["code"], "1.2.3.5", lambda role: 6)


def test_an_expired_invite_is_refused(data, monkeypatch):
    invite = team.make_invite("viewer", by=1)
    later = time.time() + 25 * 3600
    monkeypatch.setattr(team.time, "time", lambda: later)
    with pytest.raises(PermissionError):
        team.take_invite(invite["code"], "1.2.3.4", lambda role: 5)


def test_guessing_codes_is_cut_off(data):
    real = team.make_invite("member", by=1)["code"]
    for i in range(10):
        with pytest.raises(PermissionError):
            team.take_invite("WRONGCODE%d" % i, "9.9.9.9", lambda role: 5)
    with pytest.raises(PermissionError) as err:
        team.take_invite(real, "9.9.9.9", lambda role: 5)          # even the right one, from that device
    assert "Too many" in str(err.value)
    assert team.take_invite(real, "9.9.9.8", lambda role: 5) == "member"


def test_only_the_author_or_the_owner_removes_a_post(data):
    class U:
        def __init__(self, uid):
            self.id, self.username, self.email = uid, "u%d" % uid, None
    entry = team.post(U(2), "hello")
    with pytest.raises(PermissionError):
        team.unpost(entry["id"], U(3), owner=False)
    team.unpost(entry["id"], U(1), owner=True)


def test_a_teammate_signing_in_never_becomes_the_owner(tmp_path, monkeypatch):
    from datetime import datetime, timedelta

    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app import main
    from app.database import Base
    from app.models import User
    engine = create_engine("sqlite:///%s" % (tmp_path / "t.db"))
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    soon = datetime.now() + timedelta(days=1)
    db.add(User(username="Owner", email="o@x.com", role="user", is_approved=True, session_expires=soon))
    db.add(User(username="Riya", email="r@x.com", role="member", is_approved=True,
                session_expires=soon + timedelta(days=5)))                      # newer session
    db.commit()
    assert main._local_owner(db).username == "Owner"
