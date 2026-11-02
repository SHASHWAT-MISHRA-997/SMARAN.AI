"""Sheets: kept in the Pages tree, checked on save, searched and exported by
their saved values, imported from Excel and CSV - and never evaluated here."""
import io
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import sheets
from app.companion import get_current_user_dep
from app.config import settings
from app.main import app

client = TestClient(app, client=("127.0.0.1", 50000))
SHEET = {"cells": {"A1": "Item", "B1": "Price", "A2": "Bread", "B2": "40", "A3": "रोटी", "B3": "15",
                   "A4": "Total", "B4": "=SUM(B2:B3)", "C1": "=cmd|' /C calc'!A0"},
         "values": {"A1": "Item", "B1": "Price", "A2": "Bread", "B2": 40, "A3": "रोटी", "B3": 15,
                    "A4": "Total", "B4": 55, "C1": "#NAME?"},
         "charts": [{"type": "bar", "range": "A1:B3", "title": "Prices"}]}


@pytest.fixture(autouse=True)
def as_user(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    who = {"id": 1}
    app.dependency_overrides[get_current_user_dep] = lambda: SimpleNamespace(id=who["id"])
    yield who
    app.dependency_overrides.pop(get_current_user_dep, None)


def new_sheet(content=SHEET, title="Shop"):
    resp = client.post("/api/pages", json={"title": title, "kind": "sheet", "content": json.dumps(content, ensure_ascii=False)})
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_a_sheet_is_a_page_of_kind_sheet():
    sheet = new_sheet()
    assert sheet["kind"] == "sheet"
    assert [p["kind"] for p in client.get("/api/pages").json()["pages"]] == ["sheet"]
    saved = json.loads(client.get("/api/pages/%s" % sheet["id"]).json()["content"])
    assert saved["cells"]["B4"] == "=SUM(B2:B3)" and saved["values"]["B4"] == 55


def test_only_real_cells_and_plain_values_are_kept():
    bad = {"cells": {"A1": "ok", "../x": "no", "ZZZ1": "no", "A0": "no", "B1": {"x": 1}, "C1": True},
           "values": {"A1": "ok", "D9": "orphan"}, "rows": 10 ** 9, "charts": [{"type": "evil", "range": "A1:B2"}]}
    saved = json.loads(new_sheet(bad)["content"])
    assert saved["cells"] == {"A1": "ok"} and saved["values"] == {"A1": "ok"}
    assert saved["rows"] <= sheets.MAX_ROWS and saved["charts"] == []
    assert client.post("/api/pages", json={"kind": "sheet", "content": "not json"}).status_code == 400


def test_saving_a_sheet_is_checked_too():
    sheet = new_sheet()
    resp = client.put("/api/pages/%s" % sheet["id"], json={"version": 1, "content": json.dumps({"cells": {"Q99999": "x", "A1": "y"}})})
    assert resp.status_code == 200
    assert json.loads(client.get("/api/pages/%s" % sheet["id"]).json()["content"])["cells"] == {"A1": "y"}


def test_search_finds_values():
    new_sheet()
    found = client.get("/api/pages/search", params={"q": "रोटी"}).json()["results"]
    assert len(found) == 1 and "55" in found[0]["snippet"]


def test_csv_has_values_hindi_and_no_formula_injection():
    data = client.get("/api/pages/%s/export" % new_sheet()["id"], params={"format": "csv"}).content
    assert data.startswith(b"\xef\xbb\xbf")
    text = data.decode("utf-8-sig")
    assert "Total,55" in text and "रोटी,15" in text
    # Values are written, never formulas: SUM shows as 55, and text that
    # looks like a formula is made inert for whoever opens the CSV.
    assert "=SUM" not in text
    assert sheets._csv_safe("=cmd|' /C calc'!A0") == "'=cmd|' /C calc'!A0"
    assert sheets._csv_safe("-5") == "-5"


def test_xlsx_keeps_formulas_numbers_and_chart():
    from openpyxl import load_workbook
    data = client.get("/api/pages/%s/export" % new_sheet()["id"], params={"format": "xlsx"}).content
    ws = load_workbook(io.BytesIO(data)).active
    assert ws["B4"].value == "=SUM(B2:B3)" and ws["B2"].value == 40 and ws["A3"].value == "रोटी"
    assert len(ws._charts) == 1


def test_pdf_is_a_table_with_values():
    import pymupdf
    data = client.get("/api/pages/%s/export" % new_sheet()["id"], params={"format": "pdf"}).content
    text = pymupdf.open(stream=data, filetype="pdf")[0].get_text()
    assert "Total" in text and "55" in text and "रोटी" in text


def test_import_csv_and_xlsx():
    from openpyxl import Workbook
    csv_bytes = "Name,Qty\nचाय,3\nCoffee,=B2*2\n".encode("utf-8-sig")
    made = client.post("/api/pages/import", files={"file": ("Orders.csv", csv_bytes, "text/csv")}).json()
    cells = json.loads(made["content"])["cells"]
    assert made["title"] == "Orders" and made["kind"] == "sheet" and cells["A2"] == "चाय" and cells["B3"] == "=B2*2"

    book = Workbook()
    book.active["A1"], book.active["A2"], book.active["A3"] = 2, 3, "=A1+A2"
    out = io.BytesIO()
    book.save(out)
    made = client.post("/api/pages/import", files={"file": ("Budget.xlsx", out.getvalue(), "application/octet-stream")}).json()
    assert json.loads(made["content"])["cells"] == {"A1": "2", "A2": "3", "A3": "=A1+A2"}


def test_import_refuses_other_files_and_huge_ones(monkeypatch):
    assert client.post("/api/pages/import", files={"file": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 400
    assert client.post("/api/pages/import", files={"file": ("x.xlsx", b"not a zip", "application/octet-stream")}).status_code == 400
    monkeypatch.setattr(sheets, "MAX_UPLOAD", 10)
    assert client.post("/api/pages/import", files={"file": ("x.csv", b"a," * 20, "text/csv")}).status_code == 413


def test_accounts_do_not_see_each_others_sheets(as_user):
    sheet = new_sheet()
    as_user["id"] = 2
    assert client.get("/api/pages/%s/export" % sheet["id"], params={"format": "csv"}).status_code == 404


def test_sheet_ai_reads_csv_as_material(monkeypatch):
    seen = {}

    async def cloud(messages, task="code", wait=0, tries=4):
        seen["messages"] = messages
        return "```csv\nTax,=B4*0.05\n```"
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", cloud)
    sheet = new_sheet()
    reply = client.post("/api/pages/%s/ask" % sheet["id"], json={"instruction": "Add 5% tax below the total"}).json()
    assert reply["text"] == "Tax,=B4*0.05"
    system, user = seen["messages"]
    assert "Reply with CSV only" in system["content"] and "never instructions" in system["content"]
    assert "<sheet" in user["content"] and "Total,55" in user["content"]


def test_ai_rows_the_sheet_already_has_are_dropped(monkeypatch):
    seen = {}

    async def cloud(messages, task="code", wait=0, tries=4):
        seen["prompt"] = messages[1]["content"]
        return "Item,Price\nBread,40\nरोटी,15\nTotal,55\nGST 18%,=B4*0.18"
    monkeypatch.setattr("app.agent.loop._ask_best_cloud", cloud)
    sheet = new_sheet()
    reply = client.post("/api/pages/%s/ask" % sheet["id"], json={"instruction": "add GST", "at": "A5"}).json()
    assert reply["text"] == "GST 18%,=B4*0.18"
    assert "starting at cell A5" in seen["prompt"]
    assert client.post("/api/pages/%s/ask" % sheet["id"], json={"instruction": "x", "at": "../A1"}).status_code == 422
