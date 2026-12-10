"""A slow local vision model must not keep a working cloud model from answering.

On the owner's PC (2026-12-11) qwen2.5vl:3b answered in 1.5 s loaded, 21 s
cold and 223 s while LM Studio held the same 6 GB card. ask() waited up to
300 s for it before trying Gemini, and the camera question died waiting.
"""
from app import screen_vision


def _setup(monkeypatch, local_answer):
    waits = []
    cloud_calls = []
    monkeypatch.setattr(screen_vision, "_local_slow_until", 0.0)
    monkeypatch.setattr(screen_vision, "_local_model", lambda: "qwen2.5vl:3b")
    monkeypatch.setattr(screen_vision, "_cloud_options", lambda: [("gemini", "k")])
    monkeypatch.setattr(screen_vision, "_models_of", lambda p, k: (["gemini-3.5-flash-lite"], ""))
    monkeypatch.setattr(screen_vision, "shrink", lambda b: (b, "image/jpeg"))

    def ask_local(model, question, b64, wait=300.0):
        waits.append(wait)
        return local_answer(wait)

    def ask_cloud(provider, model, key, question, b64, mime):
        cloud_calls.append(model)
        return "COFFEE 42", ""

    monkeypatch.setattr(screen_vision, "_ask_local", ask_local)
    monkeypatch.setattr(screen_vision, "_ask_cloud", ask_cloud)
    return waits, cloud_calls


def test_local_answer_is_used_when_it_comes(monkeypatch):
    waits, cloud = _setup(monkeypatch, lambda wait: ("COFFEE 42", ""))
    result = screen_vision.ask("What text?", "aGk=")
    assert result == {"answer": "COFFEE 42", "model": "qwen2.5vl:3b", "where": "local"}
    assert cloud == []


def test_slow_local_hands_over_to_cloud_and_is_skipped_after(monkeypatch):
    waits, cloud = _setup(monkeypatch, lambda wait: ("", f"qwen2.5vl:3b gave no answer within {int(wait)} s"))
    first = screen_vision.ask("What text?", "aGk=")
    assert first["where"] == "gemini" and first["answer"] == "COFFEE 42"
    assert waits == [screen_vision._LOCAL_WAIT_WITH_FALLBACK]
    assert screen_vision._LOCAL_WAIT_WITH_FALLBACK <= 30

    second = screen_vision.ask("And now?", "aGk=")
    assert second["where"] == "gemini"
    assert waits == [screen_vision._LOCAL_WAIT_WITH_FALLBACK], "the slow local model was asked again"


def test_without_a_cloud_key_local_gets_all_the_time_it_needs(monkeypatch):
    waits, cloud = _setup(monkeypatch, lambda wait: ("COFFEE 42", ""))
    monkeypatch.setattr(screen_vision, "_cloud_options", lambda: [])
    assert screen_vision.ask("What text?", "aGk=")["where"] == "local"
    assert waits == [screen_vision._LOCAL_WAIT_ALONE]
