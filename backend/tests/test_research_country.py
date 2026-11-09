"""Questions that depend on the country are searched for the person's own."""
from app import answer_engine


def test_country_is_added_where_the_answer_depends_on_it():
    assert answer_engine.localise("best way to save tax", "India") == "best way to save tax India"
    assert answer_engine.localise("home loan interest rate", "India").endswith(" India")


def test_left_alone_when_a_place_is_named_or_it_does_not_matter():
    assert answer_engine.localise("best way to save tax in USA", "India") == "best way to save tax in USA"
    assert answer_engine.localise("income tax slabs India", "India") == "income tax slabs India"
    assert answer_engine.localise("rent in Mumbai", "India") == "rent in Mumbai"
    assert answer_engine.localise("how to cook dal", "India") == "how to cook dal"
    assert answer_engine.localise("taxi apps", "India") == "taxi apps"
    assert answer_engine.localise("best way to save tax", "") == "best way to save tax"


def test_the_writer_is_told_where_the_person_is(monkeypatch):
    monkeypatch.setenv("SMARAN_COUNTRY", "India")
    assert "The person is in India" in answer_engine.instructions("10 November 2026")
