"""Mermaid diagrams reach Word, PDF and PowerPoint as the pictures the app drew."""
import io
from types import SimpleNamespace

import pytest
from docx import Document
from docx.oxml.ns import qn
from fastapi.testclient import TestClient
from PIL import Image

from app import pages
from app.companion import get_current_user_dep
from app.config import settings
from app.main import app

client = TestClient(app, client=("127.0.0.1", 50000))
DOC = "Before\n```mermaid\nflowchart LR\n  A --> B\n```\nMiddle\n```mermaid\nflowchart LR\n  C --> D\n```\nAfter"
SHA = "a" * 64 + ".png"


@pytest.fixture(autouse=True)
def as_user(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    who = {"id": 1}
    app.dependency_overrides[get_current_user_dep] = lambda: SimpleNamespace(id=who["id"])
    yield who
    app.dependency_overrides.pop(get_current_user_dep, None)


def test_each_block_is_swapped_in_order():
    out = pages.with_diagram_pictures(DOC, "-," + SHA)
    assert "flowchart LR\n  A --> B" in out                       # "-": the first stays as text
    assert "C --> D" not in out and "![photo: Diagram](/api/pages/assets/%s)" % SHA in out
    assert out.startswith("Before") and out.endswith("After") and "Middle" in out


@pytest.mark.parametrize("bad", ["", "../../etc/passwd", "a" * 63 + ".png", "a" * 64 + ".svg", "A" * 64 + ".png"])
def test_anything_but_an_asset_name_leaves_the_text(bad):
    assert pages.with_diagram_pictures(DOC, bad) == DOC


def _png():
    buf = io.BytesIO()
    Image.new("RGB", (300, 120), "white").save(buf, "PNG")
    return buf.getvalue()


def test_word_export_shows_the_drawn_diagram():
    page = client.post("/api/pages", json={"title": "Flow", "content": DOC}).json()
    up = client.post("/api/pages/assets", files={"file": ("diagram.png", _png(), "image/png")})
    assert up.status_code == 200, up.text
    name = up.json()["url"].rsplit("/", 1)[1]
    resp = client.get("/api/pages/%s/export" % page["id"], params={"format": "docx", "diagrams": "%s,%s" % (name, name)})
    assert resp.status_code == 200
    document = Document(io.BytesIO(resp.content))
    assert len(document.element.body.findall(".//" + qn("wp:inline"))) == 2
    assert not any("flowchart" in p.text for p in document.paragraphs)


def test_markdown_export_keeps_the_mermaid_text():
    page = client.post("/api/pages", json={"title": "Flow", "content": DOC}).json()
    resp = client.get("/api/pages/%s/export" % page["id"], params={"format": "md", "diagrams": SHA + "," + SHA})
    assert b"```mermaid" in resp.content


def test_another_accounts_picture_is_not_used(as_user):
    up = client.post("/api/pages/assets", files={"file": ("diagram.png", _png(), "image/png")})
    name = up.json()["url"].rsplit("/", 1)[1]
    as_user["id"] = 2
    page = client.post("/api/pages", json={"title": "Flow", "content": DOC}).json()
    resp = client.get("/api/pages/%s/export" % page["id"], params={"format": "docx", "diagrams": name + "," + name})
    document = Document(io.BytesIO(resp.content))
    assert not document.element.body.findall(".//" + qn("wp:inline"))
