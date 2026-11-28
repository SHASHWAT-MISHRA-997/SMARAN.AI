"""A device on the local network cannot create an account (and so a session)."""
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import main


def test_provider_login_refuses_a_new_account_from_the_network():
    request = SimpleNamespace(client=SimpleNamespace(host="192.168.1.50"))
    db = SimpleNamespace(query=lambda m: SimpleNamespace(filter=lambda c: SimpleNamespace(first=lambda: None)))
    with pytest.raises(HTTPException) as err:
        main._finish_provider_login({"email": "x@example.com"}, None, request, db)
    assert err.value.status_code == 403


def test_register_refuses_the_network():
    from fastapi.testclient import TestClient
    client = TestClient(main.app, client=("192.168.1.50", 5000), base_url="http://192.168.1.5")
    r = client.post("/api/auth/register", json={"email": "n@example.com", "password": "Str0ng!Passw0rd-xyz",
                    "security_questions": [{"question": "a1?", "answer": "answer1"}, {"question": "b2?", "answer": "answer2"},
                                           {"question": "c3?", "answer": "answer3"}]})
    assert r.status_code == 403


def test_remote_owner_setup_allows_first_account_then_locks(monkeypatch):
    import bcrypt
    import secrets
    from datetime import datetime, timedelta
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    from app import models, password_auth

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    models.Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)

    # Pre-seed an unauthenticated default row (password_hash=None) like a fresh VPS DB.
    with Session() as seed_db:
        seed_db.add(models.User(username="default_owner", email=None, role="user", is_approved=True))
        seed_db.commit()

    def get_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    def hash_pw(pw: str) -> str:
        return bcrypt.hashpw(str(pw).encode()[:72], bcrypt.gensalt(rounds=4)).decode()

    def verify_pw(plain: str, hashed: str) -> bool:
        return bcrypt.checkpw(str(plain).encode()[:72], str(hashed).encode())

    def strength(pw, *, check_breaches=False):
        return (len(pw) >= 8, "too short")

    def start_session(user, response, request, db):
        user.session_token = secrets.token_urlsafe(32)
        user.session_expires = datetime.now() + timedelta(days=7)
        db.commit()
        return {"access_token": user.session_token, "token_type": "bearer", "user": serialise(user)}

    def serialise(user):
        return {"id": user.id, "username": user.username, "email": user.email}

    app = FastAPI()
    app.include_router(password_auth.make_router(get_db, hash_pw, verify_pw, strength, start_session, serialise))

    monkeypatch.setenv("SMARAN_ALLOW_REMOTE_OWNER_SETUP", "1")
    net_client = TestClient(app, client=("172.18.0.1", 5000), base_url="http://172.18.0.1:3003")

    payload = {
        "email": "owner@example.com",
        "password": "Str0ng!Passw0rd-xyz",
        "security_questions": [
            {"question": "Your first school?", "answer": "alpha"},
            {"question": "City you were born in?", "answer": "bravo"},
        ],
    }
    first = net_client.post("/api/auth/register", json=payload)
    assert first.status_code == 200
    assert first.json().get("access_token")

    second = net_client.post("/api/auth/register", json={**payload, "email": "second@example.com"})
    assert second.status_code == 403
