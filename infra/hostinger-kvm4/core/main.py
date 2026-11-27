"""
SMARAN.AI — Privacy-First Self-Hosted Edge Service (Hostinger KVM 4)
====================================================================

Provides 5 privacy-preserving services for SMARAN.AI desktop, mobile, and website:
1. Real Feedback DB + optional Telegram alert (/api/feedback, /api/admin/feedback)
2. Zero-cookie anonymous website hit counter (/api/hit, /api/admin/hits)
3. Cached GitHub Release manifest mirror (/api/updates/latest.json)
4. SSRF-hardened, no-log Page Reader for Mobile Live Browser (/api/reader)
5. Zero-knowledge E2EE WebSocket Relay for 4G/5G Phone <-> PC pairing (/ws/relay/{channel_id})

PRIVACY GUARANTEES:
- Never stores user IP addresses on disk (rate limiting uses salted in-memory hashes).
- Never logs requested URLs on /api/reader.
- Never inspects or persists E2EE payloads on /ws/relay.
- Never stores user chats, API keys, or documents.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import sqlite3
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager, closing
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Deque, Dict, Optional
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError

DATA_DIR = Path(os.getenv("SMARAN_EDGE_DATA_DIR", "./data")).resolve()
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "edge.db"

ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "").strip()
READER_API_KEY = os.getenv("READER_API_KEY", "").strip()
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "").strip()
GITHUB_RELEASES_URL = os.getenv(
    "GITHUB_RELEASES_URL",
    "https://api.github.com/repos/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest",
)
UPDATE_CACHE_TTL = int(os.getenv("UPDATE_CACHE_TTL_SECONDS", "900"))

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "https://smaran-ai-os.vercel.app,http://localhost:5173,http://localhost:3000,http://127.0.0.1:8000,capacitor://localhost,http://localhost",
    ).split(",")
    if o.strip()
]

# Ephemeral per-process salt for in-memory rate-limit bucketing (never written to disk)
_RATE_SALT = secrets.token_bytes(16)
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)

# Cached GitHub latest release payload
_release_cache: Dict[str, Any] = {"fetched_at": 0.0, "data": None}

# Zero-knowledge relay rooms: channel_id -> {"token_hash": str, "peers": {role: WebSocket}}
_relay_rooms: Dict[str, Dict[str, Any]] = {}
_RELAY_MAX_BYTES = 2 * 1024 * 1024  # 2 MB max single frame
_RELAY_MAX_ROOMS = 5000


def _db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with closing(_db()) as conn:
        conn.executescript(
            """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS feedback (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                source TEXT NOT NULL,
                category TEXT NOT NULL,
                rating INTEGER,
                message TEXT NOT NULL,
                contact TEXT,
                app_version TEXT,
                platform TEXT
            );
            CREATE TABLE IF NOT EXISTS hits_daily (
                day TEXT NOT NULL,
                event TEXT NOT NULL,
                label TEXT NOT NULL,
                count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (day, event, label)
            );
            """
        )
        conn.commit()


def _client_key(request: Request, scope: str) -> str:
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    raw = forwarded or (request.client.host if request.client else "unknown")
    digest = hashlib.blake2b(raw.encode("utf-8"), key=_RATE_SALT, digest_size=12).hexdigest()
    return f"{scope}:{digest}"


def _check_rate_limit(key: str, limit: int, window_seconds: int = 60) -> None:
    now = time.monotonic()
    q = _rate_buckets[key]
    while q and now - q[0] > window_seconds:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Please try again shortly.")
    q.append(now)


def _require_admin(x_admin_key: Optional[str]) -> None:
    if not ADMIN_API_KEY:
        raise HTTPException(status_code=503, detail="Admin endpoint disabled (ADMIN_API_KEY not configured).")
    if not x_admin_key or not hmac.compare_digest(x_admin_key.strip(), ADMIN_API_KEY):
        raise HTTPException(status_code=401, detail="Unauthorized.")


# ---------------------------------------------------------------------------
# SSRF-Hardened Page Reader Helpers (No URL Logging)
# ---------------------------------------------------------------------------

def _is_public_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def _validate_public_url(url: str) -> str:
    raw = (url or "").strip()
    if len(raw) > 2048:
        raise HTTPException(status_code=400, detail="URL is too long.")
    parsed = urlparse(raw)
    if parsed.scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https URLs are allowed.")
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "ip6-localhost") or host.endswith((".local", ".internal")):
        raise HTTPException(status_code=400, detail="Local or internal hosts are blocked.")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="URLs with embedded credentials are not allowed.")

    # Resolve hostname and verify ALL resolved IPs are globally routable public IPs
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise HTTPException(status_code=400, detail="Could not resolve hostname.") from exc

    ips = {info[4][0] for info in infos if info and info[4]}
    if not ips or not all(_is_public_ip(ip) for ip in ips):
        raise HTTPException(status_code=403, detail="Target host resolves to a non-public address.")
    return raw


class _ReadableTextExtractor(HTMLParser):
    _SKIP_TAGS = {"script", "style", "noscript", "svg", "iframe", "template", "head"}
    _BLOCK_TAGS = {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "li", "br", "tr", "blockquote"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._in_title = False
        self.title_parts: list[str] = []
        self.text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        t = tag.lower()
        if t == "title":
            self._in_title = True
        if t in self._SKIP_TAGS:
            self._skip_depth += 1
        elif t in self._BLOCK_TAGS and self._skip_depth == 0:
            self.text_parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "title":
            self._in_title = False
        if t in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        if self._skip_depth == 0:
            cleaned = re.sub(r"\s+", " ", data)
            if cleaned.strip():
                self.text_parts.append(cleaned)

    def result(self, max_chars: int = 16000) -> tuple[str, str]:
        title = re.sub(r"\s+", " ", "".join(self.title_parts)).strip()[:240]
        raw = "".join(self.text_parts)
        lines = [line.strip() for line in raw.splitlines() if line.strip()]
        text = "\n".join(lines)[:max_chars]
        return title, text


async def _fetch_latest_release() -> dict:
    now = time.time()
    if _release_cache["data"] and (now - _release_cache["fetched_at"]) < UPDATE_CACHE_TTL:
        return _release_cache["data"]

    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "SMARAN.AI-Edge/1.0",
    }
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        resp = await client.get(GITHUB_RELEASES_URL, headers=headers)
        resp.raise_for_status()
        payload = resp.json()

    slim = {
        "tag_name": payload.get("tag_name"),
        "name": payload.get("name"),
        "published_at": payload.get("published_at"),
        "html_url": payload.get("html_url"),
        "body": (payload.get("body") or "")[:4000],
        "assets": [
            {
                "name": a.get("name"),
                "size": a.get("size"),
                "browser_download_url": a.get("browser_download_url"),
                "updated_at": a.get("updated_at"),
            }
            for a in (payload.get("assets") or [])
        ],
        "cached_at": datetime.now(timezone.utc).isoformat(),
    }
    _release_cache["fetched_at"] = now
    _release_cache["data"] = slim
    return slim


async def _notify_telegram(text: str) -> None:
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_CHAT_ID:
        return
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            await client.post(
                f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage",
                json={"chat_id": TELEGRAM_CHAT_ID, "text": text[:3500]},
            )
    except Exception:
        pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="SMARAN.AI Edge",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Admin-Key", "X-Reader-Key"],
)


# ---------------------------------------------------------------------------
# 1. Health Check
# ---------------------------------------------------------------------------

@app.get("/health")
async def health() -> dict:
    return {
        "ok": True,
        "service": "smaran-edge",
        "relay_rooms_active": len(_relay_rooms),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


# ---------------------------------------------------------------------------
# 2. Feedback Endpoint (Website + Mobile + Desktop)
# ---------------------------------------------------------------------------

class FeedbackPayload(BaseModel):
    message: str = Field(..., min_length=3, max_length=4000)
    category: str = Field("general", max_length=40)
    source: str = Field("website", max_length=40)
    rating: Optional[int] = Field(None, ge=1, le=5)
    contact: Optional[str] = Field(None, max_length=160)
    app_version: Optional[str] = Field(None, max_length=32)
    platform: Optional[str] = Field(None, max_length=32)
    website_hp: Optional[str] = Field(None, max_length=64)  # honeypot spam trap


@app.post("/api/feedback")
async def submit_feedback(payload: FeedbackPayload, request: Request) -> dict:
    _check_rate_limit(_client_key(request, "feedback"), limit=5, window_seconds=60)
    # Silently drop bots that fill the hidden honeypot field
    if payload.website_hp:
        return {"ok": True}

    created_at = datetime.now(timezone.utc).isoformat()
    with closing(_db()) as conn:
        cur = conn.execute(
            """
            INSERT INTO feedback (created_at, source, category, rating, message, contact, app_version, platform)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                created_at,
                payload.source.strip(),
                payload.category.strip(),
                payload.rating,
                payload.message.strip(),
                (payload.contact or "").strip() or None,
                (payload.app_version or "").strip() or None,
                (payload.platform or "").strip() or None,
            ),
        )
        conn.commit()
        row_id = cur.lastrowid

    asyncio.create_task(
        _notify_telegram(
            f"[SMARAN Feedback #{row_id}]\n"
            f"Source: {payload.source} | Cat: {payload.category} | Platform: {payload.platform or '-'}\n"
            f"Rating: {payload.rating or '-'} | Version: {payload.app_version or '-'}\n"
            f"Contact: {payload.contact or 'anonymous'}\n\n{payload.message.strip()}"
        )
    )
    return {"ok": True, "id": row_id}


@app.get("/api/admin/feedback")
async def list_feedback(
    limit: int = Query(50, ge=1, le=200),
    x_admin_key: Optional[str] = Header(None),
) -> dict:
    _require_admin(x_admin_key)
    with closing(_db()) as conn:
        rows = conn.execute(
            "SELECT * FROM feedback ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return {"ok": True, "items": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# 3. Zero-Cookie Anonymous Hit Counter (Replaces Netlify /hit)
# ---------------------------------------------------------------------------

class HitPayload(BaseModel):
    event: str = Field(..., min_length=1, max_length=40)
    label: str = Field("page", min_length=1, max_length=60)


_ALLOWED_HIT_EVENTS = {"visit", "download_click"}


@app.post("/api/hit")
async def record_hit(request: Request) -> dict:
    _check_rate_limit(_client_key(request, "hit"), limit=30, window_seconds=60)
    try:
        payload = HitPayload.model_validate_json(await request.body())
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Invalid hit payload.") from exc
    event = payload.event.strip().lower()
    if event not in _ALLOWED_HIT_EVENTS:
        raise HTTPException(status_code=400, detail="Unsupported event.")
    label = re.sub(r"[^a-zA-Z0-9._-]", "", payload.label.strip().lower())[:60] or "unknown"
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with closing(_db()) as conn:
        conn.execute(
            """
            INSERT INTO hits_daily (day, event, label, count)
            VALUES (?, ?, ?, 1)
            ON CONFLICT(day, event, label) DO UPDATE SET count = count + 1
            """,
            (day, event, label),
        )
        conn.commit()
    return {"ok": True}


@app.get("/api/admin/hits")
async def list_hits(
    days: int = Query(30, ge=1, le=365),
    x_admin_key: Optional[str] = Header(None),
) -> dict:
    _require_admin(x_admin_key)
    with closing(_db()) as conn:
        rows = conn.execute(
            "SELECT day, event, label, count FROM hits_daily ORDER BY day DESC, count DESC LIMIT ?",
            (days * 20,),
        ).fetchall()
    return {"ok": True, "items": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# 4. Cached GitHub Release Manifest Mirror (No GitHub Rate Limits)
# ---------------------------------------------------------------------------

@app.get("/api/updates/latest.json")
async def latest_release(request: Request) -> JSONResponse:
    _check_rate_limit(_client_key(request, "updates"), limit=60, window_seconds=60)
    try:
        data = await _fetch_latest_release()
        return JSONResponse(content=data, headers={"Cache-Control": "public, max-age=300"})
    except Exception as exc:
        if _release_cache["data"]:
            return JSONResponse(content=_release_cache["data"], headers={"X-Cache-Stale": "1"})
        raise HTTPException(status_code=502, detail="Unable to fetch latest release metadata.") from exc


# ---------------------------------------------------------------------------
# 5. Private No-Log Page Reader for Mobile Live Browser (Replaces r.jina.ai)
# ---------------------------------------------------------------------------

class ReaderRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)
    max_chars: int = Field(12000, ge=500, le=20000)


@app.post("/api/reader")
async def read_page(
    payload: ReaderRequest,
    request: Request,
    x_reader_key: Optional[str] = Header(None),
) -> dict:
    if READER_API_KEY and (not x_reader_key or not hmac.compare_digest(x_reader_key.strip(), READER_API_KEY)):
        raise HTTPException(status_code=401, detail="Invalid reader key.")
    _check_rate_limit(_client_key(request, "reader"), limit=20, window_seconds=60)

    target = _validate_public_url(payload.url)
    headers = {
        "User-Agent": "SMARAN.AI Reader/1.0 (+https://smaran-ai-os.vercel.app)",
        "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.8",
    }

    max_bytes = 2 * 1024 * 1024
    raw_chunks = bytearray()
    current_url = target

    async with httpx.AsyncClient(timeout=12.0, follow_redirects=False) as client:
        for _hop in range(5):
            async with client.stream("GET", current_url, headers=headers) as resp:
                if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
                    next_url = str(resp.url.join(resp.headers["location"]))
                    current_url = _validate_public_url(next_url)
                    continue
                if resp.status_code >= 400:
                    raise HTTPException(status_code=502, detail=f"Upstream returned HTTP {resp.status_code}.")
                content_type = (resp.headers.get("content-type") or "").lower()
                if not any(ct in content_type for ct in ("text/", "application/xhtml", "application/json", "application/xml")):
                    raise HTTPException(status_code=415, detail="Unsupported non-text content type.")
                async for chunk in resp.aiter_bytes():
                    raw_chunks.extend(chunk)
                    if len(raw_chunks) > max_bytes:
                        break
                break
        else:
            raise HTTPException(status_code=502, detail="Too many redirects.")

    decoded = raw_chunks.decode("utf-8", errors="replace")
    if "html" in content_type or "<html" in decoded[:512].lower():
        parser = _ReadableTextExtractor()
        parser.feed(decoded)
        title, text = parser.result(max_chars=payload.max_chars)
    else:
        title, text = urlparse(current_url).netloc, decoded[: payload.max_chars]

    return {
        "ok": True,
        "url": current_url,
        "title": title or urlparse(current_url).netloc,
        "content": text,
    }


# ---------------------------------------------------------------------------
# 6. Zero-Knowledge End-to-End Encrypted Phone <-> PC Relay (WSS)
# ---------------------------------------------------------------------------

_CHANNEL_RE = re.compile(r"^[a-fA-F0-9]{32,64}$")


@app.websocket("/ws/relay/{channel_id}")
async def e2ee_relay(websocket: WebSocket, channel_id: str) -> None:
    """Forwards opaque E2EE frames between a paired desktop and phone.

    Protocol:
    1. Both peers connect to /ws/relay/<hex_channel_id>.
    2. First frame MUST be JSON: {"type": "auth", "role": "desktop"|"mobile", "token": "<shared_secret>"}
       - First peer to open the room locks the room's SHA-256 token hash.
       - Second peer MUST prove the exact same shared secret via constant-time compare.
    3. Every subsequent binary or text frame (E2EE ciphertext) is relayed strictly to the other peer.
    """
    if not _CHANNEL_RE.match(channel_id):
        await websocket.close(code=1008)
        return
    if channel_id not in _relay_rooms and len(_relay_rooms) >= _RELAY_MAX_ROOMS:
        await websocket.close(code=1013)
        return

    await websocket.accept()
    role: Optional[str] = None
    try:
        raw_auth = await asyncio.wait_for(websocket.receive_text(), timeout=10.0)
        auth = json.loads(raw_auth)
        role = auth.get("role")
        token = str(auth.get("token") or "")
        if auth.get("type") != "auth" or role not in ("desktop", "mobile") or len(token) < 24:
            await websocket.close(code=1008)
            return

        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        room = _relay_rooms.get(channel_id)
        if room is None:
            room = {"token_hash": token_hash, "peers": {}}
            _relay_rooms[channel_id] = room
        elif not hmac.compare_digest(room["token_hash"], token_hash):
            await websocket.close(code=1008)
            return

        existing = room["peers"].get(role)
        if existing is not None:
            try:
                await existing.close(code=1000)
            except Exception:
                pass
        room["peers"][role] = websocket

        other_role = "mobile" if role == "desktop" else "desktop"
        await websocket.send_json({"type": "ready", "role": role, "peer_online": other_role in room["peers"]})
        if other_role in room["peers"]:
            try:
                await room["peers"][other_role].send_json({"type": "peer_status", "online": True})
            except Exception:
                pass

        while True:
            msg = await asyncio.wait_for(websocket.receive(), timeout=120.0)
            if msg["type"] == "websocket.disconnect":
                break
            other = room["peers"].get(other_role)
            if other is None:
                continue
            if "bytes" in msg and msg["bytes"] is not None:
                if len(msg["bytes"]) > _RELAY_MAX_BYTES:
                    await websocket.close(code=1009)
                    break
                await other.send_bytes(msg["bytes"])
            elif "text" in msg and msg["text"] is not None:
                if len(msg["text"].encode("utf-8")) > _RELAY_MAX_BYTES:
                    await websocket.close(code=1009)
                    break
                await other.send_text(msg["text"])
    except (WebSocketDisconnect, asyncio.TimeoutError, ValueError, KeyError):
        pass
    finally:
        room = _relay_rooms.get(channel_id)
        if room and role and room["peers"].get(role) is websocket:
            room["peers"].pop(role, None)
            other_role = "mobile" if role == "desktop" else "desktop"
            other = room["peers"].get(other_role)
            if other is not None:
                try:
                    await other.send_json({"type": "peer_status", "online": False})
                except Exception:
                    pass
            if not room["peers"]:
                _relay_rooms.pop(channel_id, None)
