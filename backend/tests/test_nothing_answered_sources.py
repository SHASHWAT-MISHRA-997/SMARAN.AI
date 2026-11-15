"""When no model answers, search results are listed as found - never as the reply."""
from app import main


def test_sources_are_named_as_found_and_not_as_an_answer():
    refs = [
        {"url": "https://example.org/ok", "title": "OK - Wikipedia",
         "text": "[Web Page 1]\nURL: https://example.org/ok\nOK means adequate or acceptable.\nMore text."},
        {"url": "https://example.org/ok", "title": "OK - Wikipedia", "text": "the same page again"},
        {"document_name": "notes.pdf", "document_id": 3, "chunk_index": 0, "snippet": "Budget is due on Friday."},
        {"url": "https://example.org/empty", "title": "Empty", "text": ""},
    ]
    said = main._sources_as_found(refs)
    assert "not an answer" in said and "Based on retrieved context" not in said
    # each source once, with its link, and only its first real line
    assert said.count("OK - Wikipedia") == 1 and "(https://example.org/ok)" in said
    assert "OK means adequate or acceptable." in said and "More text." not in said
    assert "**notes.pdf**: Budget is due on Friday." in said
    assert "Empty" not in said and "[Web Page" not in said


def test_nothing_found_adds_nothing():
    assert main._sources_as_found([]) == ""
    assert main._sources_as_found([{"url": "https://example.org", "text": "URL: https://example.org"}]) == ""
