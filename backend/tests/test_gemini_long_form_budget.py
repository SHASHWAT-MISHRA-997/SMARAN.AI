"""Design pages from Gemini: thinking must not eat the page.

Gemini counts its thinking against maxOutputTokens. With 16,384 a dashboard
on 3.8 Flash stopped before <body> every time ("The model stopped before it
wrote the page body").
"""

from app.main import _gemini_generation_config


def test_design_on_new_gemini_gets_the_full_budget_and_low_thinking():
    config = _gemini_generation_config("gemini-3.8-flash", "design", "design")
    assert config["maxOutputTokens"] == 32768
    assert config["thinkingConfig"] == {"thinkingLevel": "low"}


def test_code_on_gemini_2_5_gets_a_bounded_thinking_budget():
    config = _gemini_generation_config("gemini-2.5-pro", "code", "code")
    assert config["maxOutputTokens"] == 32768
    assert config["thinkingConfig"] == {"thinkingBudget": 2048}


def test_older_gemini_keeps_its_own_limit():
    # 2.0 and earlier refuse more than they support; nothing to raise there.
    assert _gemini_generation_config("gemini-2.0-flash", "design", "design") == {"maxOutputTokens": 16384}


def test_a_quick_chat_is_unchanged():
    assert _gemini_generation_config("gemini-3.8-flash", "chat", "chat") == {
        "maxOutputTokens": 8192, "thinkingConfig": {"thinkingLevel": "low"}}
    assert _gemini_generation_config("gemini-2.5-flash", "chat", "chat") == {
        "maxOutputTokens": 8192, "thinkingConfig": {"thinkingBudget": 0}}


def test_latest_aliases_count_as_current_models():
    config = _gemini_generation_config("gemini-flash-latest", "design", "design")
    assert config["maxOutputTokens"] == 32768
    assert config["thinkingConfig"] == {"thinkingLevel": "low"}