"""Fact check: verdicts must point at a search result that was actually returned."""

import asyncio
import json

from app import fact_check


def _run(monkeypatch, judged, results=None):
    replies = iter([
        json.dumps(["The Eiffel Tower is 330 m tall", "Paris is in Germany"]),
        json.dumps(judged),
    ])

    async def ask(prompt):
        return next(replies)

    monkeypatch.setattr(fact_check, "_ask", ask)
    monkeypatch.setattr("app.web_search.perform_web_search",
                        lambda q, n: results if results is not None else
                        [{"title": "Result for " + q, "url": "https://example.org/a", "snippet": "..."}])
    return asyncio.run(fact_check.check("some page text"))


def test_verdicts_with_sources(monkeypatch):
    out = _run(monkeypatch, [
        {"verdict": "supported", "source": 1, "why": "Matches."},
        {"verdict": "contradicted", "source": 1, "why": "Paris is in France."},
    ])
    assert [c["verdict"] for c in out["claims"]] == ["supported", "contradicted"]
    assert out["claims"][0]["source"]["url"] == "https://example.org/a"


def test_verdict_without_a_real_source_becomes_unclear(monkeypatch):
    out = _run(monkeypatch, [
        {"verdict": "supported", "source": 7, "why": "Invented citation."},
        {"verdict": "true", "source": 1, "why": "Not a verdict."},
    ])
    assert [c["verdict"] for c in out["claims"]] == ["unclear", "unclear"]


def test_no_search_results_is_unclear(monkeypatch):
    out = _run(monkeypatch, [{"verdict": "supported", "source": 1}, {"verdict": "supported", "source": 1}], results=[])
    assert all(c["verdict"] == "unclear" and c["source"] is None for c in out["claims"])


def test_garbage_reply_is_handled(monkeypatch):
    async def ask(prompt):
        return "Sorry, I cannot help with that."
    monkeypatch.setattr(fact_check, "_ask", ask)
    out = asyncio.run(fact_check.check("text"))
    assert out["claims"] == [] and out["note"]


def test_empty_text():
    assert asyncio.run(fact_check.check("  "))["note"] == "There is no text to check."
