"""The relationship meter counts real calls by plain rules, and what it keeps
goes into the next call."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import companion_bond as cb
from app.database import Base


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    from app.models import User
    Base.metadata.create_all(engine, tables=[User.__table__, cb.CompanionBond.__table__])
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


NOW = datetime(2026, 10, 6, 12, 0)


def test_a_first_call_starts_as_strangers_and_says_so(db):
    ctx = cb.call_context(db, 1, "amarya", ["Lives in Vadodara", "Is building SMARAN.AI"])
    assert "Stranger" in ctx and "first real call" in ctx and "Lives in Vadodara" in ctx


def test_a_real_call_counts_and_is_remembered(db):
    lines = ["hi Amarya how are you", "I have my exam on Friday and I am nervous", "thanks for listening"]
    out = cb.record_call(db, 1, "amarya", lines, 180, NOW)
    assert out["counted"] and out["calls"] == 1
    assert out["points"] == 2          # 1 for the call, 1 for "thanks"
    assert out["moments"][-1]["about"] == "I have my exam on Friday and I am nervous"
    ctx = cb.call_context(db, 1, "amarya", [])
    assert "exam on Friday" in ctx and "1 earlier calls" in ctx


def test_a_moment_or_a_single_word_is_not_a_conversation(db):
    assert not cb.record_call(db, 1, "myra", ["hello"], 300, NOW)["counted"]
    assert not cb.record_call(db, 1, "myra", ["hello there", "bye now"], 8, NOW)["counted"]
    assert cb.status(db, 1, "myra", NOW)["points"] == 0


def test_rudeness_costs_more_than_kindness_earns(db):
    cb.record_call(db, 1, "amarya", ["you are the best", "thank you so much", "love you"] * 2, 120, NOW)
    high = cb.status(db, 1, "amarya", NOW)["points"]
    cb.record_call(db, 1, "amarya", ["shut up", "you are stupid", "this is bakwas"], 60, NOW)
    assert cb.status(db, 1, "amarya", NOW)["points"] < high


def test_levels_rise_with_points_and_change_how_she_talks(db):
    assert cb.level_for(0)["name"] == "Stranger"
    assert cb.level_for(30)["name"] == "Friend" and cb.level_for(30)["next_at"] == 60
    assert cb.level_for(100)["name"] == "Best friend" and cb.level_for(100)["next_name"] is None
    assert cb.level_for(0)["tone"] != cb.level_for(85)["tone"]


def test_weeks_of_silence_cost_a_point_each(db):
    cb.record_call(db, 1, "amarya", ["a long chat about cricket today", "and the match tomorrow"] * 6, 600, NOW)
    before = cb.status(db, 1, "amarya", NOW)["points"]
    after = cb.status(db, 1, "amarya", NOW + timedelta(days=15))["points"]
    assert after == before - 2


def test_characters_keep_separate_relationships_and_amarya_aliases_share_one(db):
    cb.record_call(db, 1, "myraa", ["first call with her today", "talking about music"], 60, NOW)
    assert cb.status(db, 1, "amarya", NOW)["calls"] == 1
    assert cb.status(db, 1, "myra", NOW)["calls"] == 0


def test_reset_starts_over(db):
    cb.record_call(db, 1, "amarya", ["first call with her today", "talking about music"], 60, NOW)
    cb.reset(db, 1, "amarya")
    assert cb.status(db, 1, "amarya", NOW)["calls"] == 0


def test_the_moment_is_what_mattered_not_the_greeting(db):
    lines = ["Hi Amarya, how are you today?I have my driving test on Friday and I am a little nervous about it.",
             "Thank you so much for listening. That really helps."]
    out = cb.record_call(db, 1, "amarya", lines, 60, NOW)
    assert out["moments"][-1]["about"] == "I have my driving test on Friday and I am a little nervous about it."
