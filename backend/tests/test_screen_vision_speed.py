"""Looking at the screen: no step waits on a hung provider for minutes, and
the model list is not fetched again for every look."""
from app import screen_vision as sv


def test_a_hung_provider_is_given_up_on_within_a_minute():
    assert sv._TIMEOUT.read <= 60


def test_the_model_list_is_asked_once_and_failures_are_not_kept(monkeypatch):
    calls = []
    answers = iter([([], "listing its models answered HTTP 500"), (["gemini-3.5-flash-lite"], "")])
    monkeypatch.setattr(sv, "_MODEL_LISTS", {})
    monkeypatch.setattr(sv.site_builder, "_list_models", lambda p, k: calls.append(p) or next(answers))
    assert sv._models_of("gemini", "k") == ([], "listing its models answered HTTP 500")
    assert sv._models_of("gemini", "k") == (["gemini-3.5-flash-lite"], "")
    assert sv._models_of("gemini", "k") == (["gemini-3.5-flash-lite"], "")
    assert calls == ["gemini", "gemini"]                     # the failure was asked again, the list kept
    assert all("k" not in str(slot) for slot in sv._MODEL_LISTS)   # the key itself is not kept


def test_no_ollama_is_known_without_waiting(monkeypatch):
    """Not running: answered by the quick probe, never by a 3 s HTTP timeout."""
    monkeypatch.setattr("app.local_engine.reachable", lambda base, timeout=0.1: False)
    monkeypatch.setattr(sv.httpx, "Client", lambda *a, **k: (_ for _ in ()).throw(AssertionError("asked Ollama")))
    assert sv._local_model() is None
