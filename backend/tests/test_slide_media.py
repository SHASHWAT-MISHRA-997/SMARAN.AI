"""Decks get real media: empty links filled, asked-for kinds added, misses dropped."""
from app import pages, slide_media

def test_exact_product_photo_does_not_require_a_generic_object_synonym():
    assert slide_media.relevant('Kawasaki H2R motorcycle at a race track','superbike Kawasaki H2R')
    assert not slide_media.relevant('Kawasaki Ninja motorcycle','superbike Kawasaki H2R')
    assert not slide_media.relevant('Honda H2R motorcycle','superbike Kawasaki H2R')
    assert 'Kawasaki H2R' in slide_media._shorter('superbike Kawasaki H2R in showroom')


def test_media_lines_are_blocks_and_kinds():
    found = pages.blocks("# T\n![gif: globe](https://x.org/a.gif)\n![video: sea](https://x.org/v.webm)\n![photo: car](https://x.org/c.jpg)")
    assert [(b["type"], b.get("kind")) for b in found[1:]] == [("media", "gif"), ("media", "video"), ("media", "photo")]


def test_asked_for_kinds_are_added_to_bare_slides():
    deck = slide_media.asked_for("# A\n![photo: x]()\n# B\n- b\n# C\n- c", "a deck with a gif and a video")
    assert "![gif: " in deck and "![video: " in deck
    assert slide_media.asked_for("# A\n- a", "a plain deck") == "# A\n- a"


def test_resolve_fills_links_and_keeps_an_upload_target_for_missing_media(monkeypatch):
    monkeypatch.setattr(slide_media, "find", lambda kind, what, topic="", used=None:
                        {"url": "https://x.org/%s.jpg" % what.replace(" ", "-")} if what != "nothing" else None)
    out = slide_media.resolve("# A\n![photo: solar farm]()\n# B\n![gif: nothing]()\n- b", "solar")
    assert "![photo: solar farm](https://x.org/solar-farm.jpg)" in out
    assert "![gif: nothing]()" in out


def test_local_upload_is_never_replaced_by_a_web_search(monkeypatch):
    monkeypatch.setattr(slide_media,'find',lambda *a,**k:(_ for _ in ()).throw(AssertionError('No search for existing upload')))
    text='![photo: my solar panel](/api/pages/assets/'+('a'*64)+'.png)'
    assert slide_media.resolve(text,'solar')==text


def test_subject_and_product_identifier_are_not_dropped():
    assert not slide_media.relevant('Thar Desert car rally','solar farm Thar desert')
    assert not slide_media.relevant('Kawasaki Ninja ZX10R','Kawasaki Ninja H2R')
    assert slide_media.relevant('Kawasaki Ninja H2R side view','Kawasaki Ninja H2R')
    assert all('H2R' in query for query in slide_media._shorter('Kawasaki Ninja H2R side view'))
