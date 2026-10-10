"""The agent's web search hands over each source's real link, so a report
never has to invent one (a test Dot cited two 404 links before this)."""
from app.agent import tools


def test_search_results_carry_the_real_links(monkeypatch):
    from app import answer_engine
    monkeypatch.setattr(answer_engine, "research", lambda *a, **k: {"sources": [
        {"n": 1, "title": "T", "domain": "a.com", "date": "Oct 10, 2026", "url": "https://a.com/story",
         "passages": ["text"]}]})
    out = tools.web_search(None, "ai news")
    assert "Link: https://a.com/story" in out and "never write a link that is not listed" in out
