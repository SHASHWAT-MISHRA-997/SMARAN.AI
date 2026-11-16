"""A local model that can see is found by what Ollama says it can do, not by its name."""
from app import screen_vision


class _Answer:
    def __init__(self, body):
        self._body = body

    def json(self):
        return self._body


class _Client:
    shown = {}

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get(self, url):
        return _Answer({"models": [{"name": n} for n in self.shown]})

    def post(self, url, json=None):
        return _Answer({"capabilities": self.shown.get(json["model"], [])})


def _ollama(monkeypatch, models):
    from app import local_engine
    monkeypatch.setattr(local_engine, "reachable", lambda url: True)
    _Client.shown = models
    monkeypatch.setattr(screen_vision.httpx, "Client", _Client)


def test_a_model_whose_name_gives_nothing_away_is_used_when_it_can_see(monkeypatch):
    _ollama(monkeypatch, {"qwen2.5-coder:7b": ["completion", "tools"], "gemma4:12b": ["completion", "vision"]})
    assert screen_vision._local_model() == "gemma4:12b"


def test_no_model_that_can_see_means_none(monkeypatch):
    _ollama(monkeypatch, {"qwen2.5-coder:7b": ["completion", "tools"]})
    assert screen_vision._local_model() is None


def test_the_typed_chat_sends_screen_questions_to_the_screen():
    from app.main import is_screen_question
    for said in ("meri screen par kya dikh raha hai?", "what's on my screen", "screen par kya hai"):
        assert is_screen_question(said), said
    assert not is_screen_question("notepad kholo")


def test_the_screen_agent_never_presses_send():
    from app.computer_agent import needs_owner
    goal = "send a whatsapp message to mom saying I am late"
    assert needs_owner({"action": "press", "element": 4, "element_name": "Send"}, goal)
    assert needs_owner({"action": "click", "x": 10, "y": 10, "name": "Send"}, goal)
    assert needs_owner({"action": "key", "key": "enter", "thought": "send it"}, goal)
    assert needs_owner({"action": "key", "key": "Enter"}, "WhatsApp par Rahul ko hi bhejo")
    # writing the message is fine, and Enter in Notepad is just a new line
    assert needs_owner({"action": "fill", "element": 3, "text": "I am late"}, goal) is None
    assert needs_owner({"action": "key", "key": "enter"}, "notepad mein do line likho") is None


def test_message_and_payment_requests_are_tasks_not_chat():
    from app import act
    for said in ("WhatsApp par Rahul ko message karo", "GPay se 200 ka payment karo", "mummy ko msg karo"):
        got = act.classify(said)
        assert got and got["kind"] == "computer", said
    # still talk, not a task
    assert act.classify("payment kya hota hai") is None
