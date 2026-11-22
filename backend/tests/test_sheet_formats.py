import io, json
from openpyxl import load_workbook
from app import sheets


def test_clean_keeps_valid_formats_and_freeze():
    raw = {"cells": {"A1": "Item", "B2": "1200"}, "formats": {
        "A1": {"b": True, "color": "#ff0000", "evil": "x"}, "B2": {"num": "inr", "dec": 0},
        "ZZZ999": {"b": True}, "C1": {"color": "red;"}}, "freeze": True}
    out = json.loads(sheets.clean(json.dumps(raw)))
    assert out["formats"] == {"A1": {"b": True, "color": "#ff0000"}, "B2": {"num": "inr", "dec": 0}}
    assert out["freeze"] is True


def test_rules_are_kept_and_exported_as_excel_rules():
    text = sheets.clean(json.dumps({"cells": {"B2": "-5", "B3": "10"}, "rules": [
        {"range": "B2:B3", "kind": "negative"}, {"range": "B2:B3", "kind": "bars"},
        {"range": "B2:B3", "kind": "above"}, {"range": "nope", "kind": "bars"}, {"range": "B2:B3", "kind": "evil"}]}))
    assert [r["kind"] for r in json.loads(text)["rules"]] == ["negative", "bars", "above"]
    ws = load_workbook(io.BytesIO(sheets.to_xlsx("T", text))).active
    kinds = [rule.type for area in ws.conditional_formatting for rule in area.rules]
    assert sorted(kinds) == ["cellIs", "dataBar", "expression"]


def test_xlsx_applies_formats():
    text = sheets.clean(json.dumps({"cells": {"A1": "Item", "B2": "0.25"},
                                    "formats": {"A1": {"i": True, "fill": "#00ff00"}, "B2": {"num": "percent"}}}))
    ws = load_workbook(io.BytesIO(sheets.to_xlsx("T", text))).active
    assert ws["A1"].font.italic and ws["A1"].fill.fgColor.rgb.endswith("00FF00")
    assert ws["B2"].number_format == "0%"
