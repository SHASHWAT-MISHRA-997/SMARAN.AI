import io

from docx import Document

from app import pages

DOC = "Intro\n| Item | Cost |\n|---|---|\n| Robot | 12 |\n| Pipe \\| fitting | 3 |\nAfter"


def test_blocks_reads_a_markdown_table():
    found = pages.blocks(DOC)
    assert [b["type"] for b in found] == ["paragraph", "table", "paragraph"]
    assert found[1]["rows"] == [["Item", "Cost"], ["Robot", "12"], ["Pipe | fitting", "3"]]


def test_word_export_has_a_real_table():
    document = Document(io.BytesIO(pages.to_docx("T", DOC)))
    assert len(document.tables) == 1
    table = document.tables[0]
    assert table.cell(1, 0).text == "Robot" and table.cell(2, 0).text == "Pipe | fitting"
    assert table.cell(0, 0).paragraphs[0].runs[0].bold


def test_media_attrs_reads_wrap_and_position():
    caption, attrs = pages.media_attrs("photo: robot|w=45|wrap=left|pos=10,20,40,50")
    assert caption == "robot" and attrs == {"w": 45, "wrap": "left", "pos": [10, 20, 40, 50]}
    assert "pos" not in pages.media_attrs("x|pos=1,2,3")[1]
    assert "pos" not in pages.media_attrs("x|pos=a,b,c,d")[1]


def test_powerpoint_puts_a_free_picture_where_it_was_dragged(monkeypatch):
    from PIL import Image
    from pptx import Presentation
    from pptx.util import Emu
    from app import page_assets
    png = io.BytesIO()
    Image.new("RGB", (400, 200), "red").save(png, "PNG")
    monkeypatch.setattr(page_assets, "picture_bytes", lambda url, user_id=None: png.getvalue())
    deck = "# Deck\n# Robots\n- point\n![photo: robot|pos=25,10,50,40](https://example.com/r.png)"
    shown = Presentation(io.BytesIO(pages.to_pptx("Deck", deck)))
    pictures = [s for slide in shown.slides for s in slide.shapes if s.shape_type == 13]
    assert len(pictures) == 1
    pic = pictures[0]
    assert abs(Emu(pic.left).inches - 13.333 * 0.25) < 0.02 and abs(Emu(pic.width).inches - 13.333 * 0.5) < 0.02
    assert abs(Emu(pic.top).inches - 0.75) < 0.02 and abs(Emu(pic.height).inches - 3.0) < 0.02


def test_powerpoint_gets_a_real_table_below_the_points():
    from pptx import Presentation
    from pptx.util import Emu
    deck = "# Deck\n# Costs\n- Robots cost more up front\n| Item | Cost |\n|---|---|\n| AMR | 40 |\n| AGV | 25 |"
    shown = Presentation(io.BytesIO(pages.to_pptx("Deck", deck)))
    slide = next(s for s in shown.slides if any(sh.has_text_frame and sh.text_frame.text == "Costs" for sh in s.shapes))
    tables = [s for s in slide.shapes if s.has_table]
    assert len(tables) == 1
    table = tables[0].table
    assert [table.cell(r, 0).text for r in range(3)] == ["Item", "AMR", "AGV"]
    words = [s for s in slide.shapes if s.has_text_frame and "up front" in s.text_frame.text][0]
    assert "AMR" not in words.text_frame.text          # the table is not also written out as text
    assert Emu(words.top + words.height).inches <= Emu(tables[0].top).inches + 0.01


def test_word_floats_a_wrapped_picture_with_text_around_it(monkeypatch):
    from docx.oxml.ns import qn
    from PIL import Image
    from app import page_assets
    png = io.BytesIO()
    Image.new("RGB", (400, 300), "blue").save(png, "PNG")
    monkeypatch.setattr(page_assets, "picture_bytes", lambda url, user_id=None: png.getvalue())
    doc = "![photo: robot arm|w=40|wrap=right](https://example.com/r.png)\nThe words that should flow beside it."
    document = Document(io.BytesIO(pages.to_docx("T", doc)))
    body = document.element.body
    anchors = body.findall(".//" + qn("wp:anchor"))
    assert len(anchors) == 1 and not body.findall(".//" + qn("wp:inline"))
    anchor = anchors[0]
    assert anchor.find(qn("wp:wrapSquare")) is not None
    assert anchor.find(qn("wp:positionH")).find(qn("wp:align")).text == "right"
    assert anchor.find(qn("wp:docPr")).get("descr") == "robot arm"
    width_in = int(anchor.find(qn("wp:extent")).get("cx")) / 914400
    assert abs(width_in - 6 * 0.4) < 0.05                  # 40% of the 6-inch column
    assert any("flow beside it" in p.text for p in document.paragraphs)


def test_word_keeps_an_unwrapped_picture_inline(monkeypatch):
    from docx.oxml.ns import qn
    from PIL import Image
    from app import page_assets
    png = io.BytesIO()
    Image.new("RGB", (400, 300), "blue").save(png, "PNG")
    monkeypatch.setattr(page_assets, "picture_bytes", lambda url, user_id=None: png.getvalue())
    document = Document(io.BytesIO(pages.to_docx("T", "![photo: robot](https://example.com/r.png)")))
    assert document.element.body.findall(".//" + qn("wp:inline")) and not document.element.body.findall(".//" + qn("wp:anchor"))


def test_html_export_has_a_table():
    html = pages.to_html("T", DOC)
    assert '<table class="doc-table">' in html and "<th>Item</th>" in html and "<td>Robot</td>" in html
