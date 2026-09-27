"""Gemini, overloaded, streams part of an answer and then an error object.

The reader skipped every line that did not start with "data:", so the error
was never seen and the reply just stopped - a design page 1,127 characters
long, "no reason given". Now the cut is noticed, another model finishes the
answer from where it stopped, and the reply says so.
"""
import json
import uuid

from fastapi.testclient import TestClient

SEEN = [
    'data: ' + json.dumps({"candidates": [{"content": {"parts": [{"text": "<html><body>Chai "}]}}]}),
    '',
    '{',
    '  "error": {',
    '    "code": 503,',
    '    "message": "This model is currently experiencing high demand.",',
    '    "status": "UNAVAILABLE"',
    '  }',
    '}',
]


class _Stream:
    status_code = 200

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def aiter_lines(self):
        for line in SEEN:
            yield line


def test_a_reply_cut_mid_stream_is_finished_and_explained(monkeypatch):
    import app.main as main
    from app import model_router

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        def stream(self, *a, **k):
            return _Stream()

    async def candidates(task=""):
        return [{"provider": "gemini", "model": "gemini-3.6-flash", "api_key": "k"},
                {"provider": "groq", "model": "openai/gpt-oss-120b", "api_key": "k2"}]

    finished_with = []

    async def finish(messages, partial, rest):
        finished_with.append((partial, [c[:2] for c in rest]))
        return "Adda</body></html>", "groq/openai/gpt-oss-120b"

    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(main.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(main, "_auto_cloud_candidates", candidates)
    monkeypatch.setattr(main, "_finish_cut_reply", finish)
    monkeypatch.setattr(model_router, "blocked", lambda provider, model: None)
    monkeypatch.setattr(model_router, "provider_status", lambda p: {"state": "working"})
    monkeypatch.setattr(model_router, "record_failure", lambda *a, **k: "server")

    client = TestClient(main.app, client=("127.0.0.1", 50123))
    res = client.post("/api/chat", json={"session_id": uuid.uuid4().hex, "prompt": "hello there friend",
                                         "model": "auto"})
    events = [json.loads(line) for line in res.text.splitlines() if line.strip()]
    text = "".join(e.get("token", "") for e in events)
    notes = " ".join(e.get("fallback_reason", "") for e in events)
    assert text.endswith("<html><body>Chai Adda</body></html>")
    assert "high demand" in notes and "finished it" in notes
    assert finished_with and finished_with[0][0] == "<html><body>Chai "
    assert ("gemini", "gemini-3.6-flash") not in finished_with[0][1]
