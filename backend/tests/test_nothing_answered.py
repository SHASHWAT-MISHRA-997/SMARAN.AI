"""When no model answers, chat says why, route by route. It used to tell
someone with two keys saved and a model picked to "run the universal
installer" (found 2026-11-07)."""
import app.main as m
from app import model_router


def test_each_route_is_named_with_what_is_wrong(monkeypatch):
    monkeypatch.setattr(m, "_CLOUD_AUTO_PROVIDER_ORDER", ["gemini", "openrouter"])
    monkeypatch.setenv(m._CLOUD_PROVIDER_ENV_VARS["gemini"], "g-key")
    monkeypatch.setenv(m._CLOUD_PROVIDER_ENV_VARS["openrouter"], "o-key")
    states = {"gemini": ("no_credit", "Out of credit or quota on this account - add credit, or remove the key."),
              "openrouter": ("refused", "The key was refused. Save a new one.")}
    monkeypatch.setattr(model_router, "provider_status",
                        lambda p: {"state": states[p][0], "words": states[p][1]})
    text = m._nothing_answered("Qwen/Qwen3-VL-4B-Instruct", set(), [])
    assert "Qwen/Qwen3-VL-4B-Instruct is not running on this computer" in text
    assert "Ollama has no model installed" in text
    assert "Gemini: Out of credit" in text and "Openrouter: The key was refused" in text
    assert "universal installer" not in text and "No answer was made up" in text


def test_no_keys_and_no_local_model(monkeypatch):
    monkeypatch.setattr(m, "_CLOUD_AUTO_PROVIDER_ORDER", ["gemini"])
    monkeypatch.delenv(m._CLOUD_PROVIDER_ENV_VARS["gemini"], raising=False)
    text = m._nothing_answered("auto", set(), [])
    assert "no cloud provider key is saved" in text and "not running" not in text


def test_a_provider_that_once_worked_but_now_refuses_is_shown_refused(monkeypatch):
    """Model Matrix said OpenRouter was "Working" for a key that had expired."""
    rows = [{"provider": "openrouter", "model": "a:free", "ok": 7, "failed": 0, "last_kind": "", "updated": 100},
            {"provider": "openrouter", "model": "b:free", "ok": 0, "failed": 2, "last_kind": "auth", "updated": 200}]
    monkeypatch.setattr(model_router, "report", lambda: rows)
    assert model_router.provider_status("openrouter")["state"] == "refused"
    rows[0]["updated"] = 300                                   # it answered again after
    assert model_router.provider_status("openrouter")["state"] == "working"
