"""Pairing must work the way people actually send the code."""
from app.gateway.owners import PRIVATE, pairing_attempt


def test_the_code_alone_and_with_the_command_both_pair():
    assert pairing_attempt("994534") == "994534"
    assert pairing_attempt("994 534") == "994534"
    assert pairing_attempt("/pair 994534") == "994534"
    assert pairing_attempt("/pair@SmaranaiBot 994534") == "994534"


def test_pair_alone_asks_for_the_code_and_other_text_is_not_an_attempt():
    assert pairing_attempt("/pair") == ""
    assert pairing_attempt("hello") is None
    assert pairing_attempt("12345") is None


def test_the_private_reply_has_no_tappable_pair_command():
    # Tapping "/pair" in a message sends it with no code.
    assert "/pair" not in PRIVATE


def _bot(monkeypatch, owner=True):
    import asyncio
    from app.gateway import telegram_bot
    bot = telegram_bot.TelegramGateway()
    sent = []

    async def send(chat_id, text):
        sent.append(text)
        return True

    monkeypatch.setattr(bot, "send_message", send)
    monkeypatch.setattr(bot.pairing, "is_owner", lambda user: owner)
    return bot, sent, asyncio


def _update(text):
    return {"message": {"chat": {"id": 5}, "from": {"id": 7}, "text": text}}


def test_a_question_is_answered_not_given_to_the_coding_agent(monkeypatch):
    bot, sent, asyncio = _bot(monkeypatch)
    from app.agent import scheduler, loop

    async def answer(question, model="", provider=""):
        return "391"

    def agent(*a, **k):
        raise AssertionError("the coding agent must not run for a question")

    monkeypatch.setattr(scheduler, "research_answer", answer)
    monkeypatch.setattr(loop, "run", agent)

    async def go():
        await bot._handle_update(_update("What is 17 times 23?"))
        await asyncio.sleep(0.05)
    asyncio.run(go())
    assert sent == ["391"]


def test_a_task_sends_only_the_final_message(monkeypatch):
    bot, sent, asyncio = _bot(monkeypatch)
    from app.agent import loop

    async def agent(**kwargs):
        yield {"type": "message", "text": "Let me think aloud first."}
        yield {"type": "tool_call", "name": "write_file", "arguments": {"path": "notes.txt"}}
        yield {"type": "message", "text": "Wrote notes.txt."}

    monkeypatch.setattr(loop, "run", agent)

    async def go():
        await bot._handle_update(_update("/task write notes.txt"))
        await asyncio.sleep(0.05)
    asyncio.run(go())
    assert sent[0].startswith("Working on it")
    assert "think aloud" not in sent[-1]
    assert sent[-1].startswith("Wrote notes.txt.") and "notes.txt" in sent[-1].split("Files changed:")[1]


def test_a_question_without_a_search_is_not_told_to_use_only_search_results(monkeypatch):
    import asyncio
    from app.agent import scheduler, loop
    seen = []

    async def best(messages, task=""):
        seen.append(messages[0]["content"])
        return "391"

    monkeypatch.setattr(loop, "_ask_best_cloud", best)
    assert asyncio.run(scheduler.research_answer("What is 17 times 23?")) == "391"
    assert "ONLY the search results" not in seen[0]
