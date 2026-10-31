"""A local call with no Ollama answers with the cloud model picked in chat.

It used to fail every turn ("Ollama is not running") and hang up, even with a
Gemini key saved and Gemini picked in the chat header.
"""

import json
import sys
import types

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.voice_local import routes


def _app(monkeypatch, *, ollama_up: bool, key_saved: bool):
    # The router imports this lazily from app.main; a stand-in keeps the test
    # off the whole application.
    fake_main = types.ModuleType("app.main")
    fake_main.websocket_caller_allowed = lambda socket: True
    monkeypatch.setitem(sys.modules, "app.main", fake_main)

    fake_storage = types.ModuleType("app.storage")
    fake_storage.start_ollama = lambda: None
    monkeypatch.setitem(sys.modules, "app.storage", fake_storage)

    def pick():
        if not ollama_up:
            raise RuntimeError("Ollama is not running")
        return "llama3.2:3b"

    monkeypatch.setattr(routes, "_pick_model", pick)
    monkeypatch.setattr(routes, "_cloud_key_saved", lambda: key_saved)

    asked = []

    async def cloud(prompt, history, chosen):
        asked.append((prompt, chosen))
        return "Hello from the cloud."

    monkeypatch.setattr(routes, "_answer_in_cloud", cloud)

    async def local(prompt, history):
        if not ollama_up:
            raise RuntimeError("Ollama is not answering")
        return "Hello from Ollama."

    monkeypatch.setattr(routes, "_answer_locally", local)

    # Speaking needs Kokoro; the words are what is under test.
    async def silent(self, text):
        return None

    monkeypatch.setattr(routes.LocalVoiceSession, "_speak", silent)

    app = FastAPI()
    app.include_router(routes.router)
    return TestClient(app), asked


def _call(client, start: dict, text: str):
    with client.websocket_connect("/ws/voice/local") as ws:
        ws.send_text(json.dumps({"type": "start", **start}))
        ready = ws.receive_json()
        if ready["type"] != "ready":
            return ready, None
        ws.send_text(json.dumps({"type": "text", "text": text}))
        reply = ws.receive_json()
        ws.send_text(json.dumps({"type": "close"}))
        return ready, reply


def test_picked_cloud_model_answers_without_touching_ollama(monkeypatch):
    client, asked = _app(monkeypatch, ollama_up=False, key_saved=True)
    ready, reply = _call(client, {"model": "cloud:gemini:gemini-2.5-flash"}, "hi")
    assert ready["type"] == "ready"
    assert reply == {"type": "text", "text": "Hello from the cloud.", "role": "assistant"}
    assert asked == [("hi", "cloud:gemini:gemini-2.5-flash")]


def test_no_ollama_falls_back_to_a_saved_key(monkeypatch):
    client, asked = _app(monkeypatch, ollama_up=False, key_saved=True)
    ready, reply = _call(client, {"model": "auto"}, "namaste")
    assert ready["type"] == "ready"
    assert reply["text"] == "Hello from the cloud."
    assert asked == [("namaste", "auto")]


def test_ollama_still_answers_when_it_is_running(monkeypatch):
    client, asked = _app(monkeypatch, ollama_up=True, key_saved=True)
    ready, reply = _call(client, {"model": "llama3.2:3b"}, "hi")
    assert ready["model"] == "llama3.2:3b"
    assert reply["text"] == "Hello from Ollama."
    assert asked == []


def test_no_ollama_and_no_key_says_why(monkeypatch):
    client, _ = _app(monkeypatch, ollama_up=False, key_saved=False)
    ready, reply = _call(client, {}, "hi")
    assert ready["type"] == "error"
    assert "Ollama" in ready["message"]


def test_parse_chosen():
    assert routes._parse_chosen("cloud:gemini:gemini-2.5-flash") == ("gemini", "gemini-2.5-flash")
    assert routes._parse_chosen("cloud:openrouter:meta/llama:free") == ("openrouter", "meta/llama:free")
    assert routes._parse_chosen("auto") == ("", "")
    assert routes._parse_chosen("llama3.2:3b") == ("", "")
    assert routes._parse_chosen("") == ("", "")
