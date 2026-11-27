"""Regression tests for zero-quota fallback, local vision models, and clean quota errors."""

from __future__ import annotations

import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from app import live_browser, site_builder


def test_zero_quota_blacklists_gemini_4_neon_and_keeps_local_ollama(monkeypatch):
    site_builder._ZERO_QUOTA_MODELS.clear()
    monkeypatch.setattr(
        site_builder,
        "PROVIDER_ORDER",
        (("gemini", "GEMINI_API_KEY"),),
    )
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
    monkeypatch.setattr(
        site_builder,
        "_list_models",
        lambda provider, key: (["gemini-4-neon", "gemini-2.5-flash"], ""),
    )
    monkeypatch.setattr(site_builder, "_local_models", lambda: ["qwen2.5:3b"])
    monkeypatch.setattr(site_builder, "_lmstudio_models", lambda: [])

    class _FakeResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
            self.text = str(payload)

        def json(self):
            return self._payload

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, **kw):
            if "gemini-4-neon" in url:
                return _FakeResp(429, {"error": {"message": "Quota exceeded, limit: 0, model: gemini-4-neon https://ai.dev/rate-limit"}})
            if "gemini-2.5-flash" in url:
                return _FakeResp(429, {"error": {"message": "Quota exceeded, limit: 0"}})
            if "/api/chat" in url:
                return _FakeResp(200, {"message": {"content": '{"action":"done","answer":"ok-from-local"}'}})
            raise AssertionError(f"Unexpected URL {url}")

    monkeypatch.setattr(site_builder.httpx, "Client", _FakeClient)

    # First, ranked Gemini order prefers stable flash before neon preview
    ranked = site_builder.rank_models("gemini", ["gemini-4-neon", "gemini-2.5-flash"])
    assert ranked[0] == "gemini-2.5-flash"

    # Simulate gemini-4-neon failing with limit: 0 -> blacklisted immediately
    text, err = site_builder.ask(site_builder.Generator("gemini", "gemini-4-neon", "fake"), "sys", "usr")
    assert text == "" and "limit: 0" in err
    assert ("gemini", "gemini-4-neon") in site_builder._ZERO_QUOTA_MODELS

    # Subsequent candidates() skips blacklisted gemini-4-neon and includes local ollama qwen2.5:3b
    cands, _ = site_builder.candidates()
    assert all(not (c.provider == "gemini" and c.model == "gemini-4-neon") for c in cands)
    assert any(c.provider == "ollama" and c.model == "qwen2.5:3b" for c in cands)


def test_local_models_keeps_multimodal_vision_chat_models(monkeypatch):
    class _FakeResp:
        status_code = 200

        def json(self):
            return {
                "models": [
                    {"name": "nomic-embed-text:latest", "capabilities": ["embedding"]},
                    {"name": "llama3.2-vision:11b", "capabilities": ["completion", "vision"]},
                    {"name": "qwen2.5:3b", "capabilities": ["completion"]},
                ]
            }

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, url, **kw):
            return _FakeResp()

    monkeypatch.setattr(site_builder.httpx, "Client", _FakeClient)
    models = site_builder._local_models()
    assert "llama3.2-vision:11b" in models
    assert "qwen2.5:3b" in models
    assert "nomic-embed-text:latest" not in models


def test_live_browser_concise_quota_message_when_no_local_models(monkeypatch):
    monkeypatch.setattr(
        site_builder,
        "candidates",
        lambda: ([site_builder.Generator("gemini", "gemini-4-neon", "fake")], []),
    )
    monkeypatch.setattr(
        site_builder,
        "ask",
        lambda gen, s, u: ("", "gemini-4-neon is over a usage limit. limit: 0 https://ai.dev/rate-limit"),
    )
    monkeypatch.setattr(site_builder, "_local_models", lambda: [])
    monkeypatch.setattr(site_builder, "_lmstudio_models", lambda: [])

    class _StubBrowser:
        def start(self):
            pass

        def snapshot(self):
            return {"url": "https://example.com", "title": "Example", "links": [], "text": "hi"}

        def close(self):
            pass

    events = []
    live_browser.run_task("check headlines", events.append, lambda: False, browser=_StubBrowser())
    errors = [e["message"] for e in events if e.get("type") == "error"]
    assert errors
    assert "Pull a local model in Model Hub" in errors[-1]
    assert "generativelanguage.googleapis.com" not in errors[-1]


def test_live_browser_retries_once_on_transient_503_high_demand(monkeypatch):
    monkeypatch.setattr(
        site_builder,
        "candidates",
        lambda: ([site_builder.Generator("gemini", "gemini-3.7-flash", "fake")], []),
    )
    calls = {"n": 0, "slept": []}

    def _fake_ask(gen, s, u):
        calls["n"] += 1
        if calls["n"] == 1:
            return "", "gemini-3.7-flash answered HTTP 503. This model is currently experiencing high demand."
        return '{"action":"done","answer":"Found 3 Python courses"}', ""

    monkeypatch.setattr(site_builder, "ask", _fake_ask)
    monkeypatch.setattr(live_browser.time, "sleep", lambda sec: calls["slept"].append(sec))

    class _StubBrowser:
        def start(self):
            pass

        def snapshot(self):
            return {"url": "https://duckduckgo.com/?q=python", "title": "DDG", "links": [], "text": "Python course"}

        def screenshot(self):
            return ""

        def close(self):
            pass

    events = []
    live_browser.run_task("Find Python courses", events.append, lambda: False, browser=_StubBrowser())
    assert calls["n"] == 2
    assert calls["slept"] == [2.0]
    done = [e for e in events if e.get("type") == "done"]
    assert done and "Found 3 Python courses" in done[-1]["answer"]
