"""Asked who made SMARAN - in the app or on Telegram - it names the developer."""
import asyncio

import pytest

from app import maker

ASKS = ["who made you?", "Who is your developer", "who created SMARAN", "who is the owner",
        "made by whom?", "who built this bot", "tumhe kisne banaya?", "tumko kisne bnaya",
        "developer kaun hai", "owner kaun hai", "iska malik kaun hai",
        "who is the creator of this bot", "tell me about your developer", "who is the owner of smaran"]
OTHER = ["what do developers say about Rust?", "how to become a web developer", "who made the iPhone",
         "best Python developer tools", "what is 9 times 8", "who is the owner of Tesla",
         "who is the developer of Linux"]


@pytest.mark.parametrize("text", ASKS)
def test_questions_about_the_maker_are_recognised(text):
    assert maker.asks_about_maker(text)


@pytest.mark.parametrize("text", OTHER)
def test_other_questions_are_not(text):
    assert not maker.asks_about_maker(text)


def test_the_reply_names_him_with_both_links():
    for text in ("who made you", "tumhe kisne banaya?"):
        answer = maker.reply(text)
        assert "Shashwat Mishra" in answer
        assert "https://www.linkedin.com/in/sm980/" in answer
        assert "https://shashwatmishra-portfolio.netlify.app/" in answer
    assert "banaya" in maker.reply("tumhe kisne banaya?")


def test_telegram_answers_it_word_for_word(monkeypatch):
    from app.gateway import telegram_bot
    from app.agent import scheduler
    bot = telegram_bot.TelegramGateway()
    sent = []

    async def send(chat_id, text):
        sent.append(text)
        return True

    async def model(*a, **k):
        raise AssertionError("a model must not be asked who made SMARAN")

    monkeypatch.setattr(bot, "send_message", send)
    monkeypatch.setattr(bot.pairing, "is_owner", lambda user: True)
    monkeypatch.setattr(scheduler, "research_answer", model)
    asyncio.run(bot._handle_update({"message": {"chat": {"id": 1}, "from": {"id": 2}, "text": "Who is your creator?"}}))
    assert sent == [maker.reply("Who is your creator?")]


def test_a_stranger_who_asks_also_gets_the_answer_but_nothing_else(monkeypatch):
    from app.gateway import telegram_bot
    bot = telegram_bot.TelegramGateway()
    sent = []

    async def send(chat_id, text):
        sent.append(text)
        return True

    monkeypatch.setattr(bot, "send_message", send)
    monkeypatch.setattr(bot.pairing, "is_owner", lambda user: False)
    asyncio.run(bot._handle_update({"message": {"chat": {"id": 1}, "from": {"id": 9}, "text": "tumhe kisne banaya?"}}))
    asyncio.run(bot._handle_update({"message": {"chat": {"id": 1}, "from": {"id": 9}, "text": "what is 9 times 8"}}))
    assert "Shashwat Mishra" in sent[0]
    assert "private" in sent[1]
