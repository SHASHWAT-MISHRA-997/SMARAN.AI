"""Decks get real media: empty links filled, asked-for kinds added, misses dropped."""
from app import pages, slide_media


def test_media_lines_are_blocks_and_kinds():
    found = pages.blocks("# T\n![gif: globe](https://x.org/a.gif)\n![video: sea](https://x.org/v.webm)\n![photo: car](https://x.org/c.jpg)")
    assert [(b["type"], b.get("kind")) for b in found[1:]] == [("media", "gif"), ("media", "video"), ("media", "photo")]


def test_asked_for_kinds_are_added_to_bare_slides():
    deck = slide_media.asked_for("# A\n![photo: x]()\n# B\n- b\n# C\n- c", "a deck with a gif and a video")
    assert "![gif: " in deck and "![video: " in deck
    assert slide_media.asked_for("# A\n- a", "a plain deck") == "# A\n- a"


def test_resolve_fills_links_and_drops_what_was_not_found(monkeypatch):
    monkeypatch.setattr(slide_media, "find", lambda kind, what, topic="", used=None:
                        {"url": "https://x.org/%s.jpg" % what.replace(" ", "-")} if what != "nothing" else None)
    out = slide_media.resolve("# A\n![photo: solar farm]()\n# B\n![gif: nothing]()\n- b", "solar")
    assert "![photo: solar farm](https://x.org/solar-farm.jpg)" in out
    assert "nothing" not in out
