"""A slow cloud model is passed over for the next, not waited on for 300 s."""
import asyncio

from app.agent import loop


def test_a_model_that_does_not_answer_is_skipped(monkeypatch):
    import app.main as main
    from app import model_router
    from app.agent import models as backends

    async def candidates(task):
        return [{"provider": "slow", "model": "a", "api_key": "k"}, {"provider": "fast", "model": "b", "api_key": "k"}]

    async def complete(messages, model, provider, api_key="", attempts=2, quick=False):
        if provider == "slow":
            await asyncio.sleep(30)
        return "READY"

    monkeypatch.setattr(main, "_auto_cloud_candidates", candidates)
    monkeypatch.setattr(model_router, "rank", lambda routes, task: (routes, []))
    failures = []
    monkeypatch.setattr(model_router, "record_failure", lambda *a: failures.append(a[:2]))
    monkeypatch.setattr(model_router, "record_success", lambda *a, **k: None)
    monkeypatch.setattr(backends, "complete", complete)
    monkeypatch.setattr(loop, "BEST_CLOUD_WAIT", 0.2)
    assert asyncio.run(loop._ask_best_cloud([{"role": "user", "content": "x"}], task="writing")) == "READY"
    assert failures == [("slow", "a")]
