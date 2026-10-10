"""Questions about SMARAN itself are answered from its own facts - never from
a web search, which finds other products called "Smaran AI"."""
import asyncio

import pytest

from app import self_facts


@pytest.mark.parametrize("text", [
    "How much does Smaran AI cost to use?", "is smaran free?", "are you free?",
    "smaran ai ka price kya hai", "tumhe use karne ka kitna paisa lagta hai",
    "does smaran work on mac?", "who made you", "is SMARAN open source?",
])
def test_questions_about_smaran(text):
    assert self_facts.asks_about_self(text)


@pytest.mark.parametrize("text", [
    "how much does a cup of coffee cost?", "what are the features of iPhone 16",
    "latest news about ISRO", "the word smaran means remembrance",
])
def test_other_questions(text):
    assert not self_facts.asks_about_self(text)


def test_the_facts_say_free_and_name_the_unrelated_namesakes():
    facts = self_facts.FACTS
    assert "no paid tier" in facts and "smaranai.com" in facts and "unrelated" in facts
    assert "Shashwat Mishra" in facts and "never guess prices" in facts


def test_telegram_and_jobs_answer_about_smaran_without_searching(monkeypatch):
    from app.agent import scheduler, loop
    from app import answer_engine
    seen = []

    async def best(messages, task=""):
        seen.append(messages[0]["content"])
        return "SMARAN is free."

    monkeypatch.setattr(loop, "_ask_best_cloud", best)
    monkeypatch.setattr(answer_engine, "research",
                        lambda *a, **k: (_ for _ in ()).throw(AssertionError("searched the web")))
    assert asyncio.run(scheduler.research_answer("How much does Smaran AI cost? latest price")) == "SMARAN is free."
    assert "no paid tier" in seen[0]
