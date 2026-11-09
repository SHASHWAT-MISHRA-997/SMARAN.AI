"""A team on this PC, over Wi-Fi: other people, their own accounts, a shared space.

The owner makes an invite at this computer - a one-time code with a role,
valid for 24 hours - and gives it (or its link) to someone on the same
network. They open the link, choose a name, email and password, and have an
account of their own. No server, no cloud: their account lives in this PC's
database like the owner's.

What a member can reach is the Team space and nothing else:
  * a notes board everyone in the team reads, and members write to;
  * files the owner chose to share from the Drive, and files members added.
The network guard (app/lan_guard.py) refuses every other route to a member's
session - the terminal, the agent, settings, the owner's chats - so a team
account is not a way into the owner's computer. Roles:
  member  reads, posts, adds files
  viewer  reads
Removing someone ends their session and their sign-in at once.
"""
from __future__ import annotations

import json
import os
import secrets
import threading
import time
from datetime import datetime
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db

ROLES = ("member", "viewer")
INVITE_HOURS = 24
MAX_UPLOAD = 100 * 1024 * 1024
MAX_POSTS = 500
#: Read off a screen and typed on a phone: no 0/O, 1/I/L, 5/S, 2/Z or 8/B. A
#: code with an S in it was read as a 5 and refused as expired.
_ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679"
_lock = threading.Lock()
_attempts: Dict[str, List[float]] = {}


def _path() -> str:
    return os.path.join(settings.DATA_DIR, "team.json")


def _load() -> Dict:
    try:
        with open(_path(), encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    data.setdefault("invites", {})
    data.setdefault("board", [])
    return data


def _save(data: Dict) -> None:
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    tmp = _path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=1, ensure_ascii=False)
    os.replace(tmp, _path())


def is_member(user) -> bool:
    return bool(user) and getattr(user, "role", "") in ROLES


# --- invites -------------------------------------------------------------------

def make_invite(role: str, by: int) -> Dict:
    if role not in ROLES:
        raise ValueError("Role is member or viewer.")
    code = "".join(secrets.choice(_ALPHABET) for _ in range(10))
    invite = {"code": code, "role": role, "by": by, "created": time.time(),
              "expires": time.time() + INVITE_HOURS * 3600, "used_by": None}
    with _lock:
        data = _load()
        # Expired and used invites are kept a day, then dropped.
        data["invites"] = {c: i for c, i in data["invites"].items() if i["expires"] > time.time() - 86400}
        data["invites"][code] = invite
        _save(data)
    return invite


def revoke_invite(code: str) -> None:
    with _lock:
        data = _load()
        if data["invites"].pop(code, None) is None:
            raise KeyError(code)
        _save(data)


def _limited(ip: str) -> bool:
    """Ten wrong codes an hour from one address, then no more tries."""
    now = time.time()
    tries = [t for t in _attempts.get(ip, []) if t > now - 3600]
    _attempts[ip] = tries
    return len(tries) >= 10


def take_invite(code: str, ip: str, user_id_for) -> str:
    """Consume a valid invite and return its role. `user_id_for(role)`
    creates the account; it is called under the lock, so one code makes one
    account however many devices race to use it."""
    code = (code or "").strip().upper().replace(" ", "").replace("-", "")
    if _limited(ip):
        raise PermissionError("Too many wrong codes from this device. Try again in an hour.")
    with _lock:
        data = _load()
        invite = data["invites"].get(code)
        if not invite or invite["used_by"] is not None or invite["expires"] < time.time():
            _attempts.setdefault(ip, []).append(time.time())
            raise PermissionError("That invite code is wrong, used, or expired. Ask for a new one.")
        invite["used_by"] = user_id_for(invite["role"])
        invite["used_at"] = time.time()
        _save(data)
        return invite["role"]


# --- the board -------------------------------------------------------------------

def post(user, text: str) -> Dict:
    text = " ".join(str(text or "").split()) if "\n" not in str(text or "") else str(text).strip()
    if not text:
        raise ValueError("Write something.")
    entry = {"id": secrets.token_hex(5), "user_id": user.id, "name": user.username or user.email or "Someone",
             "text": text[:4000], "ts": time.time()}
    with _lock:
        data = _load()
        data["board"] = (data["board"] + [entry])[-MAX_POSTS:]
        _save(data)
    return entry


def unpost(post_id: str, user, owner: bool) -> None:
    with _lock:
        data = _load()
        entry = next((p for p in data["board"] if p["id"] == post_id), None)
        if entry is None:
            raise KeyError(post_id)
        if not owner and entry["user_id"] != user.id:
            raise PermissionError("Only the person who wrote it, or the owner, can remove it.")
        data["board"] = [p for p in data["board"] if p["id"] != post_id]
        _save(data)


# --- API -------------------------------------------------------------------------

router = APIRouter(prefix="/api/team", tags=["team"])


def _me(request: Request, db: Session = Depends(get_db)):
    """Whoever is asking: the owner (on this PC, or signed in) or a member."""
    from app.main import get_current_user
    return get_current_user(request, db, request.cookies.get("session_token"))


def _owner(user=Depends(_me)):
    if is_member(user):
        raise HTTPException(status_code=403, detail="Only the owner of this SMARAN.AI can do that.")
    return user


def lan_address() -> str:
    """This PC's address on the Wi-Fi, for the join link."""
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))           # no packet is sent
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


class NewInvite(BaseModel):
    role: str = Field("member", pattern=r"^(member|viewer)$")


class Join(BaseModel):
    code: str = Field(..., min_length=8, max_length=20)
    name: str = Field(..., min_length=1, max_length=60)
    email: str = Field(..., min_length=5, max_length=254)
    password: str = Field(..., min_length=8, max_length=200)


class Role(BaseModel):
    role: str = Field(..., pattern=r"^(member|viewer)$")


class Post(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)


def _members(db: Session) -> List[Dict]:
    from app.models import User
    return [{"id": u.id, "name": u.username, "email": u.email, "role": u.role,
             "last_seen": u.last_login.isoformat() if u.last_login else None,
             "joined": u.created_at.isoformat() if u.created_at else None}
            for u in db.query(User).filter(User.role.in_(ROLES)).order_by(User.created_at).all()]


@router.get("/admin")
def admin(request: Request, user=Depends(_owner), db: Session = Depends(get_db)):
    port = request.url.port or 3003
    data = _load()
    invites = [i for i in data["invites"].values() if i["used_by"] is None and i["expires"] > time.time()]
    return {"members": _members(db), "invites": sorted(invites, key=lambda i: i["created"], reverse=True),
            "join_base": "http://%s:%d/?join=" % (lan_address(), port)}


@router.post("/invites")
def create_invite(body: NewInvite, request: Request, user=Depends(_owner)):
    if not request.client or request.client.host not in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "testclient"):
        raise HTTPException(status_code=403, detail="Invites are made on the computer running SMARAN.AI.")
    return make_invite(body.role, user.id)


@router.delete("/invites/{code}")
def delete_invite(code: str, user=Depends(_owner)):
    try:
        revoke_invite(code)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such invite.") from exc
    return {"revoked": True}


@router.patch("/members/{user_id}")
def change_role(user_id: int, body: Role, user=Depends(_owner), db: Session = Depends(get_db)):
    from app.models import User
    member = db.query(User).filter(User.id == user_id, User.role.in_(ROLES)).first()
    if not member:
        raise HTTPException(status_code=404, detail="No such team member.")
    member.role = body.role
    db.commit()
    return {"id": member.id, "role": member.role}


@router.delete("/members/{user_id}")
def remove_member(user_id: int, user=Depends(_owner), db: Session = Depends(get_db)):
    """Signed out and unable to sign in again, at once. Their posts and files stay."""
    from app.models import User
    member = db.query(User).filter(User.id == user_id, User.role.in_(ROLES)).first()
    if not member:
        raise HTTPException(status_code=404, detail="No such team member.")
    member.role = "removed"
    member.session_token = None
    member.session_expires = None
    member.password_hash = None
    db.commit()
    return {"removed": True}


@router.get("/invite/{code}")
def check_invite(code: str):
    """Whether a code can still be used, for the join screen. Says nothing else."""
    invite = _load()["invites"].get((code or "").strip().upper())
    ok = bool(invite and invite["used_by"] is None and invite["expires"] > time.time())
    return {"valid": ok, "role": invite["role"] if ok else None}


@router.post("/join")
def join(body: Join, request: Request, response: Response, db: Session = Depends(get_db)):
    """Make a team account from an invite. Reachable from the Wi-Fi without
    signing in - the invite code is the credential, and it works once."""
    from app.main import _start_password_session, hash_password
    from app.models import User
    from app.password_auth import normalise_email
    from app.password_policy import verify_password_strength
    email = normalise_email(body.email)
    ok, message = verify_password_strength(body.password, check_breaches=True)
    if not ok:
        raise HTTPException(status_code=400, detail=message)
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account already exists for that email address.")
    made = {}

    def create(role: str) -> int:
        user = User(username=body.name.strip()[:60], email=email, role=role, is_approved=True,
                    email_verified=False, password_hash=hash_password(body.password))
        db.add(user)
        db.flush()
        made["user"] = user
        return user.id

    ip = request.client.host if request.client else "?"
    try:
        take_invite(body.code, ip, create)
    except PermissionError as exc:
        db.rollback()
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return _start_password_session(made["user"], response, request, db)


@router.get("/space")
def space(user=Depends(_me), db: Session = Depends(get_db)):
    from app import drive
    member = is_member(user)
    files = drive.listing(visible_to=user.id, member=True) if member else \
        [i for i in drive.listing() if i.get("shared") or i["kind"] == "team"]
    data = _load()
    return {
        "me": {"id": user.id, "name": user.username, "role": user.role if member else "owner",
               "can_post": not member or user.role == "member"},
        "members": [{"id": m["id"], "name": m["name"], "role": m["role"]} for m in _members(db)],
        "board": data["board"][-200:],
        "files": [{k: i[k] for k in ("id", "name", "kind", "size", "created", "owner", "mime")} for i in files],
    }


@router.post("/board")
def add_post(body: Post, user=Depends(_me)):
    if is_member(user) and user.role != "member":
        raise HTTPException(status_code=403, detail="Viewers can read the board, not write on it.")
    try:
        return post(user, body.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/board/{post_id}")
def delete_post(post_id: str, user=Depends(_me)):
    try:
        unpost(post_id, user, owner=not is_member(user))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="That post is gone.") from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {"deleted": True}


@router.get("/files/{item_id}")
def team_file(item_id: str, download: bool = False, user=Depends(_me)):
    from app import drive
    item = drive.get(item_id)
    visible = item and (item.get("shared") or item["kind"] == "team" and not is_member(user)
                        or item.get("owner") == user.id)
    if not visible or not os.path.isfile(drive.path(item)):
        raise HTTPException(status_code=404, detail="That file is not shared with the team.")
    return drive.response(item, download)


@router.post("/files")
async def add_file(file: UploadFile = File(...), user=Depends(_me)):
    from app import drive
    if is_member(user) and user.role != "member":
        raise HTTPException(status_code=403, detail="Viewers cannot add files.")
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="Files up to 100 MB.")
    item = drive.add(data, name=file.filename or "file", kind="team", owner=user.id, shared=True,
                     source="Added by %s" % (user.username or user.email))
    return {k: item[k] for k in ("id", "name", "kind", "size", "created", "owner", "mime")}
