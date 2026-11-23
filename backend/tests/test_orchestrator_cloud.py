"""The Director offers cloud models from saved keys and has a lead model."""
import asyncio

from app.orchestrator import routes
from app.orchestrator.routing import order_for_role


def test_models_lists_cloud_from_saved_keys(monkeypatch):
    async def fake(task=""):
        return [{"provider": "gemini", "model": "gemini-3-pro", "api_key": "k1"},
                {"provider": "groq", "model": "llama-4", "api_key": "k2"},
                {"provider": "gemini", "model": "gemini-3-pro", "api_key": "k1"}]
    import app.main
    monkeypatch.setattr(app.main, "_auto_cloud_candidates", fake)
    monkeypatch.setattr(routes, "local_chat_models", lambda: [{"model": "gemma4:12b"}])
    out = asyncio.run(routes.models())
    labels = [c["label"] for c in out["cloud"]]
    assert labels == ["gemini/gemini-3-pro", "groq/llama-4"]
    assert all("api_key" not in c for c in out["cloud"])  # keys never reach the page


def test_lead_plans_and_reviews_workers_build(monkeypatch):
    monkeypatch.setattr(routes, "_saved_key", lambda provider: "saved-" + provider)
    choices = [routes.ModelChoice(provider="gemini", model="gemini-3-pro"),
               routes.ModelChoice(provider="", model="qwen2.5-coder:7b")]
    cands = routes._candidates(choices, lead="gemini/gemini-3-pro")
    assert cands[0].api_key == "saved-gemini"      # key filled from Settings
    assert cands[1].provider == ""                 # local stays local
    assert order_for_role(cands, "review")[0].model == "gemini-3-pro"
    assert order_for_role(cands, "feature")[0].model == "qwen2.5-coder:7b"
    assert order_for_role(cands, "ui")[0].model == "qwen2.5-coder:7b"   # builders build every part


def test_auto_team_lead_reasons_coders_build(monkeypatch):
    async def fake(task=""):
        if task == "reasoning":
            return [{"provider": "gemini", "model": "gemini-3-pro", "api_key": "k"}]
        return [{"provider": "groq", "model": "qwen3-coder", "api_key": "k2"},
                {"provider": "gemini", "model": "gemini-3-pro", "api_key": "k"}]
    import app.main
    from app import model_router
    monkeypatch.setattr(app.main, "_auto_cloud_candidates", fake)
    monkeypatch.setattr(model_router, "rank", lambda routes, task: (list(routes), []))
    monkeypatch.setattr(routes, "local_chat_models", lambda: [{"model": "gemma4:12b"}, {"model": "qwen2.5-coder:7b"}])
    choices, lead = asyncio.run(routes.auto_team())
    labels = ["%s/%s" % (c.provider or "local", c.model) for c in choices]
    assert lead == "gemini/gemini-3-pro"
    assert labels == ["gemini/gemini-3-pro", "groq/qwen3-coder", "local/qwen2.5-coder:7b"]


def test_auto_team_without_keys_is_local(monkeypatch):
    async def none(task=""):
        return []
    import app.main
    monkeypatch.setattr(app.main, "_auto_cloud_candidates", none)
    monkeypatch.setattr(routes, "local_chat_models", lambda: [{"model": "qwen2.5-coder:7b"}])
    choices, lead = asyncio.run(routes.auto_team())
    assert lead == "local/qwen2.5-coder:7b" and len(choices) == 1
