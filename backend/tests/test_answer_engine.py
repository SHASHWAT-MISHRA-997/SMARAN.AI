"""The Perplexity-style answer engine: plan, search, read, rank, cite, check."""
from app import answer_engine as ae


def test_compound_questions_are_split():
    assert ae.decompose("Compare Rust vs Go for web servers") == [
        "Compare Rust vs Go for web servers", "Rust", "Go for web servers"]
    q = "What is ISRO's budget this year? Who heads it now?"
    assert len(ae.decompose(q)) == 3
    assert ae.decompose("what is photosynthesis") == ["what is photosynthesis"]
    assert ae.decompose("What is new in Python 3.13 and is the JIT on by default?")[1:] == [
        "What is new in Python 3.13", "is the JIT on by default"]


def test_relative_dates_become_real_ones():
    assert "this month" not in ae.dated("What did ISRO announce this month?")
    assert ae.is_timely("latest news today") and not ae.is_timely("population of Tokyo")


def fake_web(monkeypatch, results, pages):
    searched = []

    def search(query, focus="web", max_results=8):
        searched.append((query, focus))
        return [dict(r) for r in results]
    monkeypatch.setattr(ae, "search", search)
    monkeypatch.setattr(ae, "read_page", lambda url, timeout=6: pages.get(url, ""))
    return searched


def test_official_sources_first_farms_last_at_most_two_per_site(monkeypatch):
    results = [
        {"title": "random blog", "snippet": "python 3.13 released features", "url": "https://blog.example.com/a"},
        {"title": "Python 3.13 on Pinterest", "snippet": "python 3.13 released features", "url": "https://pinterest.com/x"},
        {"title": "What's new", "snippet": "python 3.13 released features", "url": "https://docs.python.org/3.13/whatsnew"},
        {"title": "python 3.13", "snippet": "python 3.13 released features", "url": "https://docs.python.org/a"},
        {"title": "python 3.13", "snippet": "python 3.13 released features", "url": "https://docs.python.org/b"},
    ]
    fake_web(monkeypatch, results, {})
    sources = ae.research("python 3.13 released features")["sources"]
    domains = [s["domain"] for s in sources]
    assert domains[0] == "docs.python.org"
    assert domains.count("docs.python.org") == 2
    assert domains.index("pinterest.com") == len(domains) - 1
    assert [s["n"] for s in sources] == list(range(1, len(sources) + 1))


def test_pages_are_read_merged_and_numbered(monkeypatch):
    results = [{"title": "Tea", "snippet": "tea has caffeine", "url": "https://example.org/tea"},
               {"title": "Shared", "snippet": "tea and coffee", "url": "https://example.org/shared#top"}]
    pages = {"https://example.org/tea": "Tea contains less caffeine than coffee.\n" * 20}
    searched = fake_web(monkeypatch, results, pages)
    out = ae.research("Compare tea vs coffee caffeine")
    assert len(searched) == 3                                          # the question and both sides
    urls = [s["url"] for s in out["sources"]]
    assert len(urls) == len(set(urls)) == 2                            # the shared page once
    assert next(s for s in out["sources"] if s["url"].endswith("/tea"))["read"] is True
    block = ae.evidence_block(out["sources"])
    assert block.startswith("[1] ") and "[2] " in block


def test_a_page_that_cannot_be_read_keeps_its_snippet(monkeypatch):
    fake_web(monkeypatch, [{"title": "t", "snippet": "keep me", "url": "https://x.org"}], {})
    source = ae.research("anything at all")["sources"][0]
    assert source["snippet"] == "keep me" and source["read"] is False


def test_mirrors_of_other_sites_are_dropped():
    assert ae._MIRROR.search("www-python-org.nproxy.org")
    assert not ae._MIRROR.search("python.org")


def test_tables_stay_rows(monkeypatch):
    import app.utils as utils

    class Page:
        status_code = 200
        headers = {"content-type": "text/html"}
        text = ("<html><body><table><tr><th>Branch</th><th>Released</th></tr>"
                "<tr><td>3.14</td><td>2025-10-07</td></tr></table></body></html>")
    monkeypatch.setattr(utils, "_safe_public_get", lambda url, headers, timeout: Page())
    text = ae.read_page("https://example.org/versions")
    assert "3.14 | 2025-10-07" in text


def test_citations_are_checked_and_broken_ones_removed():
    sources = [{"n": 1, "title": "Python versions", "passages": ["Python 3.14 was released on 7 October 2025."],
                "url": "u", "domain": "d", "date": "", "snippet": "", "read": True}]
    answer = "Python 3.14 was released on 7 October 2025 [1]. It is also much faster than every older release [7]. Nothing else to add here really."
    assert ae.clean_citations(answer, sources).count("[7]") == 0
    checked = ae.verify(answer, sources)
    assert checked["cited_sentences"] == 2 and checked["invalid_citations"] == 1
    assert checked["supported_sentences"] >= 1


def test_model_native_citations_are_read_as_numbers():
    text = "Gaming is smoother" + chr(0x3010) + "6" + chr(0x3011) + ". Security is better" + chr(0x3010) + "2" + chr(0x2020) + "L1-L4" + chr(0x3011) + "."
    assert ae.normalise_citations(text) == "Gaming is smoother[6]. Security is better[2]."


def test_pages_are_read_from_every_query_best_first():
    found = {u: {"title": t, "snippet": ""} for u, t in [
        ("https://a.com/1", "unrelated"), ("https://a.com/2", "python release schedule"),
        ("https://b.com/1", "python 3.15 release date"), ("https://pinterest.com/p", "python release")]}
    chosen = ae.reading_list("python 3.15 release date", [["https://a.com/1", "https://a.com/2"],
                                                           ["https://pinterest.com/p", "https://b.com/1"]],
                             found, {}, 2)
    assert chosen == ["https://a.com/2", "https://b.com/1"]      # one from each query, the relevant ones


def test_a_slow_or_empty_fast_search_falls_back(monkeypatch):
    import ddgs
    tried = []

    class Engine:
        def __init__(self, timeout=None):
            pass

        def text(self, query, max_results=8, backend="auto"):
            tried.append(backend)
            if backend != "auto":
                raise RuntimeError("No results found.")
            return [{"title": "t", "href": "https://x.org", "body": "b"}]
    monkeypatch.setattr(ddgs, "DDGS", Engine)
    assert ae.search("q")[0]["url"] == "https://x.org"
    # Each engine on its own, in order, then the library's own choice.
    assert tried == [*ae._engine_order(), "auto"]


def test_citations_inside_table_rows_count():
    sources = [{"n": 1, "title": "Go vs Rust", "passages": ["Go compiles quickly and has a large talent pool."],
                "url": "u", "domain": "d", "date": "", "snippet": "", "read": True}]
    answer = "| Language | Why |\n|---|---|\n| Go | compiles quickly, large talent pool [1] |"
    checked = ae.verify(answer, sources)
    assert checked["cited_sentences"] == 1 and checked["supported_sentences"] == 1


def test_the_question_is_searched_while_the_plan_is_written(monkeypatch):
    searched = fake_web(monkeypatch, [{"title": "t", "snippet": "s", "url": "https://x.org"}], {})
    steps = []
    out = ae.research("what is new in rust 1.90", mode="pro", llm=lambda _m: '["rust 1.90 release notes"]',
                      emit=steps.append)
    assert searched[0][0].startswith("what is new in rust 1.90")          # before the plan's own query
    assert "rust 1.90 release notes" in [q for q, _f in searched]
    assert steps[0]["stage"] == "plan" and out["queries"][0].startswith("what is new")


def test_a_citation_after_the_full_stop_belongs_to_that_sentence():
    sources = [{"n": 2, "title": "Benchmarks", "passages": ["The gap narrows for I/O-bound services with real traffic."],
                "url": "u", "domain": "d", "date": "", "snippet": "", "read": True}]
    checked = ae.verify("- The gap narrows for I/O-bound services with real traffic. [2]  \n", sources)
    assert checked["cited_sentences"] == 1 and checked["supported_sentences"] == 1


def test_headline_questions_use_the_ranked_top_stories(monkeypatch):
    import app.utils as utils

    class Feed:
        status_code = 200
        text = ("<rss><channel><item><title>Big story - The Hindu</title><link>https://news.google.com/a</link>"
                "<pubDate>Sun, 27 Sep 2026 08:00:00 GMT</pubDate><source url='https://thehindu.com'>The Hindu</source>"
                "</item></channel></rss>")
    seen = []
    monkeypatch.setattr(utils, "_safe_public_get", lambda url, headers, timeout: seen.append(url) or Feed())
    rows = ae.search("three most important news headlines in India today", focus="news")
    assert rows[0]["title"] == "Big story" and rows[0]["publisher"] == "The Hindu" and rows[0]["date"] == "2026-09-27"
    assert "gl=IN" in seen[0]


def test_a_result_with_the_next_ones_glued_on_is_cut_back():
    """Seen on the phone: source 1 carried sources 2 and 3 in its title and snippet."""
    from app import answer_engine as ae
    rows = [
        {"title": "2 plus 2 | Simple Math for Kids - YouTubeWhat is 2+2? - Joke Community - humornama.com"
                  "Donald Trump was asked \" what is 2+2\"?? : r/Jokes - Reddit",
         "url": "https://www.youtube.com/watch?v=v1xgZ_2gQok",
         "snippet": "Mar 30, 2023 · Educational Video for Children. What is 2+2? "
                    "Nov 6, 2023 · Then the interviewer calls in the accountant"},
        {"title": "What is 2+2? - Joke Community - humornama.com", "url": "https://humornama.com/x",
         "snippet": "Nov 6, 2023 · Then the interviewer calls in the accountant and poses the same question"},
        {"title": "Donald Trump was asked \" what is 2+2\"?? : r/Jokes - Reddit", "url": "https://reddit.com/x",
         "snippet": "The US is effectively two countries"},
    ]
    out = ae.unmerge(rows)
    assert out[0]["title"] == "2 plus 2 | Simple Math for Kids - YouTube"
    assert out[0]["snippet"] == "Mar 30, 2023 · Educational Video for Children. What is 2+2?"
    assert out[1] == rows[1] and out[2] == rows[2]


def test_unmerge_leaves_ordinary_results_alone():
    from app import answer_engine as ae
    rows = [{"title": "Python 3.13 release notes", "url": "https://a", "snippet": "What is new in Python 3.13"},
            {"title": "Python", "url": "https://b", "snippet": "Python is a language"}]
    assert ae.unmerge(rows) == rows


def test_a_whole_question_falls_back_to_its_key_words(monkeypatch):
    from app import answer_engine as ae
    assert ae.keywords("Who won the 2024 ICC Men's T20 World Cup final, and against whom?") == "won 2024 ICC Men's T20 World Cup final"
    asked = []

    class Engine:
        def __init__(self, timeout=None):
            pass

        def text(self, query, max_results=8, backend=None):
            asked.append(query)
            return [{"title": "2024 final", "href": "https://example.org/final", "body": "India won"}] if "?" not in query else []
    import ddgs
    monkeypatch.setattr(ddgs, "DDGS", Engine)
    monkeypatch.setattr(ae, "gemini_search", lambda q, n: [])
    rows = ae.search("Who won the 2024 T20 World Cup final?")
    assert rows and rows[0]["url"] == "https://example.org/final" and "?" not in asked[-1]
