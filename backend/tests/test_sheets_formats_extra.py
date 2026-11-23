"""Borders, wrap and font size reach the Excel file (the ribbon's new formats)."""
import io
import json

from openpyxl import load_workbook

from app import sheets


def test_borders_wrap_and_size_are_in_the_excel_file():
    sheet = {"cells": {"A1": "Order", "B1": "Long heading that wraps", "A2": "GMR-1"},
             "formats": {"A1": {"border": "all", "size": 16, "b": True}, "B1": {"wrap": True, "border": "thick"},
                         "A2": {"border": "bottom"}}}
    ws = load_workbook(io.BytesIO(sheets.to_xlsx("Test", json.dumps(sheet)))).active
    assert ws["A1"].font.size == 16 and ws["A1"].font.bold and ws["A1"].border.left.style == "thin"
    assert ws["B1"].alignment.wrap_text and ws["B1"].border.top.style == "medium"
    assert ws["A2"].border.bottom.style == "thin" and (ws["A2"].border.top is None or ws["A2"].border.top.style is None)


def test_unknown_format_values_are_dropped():
    assert sheets.clean_format({"border": "dotted", "size": 99, "wrap": "yes"}) == {}
