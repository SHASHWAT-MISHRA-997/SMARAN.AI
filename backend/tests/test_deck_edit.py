"""Deck edits change slides in place; new slides only when asked."""
from app import deck_edit as de

DECK = ("Intro line\n\n# AGV\n- Follows fixed paths\n\n# AMR\n- Navigates freely\n\n"
        "# AGV\n- Follows fixed paths\n\n# Safety\n- Both stop for people\n\n# AMR\n- Navigates freely")


def test_split_and_join_round_trip():
    cover, slides = de.split_deck(DECK)
    assert cover == "Intro line" and [s.split("\n")[0] for s in slides] == ["# AGV", "# AMR", "# AGV", "# Safety", "# AMR"]
    again_cover, again = de.split_deck(de.join_deck(cover, slides))
    assert again_cover == cover and again == slides


def test_duplicates_go_and_the_first_copy_stays_in_place():
    _, slides = de.split_deck(DECK)
    kept, removed = de.remove_duplicates(slides)
    assert removed == 2 and [s.split("\n")[0] for s in kept] == ["# AGV", "# AMR", "# Safety"]


def test_same_title_with_new_content_is_not_a_duplicate():
    kept, removed = de.remove_duplicates(["# Costs\n- AGV is cheaper", "# Costs\n- AMR needs no floor markers, lidar, mapping software"])
    assert removed == 0 and len(kept) == 2


def test_replace_delete_move_use_the_numbers_shown():
    _, slides = de.split_deck(DECK)
    result, notes = de.apply_ops(slides, [
        {"op": "replace", "slide": 2, "markdown": "# AMR\n- Plans its own route with lidar"},
        {"op": "delete", "slides": [3, 5]},
        {"op": "move", "slide": 4, "to": 1},
    ], allow_new=False)
    assert [s.split("\n")[0] for s in result] == ["# Safety", "# AGV", "# AMR"]
    assert "lidar" in result[2] and len(notes) == 4


def test_inserts_are_refused_unless_new_slides_were_asked_for():
    slides = ["# One\n- a", "# Two\n- b"]
    ops = [{"op": "insert", "after": 1, "markdown": "# Extra\n- c"}]
    assert de.apply_ops(slides, ops, allow_new=False)[0] == slides
    added, _ = de.apply_ops(slides, ops, allow_new=True)
    assert [s.split("\n")[0] for s in added] == ["# One", "# Extra", "# Two"]


def test_bad_operations_are_ignored():
    slides = ["# One\n- a"]
    result, notes = de.apply_ops(slides, [{"op": "delete", "slide": 9}, {"op": "replace", "slide": "1"}, "junk", {"op": "fly"}], allow_new=True)
    assert result == slides and notes == []


def test_wording_tells_new_from_change():
    assert de.WANTS_NEW.search("add 2 slides about costs")
    assert not de.WANTS_NEW.search("update the AMR slide with better points")
    assert de.WANTS_DEDUPE.search("delete the duplicate slides") and de.WANTS_REMOVE.search("delete the duplicate slides")


# --- through the route -------------------------------------------------------
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.companion import get_current_user_dep
from app.config import settings
from app.main import app

client = TestClient(app, client=("127.0.0.1", 50000))


@pytest.fixture
def as_user(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    app.dependency_overrides[get_current_user_dep] = lambda: SimpleNamespace(id=1)
    from app import slide_media
    monkeypatch.setattr(slide_media, "resolve", lambda markdown, topic="", user_id=None: markdown)
    yield
    app.dependency_overrides.pop(get_current_user_dep, None)


def _deck():
    return client.post("/api/pages", json={"title": "AGV vs AMR", "content": DECK}).json()["id"]


def test_route_removes_duplicates_without_a_model(as_user, monkeypatch):
    import app.agent.loop as loop

    async def no_model(*a, **k):
        raise AssertionError("no model should be asked")
    monkeypatch.setattr(loop, "_ask_best_cloud", no_model)
    res = client.post("/api/pages/%s/deck-command" % _deck(), json={"command": "delete the duplicate slides"}).json()
    assert "Removed 2" in res["say"]
    assert [s.split("\n")[0] for s in de.split_deck(res["deck"])[1]] == ["# AGV", "# AMR", "# Safety"]


def test_route_updates_a_slide_in_place_and_refuses_extra_slides(as_user, monkeypatch):
    import json as _json
    import app.agent.loop as loop

    async def model(messages, **k):
        return _json.dumps({"ops": [
            {"op": "replace", "slide": 2, "markdown": "# AMR\n- Maps the floor with lidar"},
            {"op": "insert", "after": 5, "markdown": "# Unasked\n- should not appear"}],
            "say": "Updated the AMR slide."})
    monkeypatch.setattr(loop, "_ask_best_cloud", model)
    res = client.post("/api/pages/%s/deck-command" % _deck(), json={"command": "update the AMR slide with how it navigates"}).json()
    titles = [s.split("\n")[0] for s in de.split_deck(res["deck"])[1]]
    assert titles == ["# AGV", "# AMR", "# AGV", "# Safety", "# AMR"]      # same count, nothing appended
    assert "lidar" in de.split_deck(res["deck"])[1][1]


def test_slide_pictures_need_the_subject_as_a_phrase():
    from app.media_subject import relevant, topic_phrases
    assert not relevant("The unmanned aerial vehicle dropped an autonomous payload guided by GPS",
                        "autonomous guided vehicle following tape")
    assert relevant("Forklift AGV with Stabilizer Pad", "forklift AGV carrying pallets")
    assert topic_phrases("AGV vs AMR - Autonomous Guided Vehicle and Autonomous Mobile Robot")[0] == "automated guided vehicle"


def test_slides_written_outside_ops_still_make_the_deck():
    assert len(de.slides_from_reply({"slides": [{"title": "AGV", "markdown": "- fixed paths"}, "# AMR\n- free"]}, "")) == 2
    assert len(de.slides_from_reply({}, "```markdown\n# One\n- a\n\n# Two\n- b\n```")) == 2
    assert de.apply_ops([], [{"op": "add_slide", "markdown": "# One\n- a"}], allow_new=True)[0] == ["# One\n- a"]


def test_short_names_are_spelled_out_for_the_picture_search():
    from app.media_subject import shorter, spelled_out, topic_phrases
    assert spelled_out("an AMR near a worker") == "an autonomous mobile robot near a worker"
    assert any("automated guided vehicle" in q for q in shorter("AGVs moving goods"))
    assert topic_phrases("AGV vs AMR") == ["automated guided vehicle", "autonomous mobile robot"]


def test_word_takes_a_jpeg_without_a_jfif_header(monkeypatch):
    """Commons served a JPEG with no JFIF/EXIF block; Word's reader refused it
    and the document said "Media unavailable" (2026-11-22)."""
    import io, zipfile
    from PIL import Image
    from app import page_assets, pages
    buf = io.BytesIO()
    Image.new("RGB", (64, 40), (200, 80, 20)).save(buf, "JPEG")
    raw = buf.getvalue()
    assert raw[2:4] == b"\xff\xe0"                            # APP0 (JFIF) ...
    bare = raw[:2] + raw[4 + int.from_bytes(raw[4:6], "big"):]   # ... removed
    monkeypatch.setattr(page_assets, "picture_bytes", lambda url, user_id=None: bare)
    data = pages.to_docx("T", "# T\n![photo: a box](/api/pages/assets/%s.jpg)\n" % ("a" * 64), 1)
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert any("/media/" in n for n in names)


def test_exports_number_figures_and_tables_with_no_links(monkeypatch):
    """AGV | AMR, each with its own picture and caption; a table of differences (2026-11-23)."""
    import io, zipfile, re as _re
    from PIL import Image
    from app import page_assets, pages
    buf = io.BytesIO()
    Image.new("RGB", (80, 50), (20, 80, 200)).save(buf, "PNG")
    monkeypatch.setattr(page_assets, "picture_bytes", lambda url, user_id=None: buf.getvalue())
    md = ("# AGV vs AMR\n- AGVs follow fixed paths\n![photo: Automated guided vehicle](/api/pages/assets/%s.png)\n"
          "Source: Jungheinrich · CC BY 4.0\n- AMRs plan their routes\n![photo: Autonomous mobile robot](/api/pages/assets/%s.png)\n"
          "Source: Vector3DHD · CC BY-SA 4.0\n\n# Differences\nTable: AGV and AMR compared\n| Feature | AGV | AMR |\n| --- | --- | --- |\n"
          "| Navigation | Fixed | Free |\n" % ("a" * 64, "b" * 64))
    pptx = zipfile.ZipFile(io.BytesIO(pages.to_pptx("Deck", md, user_id=1)))
    xml = "".join(pptx.read(n).decode("utf8", "ignore") for n in pptx.namelist() if n.startswith("ppt/slides/slide"))
    text = " ".join(_re.findall(r"<a:t>([^<]*)</a:t>", xml))
    assert "Figure 1: Automated guided vehicle · Jungheinrich" in text and "Figure 2: Autonomous mobile robot" in text
    assert "Table 1: AGV and AMR compared" in text and "Source:" not in text
    assert len([n for n in pptx.namelist() if "/media/" in n]) >= 1 and xml.count("<p:pic>") == 2
    assert "hlinkClick" not in xml
    docx = zipfile.ZipFile(io.BytesIO(pages.to_docx("Doc", md, 1))).read("word/document.xml").decode()
    plain = _re.sub("<[^>]+>", "", docx)
    assert "Figure 1: Automated guided vehicle" in plain and "Figure 2: " in plain and "Table 1: AGV and AMR compared" in plain
