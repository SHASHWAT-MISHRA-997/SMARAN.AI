"""Tests for OpenClaw-style Discord Gateway (pairing, mentions, chunked replies, persistence)."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from app.config import settings
from app.gateway import saved
from app.gateway.discord_bot import DiscordGateway, token_problem


@pytest.fixture
def discord_gw(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    gw = DiscordGateway()
    gw.bot_id = "999888777"
    gw.bot_name = "SmaranTestBot"
    sent, ran = [], []

    async def capture_send(recipient, text):
        sent.append((recipient, text))
        return True

    async def capture_run(chat_id, prompt):
        ran.append((chat_id, prompt))

    gw.send_message = capture_send
    gw._run_agent_task = capture_run
    gw._answer = capture_run
    gw.sent = sent
    gw.ran = ran
    return gw


def test_discord_token_validation():
    assert "Developer Portal" in token_problem("")
    assert "three-part" in token_problem("short-invalid-token")
    valid = "MTIzNDU2Nzg5MDEyMzQ1Njc4.Gabcde.abcdefghijklmnopqrstuvwxyz0123456789"
    assert token_problem(valid) == ""
    assert token_problem("Bot " + valid) == ""


def test_discord_stranger_pairing_mentions_and_bot_ignore(discord_gw):
    # Stranger is blocked from running commands
    asyncio.run(
        discord_gw._handle_message(
            {"channel_id": "chan1", "author": {"id": "user1", "bot": False}, "content": "/task run ls"}
        )
    )
    assert discord_gw.ran == []
    assert "private" in discord_gw.sent[-1][1].lower()

    # Pair with the 6-digit code
    code = discord_gw.pairing.code
    asyncio.run(
        discord_gw._handle_message(
            {"channel_id": "chan1", "author": {"id": "user1", "bot": False}, "content": f"/pair {code}"}
        )
    )
    assert discord_gw.pairing.is_owner("user1")
    assert "Paired" in discord_gw.sent[-1][1]

    # Paired owner mentions the bot with a task
    async def run_mention():
        await discord_gw._handle_message(
            {
                "channel_id": "chan1",
                "author": {"id": "user1", "bot": False},
                "content": "<@!999888777> /task check repo tests",
            }
        )
        await asyncio.sleep(0)

    asyncio.run(run_mention())
    assert discord_gw.ran == [("chan1", "check repo tests")]

    # Bot / self messages are ignored completely
    before = len(discord_gw.sent)
    asyncio.run(
        discord_gw._handle_message(
            {"channel_id": "chan1", "author": {"id": "otherbot", "bot": True}, "content": "/status"}
        )
    )
    asyncio.run(
        discord_gw._handle_message(
            {"channel_id": "chan1", "author": {"id": "999888777", "bot": False}, "content": "/status"}
        )
    )
    assert len(discord_gw.sent) == before


def test_discord_send_message_splits_long_chunks():
    gw = DiscordGateway()
    posted = []

    class _FakeClient:
        async def post(self, url, json=None, headers=None):
            posted.append((url, json, headers))
            return SimpleNamespace(status_code=200)

    gw._client = _FakeClient()
    gw.bot_token = "MTIzNDU2Nzg5MDEyMzQ1Njc4.Gabcde.abcdefghijklmnopqrstuvwxyz0123456789"
    long_text = "x" * 2500
    assert asyncio.run(gw.send_message("chan42", long_text)) is True
    assert len(posted) == 2
    assert all(len(call[1]["content"]) <= 1950 for call in posted)
    assert posted[0][0] == "/channels/chan42/messages"


def test_discord_saved_persistence(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    tok = "MTIzNDU2Nzg5MDEyMzQ1Njc4.Gabcde.abcdefghijklmnopqrstuvwxyz0123456789"
    saved.save("discord", {"token": tok, "default_chat_id": "chan7"})
    loaded = saved.load()
    assert loaded == {"discord": {"token": tok, "default_chat_id": "chan7"}}
    saved.forget("discord")
    assert saved.load() == {}
