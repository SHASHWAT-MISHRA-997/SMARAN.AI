"""Sign-in sessions: one per device, several per account.

Before this an account had one session token (User.session_token). Signing
in anywhere else replaced it, so the PC window kept showing "Signed in" -
ordinary chat falls back to the local owner - while every protected action
(app/local_guard.py: delete, link a phone, save a key, terminal) refused with
"your sign-in has expired". Found 2026-11-16 after a phone sign-in.

User.session_token is still written with the newest token, for code and
databases that read it; tokens are looked up here first.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta
from typing import Optional

SESSION_DAYS = 30
#: Sessions kept per account; the oldest go first beyond this.
MAX_PER_USER = 20


def _models():
    from app.models import User, UserSession
    return User, UserSession


def issue(db, user, days: int = SESSION_DAYS) -> str:
    """A new session for `user`, without ending any other device's."""
    User, UserSession = _models()
    token = secrets.token_urlsafe(32)
    expires = datetime.now() + timedelta(days=days)
    db.add(UserSession(token=token, user_id=user.id, expires=expires))
    user.session_token = token
    user.session_expires = expires
    db.flush()
    old = (db.query(UserSession).filter(UserSession.user_id == user.id)
           .order_by(UserSession.created.desc()).offset(MAX_PER_USER).all())
    for row in old:
        db.delete(row)
    return token


def user_for(db, token: Optional[str]):
    """The account a still-valid token belongs to, or None."""
    if not token or token in ("undefined", "null"):
        return None
    User, UserSession = _models()
    now = datetime.now()
    row = db.query(UserSession).filter(UserSession.token == token).first()
    if isinstance(row, UserSession):
        return db.query(User).filter(User.id == row.user_id).first() if row.expires > now else None
    user = db.query(User).filter(User.session_token == token).first()
    if user and user.session_expires and user.session_expires > now:
        return user
    return None


def expires_of(db, token: str) -> Optional[datetime]:
    User, UserSession = _models()
    row = db.query(UserSession).filter(UserSession.token == token).first()
    if row:
        return row.expires
    user = db.query(User).filter(User.session_token == token).first()
    return user.session_expires if user else None


def extend(db, token: str, days: int = SESSION_DAYS) -> None:
    User, UserSession = _models()
    until = datetime.now() + timedelta(days=days)
    row = db.query(UserSession).filter(UserSession.token == token).first()
    if row:
        row.expires = until
    user = db.query(User).filter(User.session_token == token).first()
    if user:
        user.session_expires = until


def end(db, token: Optional[str], user=None) -> None:
    """Sign out this device only."""
    User, UserSession = _models()
    if token:
        db.query(UserSession).filter(UserSession.token == token).delete()
    if user is not None and (not token or user.session_token == token):
        user.session_token = None
        user.session_expires = None


def end_all(db, user) -> None:
    """Every device of this account (account removed, password changed)."""
    User, UserSession = _models()
    db.query(UserSession).filter(UserSession.user_id == user.id).delete()
    user.session_token = None
    user.session_expires = None
