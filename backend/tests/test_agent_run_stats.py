"""Code mode reports speed, first token and tokens, as chat does.

Found in QA: the stats under a Code mode reply showed "—" for Speed, First
token and Total tokens - the agent run never read the counts providers send."""
import asyncio

from app.agent import models
from app.agent.loop import run_stats


def test_counts_reach_the_run_from_the_worker_thread():
    async def go():
        usage = models.new_usage()
        models.USAGE.set(usage)
        # complete() runs provider calls with asyncio.to_thread, as here.
        await asyncio.to_thread(models._record, 120, 30, 1.5, 10.25, "x")
        await asyncio.to_thread(models._record, 200, 20, 0.5, 11.0, "y")
        return usage
    usage = asyncio.run(go())
    assert usage["prompt_tokens"] == 320
    assert usage["completion_tokens"] == 50
    assert usage["writing_sec"] == 2.0
    assert usage["first_token_at"] == 10.25  # the first call's, not the last
    assert usage["calls"] == 2
    assert usage["estimated"] is False


def test_missing_counts_are_estimated_and_say_so():
    usage = models.new_usage()
    token = models.USAGE.set(usage)
    try:
        models._record(None, None, 1.0, text="a" * 400)
    finally:
        models.USAGE.reset(token)
    assert usage["completion_tokens"] == 100
    assert usage["estimated"] is True


def test_no_run_no_recording():
    models._record(1, 1, 1.0)  # nothing set: must not raise


def test_run_stats_numbers():
    usage = {"prompt_tokens": 300, "completion_tokens": 60, "writing_sec": 2.0,
             "first_token_at": 100.8, "calls": 3, "estimated": False}
    out = run_stats(usage, started=100.0, now=110.0)
    assert out["tokens_per_sec"] == 30.0
    assert out["token_count"] == 60
    assert out["total_tokens"] == 360
    assert out["first_token_ms"] == 800.0
    assert out["execution_time_sec"] == 10.0
    assert out["model_calls"] == 3


def test_run_stats_leave_out_what_was_not_measured():
    out = run_stats(models.new_usage(), started=0.0, now=2.0)
    assert "tokens_per_sec" not in out
    assert "first_token_ms" not in out
    assert "token_count" not in out
    assert out["execution_time_sec"] == 2.0
