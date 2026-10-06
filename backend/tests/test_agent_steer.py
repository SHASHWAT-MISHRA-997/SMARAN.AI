"""Telling a running agent something reaches its next step."""
import pytest

from app import agent_steer, live_browser


def test_notes_are_taken_once_in_order_and_bounded():
    agent_steer.clear("browse")
    agent_steer.add("browse", "  use the English page  ")
    agent_steer.add("browse", "only the launch date")
    assert agent_steer.take("browse") == ["use the English page", "only the launch date"]
    assert agent_steer.take("browse") == []
    for i in range(agent_steer.MAX_WAITING):
        agent_steer.add("browse", f"note {i}")
    with pytest.raises(ValueError):
        agent_steer.add("browse", "one too many")
    with pytest.raises(ValueError):
        agent_steer.add("nope", "x")
    agent_steer.clear("browse")


class _FakeBrowser:
    def __init__(self):
        self.closed = False

    def start(self):
        pass

    def snapshot(self):
        return {"url": "https://example.org", "title": "Example", "text": "hello", "elements": []}

    def screenshot(self):
        return ""

    def evaluate(self, _js):
        return "https://example.org"

    def close(self):
        self.closed = True


def test_a_note_said_mid_task_reaches_the_model_on_the_next_step(monkeypatch):
    monkeypatch.setattr(live_browser, "_page_for_model", lambda page: "PAGE")
    seen_prompts, events = [], []

    def ask(system, user):
        seen_prompts.append(user)
        if len(seen_prompts) == 1:
            agent_steer.add("browse", "look for the 2023 date only")   # said while step 1 runs
            return '{"action": "scroll", "direction": "down", "thought": "reading"}', ""
        return '{"action": "done", "answer": "14 July 2023"}', ""

    monkeypatch.setattr(_FakeBrowser, "scroll", lambda self, d: "scrolled", raising=False)
    live_browser.run_task("find the launch date", events.append, lambda: False, ask=ask, browser=_FakeBrowser())
    assert "look for the 2023 date only" not in seen_prompts[0]
    assert "THE PERSON SAID WHILE YOU WORKED" in seen_prompts[1] and "look for the 2023 date only" in seen_prompts[1]
    assert {"type": "steered", "notes": ["look for the 2023 date only"], "step": 2} in events
    assert events[-1]["type"] == "done"


def test_steer_endpoint_refuses_when_nothing_runs():
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app, client=("127.0.0.1", 5001))
    r = client.post("/api/browse/steer", json={"text": "hello", "kind": "browse"})
    assert r.status_code == 409


def test_a_note_sent_while_it_decides_to_finish_is_not_lost(monkeypatch):
    """Sent during the last step: it does not finish until it has used it."""
    monkeypatch.setattr(live_browser, "_page_for_model", lambda page: "PAGE")
    prompts, events = [], []

    def ask(system, user):
        prompts.append(user)
        if len(prompts) == 1:
            agent_steer.add("browse", "only headlines about India")   # arrives as it decides to finish
            return '{"action": "done", "answer": "three world headlines"}', ""
        return '{"action": "done", "answer": "India headline"}', ""

    live_browser.run_task("top 3 headlines", events.append, lambda: False, ask=ask, browser=_FakeBrowser())
    assert len(prompts) == 2 and "only headlines about India" in prompts[1]
    assert "was about to answer: three world headlines" in prompts[1]
    assert events[-1]["type"] == "done" and events[-1]["answer"] == "India headline"


def test_a_note_is_still_followed_ten_steps_later(monkeypatch):
    """Seen live: told 'namaste' at step 2, and by step 10 the note had scrolled away."""
    monkeypatch.setattr(live_browser, "_page_for_model", lambda page: "PAGE")
    monkeypatch.setattr(_FakeBrowser, "scroll", lambda self, d: "scrolled", raising=False)
    prompts = []

    def ask(system, user):
        prompts.append(user)
        if len(prompts) == 1:
            agent_steer.add("browse", "type namaste instead of hello")
        if len(prompts) < 12:
            return '{"action": "scroll", "direction": "down"}', ""
        return '{"action": "done", "answer": "ok"}', ""

    live_browser.run_task("type hello", lambda e: None, lambda: False, ask=ask, browser=_FakeBrowser())
    assert "type namaste instead of hello" in prompts[11]
