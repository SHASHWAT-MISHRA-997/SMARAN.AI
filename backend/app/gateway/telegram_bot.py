"""Telegram Bot Gateway Adapter for SMARAN.AI.

Uses direct Telegram Bot HTTP API via httpx for maximum reliability
and zero extra dependency requirement.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from typing import Any, Dict, Optional

import httpx

from app.gateway import BaseGateway

logger = logging.getLogger("gateway.telegram")
# httpx logs every request URL at INFO, and a Telegram URL carries the bot
# token: /bot<token>/getUpdates. Kept out of the log.
logging.getLogger("httpx").setLevel(logging.WARNING)

#: What a BotFather token looks like: "<bot id>:<35 characters>".
TOKEN_SHAPE = re.compile(r"^\d{5,15}:[A-Za-z0-9_-]{30,60}$")


def token_problem(token: str) -> str:
    """Why this cannot be a bot token, in words a person can act on, or ''."""
    token = (token or "").strip()
    if not token:
        return "Paste the bot token from @BotFather first."
    if TOKEN_SHAPE.match(token):
        return ""
    if ":" not in token:
        return ("That is not a bot token. A bot token comes from @BotFather in Telegram "
                "(send /newbot, then copy the token) and looks like 123456789:AAE... with a colon. "
                "The API token on gateway.telegram.org is for Telegram's paid verification-code "
                "service and cannot run a bot.")
    return "That does not look like a complete bot token - copy it again from @BotFather."


class TelegramGateway(BaseGateway):
    _instance: Optional[TelegramGateway] = None

    @classmethod
    def get_instance(cls) -> TelegramGateway:
        if cls._instance is None:
            cls._instance = TelegramGateway()
        return cls._instance

    def __init__(self):
        super().__init__("telegram")
        self.bot_token: str = ""
        self.default_chat_id: str = ""
        self.allowed_users: list[int] = []
        self._poll_task: Optional[asyncio.Task] = None
        self._client: Optional[httpx.AsyncClient] = None
        self._last_update_id: int = 0
        self.last_error: str = ""
        self.bot_name: str = ""
        from app.gateway.owners import Pairing
        self.pairing = Pairing("telegram")

    async def start(self, config: Dict[str, Any]) -> bool:
        if self._running:
            return True
        token = (config.get("token") or os.environ.get("SMARAN_TELEGRAM_TOKEN", "")).strip()
        self.last_error = token_problem(token)
        if self.last_error:
            return False

        self.bot_token = token
        self.default_chat_id = str(config.get("default_chat_id", "") or "")
        self._client = httpx.AsyncClient(
            base_url=f"https://api.telegram.org/bot{self.bot_token}",
            timeout=30.0
        )
        try:
            resp = await self._client.get("/getMe")
            data = resp.json()
            if not data.get("ok"):
                # 401: Telegram does not know this token (revoked or mistyped).
                self.last_error = ("Telegram refused this token (%s). Copy it again from @BotFather, "
                                   "or send /token there to get the current one."
                                   % (data.get("description") or resp.status_code))
                await self.stop()
                return False
            self.bot_name = data.get("result", {}).get("username", "")
            logger.info("Connected to Telegram Bot: @%s", self.bot_name)
        except Exception as exc:  # noqa: BLE001
            # The request URL carries the token; keep it out of the log.
            logger.error("Failed to connect to Telegram: %s", str(exc).replace(self.bot_token, "<token>"))
            self.last_error = f"Could not reach Telegram ({type(exc).__name__}). Check the internet connection."
            await self.stop()
            return False

        self._running = True
        self._poll_task = asyncio.create_task(self._poll_loop())
        return True

    async def stop(self) -> bool:
        self._running = False
        if self._poll_task and not self._poll_task.done():
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass
        self._poll_task = None
        if self._client:
            await self._client.aclose()
            self._client = None
        logger.info("Telegram Gateway stopped.")
        return True

    async def send_message(self, recipient_id: str, text: str) -> bool:
        if not self._client or not self.bot_token or not recipient_id:
            return False
        try:
            for offset in range(0, len(text), 4000):
                response = await self._client.post("/sendMessage", json={
                    "chat_id": recipient_id, "text": text[offset:offset + 4000],
                })
                response.raise_for_status()
                if not response.json().get("ok"):
                    return False
            return True
        except Exception:
            logger.warning("Telegram message delivery failed")
            return False

    async def _poll_loop(self):
        while self._running and self._client:
            try:
                resp = await self._client.get("/getUpdates", params={
                    "offset": self._last_update_id + 1,
                    "timeout": 20,
                })
                data = resp.json()
                if not data.get("ok"):
                    # 409: another program (or a webhook) is reading this bot;
                    # 401: the token was revoked. Said in Settings, not hidden.
                    self.last_error = "Telegram answered %s: %s" % (data.get("error_code", resp.status_code),
                                                                   data.get("description", ""))
                    logger.warning("Telegram polling: %s", self.last_error)
                    await asyncio.sleep(5)
                    continue
                self.last_error = ""
                if data.get("ok"):
                    for update in data.get("result", []):
                        self._last_update_id = update.get("update_id", self._last_update_id)
                        await self._handle_update(update)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                # No internet, most often. Kept visible; the loop keeps trying.
                self.last_error = "Cannot reach Telegram right now (%s) - retrying." % type(exc).__name__
                logger.info("Telegram polling: %s", str(exc).replace(self.bot_token, "<token>"))
                await asyncio.sleep(5)

    async def _handle_update(self, update: Dict[str, Any]):
        msg = update.get("message")
        if not msg:
            return

        chat_id = str(msg.get("chat", {}).get("id"))
        user_id = msg.get("from", {}).get("id")
        text = msg.get("text", "").strip()
        if not text:
            return

        # Who made SMARAN is answered for anyone who asks - the name and two
        # public links, nothing from this computer (owner's instruction).
        from app import maker
        if maker.asks_about_maker(text):
            await self.send_message(chat_id, maker.reply(text))
            return

        # Only owners command this computer. Anyone else can only pair.
        if not self.pairing.is_owner(user_id):
            from app.gateway.owners import pairing_attempt
            attempt = pairing_attempt(text)
            if attempt == "":
                # "/pair" alone - what tapping the command in a message sends.
                await self.send_message(chat_id, "Now send me the 6-digit code shown in SMARAN -> Settings -> Gateway & Bots.")
                return
            if attempt is not None:
                outcome = self.pairing.try_pair(user_id, attempt)
                if outcome == "paired":
                    if not self.default_chat_id:
                        self.default_chat_id = chat_id
                    await self.send_message(chat_id, "Paired. This chat now controls SMARAN on your computer. Send /help to see what I can do.")
                elif outcome == "locked":
                    await self.send_message(chat_id, "Too many wrong codes from this account.")
                else:
                    await self.send_message(chat_id, "That code is not right. Check SMARAN -> Settings -> Gateway & Bots.")
                return
            from app.gateway.owners import PRIVATE
            await self.send_message(chat_id, PRIVATE)
            return

        if text.startswith("/start") or text.startswith("/help"):
            # Plain text: messages are sent without a parse mode, so markdown
            # showed as stray asterisks and backticks.
            await self.send_message(chat_id, (
                "SMARAN on your computer.\n\n"
                "Ask anything and I answer - I search the web when the question needs today's facts.\n"
                "/task <what to do> - the agent works on this computer (reads and edits files, runs safe commands) "
                "and sends the result.\n"
                "/dots - your always-on dots; /dot <name>: <message> to talk to one; "
                "/approve <id> or /decline <id> for what a dot asked to do.\n"
                "/status - is SMARAN running."))
            return

        # Dots (app/dots.py). Below the owner check above, so only a paired
        # owner can talk to a dot or approve what it asked for.
        lowered = text.lower()
        if lowered.startswith(("/dots", "/dot", "/approve", "/decline")):
            await self.send_message(chat_id, await asyncio.to_thread(self._dot_command, text))
            return

        if text.startswith("/status"):
            await self.send_message(chat_id, "SMARAN is running on your computer and ready.")
            return

        if text.lower().startswith("/task"):
            task = text[5:].strip()
            if not task:
                await self.send_message(chat_id, "Say what to do after /task, for example: /task list the files in Downloads")
                return
            await self.send_message(chat_id, "Working on it on your computer...")
            asyncio.create_task(self._run_agent_task(chat_id, task))
            return

        # A question gets an answer. It used to start the coding agent, which
        # for "what is 17 times 23?" read files, wrote multiply.py on the
        # computer and sent every step of its thinking.
        asyncio.create_task(self._answer(chat_id, text))

    def _dot_command(self, text: str) -> str:
        from app import dots
        head, _, rest = text.strip().partition(" ")
        head, rest = head.lower(), rest.strip()
        if head == "/dots":
            items = dots.listing()
            if not items:
                return "No dots yet. Make one in SMARAN -> Dots."
            return "\n".join("%s - %s, every %d min%s" % (
                d["name"], "on" if d["enabled"] else "off", d["every_minutes"],
                (", %d waiting for you" % len(d["pending"])) if d.get("pending") else "") for d in items)
        if head in ("/approve", "/decline"):
            found = dots.find_request(rest)
            if not found:
                return "No request with that id is waiting. Send /dots to see your dots."
            dots.decide(found, rest, head == "/approve")
            dots.wake(found)
            return ("Approved - it will do that on its next check-in." if head == "/approve"
                    else "Declined - it will not do that.")
        # /dot <name>: <message>
        name, sep, message = rest.partition(":")
        dot = dots.by_name(name.strip()) if sep else None
        if not dot or not message.strip():
            return "Write /dot <name>: <message>, for example /dot News: what changed today?"
        dots.tell(dot["id"], message.strip())
        dots.wake(dot["id"])
        return "Sent to %s. It answers on its check-in, which starts now." % dot["name"]

    async def _answer(self, chat_id: str, question: str):
        try:
            from app.agent.scheduler import research_answer
            reply = await research_answer(question)
            await self.send_message(chat_id, reply or "I could not find an answer to that.")
        except Exception as exc:  # noqa: BLE001 - the person must hear back
            logger.warning("Telegram answer failed: %s", exc)
            await self.send_message(chat_id, "I could not answer that just now: %s" % str(exc)[:300])

    async def _run_agent_task(self, chat_id: str, prompt: str):
        try:
            from app.agent import loop as agent_loop
            last_message = ""
            errors = []
            changed = set()

            # Smart approval with nobody to approve: edits inside the project run,
            # anything else that would ask is declined.
            async for event in agent_loop.run(task=prompt, mode="smart", max_steps=15):
                etype = event.get("type")
                if etype == "message" and event.get("text"):
                    # Only the last one is the result; the earlier ones are
                    # the agent thinking aloud.
                    last_message = event["text"]
                elif etype == "tool_call" and event.get("name") in ("write_file", "edit_file", "delete_file"):
                    target = (event.get("arguments") or event.get("args") or {}).get("path")
                    if target:
                        changed.add(str(target))
                elif etype == "error":
                    errors.append(str(event.get("message")))

            reply = last_message or ("It stopped: " + "; ".join(errors) if errors else "Done, with nothing to report.")
            if changed:
                reply += "\n\nFiles changed: " +", ".join(sorted(changed)[:10])
            await self.send_message(chat_id, reply)
        except Exception as exc:
            await self.send_message(chat_id, f"The task failed: {exc}")
