"""Unit & security tests for SMARAN.AI Hostinger KVM 4 Edge Service."""

from __future__ import annotations

import asyncio
import importlib
import json
import sys
from pathlib import Path

import httpx
import pytest
from starlette.websockets import WebSocketDisconnect

CORE_DIR = Path(__file__).resolve().parent
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))


@pytest.fixture()
def edge_env(tmp_path, monkeypatch):
    monkeypatch.setenv("SMARAN_EDGE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("ADMIN_API_KEY", "test-admin-secret-key-123456")
    monkeypatch.setenv("READER_API_KEY", "")
    import main as edge_main

    importlib.reload(edge_main)
    edge_main.init_db()
    edge_main._rate_buckets.clear()
    edge_main._relay_rooms.clear()
    return edge_main


def _request(edge_main, method: str, path: str, **kwargs) -> httpx.Response:
    async def _run():
        transport = httpx.ASGITransport(app=edge_main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **kwargs)

    return asyncio.run(_run())


class FakeWebSocket:
    """In-memory WebSocket stand-in for testing e2ee_relay without OS sockets."""

    def __init__(self) -> None:
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.outbox: asyncio.Queue = asyncio.Queue()
        self.accepted = False
        self.closed_code: int | None = None

    async def accept(self) -> None:
        self.accepted = True

    async def close(self, code: int = 1000) -> None:
        self.closed_code = code
        await self.outbox.put({"_closed": code})
        await self.inbox.put({"type": "websocket.disconnect"})

    async def receive_text(self) -> str:
        item = await self.inbox.get()
        if item.get("type") == "websocket.disconnect":
            raise WebSocketDisconnect()
        return item["text"]

    async def receive(self) -> dict:
        return await self.inbox.get()

    async def send_json(self, data: dict) -> None:
        await self.outbox.put({"json": data})

    async def send_bytes(self, data: bytes) -> None:
        await self.outbox.put({"bytes": data})

    async def send_text(self, data: str) -> None:
        await self.outbox.put({"text": data})


def test_health(edge_env):
    r = _request(edge_env, "GET", "/health")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["service"] == "smaran-edge"


def test_feedback_store_honeypot_and_admin(edge_env):
    r = _request(
        edge_env,
        "POST",
        "/api/feedback",
        json={
            "message": "Mobile single-row bar feels super smooth!",
            "category": "ui",
            "source": "android",
            "rating": 5,
            "app_version": "1.1.90",
            "platform": "android",
        },
    )
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["id"] == 1

    # Honeypot bot request silently dropped (not inserted)
    bot = _request(
        edge_env,
        "POST",
        "/api/feedback",
        json={"message": "buy spam links", "website_hp": "http://spam.invalid"},
    )
    assert bot.status_code == 200
    assert "id" not in bot.json()

    # Admin route rejects missing/wrong key
    assert _request(edge_env, "GET", "/api/admin/feedback").status_code == 401
    assert _request(edge_env, "GET", "/api/admin/feedback", headers={"X-Admin-Key": "wrong"}).status_code == 401

    # Admin route returns stored item only (no bot entry, no IP column)
    ok = _request(
        edge_env,
        "GET",
        "/api/admin/feedback",
        headers={"X-Admin-Key": "test-admin-secret-key-123456"},
    )
    assert ok.status_code == 200
    items = ok.json()["items"]
    assert len(items) == 1
    assert items[0]["message"] == "Mobile single-row bar feels super smooth!"
    assert "ip" not in items[0]


def test_hit_counter_anonymous_aggregation(edge_env):
    assert _request(edge_env, "POST", "/api/hit", json={"event": "visit", "label": "page"}).status_code == 200
    assert _request(edge_env, "POST", "/api/hit", json={"event": "visit", "label": "page"}).status_code == 200
    assert _request(edge_env, "POST", "/api/hit", json={"event": "download_click", "label": "android_play"}).status_code == 200
    assert _request(edge_env, "POST", "/api/hit", json={"event": "evil_event", "label": "x"}).status_code == 400

    res = _request(
        edge_env,
        "GET",
        "/api/admin/hits",
        headers={"X-Admin-Key": "test-admin-secret-key-123456"},
    )
    assert res.status_code == 200
    by_pair = {(row["event"], row["label"]): row["count"] for row in res.json()["items"]}
    assert by_pair[("visit", "page")] == 2
    assert by_pair[("download_click", "android_play")] == 1


def test_reader_blocks_ssrf_private_and_local_urls(edge_env):
    for blocked in [
        "http://127.0.0.1:8000/secret",
        "http://localhost/admin",
        "http://169.254.169.254/latest/meta-data/",
        "http://192.168.1.1/",
        "http://10.0.0.1/",
        "file:///etc/passwd",
        "http://user:pass@example.com/",
    ]:
        r = _request(edge_env, "POST", "/api/reader", json={"url": blocked})
        assert r.status_code in (400, 403), f"Expected SSRF block for {blocked}, got {r.status_code}"


def test_e2ee_relay_forwards_only_to_authenticated_peer(edge_env):
    async def _run():
        channel = "a" * 40
        shared_secret = "s" * 32

        pc = FakeWebSocket()
        await pc.inbox.put({"text": json.dumps({"type": "auth", "role": "desktop", "token": shared_secret})})
        pc_task = asyncio.create_task(edge_env.e2ee_relay(pc, channel))

        ready_pc = await asyncio.wait_for(pc.outbox.get(), timeout=2.0)
        assert ready_pc == {"json": {"type": "ready", "role": "desktop", "peer_online": False}}

        # Wrong token is rejected immediately with close code 1008
        intruder = FakeWebSocket()
        await intruder.inbox.put({"text": json.dumps({"type": "auth", "role": "mobile", "token": "wrong" * 8})})
        await asyncio.wait_for(edge_env.e2ee_relay(intruder, channel), timeout=2.0)
        assert intruder.closed_code == 1008

        # Legitimate mobile peer joins and exchanges opaque E2EE frames
        phone = FakeWebSocket()
        await phone.inbox.put({"text": json.dumps({"type": "auth", "role": "mobile", "token": shared_secret})})
        phone_task = asyncio.create_task(edge_env.e2ee_relay(phone, channel))

        ready_phone = await asyncio.wait_for(phone.outbox.get(), timeout=2.0)
        assert ready_phone == {"json": {"type": "ready", "role": "mobile", "peer_online": True}}
        peer_online = await asyncio.wait_for(pc.outbox.get(), timeout=2.0)
        assert peer_online == {"json": {"type": "peer_status", "online": True}}

        await phone.inbox.put({"type": "websocket.receive", "bytes": b"e2ee-ciphertext-frame-1"})
        assert await asyncio.wait_for(pc.outbox.get(), timeout=2.0) == {"bytes": b"e2ee-ciphertext-frame-1"}

        await pc.inbox.put({"type": "websocket.receive", "text": '{"iv":"abc","ct":"xyz"}'})
        assert await asyncio.wait_for(phone.outbox.get(), timeout=2.0) == {"text": '{"iv":"abc","ct":"xyz"}'}

        await phone.inbox.put({"type": "websocket.disconnect"})
        await asyncio.wait_for(phone_task, timeout=2.0)
        peer_offline = await asyncio.wait_for(pc.outbox.get(), timeout=2.0)
        assert peer_offline == {"json": {"type": "peer_status", "online": False}}

        await pc.inbox.put({"type": "websocket.disconnect"})
        await asyncio.wait_for(pc_task, timeout=2.0)
        assert edge_env._relay_rooms == {}

    asyncio.run(_run())
