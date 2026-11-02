"""SMARAN in Slack, through Socket Mode.

Socket Mode means SMARAN opens the connection to Slack from this computer:
there is no public URL, port forward or tunnel. It needs two tokens from the
person's own Slack app - an app token (xapp-, "connections:write") and a bot
token (xoxb-). MANIFEST below creates that app in one paste.

What it does is the same as the Telegram bot (gateway.BaseGateway): only a
paired owner commands this computer; anyone else can only pair, with the
six-digit code in Settings -> Gateway & Bots. Slack treats a leading "/" as
its own command, so here commands are plain words: "dots", "dot News: ...",
"approve <id>", "task ...", "pair 123456". A direct message is answered in
the conversation; an @mention in a channel is answered in its thread.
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

logger = logging.getLogger("gateway.slack")

API = "https://slack.com/api/"

#: Paste into api.slack.com/apps -> Create New App -> From an app manifest.
MANIFEST = {
    "display_information": {"name": "SMARAN", "description": "SMARAN on your computer"},
    "features": {"bot_user": {"display_name": "SMARAN", "always_online": True},
                 "app_home": {"messages_tab_enabled": True, "messages_tab_read_only_enabled": False}},
    "oauth_config": {"scopes": {"bot": ["app_mentions:read", "chat:write", "im:history", "im:read", "im:write"]}},
    "settings": {"event_subscriptions": {"bot_events": ["app_mention", "message.im"]},
                 "interactivity": {"is_enabled": False}, "socket_mode_enabled": True,
                 "org_deploy_enabled": False, "token_rotation_enabled": False},
}


def token_problem(bot_token: str, app_token: str) -> str:
    if not bot_token.startswith("xoxb-"):
        return "The bot token starts with xoxb- (OAuth & Permissions -> Bot User OAuth Token)."
    if not app_token.startswith("xapp-"):
        return ("The app-level token starts with xapp- (Basic Information -> App-Level Tokens, "
                "with the connections:write scope).")
    return ""


def _target(chat_id: str):
    """'C123|1700.5' -> ('C123', '1700.5'): a reply goes into that thread."""
    channel, _, thread = (chat_id or "").partition("|")
    return channel, thread or None


class SlackGateway(BaseGateway):
    COMMAND_PREFIX = ""
    _instance: Optional["SlackGateway"] = None

    @classmethod
    def get_instance(cls) -> "SlackGateway":
        if cls._instance is None:
            cls._instance = SlackGateway()
        return cls._instance

    def __init__(self):
        super().__init__("slack")
        from app.gateway.owners import Pairing
        self.pairing = Pairing("slack")
        self.bot_token = ""
        self.app_token = ""
        self.bot_user = ""
        self.bot_name = ""
        self.default_chat_id = ""
        self.last_error = ""
        self._client: Optional[httpx.AsyncClient] = None
        self._task: Optional[asyncio.Task] = None
        self._seen: list = []                 # envelope ids already handled (Slack retries)

    async def _api(self, method: str, token: str, payload: Optional[Dict] = None) -> Dict:
        response = await self._client.post(API + method, json=payload or {},
                                           headers={"Authorization": "Bearer " + token})
        return response.json()

    async def start(self, config: Dict[str, Any]) -> bool:
        if self._running:
            return True
        bot = (config.get("token") or os.environ.get("SMARAN_SLACK_BOT_TOKEN", "")).strip()
        app = (config.get("app_token") or os.environ.get("SMARAN_SLACK_APP_TOKEN", "")).strip()
        self.last_error = token_problem(bot, app)
        if self.last_error:
            return False
        self.bot_token, self.app_token = bot, app
        self.default_chat_id = str(config.get("default_chat_id", "") or "")
        self._client = httpx.AsyncClient(timeout=30.0)
        try:
            who = await self._api("auth.test", bot)
            if not who.get("ok"):
                self.last_error = "Slack refused the bot token (%s)." % who.get("error", "unknown")
                await self.stop()
                return False
            self.bot_user, self.bot_name = who.get("user_id", ""), who.get("user", "")
            probe = await self._api("apps.connections.open", app)
            if not probe.get("ok"):
                self.last_error = ("Slack refused the app-level token (%s). Turn on Socket Mode and give the "
                                   "token the connections:write scope." % probe.get("error", "unknown"))
                await self.stop()
                return False
        except Exception as exc:  # noqa: BLE001
            self.last_error = "Could not reach Slack (%s). Check the internet connection." % type(exc).__name__
            await self.stop()
            return False
        self._running = True
        self._task = asyncio.create_task(self._socket_loop())
        logger.info("Connected to Slack as %s", self.bot_name)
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
        return True

    async def send_message(self, recipient_id: str, text: str) -> bool:
        if not self._client or not recipient_id:
            return False
        channel, thread = _target(recipient_id)
        try:
            for offset in range(0, max(len(text), 1), 3500):
                payload = {"channel": channel, "text": text[offset:offset + 3500]}
                if thread:
                    payload["thread_ts"] = thread
                if not (await self._api("chat.postMessage", self.bot_token, payload)).get("ok"):
                    return False
            return True
        except Exception:  # noqa: BLE001
            logger.warning("Slack message delivery failed")
            return False

    async def _socket_loop(self) -> None:
        import websockets
        wait = 2
        while self._running:
            try:
                opened = await self._api("apps.connections.open", self.app_token)
                if not opened.get("ok"):
                    self.last_error = "Slack would not open a connection (%s) - retrying." % opened.get("error")
                    await asyncio.sleep(min(wait, 60))
                    wait *= 2
                    continue
                async with websockets.connect(opened["url"], open_timeout=20, max_size=2 ** 20) as socket:
                    self.last_error, wait = "", 2
                    async for raw in socket:
                        if await self.on_frame(raw, socket.send) == "reconnect":
                            break
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 - offline most often; it keeps trying
                self.last_error = "Cannot reach Slack right now (%s) - retrying." % type(exc).__name__
                await asyncio.sleep(min(wait, 60))
                wait *= 2

    async def on_frame(self, raw: str, send) -> str:
        """One message from the socket. Acknowledged first: Slack resends what
        is not acknowledged within three seconds."""
        try:
            frame = json.loads(raw)
        except ValueError:
            return ""
        if frame.get("type") == "disconnect":
            return "reconnect"
        envelope = frame.get("envelope_id")
        if envelope:
            await send(json.dumps({"envelope_id": envelope}))
            if envelope in self._seen:
                return ""
            self._seen = (self._seen + [envelope])[-200:]
        if frame.get("type") == "events_api":
            event = (frame.get("payload") or {}).get("event") or {}
            asyncio.create_task(self.on_event(event))
        return ""

    async def on_event(self, event: Dict) -> None:
        kind = event.get("type")
        if event.get("bot_id") or event.get("subtype") or event.get("user") in ("", None, self.bot_user):
            return                                    # its own messages, edits, joins
        text = event.get("text") or ""
        if kind == "app_mention":
            text = re.sub(r"<@[A-Z0-9]+>", "", text).strip()
            chat_id = "%s|%s" % (event.get("channel"), event.get("thread_ts") or event.get("ts"))
        elif kind == "message" and event.get("channel_type") == "im":
            chat_id = event.get("channel", "")
        else:
            return
        if not text or not chat_id:
            return
        await self.handle_text(chat_id, event["user"], text)

    def home(self, chat_id: str) -> str:
        return _target(chat_id)[0]            # the conversation, not one thread in it
