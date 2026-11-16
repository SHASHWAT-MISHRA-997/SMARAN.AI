"""Signing in on a second device must not sign the first one out.

Found 2026-11-16: after a phone sign-in, the PC window still showed "Signed
in" but Delete, Link your phone and every other protected action answered
"your sign-in has expired" - the account held one token and the phone had
replaced it."""
from app import local_guard, sessions
from app.database import SessionLocal
from app.models import User


def _user(db):
    import uuid
    tag = uuid.uuid4().hex[:12]
    user = User(username="two_devices_" + tag, email="two-devices-%s@example.com" % tag,
                role="user", is_approved=True, email_verified=True)
    db.add(user)
    db.commit()
    return user


def test_phone_sign_in_keeps_the_pc_signed_in():
    db = SessionLocal()
    try:
        user = _user(db)
        pc = sessions.issue(db, user)
        db.commit()
        phone = sessions.issue(db, user)
        db.commit()
        assert sessions.user_for(db, pc).id == user.id
        assert sessions.user_for(db, phone).id == user.id
    finally:
        db.close()
    # the guard behind Delete / Link your phone accepts both
    assert local_guard.allows([pc]) and local_guard.allows([phone])


def test_signing_out_one_device_leaves_the_other():
    db = SessionLocal()
    try:
        user = _user(db)
        pc = sessions.issue(db, user)
        phone = sessions.issue(db, user)
        db.commit()
        sessions.end(db, phone, user)
        db.commit()
        assert sessions.user_for(db, phone) is None
        assert sessions.user_for(db, pc).id == user.id
        sessions.end_all(db, user)
        db.commit()
        assert sessions.user_for(db, pc) is None
    finally:
        db.close()


def test_rubbish_tokens_are_nobody():
    db = SessionLocal()
    try:
        for token in (None, "", "undefined", "null", "not-a-token"):
            assert sessions.user_for(db, token) is None
    finally:
        db.close()
