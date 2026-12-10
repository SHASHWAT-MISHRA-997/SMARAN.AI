"""The local voice call must not invent who made SMARAN.AI.

qwen2.5vl:3b answered "a group of developers and enthusiasts" (2026-12-11).
"""
import asyncio

from app.voice_local import routes


def test_maker_questions_are_answered_from_the_facts(monkeypatch):
    def no_model(*a, **k):
        raise AssertionError("the model was asked a question the app knows the answer to")
    monkeypatch.setattr(routes, "_pick_model", no_model)
    for question, expected in [
        ("Who is the developer of smaran.ai", "SMARAN.AI was made by Shashwat Mishra"),
        ("SMARAN.AI kisne banaya?", "SMARAN.AI ko Shashwat Mishra"),
    ]:
        answer = asyncio.run(routes._answer_locally(question, []))
        assert answer.startswith(expected), answer
        assert "http" not in answer, "links are not spoken"


def test_other_questions_still_go_to_the_model():
    assert routes._known_answer("What is the capital of Japan?") == ""


def test_the_local_model_is_told_the_facts_and_not_to_guess():
    system = routes._system()
    assert "Shashwat Mishra" in system
    assert "instead of guessing" in system
