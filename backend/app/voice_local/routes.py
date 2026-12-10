"""The local live call, on the same wire protocol as the Gemini one.

Deliberately identical on the wire: start, audio, text, close going up;
ready, text, audio, interrupted, turn_complete, error coming down. The
browser client already speaks this, so choosing between the two is a matter
of which URL it opens rather than a second client.
"""

from __future__ import annotations

import base64
import json
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .engine import LocalVoiceSession

logger = logging.getLogger("voice.local")

router = APIRouter(tags=["voice"])

# Where Ollama listens. The local model answers here; nothing else is called.
OLLAMA = "http://127.0.0.1:11434"

SYSTEM = (
    "You are SMARAN.AI, speaking out loud in a voice call. Reply in one or "
    "two short sentences. Do not use markdown, lists or emoji - every "
    "character you write will be spoken."
)


def _system() -> str:
    """SYSTEM, plus what a small local model cannot know and must not invent.

    Asked "who is the developer of SMARAN.AI?" the local call answered "a
    group of developers and enthusiasts" (qwen2.5vl:3b, 2026-12-11) - made up,
    while the Gemini call, which is given these facts, named Shashwat Mishra.
    """
    from app import maker
    return (
        SYSTEM
        + " Reply in the language the person speaks, including mixed speech such as Hinglish."
        + " If asked about SMARAN.AI's creator, use these facts: " + maker.reply()
        + " Be truthful: if you do not know something, say so plainly instead of guessing."
    )


def _pick_model() -> str:
    """Whichever model Ollama has, preferring a small one for latency."""
    import urllib.error
    import urllib.request

    from app.local_engine import reachable
    try:
        if not reachable(OLLAMA):
            raise urllib.error.URLError("nothing is listening on %s" % OLLAMA)
        with urllib.request.urlopen(OLLAMA + "/api/tags", timeout=4) as response:
            tags = json.loads(response.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        # The common case by far, and worth a sentence someone can act on
        # rather than a WinError number.
        raise RuntimeError(
            "Ollama is not running, so there is no local model to talk to. "
            "Start Ollama and pull a model, or use the Gemini live call."
        ) from exc
    names = [m.get("name", "") for m in tags.get("models", []) if m.get("name")]
    if not names:
        raise RuntimeError(
            "Ollama is running but has no model pulled. Pull one first, for "
            "example: ollama pull llama3.2:3b"
        )
    # A voice call is judged on how fast it answers, so the smallest model
    # that is present wins unless there is only one.
    small = [n for n in names if any(s in n for s in (":1b", ":3b", "mini", "small"))]
    return (small or names)[0]


def _parse_chosen(chosen: str) -> tuple:
    """`cloud:gemini:gemini-2.5-flash` -> ("gemini", "gemini-2.5-flash").

    The chat picker stores a cloud choice in that form; anything else (an
    Ollama tag, "auto", nothing) is not a cloud choice.
    """
    parts = str(chosen or "").split(":", 2)
    if len(parts) == 3 and parts[0] == "cloud" and parts[1] and parts[2]:
        return parts[1], parts[2]
    return "", ""


async def _answer_in_cloud(prompt: str, history: list, chosen: str) -> str:
    """Answer with the model picked in chat, else the best saved cloud key.

    A call with no Ollama used to fail every turn and hang up, even with a
    Gemini key saved and Gemini picked in the chat header.
    """
    from app.agent import models as backends
    from app.agent.loop import _ask_best_cloud

    known = _known_answer(prompt)
    if known:
        return known

    messages = [{"role": "system", "content": _system()}]
    messages.extend(history[-6:])
    messages.append({"role": "user", "content": prompt})

    provider, model = _parse_chosen(chosen)
    if provider:
        try:
            reply = await backends.complete(messages, model, provider, attempts=1, quick=True)
            if reply:
                return reply.strip()
        except Exception as exc:  # noqa: BLE001 - the other saved keys may answer
            logger.warning("voice: chosen model %s/%s failed: %s", provider, model, exc)
    reply = await _ask_best_cloud(messages, task="chat")
    if not reply:
        raise RuntimeError(
            "No model could answer. Start Ollama, or add a cloud key in "
            "Model Hub -> Cloud Provider Keys."
        )
    return reply.strip()


def _cloud_key_saved() -> bool:
    import os
    from app.agent.models import KEY_ENV
    return any(os.getenv(env, "").strip() for env in KEY_ENV.values())


def _known_answer(prompt: str) -> str:
    """A question the app knows the answer to, answered without a model.

    "SMARAN.AI kisne banaya?" got "Smaran AI banaya hai, aapke liye bata raha
    hoon" from the 3B local model even with the facts in its prompt. Who made
    SMARAN.AI is not a question to leave to a small model. Spoken: the first
    sentence only, not the links."""
    from app import maker
    if maker.asks_about_maker(prompt):
        return maker.reply(prompt).split(chr(10), 1)[0].strip()
    return ""


async def _answer_locally(prompt: str, history: list) -> str:
    """Ask the local model. No key, no network beyond this machine."""
    import asyncio
    import urllib.error
    import urllib.request

    known = _known_answer(prompt)
    if known:
        return known

    def call() -> str:
        model = _pick_model()
        messages = [{"role": "system", "content": _system()}]
        # Only the last few turns: a voice call does not need the whole
        # history, and a shorter prompt is a faster first token.
        messages.extend(history[-6:])
        messages.append({"role": "user", "content": prompt})

        body = json.dumps({
            "model": model, "messages": messages, "stream": False,
            "options": {"temperature": 0.6, "num_predict": 160},
        }).encode("utf-8")
        request = urllib.request.Request(
            OLLAMA + "/api/chat", data=body,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=120) as response:
            data = json.loads(response.read().decode("utf-8"))
        return (data.get("message") or {}).get("content", "").strip()

    try:
        return await asyncio.to_thread(call)
    except urllib.error.URLError as exc:
        raise RuntimeError(
            "Ollama is not answering on %s. Start it, or use the Gemini live "
            "call instead. (%s)" % (OLLAMA, exc)
        ) from exc


@router.websocket("/ws/voice/local")
async def local_voice(socket: WebSocket):
    """A live call served entirely from this machine."""
    # Same rule as every other route: this computer, a paired phone, or a
    # signed-in session - not anyone on the Wi-Fi (main.websocket_caller_allowed).
    from app.main import websocket_caller_allowed
    if not websocket_caller_allowed(socket):
        await socket.close(code=4401)
        return
    await socket.accept()
    history: list = []
    session = None

    async def send(payload: dict) -> None:
        try:
            await socket.send_text(json.dumps(payload))
        except Exception:
            # The other end went away mid-turn; nothing to recover.
            pass

    try:
        while True:
            raw = await socket.receive_text()
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            kind = message.get("type")

            if kind == "start":
                chosen = str(message.get("model") or "")
                # Which brain answers, decided once per call: the cloud model
                # picked in chat when there is one, otherwise Ollama, otherwise
                # any saved cloud key. Checked again per turn only on failure.
                use_cloud = {"on": bool(_parse_chosen(chosen)[0])}

                async def answer(text: str) -> str:
                    if use_cloud["on"]:
                        reply = await _answer_in_cloud(text, history, chosen)
                    else:
                        try:
                            reply = await _answer_locally(text, history)
                        except RuntimeError:
                            if not _cloud_key_saved():
                                raise
                            use_cloud["on"] = True
                            reply = await _answer_in_cloud(text, history, chosen)
                    history.append({"role": "user", "content": text})
                    history.append({"role": "assistant", "content": reply})
                    return reply

                session = LocalVoiceSession(
                    send=send,
                    answer=answer,
                    language=(message.get("language") or "en"),
                    gender=(message.get("gender") or "female"),
                )
                # Checked before saying ready, so a missing Ollama is reported
                # up front rather than after the first thing someone says.
                if use_cloud["on"]:
                    await send({"type": "ready", "engine": "local",
                                "model": _parse_chosen(chosen)[1],
                                "note": "Speech is heard and spoken on this machine; "
                                        "the words go to the model picked in chat."})
                    continue
                try:
                    # Ollama does not add itself to Windows startup, so after
                    # a restart it is installed and idle. Start it rather than
                    # reporting a failure the person would have to fix by hand.
                    import asyncio as _asyncio
                    from app.storage import start_ollama
                    await _asyncio.to_thread(start_ollama)
                    model = await _asyncio.to_thread(_pick_model)
                    await send({"type": "ready", "engine": "local",
                                "model": model,
                                "note": "Running on this machine. Nothing is sent anywhere."})
                except Exception as exc:
                    if _cloud_key_saved():
                        # No Ollama, but a cloud key: answer with that rather
                        # than hanging up on the first sentence.
                        use_cloud["on"] = True
                        await send({"type": "ready", "engine": "local", "model": "cloud",
                                    "note": "Ollama is not running, so a saved cloud model answers."})
                    else:
                        await send({"type": "error", "message": str(exc)[:220]})

            elif kind == "audio" and session:
                try:
                    await session.feed(base64.b64decode(message.get("data") or ""))
                except Exception as exc:
                    logger.warning("bad audio frame: %s", exc)

            elif kind == "text" and session:
                # Typed while the call is open: same path, skipping the ears.
                text = (message.get("text") or "").strip()
                if text:
                    reply = await session.answer(text)
                    await send({"type": "text", "text": reply, "role": "assistant"})
                    await session._speak(reply)
                    await send({"type": "turn_complete"})

            elif kind == "image":
                # The local pipeline has no vision model wired to it. Said
                # plainly rather than accepting frames and ignoring them.
                await send({
                    "type": "error",
                    "message": "The local call has no vision. Screen and camera "
                               "sharing need the Gemini live call.",
                })

            elif kind == "close":
                break

    except WebSocketDisconnect:
        pass
    except RuntimeError as exc:
        # Starlette raises this, not WebSocketDisconnect, when the page has
        # already closed the socket. A hang-up, not a failure worth a trace.
        if "not connected" not in str(exc).lower():
            logger.exception("local voice socket failed")
            await send({"type": "error", "message": str(exc)[:200]})
    except Exception as exc:
        logger.exception("local voice socket failed")
        await send({"type": "error", "message": str(exc)[:200]})
    finally:
        if session:
            await session.close()
        try:
            await socket.close()
        except Exception:
            pass
