"""Revision-checked coding snapshots; deliberately separate from ordinary chat.

Clients must retain unsynced changes when a write returns 409. A tombstone
prevents a stale offline client from resurrecting a deleted task.
"""
import json
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import CodingTask, User

router = APIRouter(prefix='/api/code/tasks', tags=['coding-sync'])


def sync_user(request: Request, db: Session = Depends(get_db)):
    # 1. Bearer token or cookie session token
    token = request.cookies.get('session_token', '')
    authorization = request.headers.get('Authorization', '')
    if authorization.startswith('Bearer '):
        token = authorization[7:].strip()
    if token:
        user = db.query(User).filter(User.session_token == token).first()
        if user and user.session_expires and user.session_expires > datetime.now():
            return user

    # 2. Local loopback connection (Desktop SMARAN Code and local VS Code extension)
    client_ip = request.client.host if request.client else "127.0.0.1"
    if client_ip in ["127.0.0.1", "localhost", "::1"]:
        from app.main import get_current_user
        try:
            # Called directly, not through Depends: its session_token default
            # is a Cookie() marker object, which was taken for a token and
            # failed the lookup - so the editor was refused on its own
            # machine (401) and nothing it did ever reached the desktop.
            return get_current_user(request, db, session_token=request.cookies.get('session_token'))
        except Exception:
            pass

    raise HTTPException(401, 'Sign in or connect locally to synchronize coding tasks.')


class Turn(BaseModel):
    role: Literal['user', 'assistant']
    content: str = Field(max_length=500000)


class Snapshot(BaseModel):
    expected_revision: int = Field(ge=0)
    project_id: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=200)
    entries: list[dict] = Field(default_factory=list, max_length=10000)
    history: list[Turn] = Field(default_factory=list, max_length=10000)
    archived: bool = False
    deleted: bool = False

    @model_validator(mode='after')
    def bounded_payload(self):
        if len(self.model_dump_json().encode('utf-8')) > 4 * 1024 * 1024:
            raise ValueError('Task snapshot exceeds 4 MiB; retain locally and export attachments separately.')
        return self


def serialize(row):
    payload = json.loads(row.payload)
    return dict(id=row.id, project_id=row.project_id, title=row.title,
                revision=row.revision, archived=row.archived, deleted=row.deleted,
                updated_at=row.updated_at.isoformat(),
                entries=payload.get('entries', []), history=payload.get('history', []))


# ── One history for the desktop's Code section and the editor ──────────────
#
# The desktop keeps a coding task as a conversation (ChatSession, section
# "code"); the editor extension kept its own snapshots here. Both clients
# talk to this backend, and still neither could see the other's work: a task
# begun in the app's Code section was not in the extension's History, and the
# other way round. So each side is mirrored into the other here.
#
# "synced" in the payload is how many turns both sides already share. Turns
# past it on the desktop are brought into the snapshot (and its revision goes
# up, so the extension fetches it); turns past it from the extension are
# written into the conversation, where the desktop lists them.

DESKTOP_PROJECT = 'desktop'


def _turn_entries(role: str, content: str) -> list[dict]:
    if role == 'user':
        return [{'kind': 'you', 'title': 'You', 'body': content}]
    return [{'kind': 'says', 'body': content}]


def _mirror_to_desktop(db: Session, user: User, task_id: str, title: str,
                       history: list[dict], synced: int, deleted: bool) -> int:
    """Write the extension's new turns into the desktop conversation."""
    from app.models import ChatMessage, ChatSession
    chat = db.query(ChatSession).filter_by(id=task_id).first()
    if chat is not None and chat.user_id != user.id:
        return synced                        # never touch someone else's conversation
    if deleted:
        if chat is not None:
            db.delete(chat)
        return 0
    if chat is None:
        chat = ChatSession(id=task_id, user_id=user.id, title=title[:200] or 'Coding task',
                           section='code', created_at=datetime.now(), updated_at=datetime.now())
        db.add(chat)
        db.flush()
    for turn in history[synced:]:
        db.add(ChatMessage(session_id=task_id, role=turn['role'], content=turn['content'][:200000],
                           model_used='VS Code'))
    if len(history) > synced:
        chat.updated_at = datetime.now()
    return len(history)


def absorb_desktop(db: Session, user: User) -> None:
    """Bring the desktop's coding conversations, and new turns in them, in."""
    from app import temporary_chats
    from app.models import ChatMessage, ChatSession
    chats = {c.id: c for c in db.query(ChatSession).filter_by(user_id=user.id, section='code')
             if not temporary_chats.is_temporary(c.id)}
    rows = {r.id: r for r in db.query(CodingTask).filter_by(user_id=user.id)}
    changed = False
    for chat_id, chat in chats.items():
        messages = (db.query(ChatMessage).filter_by(session_id=chat_id)
                    .order_by(ChatMessage.created_at, ChatMessage.id).all())
        row = rows.get(chat_id)
        if row is None:
            if not messages:
                continue                     # an empty "New Coding Task"
            history = [{'role': m.role, 'content': m.content} for m in messages
                       if m.role in ('user', 'assistant')]
            entries = [e for t in history for e in _turn_entries(t['role'], t['content'])]
            db.add(CodingTask(id=chat_id, user_id=user.id, project_id=DESKTOP_PROJECT,
                              title=(chat.title or 'Coding task')[:200], revision=1,
                              payload=json.dumps({'entries': entries, 'history': history,
                                                  'synced': len(messages)}, ensure_ascii=False),
                              updated_at=chat.updated_at or datetime.now()))
            changed = True
            continue
        if row.deleted:
            continue
        payload = json.loads(row.payload)
        synced = payload.get('synced', len(payload.get('history', [])))
        if len(messages) > synced:
            for m in messages[synced:]:
                if m.role not in ('user', 'assistant'):
                    continue
                payload.setdefault('history', []).append({'role': m.role, 'content': m.content})
                payload.setdefault('entries', []).extend(_turn_entries(m.role, m.content))
            payload['synced'] = len(messages)
            row.payload = json.dumps(payload, ensure_ascii=False, sort_keys=True)
            row.revision += 1
            row.updated_at = datetime.now()
            changed = True
    # Deleted on the desktop: a tombstone, so the extension removes it too.
    for row_id, row in rows.items():
        payload = json.loads(row.payload)
        if not row.deleted and payload.get('synced') is not None and row_id not in chats:
            row.deleted = True
            row.payload = json.dumps({'entries': [], 'history': []})
            row.revision += 1
            row.updated_at = datetime.now()
            changed = True
    if changed:
        try:
            db.commit()
        except IntegrityError:
            db.rollback()


@router.get('')
def list_tasks(project_id: str | None = None, offset: int = Query(0, ge=0),
               limit: int = Query(100, ge=1, le=200), db: Session = Depends(get_db),
               user: User = Depends(sync_user)):
    absorb_desktop(db, user)
    query = db.query(CodingTask).filter(CodingTask.user_id == user.id)
    if project_id is not None:
        # The desktop's tasks belong to no editor folder, so every project
        # sees them - that is where "carry on in VS Code" starts.
        query = query.filter(CodingTask.project_id.in_([project_id, DESKTOP_PROJECT]))
    # Includes tombstones so reconnecting clients learn about deletions.
    rows = query.order_by(CodingTask.id).offset(offset).limit(limit + 1).all()
    return {'tasks': [dict(id=r.id, project_id=r.project_id, title=r.title,
                           revision=r.revision, archived=r.archived, deleted=r.deleted,
                           updated_at=r.updated_at.isoformat()) for r in rows[:limit]],
            'next_offset': offset + limit if len(rows) > limit else None}


@router.get('/{task_id}')
def get_task(task_id: str, db: Session = Depends(get_db), user: User = Depends(sync_user)):
    row = db.query(CodingTask).filter_by(id=task_id, user_id=user.id).first()
    if row is None:
        raise HTTPException(404, 'Coding task not found.')
    return serialize(row)


@router.put('/{task_id}')
def put_task(task_id: str, body: Snapshot, db: Session = Depends(get_db),
             user: User = Depends(sync_user)):
    if not task_id or len(task_id) > 100:
        raise HTTPException(422, 'Invalid task identifier.')
    row = db.query(CodingTask).filter_by(id=task_id).first()
    if row is not None and row.user_id != user.id:
        raise HTTPException(404, 'Coding task not found.')
    from app.models import ChatSession
    owner = db.query(ChatSession.user_id).filter_by(id=task_id).scalar()
    if owner is not None and owner != user.id:
        # Somebody else's conversation id: taking it would block their sync.
        raise HTTPException(404, 'Coding task not found.')
    history = [] if body.deleted else [t.model_dump() for t in body.history]
    entries = [] if body.deleted else body.entries
    previous = json.loads(row.payload) if row is not None else {}
    # A task begun on the desktop stays the desktop's, wherever it goes on.
    project = row.project_id if row is not None and row.project_id == DESKTOP_PROJECT else body.project_id
    if row is not None:
        # Retrying a response-lost write is harmless even with the old revision.
        if (row.title == body.title and row.deleted == body.deleted and row.archived == body.archived
                and previous.get('entries') == entries and previous.get('history') == history):
            return serialize(row)
        if row.deleted or row.revision != body.expected_revision:
            raise HTTPException(409, {'message': 'Task changed; fetch and reconcile before retrying.',
                                      'revision': row.revision})
    elif body.expected_revision != 0:
        raise HTTPException(409, 'Task does not exist; preserve local changes.')
    synced = _mirror_to_desktop(db, user, task_id, body.title, history,
                                min(previous.get('synced', 0), len(history)), body.deleted)
    payload = json.dumps({'entries': entries, 'history': history, 'synced': synced},
                         sort_keys=True, ensure_ascii=False)
    values = dict(project_id=project, title=body.title, payload=payload,
                  archived=body.archived, deleted=body.deleted)
    if row is not None:
        count = db.query(CodingTask).filter_by(id=task_id, user_id=user.id,
                                              revision=body.expected_revision).update(
            dict(**values, revision=body.expected_revision + 1, updated_at=datetime.now()),
            synchronize_session=False)
        if count != 1:
            db.rollback()
            raise HTTPException(409, 'Concurrent task update; fetch and reconcile.')
    else:
        db.add(CodingTask(id=task_id, user_id=user.id, revision=1, **values))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Concurrent task creation; fetch and reconcile.') from None
    db.expire_all()
    return serialize(db.query(CodingTask).filter_by(id=task_id, user_id=user.id).one())


# ── The app's model routing, for the editor extension ──────────────────────
#
# A 7B model on a laptop cannot do what Claude Code does: asked for a snake
# game it wrote three write_file calls with no content and then forgot the
# task. The app already picks the best working free cloud model for code and
# fails over between providers (app.agent.loop._ask_best_cloud) with the keys
# saved here. This lends that to the extension. The keys never leave this
# process; only this computer (or a signed-in session) may ask.

completion_router = APIRouter(prefix='/api/code', tags=['coding-sync'])


class CompletionTurn(BaseModel):
    role: Literal['system', 'user', 'assistant']
    content: str = Field(max_length=400000)


class CompletionRequest(BaseModel):
    messages: list[CompletionTurn] = Field(min_length=1, max_length=400)

    @model_validator(mode='after')
    def bounded(self):
        if sum(len(m.content) for m in self.messages) > 1_500_000:
            raise ValueError('The conversation is too long to send; start a new one.')
        return self


@completion_router.post('/complete')
async def complete(body: CompletionRequest, request: Request, user: User = Depends(sync_user)):
    client_ip = request.client.host if request.client else ''
    if client_ip not in ('127.0.0.1', 'localhost', '::1'):
        raise HTTPException(403, 'Only this computer may use the app\'s models.')
    from app.agent import loop as agent_loop
    messages = [m.model_dump() for m in body.messages]
    reply = await agent_loop._ask_best_cloud(messages, task='code')  # noqa: SLF001
    if reply is None:
        raise HTTPException(503, 'No cloud model answered. Add a free key in the SMARAN.AI app '
                                 '(Settings -> Model Hub: Groq, Gemini, NVIDIA, OpenRouter...) and try again.')
    return {'reply': reply, 'model': agent_loop._ANSWERED_BY.get('')}  # noqa: SLF001
