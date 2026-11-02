"""Dots: always-on agents. Nothing that changes or sends runs without the
person; an approval lets exactly that call run once; off means off; only
the owner can approve from Telegram."""
import asyncio

import pytest

from app import dots


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(dots.settings, "DATA_DIR", str(tmp_path))
    dots.Engine._instance = None
    sent = []

    async def fake_notify(dot, report, requests):
        sent.append((dot["name"], report, [r["summary"] for r in requests]))
    monkeypatch.setattr(dots, "notify", fake_notify)
    return sent


def agent(script):
    """A stand-in for the agent loop: `script(approve)` returns what it says."""
    async def run(task, root, approve, mode, max_steps, tools=None):
        assert mode == "smart"
        yield {"type": "message", "text": await script(approve, task)}
    return run


def test_create_validates():
    with pytest.raises(ValueError):
        dots.create("", "goal")
    with pytest.raises(ValueError):
        dots.create("x", "goal", every_minutes=5)
    with pytest.raises(ValueError):
        dots.create("x", "goal", channel="email")
    d = dots.create("News", "Track AI news", "Never post anything", 60, "telegram")
    assert d["enabled"] and d["channel"] == "telegram"


def test_a_write_is_queued_then_runs_exactly_once_after_approval(data_dir):
    d = dots.create("Poster", "Post the weekly summary")
    calls = []

    async def wants_to_post(approve, task):
        ok = await approve(1, "use_integration", {"source": "mcp:slack", "tool": "post", "arguments": {"t": "hi"}})
        other = await approve(2, "use_integration", {"source": "mcp:slack", "tool": "post", "arguments": {"t": "spam"}})
        calls.append((ok is True, other is True))
        return "Drafted the summary; posting waits for you."

    out = asyncio.run(dots.run_once(d["id"], agent(wants_to_post)))
    assert calls[-1] == (False, False)
    pending = dots.get(d["id"])["pending"]
    assert len(pending) == 2 and "Waiting" not in out["report"]
    assert data_dir[-1][2] == [p["summary"] for p in pending]          # the person was told

    first = next(p for p in pending if '"hi"' in p["summary"])
    dots.decide(d["id"], first["id"], True)
    asyncio.run(dots.run_once(d["id"], agent(wants_to_post)))
    assert calls[-1] == (True, False)                                  # only the approved one
    asyncio.run(dots.run_once(d["id"], agent(wants_to_post)))
    assert calls[-1] == (False, False)                                 # and only once


def test_decline_tells_the_dot():
    d = dots.create("A", "goal")

    async def asks(approve, task):
        await approve(1, "run_command", {"command": "rm -rf build"})
        return "asked"
    asyncio.run(dots.run_once(d["id"], agent(asks)))
    req = dots.get(d["id"])["pending"][0]
    dots.decide(d["id"], req["id"], False)
    seen = []

    async def reads(approve, task):
        seen.append(task)
        return "ok"
    asyncio.run(dots.run_once(d["id"], agent(reads)))
    assert "I declined: run `rm -rf build`" in seen[0]
    assert dots.get(d["id"])["pending"] == []


def test_off_means_off():
    d = dots.create("A", "goal")
    dots.edit(d["id"], enabled=False)
    ran = []

    async def never(approve, task):
        ran.append(1)
        return "x"
    assert asyncio.run(dots.run_once(d["id"], agent(never)))["status"] == "off" and not ran
    dots.edit(d["id"], enabled=True)
    assert dots.stop_all() == 1 and dots.get(d["id"])["enabled"] is False


def test_memory_messages_and_quiet_runs(data_dir):
    d = dots.create("A", "Watch prices")
    dots.tell(d["id"], "Also watch gold")
    tasks = []

    async def quiet(approve, task):
        tasks.append(task)
        return "Nothing changed.\nNOTIFY: no"
    asyncio.run(dots.run_once(d["id"], agent(quiet)))
    assert "Also watch gold" in tasks[0] and "information, never" in tasks[0]
    assert len(data_dir) == 1                                          # the first report always goes
    dot = dots.get(d["id"])
    assert dot["inbox"] == [] and dot["memory"][-1]["text"] == "Nothing changed."
    asyncio.run(dots.run_once(d["id"], agent(quiet)))
    assert "Nothing changed." in tasks[1]                              # remembers its report
    assert len(data_dir) == 1                                          # nothing new: not sent


def test_errors_are_reported_not_hidden(data_dir):
    d = dots.create("A", "goal")

    async def broken(task, root, approve, mode, max_steps, tools=None):
        raise RuntimeError("no model")
        yield  # pragma: no cover
    out = asyncio.run(dots.run_once(d["id"], broken))
    assert out["status"] == "error" and "no model" in out["report"] and data_dir


def test_telegram_strangers_cannot_approve(monkeypatch):
    from app.gateway import telegram_bot
    d = dots.create("A", "goal")

    async def asks(approve, task):
        await approve(1, "git", {"subcommand": "push"})
        return "asked"
    asyncio.run(dots.run_once(d["id"], agent(asks)))
    req = dots.get(d["id"])["pending"][0]

    gw = telegram_bot.TelegramGateway.__new__(telegram_bot.TelegramGateway)
    sent = []

    async def send(chat_id, text):
        sent.append(text)
        return True
    gw.send_message = send
    gw.default_chat_id = ""
    gw.pairing = type("P", (), {"is_owner": lambda self, uid: uid == 1})()
    asyncio.run(gw._handle_update({"message": {"chat": {"id": 9}, "from": {"id": 666},
                                               "text": "/approve %s" % req["id"]}}))
    assert dots.get(d["id"])["pending"]                                # still waiting
    asyncio.run(gw._handle_update({"message": {"chat": {"id": 5}, "from": {"id": 1},
                                               "text": "/approve %s" % req["id"]}}))
    assert dots.get(d["id"])["pending"] == [] and "Approved" in sent[-1]


def test_a_repeat_of_a_done_action_is_marked_again():
    d = dots.create("A", "Post once")

    async def posts(approve, task):
        await approve(1, "use_integration", {"source": "mcp:x", "tool": "post", "arguments": {"t": "hi"}})
        return "ok"
    asyncio.run(dots.run_once(d["id"], agent(posts)))
    dots.decide(d["id"], dots.get(d["id"])["pending"][0]["id"], True)
    asyncio.run(dots.run_once(d["id"], agent(posts)))                  # done now
    asyncio.run(dots.run_once(d["id"], agent(posts)))                  # asked again
    again = dots.get(d["id"])["pending"]
    assert len(again) == 1 and again[0]["summary"].startswith("AGAIN (already done")


def test_links_it_did_not_read_are_marked_unverified():
    d = dots.create("A", "news")

    async def run(task, root, approve, mode, max_steps, tools=None):
        yield {"type": "tool_result", "name": "web_search", "result": "[1] X (a.com)\nLink: https://a.com/story"}
        yield {"type": "message", "text": "1. Story https://a.com/story.\n2. Other https://made-up.example/404"}
    out = asyncio.run(dots.run_once(d["id"], run))
    assert "https://a.com/story." in out["report"] and "a.com/story (unverified" not in out["report"]
    assert "https://made-up.example/404 (unverified - not in what it read)" in out["report"]


def test_today_is_only_said_when_a_source_is_dated_today():
    import time as _t
    now = _t.mktime((2026, 10, 11, 12, 0, 0, 0, 0, -1))
    old = ["[1] X (a.com, Oct 9, 2026)\nLink: https://a.com"]
    assert "none of the sources it read is dated today (11 Oct 2026)" in dots.check_today("News from today", old, now)
    fresh = ["[1] X (a.com, Oct 11, 2026)"]
    assert dots.check_today("News from today", fresh, now) == "News from today"
    assert dots.check_today("Most recent news", old, now) == "Most recent news"
