"""Discord Bot Gateway Adapter for SMARAN.AI (OpenClaw Parity).

Connects outbound to Discord Gateway v10 (WebSocket) and Discord REST v10 via
``httpx`` — zero public port or webhook required. Uses the shared ``Pairing``
code security from ``app.gateway.owners`` so only paired owners can run tasks.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from typing import Any, Dict, Optional

import httpx

from app.gateway import BaseGateway

logger = logging.getLogger("gateway.discord")

API = "https://discord.com/api/v10"
GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json"
# GUILDS (1<<0) | GUILD_MESSAGES (1<<9) | DIRECT_MESSAGES (1<<12) | MESSAGE_CONTENT (1<<15)
INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 15)


def token_problem(token: str) -> str:
    """Validate Discord bot token shape before dialing Discord."""
    tok = (token or "").strip()
    if not tok:
        return "Paste the Discord bot token from the Discord Developer Portal first."
    if tok.startswith("Bot "):
        tok = tok[4:].strip()
    parts = tok.split(".")
    if len(parts) == 3 and all(len(p) >= 4 for p in parts) and len(tok) >= 45:
        return ""
    return (
        "That does not look like a Discord Bot Token. In discord.com/developers/applications -> "
        "Bot -> Reset Token, copy the three-part token (like MTxx... .Gxxx... .xxxx...)."
    )


class DiscordGateway(BaseGateway):
    _instance: Optional["DiscordGateway"] = None

    @classmethod
    def get_instance(cls) -> "DiscordGateway":
        if cls._instance is None:
            cls._instance = DiscordGateway()
        return cls._instance

    def __init__(self):
        super().__init__("discord")
        from app.gateway.owners import Pairing
        self.pairing = Pairing("discord")
        self.bot_token: str = ""
        self.bot_id: str = ""
        self.bot_name: str = ""
        self.default_chat_id: str = ""
        self.last_error: str = ""
        self._client: Optional[httpx.AsyncClient] = None
        self._task: Optional[asyncio.Task] = None
        self._seq: Optional[int] = None

    def _headers(self) -> Dict[str, str]:
        return {"Authorization": f"Bot {self.bot_token}"}

    async def start(self, config: Dict[str, Any]) -> bool:
        if self._running:
            return True
        raw = (config.get("token") or os.environ.get("SMARAN_DISCORD_TOKEN", "")).strip()
        if raw.startswith("Bot "):
            raw = raw[4:].strip()
        self.last_error = token_problem(raw)
        if self.last_error:
            return False

        self.bot_token = raw
        self.default_chat_id = str(config.get("default_chat_id", "") or "")
        self._client = httpx.AsyncClient(base_url=API, timeout=30.0)
        try:
            resp = await self._client.get("/users/@me", headers=self._headers())
            data = resp.json()
            if resp.status_code != 200 or not data.get("id"):
                detail = data.get("message") or resp.status_code
                self.last_error = (
                    f"Discord refused this bot token ({detail}). Regenerate it in Discord "
                    "Developer Portal -> Bot -> Reset Token."
                )
                await self.stop()
                return False
            self.bot_id = str(data.get("id", ""))
            self.bot_name = str(data.get("username", ""))
            logger.info("Connected to Discord Bot: @%s", self.bot_name)
        except Exception as exc:  # noqa: BLE001
            self.last_error = f"Could not reach Discord ({type(exc).__name__}). Check internet connectivity."
            await self.stop()
            return False

        self._running = True
        self._task = asyncio.create_task(self._gateway_loop())
        return True

    async def stop(self) -> bool:
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
        self._task = None
        if self._client:
            await self._client.aclose()
            self._client = None
        logger.info("Discord Gateway stopped.")
        return True

    async def send_message(self, recipient_id: str, text: str) -> bool:
        if not self._client or not self.bot_token or not recipient_id:
            return False
        body_text = text or ""
        try:
            for offset in range(0, max(len(body_text), 1), 1950):
                chunk = body_text[offset:offset + 1950]
                resp = await self._client.post(
                    f"/channels/{recipient_id}/messages",
                    json={"content": chunk},
                    headers=self._headers(),
                )
                if resp.status_code not in (200, 201):
                    return False
            return True
        except Exception:  # noqa: BLE001
            logger.warning("Discord message delivery failed")
            return False

    async def _heartbeat(self, socket, interval_s: float) -> None:
        while self._running:
            await asyncio.sleep(max(1.0, interval_s))
            try:
                await socket.send(json.dumps({"op": 1, "d": self._seq}))
            except Exception:  # noqa: BLE001
                return

    async def _gateway_loop(self) -> None:
        import websockets
        wait = 2
        while self._running:
            hb_task: Optional[asyncio.Task] = None
            try:
                async with websockets.connect(GATEWAY_URL, open_timeout=20, max_size=4 * 1024 * 1024) as socket:
                    self.last_error, wait = "", 2
                    async for raw in socket:
                        try:
                            frame = json.loads(raw)
                        except ValueError:
                            continue
                        if frame.get("s") is not None:
                            self._seq = frame["s"]
                        op = frame.get("op")
                        if op == 10:  # Hello
                            interval_ms = int((frame.get("d") or {}).get("heartbeat_interval") or 41250)
                            if hb_task and not hb_task.done():
                                hb_task.cancel()
                            hb_task = asyncio.create_task(self._heartbeat(socket, interval_ms / 1000.0))
                            await socket.send(json.dumps({
                                "op": 2,
                                "d": {
                                    "token": self.bot_token,
                                    "intents": INTENTS,
                                    "properties": {"os": "linux", "browser": "smaran", "device": "smaran"},
                                },
                            }))
                        elif op == 1:  # Immediate heartbeat request
                            await socket.send(json.dumps({"op": 1, "d": self._seq}))
                        elif op in (7, 9):  # Reconnect / Invalid Session
                            break
                        elif op == 0 and frame.get("t") == "MESSAGE_CREATE":
                            data = frame.get("d") or {}
                            asyncio.create_task(self._handle_message(data))
            except asyncio.CancelledError:
                if hb_task and not hb_task.done():
                    hb_task.cancel()
                raise
            except Exception as exc:  # noqa: BLE001
                self.last_error = f"Discord gateway reconnecting ({type(exc).__name__})."
                await asyncio.sleep(min(wait, 60))
                wait *= 2
            finally:
                if hb_task and not hb_task.done():
                    hb_task.cancel()

    async def _handle_message(self, data: Dict[str, Any]) -> None:
        author = data.get("author") or {}
        if author.get("bot"):
            return
        author_id = str(author.get("id") or "").strip()
        if not author_id or (self.bot_id and author_id == self.bot_id):
            return
        channel_id = str(data.get("channel_id") or "").strip()
        text = str(data.get("content") or "").strip()
        if self.bot_id:
            text = re.sub(rf"<@!?{re.escape(self.bot_id)}>", "", text).strip()
        if not channel_id or not text:
            return
        await self.handle_text(channel_id, author_id, text)
