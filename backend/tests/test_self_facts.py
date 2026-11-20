"""Questions about SMARAN itself are answered from its own facts - never from
a web search, which finds other products called "Smaran AI"."""
import asyncio

import pytest

from app import self_facts


@pytest.mark.parametrize("text", [
    "How much does Smaran AI cost to use?", "is smaran free?", "are you free?",
    "smaran ai ka price kya hai", "tumhe use karne ka kitna paisa lagta hai",
    "does smaran work on mac?", "who made you", "is SMARAN open source?",
    "What version of SMARAN is this?", "which version are you?",
    "kya SMARAN mein Dots hai?", "What is SMARAN?", "smaran kya kar sakta hai", "SMARAN: are you free?",
])
def test_questions_about_smaran(text):
    assert self_facts.asks_about_self(text)


@pytest.mark.parametrize("text", [
    "how much does a cup of coffee cost?", "what are the features of iPhone 16",
    "latest news about ISRO", "the word smaran means remembrance",
    # Calling the assistant by name is not asking about it - these still search the web.
    "smaran, what is the capital of france?", "Hey SMARAN, what is the weather in Delhi?",
])
def test_other_questions(text):
    assert not self_facts.asks_about_self(text)


def test_the_facts_say_free_and_name_the_unrelated_namesakes():
    facts = self_facts.FACTS
    assert "no paid tier" in facts and "smaranai.com" in facts and "unrelated" in facts
    assert "Shashwat Mishra" in facts and "never guess prices" in facts


def test_the_facts_know_the_running_version():
    from app.updates import APP_VERSION
    assert f"SMARAN.AI {APP_VERSION}." in self_facts.FACTS and "Dots" in self_facts.FACTS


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


def test_self_facts_phone_copy():
    """The phone with no PC paired reads frontend/src/utils/selfFacts.js; it
    must say exactly what the backend says."""
    import re
    from pathlib import Path

    from app import maker, self_facts

    js = (Path(__file__).resolve().parents[2] / "frontend/src/utils/selfFacts.js").read_text(encoding="utf-8")
    consts = dict(re.findall(r"export const (MAKER_\w+) = '([^']*)';", js))
    assert consts == {"MAKER_NAME": maker.NAME, "MAKER_TITLE": maker.TITLE, "MAKER_LINKEDIN": maker.LINKEDIN,
                      "MAKER_PORTFOLIO": maker.PORTFOLIO, "MAKER_YOUTUBE": maker.YOUTUBE}
    body = re.search(r"export const SELF_FACTS = `(.*?)`;", js, re.S).group(1)
    for name, value in consts.items():
        body = body.replace("${%s}" % name, value)
    from app.updates import APP_VERSION
    body = body.replace("${APP_VERSION}", APP_VERSION)
    assert body == self_facts.FACTS
