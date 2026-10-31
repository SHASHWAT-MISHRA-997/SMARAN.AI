"""A live call is given the relationship and memory, and what the person said
is put back together from transcript fragments and counted when it ends."""
import json
import sys
import types

from fastapi.testclient import TestClient

from app import main


class _Upstream:
    def __init__(self):
        self.sent = []
        self.events = [
            {"setupComplete": {}},
            {"serverContent": {"inputTranscription": {"text": "I have my "}}},
            {"serverContent": {"inputTranscription": {"text": "exam on Friday"}}},
            {"serverContent": {"outputTranscription": {"text": "Oh, good luck!"}}},
            {"serverContent": {"inputTranscription": {"text": "thanks a lot"}}},
            {"serverContent": {"turnComplete": True}},
        ]

    async def send(self, data):
        self.sent.append(json.loads(data))

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self.events:
            raise StopAsyncIteration
        return json.dumps(self.events.pop(0))

    async def close(self):
        pass


def test_call_gets_context_and_records_assembled_turns(monkeypatch):
    upstream = _Upstream()

    async def connect(*a, **k):
        return upstream

    monkeypatch.setitem(sys.modules, "websockets", types.SimpleNamespace(connect=connect))
    monkeypatch.setenv("GEMINI_API_KEY", "test")

    async def model(_key, natural=False):
        return "models/test-live"

    monkeypatch.setattr(main, "_resolve_live_voice_model", model)
    monkeypatch.setattr(main, "websocket_caller_allowed", lambda ws: True)
    monkeypatch.setattr(main, "_websocket_user_id", lambda ws: 7)
    monkeypatch.setattr(main, "_companion_context", lambda uid, persona: "YOUR RELATIONSHIP WITH THIS PERSON: Friend")
    recorded = {}
    monkeypatch.setattr(main, "_record_companion_call",
                        lambda uid, persona, lines, secs: recorded.update(uid=uid, persona=persona, lines=lines))

    client = TestClient(main.app)
    with client.websocket_connect("/ws/voice/live") as ws:
        ws.send_json({"persona": "amarya"})
        while True:
            msg = ws.receive_json()
            if msg.get("type") == "turn_complete":
                break
    setup = upstream.sent[0]["setup"]["systemInstruction"]["parts"][0]["text"]
    assert "YOUR RELATIONSHIP WITH THIS PERSON: Friend" in setup
    assert recorded["uid"] == 7 and recorded["persona"] == "amarya"
    assert recorded["lines"] == ["I have my exam on Friday", "thanks a lot"]
