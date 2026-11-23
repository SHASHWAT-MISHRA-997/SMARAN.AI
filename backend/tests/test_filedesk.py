"""The exact-answers engine: tables in, versions, read-only queries, honest output."""
import asyncio
import csv
import json
import os

import pytest


@pytest.fixture()
def desk(tmp_path, monkeypatch):
    from app import filedesk
    monkeypatch.setattr(filedesk, "_db_path", lambda uid: str(tmp_path / ("u%s.db" % uid)))
    return filedesk


def _xlsx(path, rows):
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = "Orders"
    for r in rows:
        ws.append(r)
    wb.save(path)


def test_cell_values_become_numbers_and_dates(desk):
    assert desk.cell_value("₹1,20,000") == 120000
    assert desk.cell_value("12/11/2026") == "2026-11-12"
    assert desk.cell_value("00123") == "00123"           # a code, not a number
    assert desk.cell_value(" Pending ") == "Pending"
    assert desk.cell_value("-") is None


def test_excel_with_a_title_row_finds_the_real_header(desk, tmp_path):
    p = tmp_path / "dispatch.xlsx"
    _xlsx(p, [["Greymatter Robotics - Dispatch register"], [], ["Order ID", "Customer", "Status", "Qty"],
              ["A1", "Tata", "Pending", 5], ["A2", "L&T", "Dispatched", 3], ["A3", "Tata", "Pending", 2]])
    t = desk.tables_in(str(p), "dispatch.xlsx")[0]
    assert t["columns"] == ["order_id", "customer", "status", "qty"]
    assert len(t["rows"]) == 3


def test_same_name_is_a_new_version_and_identical_is_not_duplicated(desk, tmp_path):
    p = tmp_path / "dispatch.xlsx"
    _xlsx(p, [["Order", "Status"], ["A1", "Pending"]])
    a = desk.ingest(1, str(p), "dispatch.xlsx")
    b = desk.ingest(1, str(p), "dispatch.xlsx")
    assert (a["version"], b["duplicate"]) == (1, True)
    _xlsx(p, [["Order", "Status"], ["A1", "Dispatched"], ["A2", "Pending"]])
    c = desk.ingest(1, str(p), "Dispatch.xlsx")
    assert c["version"] == 2
    cat = desk.catalog(1)
    assert [(t["name"], t["version"]) for t in cat] == [("Dispatch.xlsx", 2)]
    assert len(desk.catalog(1, include_old=True)) == 2


def test_only_read_only_queries_over_known_tables_run(desk):
    ok = desk.check_sql('SELECT COUNT(*) FROM "f1_t1" WHERE status = \'Pending\';', ["f1_t1"])
    assert ok.startswith("SELECT")
    for bad in ['DELETE FROM f1_t1', 'SELECT * FROM f1_t1; DROP TABLE f1_t1', 'SELECT * FROM files',
                "ATTACH DATABASE 'x' AS y"]:
        with pytest.raises(ValueError):
            desk.check_sql(bad, ["f1_t1"])


def test_answer_counts_every_row_and_names_the_source(desk, tmp_path):
    p = tmp_path / "dispatch.csv"
    with open(p, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Order ID", "Customer", "Status", "Qty"])
        for i in range(1200):
            w.writerow(["O%d" % i, "Tata" if i % 3 else "L&T", "Pending" if i % 4 == 0 else "Dispatched", i % 7])
    desk.ingest(7, str(p), "dispatch.csv")
    table = desk.catalog(7)[0]["tname"]

    async def ask(messages):
        if "ONE SQLite query" in messages[0]["content"]:
            return json.dumps({"sql": 'SELECT COUNT(*) FROM "%s" WHERE "status" = \'Pending\'' % table, "answers": "pending orders"})
        return "There are 9999 pending orders."           # a wrong number: must not be shown

    res = asyncio.run(desk.answer(7, "How many orders are pending?", ask))
    assert res["rows"] == [[300]]
    assert "**300**" in res["text"] and "9999" not in res["text"]
    assert "dispatch.csv (version 1" in res["text"]


def test_a_question_the_tables_cannot_answer_falls_back(desk, tmp_path):
    p = tmp_path / "a.csv"
    p.write_text("Name,Status\nRavi,Present\n")
    desk.ingest(8, str(p), "a.csv")

    async def ask(messages):
        return '{"sql": null}'
    assert asyncio.run(desk.answer(8, "What is our leave policy?", ask)) is None
