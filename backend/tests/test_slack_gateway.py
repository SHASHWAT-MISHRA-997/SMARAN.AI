"""Slack, through Socket Mode: the same owner-only commands as Telegram
(gateway.BaseGateway), written without a slash, answered in threads."""
import asyncio
import json

import pytest

from app import dots
from app.config import settings
from app.gateway import saved
from app.gateway.slack_bot import SlackGateway, token_problem


@pytest.fixture
def slack(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    bot = SlackGateway()
    bot.bot_user = "UBOT"
    sent = []

    async def capture(recipient, text):
        sent.append((recipient, text))
        return True
    monkeypatch.setattr(bot, "send_message", capture)
    bot.sent = sent
    return bot


def run(coro):
    return asyncio.run(coro)


def dm(user, text, channel="D1"):
    return {"type": "message", "channel_type": "im", "channel": channel, "user": user, "text": text, "ts": "1.1"}


def test_tokens_are_checked_before_anything_is_sent():
    assert "xoxb-" in token_problem("bad", "xapp-1")
    assert "xapp-" in token_problem("xoxb-1", "bad")
    assert token_problem("xoxb-1", "xapp-1") == ""


def test_strangers_can_only_pair_and_pairing_saves_where_reports_go(slack):
    saved.save("slack", {"token": "xoxb-1", "app_token": "xapp-1"})
    run(slack.on_event(dm("UX", "dots")))
    assert "private" in slack.sent[-1][1].lower()
    run(slack.on_event(dm("UX", "pair 000000" if slack.pairing.code != "000000" else "pair 111111")))
    assert "not right" in slack.sent[-1][1]
    run(slack.on_event(dm("UX", "pair " + slack.pairing.code)))
    assert "Paired" in slack.sent[-1][1] and slack.pairing.is_owner("UX")
    assert "Send help to see" in slack.sent[-1][1]          # no slash on Slack
    # Kept for after a restart (it used to live in memory only).
    assert saved.load()["slack"]["default_chat_id"] == "D1"
    assert saved.load()["slack"]["app_token"] == "xapp-1"


def test_an_owner_uses_plain_word_commands(slack):
    slack.pairing.try_pair("UO", slack.pairing.code)
    dots.create("News", "Tell me the news")
    run(slack.on_event(dm("UO", "help")))
    assert "dots - your always-on dots" in slack.sent[-1][1] and "/dots" not in slack.sent[-1][1]
    run(slack.on_event(dm("UO", "dots")))
    assert "News - on" in slack.sent[-1][1]


def test_a_mention_is_answered_in_its_thread_and_own_messages_ignored(slack):
    slack.pairing.try_pair("UO", slack.pairing.code)
    run(slack.on_event({"type": "app_mention", "channel": "C9", "user": "UO", "text": "<@UBOT> status", "ts": "5.5"}))
    assert slack.sent[-1] == ("C9|5.5", "SMARAN is running on your computer and ready.")
    count = len(slack.sent)
    run(slack.on_event(dm("UBOT", "status")))
    run(slack.on_event({**dm("UO", "status"), "bot_id": "B1"}))
    run(slack.on_event({**dm("UO", "status"), "subtype": "message_changed"}))
    assert len(slack.sent) == count


def test_frames_are_acknowledged_once_and_disconnect_reconnects(slack):
    acks = []

    async def send(text):
        acks.append(json.loads(text))
    handled = []

    async def on_event(event):
        handled.append(event)
    slack.on_event = on_event
    frame = json.dumps({"envelope_id": "e1", "type": "events_api", "payload": {"event": dm("UO", "hi")}})

    async def go():
        await slack.on_frame(frame, send)
        await slack.on_frame(frame, send)          # Slack resent it
        await asyncio.sleep(0)
        return await slack.on_frame(json.dumps({"type": "disconnect"}), send)
    assert run(go()) == "reconnect"
    assert acks == [{"envelope_id": "e1"}, {"envelope_id": "e1"}] and len(handled) == 1


def test_replies_go_into_the_thread(monkeypatch):
    bot = SlackGateway()
    calls = []

    class Client:
        async def post(self, url, json=None, headers=None):
            calls.append((url, json))
            return type("R", (), {"json": lambda self: {"ok": True}})()
    bot._client, bot.bot_token = Client(), "xoxb-1"
    assert run(bot.send_message("C9|5.5", "hello"))
    assert calls[0][1] == {"channel": "C9", "text": "hello", "thread_ts": "5.5"}


def test_dots_can_report_to_slack(slack, monkeypatch):
    monkeypatch.setattr("app.gateway.slack_bot.SlackGateway.get_instance", classmethod(lambda cls: slack))
    slack._running, slack.default_chat_id = True, "D1"
    d = dots.create("Orders", "Watch orders", channel="slack")
    run(dots.notify(d, "2 new orders", [{"id": "ab12", "summary": "post a reply"}]))
    assert slack.sent[-1][0] == "D1" and "approve <id>" in slack.sent[-1][1]


def test_the_socket_loop_over_a_real_websocket(slack, monkeypatch):
    """A local stand-in for Slack's socket: hello, one DM, then the ack and the reply."""
    import websockets

    slack.pairing.try_pair("UO", slack.pairing.code)
    got_acks = []

    async def fake_slack(socket):
        await socket.send(json.dumps({"type": "hello"}))
        await socket.send(json.dumps({"envelope_id": "env-1", "type": "events_api",
                                      "payload": {"event": dm("UO", "status")}}))
        got_acks.append(json.loads(await socket.recv()))
        await asyncio.sleep(0.3)
        await socket.send(json.dumps({"type": "disconnect"}))

    async def go():
        async with websockets.serve(fake_slack, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]

            async def api(method, token, payload=None):
                return {"ok": True, "url": "ws://127.0.0.1:%d" % port}
            monkeypatch.setattr(slack, "_api", api)
            slack._running = True
            loop_task = asyncio.create_task(slack._socket_loop())
            for _ in range(40):
                await asyncio.sleep(0.1)
                if slack.sent:
                    break
            slack._running = False
            loop_task.cancel()
            try:
                await loop_task
            except asyncio.CancelledError:
                pass
    run(go())
    assert got_acks == [{"envelope_id": "env-1"}]
    assert slack.sent == [("D1", "SMARAN is running on your computer and ready.")]
