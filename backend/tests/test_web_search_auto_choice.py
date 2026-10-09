"""Web search has one switch; depth and sources are chosen from the question."""
import pytest

from app.answer_engine import choose


@pytest.mark.parametrize("question, mode, focus", [
    ("What is 9 times 8?", "quick", "web"),
    ("capital of Australia", "quick", "web"),
    ("aaj ki top khabar kya hai", "quick", "news"),
    ("latest news about ISRO", "quick", "news"),
    ("compare iPhone 16 vs Pixel 9", "pro", "web"),
    ("why is the sky blue", "pro", "web"),
    ("research papers on transformer efficiency", "quick", "academic"),
    ("what do people say about the Ather scooter on reddit", "quick", "discussions"),
    ("give me an in-depth report on India's solar policy", "deep", "web"),
])
def test_the_question_decides(question, mode, focus):
    assert choose(question) == {"mode": mode, "focus": focus}


def test_the_chat_screen_has_no_depth_or_source_controls():
    from pathlib import Path
    chat = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "ChatArea.jsx").read_text(encoding="utf-8")
    assert "How deep to search" not in chat and "Where to search" not in chat
    assert "search_mode:" not in chat and "search_focus:" not in chat
