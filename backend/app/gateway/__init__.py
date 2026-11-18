"""Multi-Platform Gateway for SMARAN.AI (Hermes Parity).

Lets SMARAN.AI be reached from a Telegram bot: messages are processed
through the agent loop and the results sent back.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Dict, Optional

logger = logging.getLogger("gateway")


class BaseGateway:
    def __init__(self, platform: str):
        self.platform = platform
        self._running = False

    def is_running(self) -> bool:
        return self._running

    async def start(self, config: Dict[str, Any]) -> bool:
        raise NotImplementedError

    async def stop(self) -> bool:
        raise NotImplementedError

    async def send_message(self, recipient_id: str, text: str) -> bool:
        raise NotImplementedError

    # --- what every chat platform does with a message from someone ---------
    #
    # Telegram and Slack both call handle_text(); each only receives messages
    # and sends replies its own way. Commands are written "/dots" on Telegram
    # and "dots" on Slack, where a leading slash is Slack's own command box.

    COMMAND_PREFIX = "/"
    COMMANDS = ("pair", "start", "help", "dots", "dot", "approve", "decline", "status", "task")

    def home(self, chat_id: str) -> str:
        """Where dot reports go, from the chat the owner paired in."""
        return chat_id

    def command(self, name: str) -> str:
        return self.COMMAND_PREFIX + name

    def normalise(self, text: str) -> str:
        """The platform's way of writing a command, as "/command"."""
        if self.COMMAND_PREFIX == "/":
            return text
        head = text.split(" ", 1)[0].lower().rstrip(":")
        return "/" + text if head in self.COMMANDS else text

    async def handle_text(self, chat_id: str, user_id, text: str):
        text = self.normalise(text.strip())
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
                        # Where dot reports go - kept, so they still arrive after a
                        # restart (it lived in memory only, and was lost then).
                        self.default_chat_id = self.home(chat_id)
                        from app.gateway import saved
                        saved.update(self.platform, default_chat_id=self.default_chat_id)
                    await self.send_message(chat_id, "Paired. This chat now controls SMARAN on your computer. Send %s to see what I can do." % self.command("help"))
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
            c = self.command
            await self.send_message(chat_id, (
                "SMARAN on your computer.\n\n"
                "Ask anything and I answer - I search the web when the question needs today's facts.\n"
                "%s <what to do> - the agent works on this computer (reads and edits files, runs safe commands) "
                "and sends the result.\n"
                "%s - your always-on dots; %s <name>: <message> to talk to one; "
                "%s <id> or %s <id> for what a dot asked to do.\n"
                "%s - is SMARAN running."
            ) % (c("task"), c("dots"), c("dot"), c("approve"), c("decline"), c("status")))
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
                await self.send_message(chat_id, "Say what to do after %s, for example: %s list the files in Downloads" % (self.command("task"), self.command("task")))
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
                return "No request with that id is waiting. Send %s to see your dots." % self.command("dots")
            dots.decide(found, rest, head == "/approve")
            dots.wake(found)
            return ("Approved - it will do that on its next check-in." if head == "/approve"
                    else "Declined - it will not do that.")
        # /dot <name>: <message>
        name, sep, message = rest.partition(":")
        dot = dots.by_name(name.strip()) if sep else None
        if not dot or not message.strip():
            return "Write %s <name>: <message>, for example %s News: what changed today?" % (
                self.command("dot"), self.command("dot"))
        dots.tell(dot["id"], message.strip())
        dots.wake(dot["id"])
        return "Sent to %s. It answers on its check-in, which starts now." % dot["name"]

    async def _answer(self, chat_id: str, question: str):
        try:
            from app.agent.scheduler import research_answer
            reply = await research_answer(question)
            await self.send_message(chat_id, reply or "I could not find an answer to that.")
        except Exception as exc:  # noqa: BLE001 - the person must hear back
            logger.warning("%s answer failed: %s", self.platform, exc)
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


async def send_to_owner(platform: str, text: str) -> bool:
    """Text to the person who paired the Telegram, Slack, or WhatsApp gateway.
    False when that bot is not running or nobody has paired/linked yet. Dots
    report this way, and Pages sends a page this way."""
    from app.agent.routes import _gateway
    bot = _gateway(platform)
    if platform == "whatsapp":
        if not (bot.is_running() and getattr(bot, "state", "") == "connected"):
            return False
        target = getattr(bot, "default_chat_id", "") or "self"
        return await bot.send_message(target, text[:3900])
    if not (bot.is_running() and bot.default_chat_id):
        return False
    await bot.send_message(bot.default_chat_id, text[:3900])
    return True
