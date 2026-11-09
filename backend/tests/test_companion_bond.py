"""Amarya and Myra remember earlier calls, and what they remember goes into the
next call. There is no relationship level any more (removed 2026-11-09)."""
from datetime import datetime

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


def test_a_first_call_says_so_and_carries_what_smaran_knows(db):
    ctx = cb.call_context(db, 1, "amarya", ["Lives in Vadodara", "Is building SMARAN.AI"])
    assert "first real call" in ctx and "Lives in Vadodara" in ctx


def test_no_relationship_level_is_named_anywhere(db):
    cb.record_call(db, 1, "amarya", ["hi there friend", "I have an exam on Friday and I am nervous"], 120, NOW)
    ctx = cb.call_context(db, 1, "amarya", [])
    status = cb.status(db, 1, "amarya")
    for word in ("Stranger", "Acquaintance", "Best friend", "RELATIONSHIP"):
        assert word not in ctx
    assert "level" not in status and "points" not in status


def test_a_real_call_counts_and_is_remembered(db):
    lines = ["hi Amarya how are you", "I have my exam on Friday and I am nervous", "thanks for listening"]
    out = cb.record_call(db, 1, "amarya", lines, 180, NOW)
    assert out["counted"] and out["calls"] == 1
    assert out["moments"][-1]["about"] == "I have my exam on Friday and I am nervous"
    ctx = cb.call_context(db, 1, "amarya", [])
    assert "exam on Friday" in ctx and "EARLIER CALLS WITH THIS PERSON: 1" in ctx


def test_a_moment_or_a_single_word_is_not_a_conversation(db):
    assert not cb.record_call(db, 1, "myra", ["hello"], 300, NOW)["counted"]
    assert not cb.record_call(db, 1, "myra", ["hello there", "bye now"], 8, NOW)["counted"]
    assert cb.status(db, 1, "myra")["calls"] == 0


def test_characters_remember_separately_and_amarya_aliases_share_one(db):
    cb.record_call(db, 1, "myraa", ["first call with her today", "talking about music"], 60, NOW)
    assert cb.status(db, 1, "amarya")["calls"] == 1
    assert cb.status(db, 1, "myra")["calls"] == 0


def test_the_moment_is_what_mattered_not_the_greeting(db):
    lines = ["Hi Amarya, how are you today?I have my driving test on Friday and I am a little nervous about it.",
             "Thank you so much for listening. That really helps."]
    out = cb.record_call(db, 1, "amarya", lines, 60, NOW)
    assert out["moments"][-1]["about"] == "I have my driving test on Friday and I am a little nervous about it."
