"""Sheets: the grid kept in a page (app/pages.py, kind "sheet").

A sheet is saved as JSON in the page's file:

    {"cells": {"A1": "Item", "B2": "=SUM(B1:B1)"},   what was typed
     "values": {"A1": "Item", "B2": 40},              what each cell shows
     "cols": 12, "rows": 50,
     "charts": [{"type": "bar", "range": "A1:B5", "title": "Sales"}]}

Formulas are worked out only in the app (frontend/src/utils/sheetFormula.js),
which saves each value beside its formula. This module never runs a formula:
CSV, PDF and search use the saved values, and an Excel file gets the formulas
themselves for Excel to work out.
"""
from __future__ import annotations

import csv
import io
import json
import math
import re
import textwrap
from typing import Dict, List, Tuple

from fastapi import HTTPException

MAX_COLS, MAX_ROWS = 52, 2000
MAX_CELL = 10_000
MAX_CHARTS = 10
MAX_UPLOAD = 10 * 1024 * 1024
CHART_TYPES = ("bar", "line", "pie")
_CELL = re.compile(r"^([A-Z]{1,2})([1-9]\d{0,4})$")
_RANGE = re.compile(r"^[A-Z]{1,2}[1-9]\d{0,4}:[A-Z]{1,2}[1-9]\d{0,4}$")
_EXTERNAL_FORMULA = re.compile(
    r"\||\[[^\]]+\][^!]*!|\b(?:WEBSERVICE|HYPERLINK|RTD|IMAGE|STOCKHISTORY)\s*\(", re.I
)


def col_index(name: str) -> int:
    n = 0
    for ch in name:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def col_name(index: int) -> str:
    name, n = "", index + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        name = chr(65 + rem) + name
    return name


def _position(cell: str):
    m = _CELL.match(cell or "")
    if not m:
        return None
    row, col = int(m.group(2)) - 1, col_index(m.group(1))
    return (row, col) if row < MAX_ROWS and col < MAX_COLS else None


def empty() -> Dict:
    return {"cells": {}, "values": {}, "cols": 12, "rows": 50, "charts": []}


def load(text: str) -> Dict:
    try:
        data = json.loads(text) if (text or "").strip() else empty()
    except ValueError:
        return empty()
    return data if isinstance(data, dict) else empty()


RULE_KINDS = ("negative", "above", "scale", "bars")
NUMBER_FORMATS = ("number", "inr", "usd", "percent", "date")
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def clean_format(f) -> Dict:
    """A cell's look - frontend utils/sheetFormats.js (cleanFormat)."""
    out = {}
    if not isinstance(f, dict):
        return out
    for k in ("b", "i", "u", "s"):
        if f.get(k) is True:
            out[k] = True
    for k in ("color", "fill"):
        if isinstance(f.get(k), str) and _HEX.match(f[k]):
            out[k] = f[k]
    if f.get("align") in ("left", "center", "right"):
        out["align"] = f["align"]
    if f.get("num") in NUMBER_FORMATS:
        out["num"] = f["num"]
    if isinstance(f.get("dec"), int) and not isinstance(f.get("dec"), bool) and 0 <= f["dec"] <= 4:
        out["dec"] = f["dec"]
    if f.get("border") in ("all", "outer", "bottom", "thick"):
        out["border"] = f["border"]
    if f.get("wrap") is True:
        out["wrap"] = True
    if isinstance(f.get("size"), int) and not isinstance(f.get("size"), bool) and 8 <= f["size"] <= 36:
        out["size"] = f["size"]
    return out


def _excel_number(f: Dict):
    dec = f.get("dec", 0 if f.get("num") == "percent" else 2)
    tail = ("." + "0" * dec) if dec else ""
    return {"number": "#,##0" + tail, "inr": '"₹"#,##,##0' + tail, "usd": '"$"#,##0' + tail,
            "percent": "0" + tail + "%", "date": "dd mmm yyyy"}.get(f.get("num"))


def clean(text: str) -> str:
    """A sheet as saved: only real cell names, values of plain types, sizes
    within limits. Anything else is refused rather than stored."""
    try:
        data = json.loads(text) if (text or "").strip() else empty()
    except ValueError:
        raise HTTPException(status_code=400, detail="That is not a sheet.")
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="That is not a sheet.")
    cells, values = {}, {}
    for key, raw in (data.get("cells") or {}).items():
        if _position(key) is None or not isinstance(raw, (str, int, float)) or isinstance(raw, bool):
            continue
        raw = str(raw)[:MAX_CELL]
        if raw != "":
            cells[key] = raw
    for key, value in (data.get("values") or {}).items():
        if key in cells and isinstance(value, (str, int, float, bool)):
            values[key] = value[:MAX_CELL] if isinstance(value, str) else value
    charts = []
    for chart in (data.get("charts") or [])[:MAX_CHARTS]:
        if isinstance(chart, dict) and chart.get("type") in CHART_TYPES and _RANGE.match(str(chart.get("range", ""))):
            charts.append({"type": chart["type"], "range": chart["range"], "title": str(chart.get("title", ""))[:100]})
    formats = {}
    raw_formats = data.get("formats") if isinstance(data.get("formats"), dict) else {}
    for key, f in list(raw_formats.items())[:MAX_ROWS * MAX_COLS]:
        if _position(key) is not None:
            f = clean_format(f)
            if f:
                formats[key] = f
    freeze = data.get("freeze") is True
    rules = [{"range": r["range"], "kind": r["kind"]} for r in (data.get("rules") or [])[:50]
             if isinstance(r, dict) and r.get("kind") in RULE_KINDS and _RANGE.match(str(r.get("range", "")))]
    used_rows = max([_position(k)[0] + 1 for k in cells] or [0])
    used_cols = max([_position(k)[1] + 1 for k in cells] or [0])
    rows = min(MAX_ROWS, max(int(data.get("rows") or 50), used_rows, 1))
    cols = min(MAX_COLS, max(int(data.get("cols") or 12), used_cols, 1))
    out = {"cells": cells, "values": values, "cols": cols, "rows": rows, "charts": charts}
    if formats:
        out["formats"] = formats
    if freeze:
        out["freeze"] = True
    if rules:
        out["rules"] = rules
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


def shown(sheet: Dict) -> List[List]:
    """The used area, row by row, as each cell shows (its saved value, or what
    was typed when there is none)."""
    cells, values = sheet.get("cells") or {}, sheet.get("values") or {}
    spots = [p for p in (_position(k) for k in cells) if p]
    if not spots:
        return []
    rows, cols = max(r for r, _ in spots) + 1, max(c for _, c in spots) + 1
    grid = [["" for _ in range(cols)] for _ in range(rows)]
    for key, raw in cells.items():
        spot = _position(key)
        if spot:
            value = values.get(key, raw)
            grid[spot[0]][spot[1]] = "" if value is None else value
    return grid


def plain(text: str) -> str:
    """Every value in reading order: what search looks through."""
    return "\n".join(" ".join(str(v) for v in row if v != "") for row in shown(load(text)))


def _csv_safe(value) -> str:
    # Text that a spreadsheet would read as a formula (=, +, -, @) when the
    # CSV is opened is written with a leading apostrophe: an exported value
    # cannot turn into a formula in someone's Excel.
    text = str(value)
    if isinstance(value, str) and text[:1] in ("=", "+", "-", "@", "\t", "\r"):
        try:
            float(text)
        except ValueError:
            return "'" + text
    return text


def to_csv(text: str) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    for row in shown(load(text)):
        writer.writerow([_csv_safe(v) for v in row])
    # With a byte order mark, Excel reads Hindi in a CSV as Hindi.
    return out.getvalue().encode("utf-8-sig")


def _number(raw: str):
    try:
        return float(raw.replace(",", "")) if re.fullmatch(r"[-+]?[\d,]*\.?\d+(?:[eE][+-]?\d+)?", raw.strip()) else None
    except ValueError:
        return None


def _dress(ws, cells: Dict) -> None:
    """Headers bold and frozen, columns wide enough, and the Summary block
    (utils/sheetDashboard.js) shaded - so a dashboard reads as one in Excel."""
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    bold, shade = Font(bold=True), PatternFill("solid", fgColor="E0E7FF")
    for cell in ws[1]:
        if cell.value not in (None, ""):
            cell.font = bold
    ws.freeze_panes = "A2"
    summary = next((k for k, v in cells.items() if v == "Summary" and _position(k) and _position(k)[0] == 0), None)
    if summary:
        col = _position(summary)[1]
        row = 1
        while ws.cell(row=row + 1, column=col + 1).value not in (None, ""):
            row += 1
        for r in range(1, row + 1):
            for c in range(col + 1, col + 6):
                ws.cell(row=r, column=c).fill = shade
            ws.cell(row=r, column=col + 1).font = bold
    for column in ws.columns:
        longest = max((len(str(c.value)) for c in column if c.value is not None and not str(c.value).startswith("=")),
                      default=8)
        width = min(48, max(10, longest + 3))
        ws.column_dimensions[column[0].column_letter].width = width
        for cell in column:
            if cell.data_type != "s" or not cell.value:
                continue
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            lines = sum(max(1, len(textwrap.wrap(line, max(1, width - 3))))
                        for line in cell.value.split("\n"))
            if lines > 1:
                row = ws.row_dimensions[cell.row]
                row.height = min(409, max(row.height or 15, 15 * lines))


def _apply_formats(ws, formats: Dict) -> None:
    """The ribbon's bold, colours, fill, alignment and number formats, as Excel styles."""
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    for key, f in formats.items():
        if _position(key) is None:
            continue
        f = clean_format(f)
        if not f:
            continue
        cell = ws[key]
        if any(k in f for k in ("b", "i", "u", "s", "color", "size")):
            cell.font = Font(bold=f.get("b", bool(cell.font and cell.font.bold)), italic=f.get("i", False),
                             underline="single" if f.get("u") else None, strike=f.get("s", False),
                             color=f["color"][1:].upper() if f.get("color") else None,
                             size=f.get("size") or (cell.font.size if cell.font else 11))
        if f.get("border"):
            thin = Side(style="medium" if f["border"] == "thick" else "thin", color="27272A")
            cell.border = (Border(bottom=thin) if f["border"] == "bottom"
                           else Border(left=thin, right=thin, top=thin, bottom=thin))
        if f.get("wrap") and not f.get("align"):
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        if f.get("fill"):
            cell.fill = PatternFill("solid", fgColor=f["fill"][1:].upper())
        if f.get("align"):
            cell.alignment = Alignment(horizontal=f["align"], wrap_text=bool(f.get("wrap")) or cell.alignment.wrap_text, vertical="top")
        if _excel_number(f):
            cell.number_format = _excel_number(f)


def _apply_rules(ws, rules: List) -> None:
    """Conditional formatting as Excel's own rules, so they keep working in Excel."""
    from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, DataBarRule, FormulaRule
    from openpyxl.styles import Font, PatternFill
    for rule in rules:
        if not isinstance(rule, dict) or rule.get("kind") not in RULE_KINDS or not _RANGE.match(str(rule.get("range", ""))):
            continue
        area, kind = rule["range"], rule["kind"]
        if kind == "negative":
            ws.conditional_formatting.add(area, CellIsRule(operator="lessThan", formula=["0"], font=Font(color="DC2626")))
        elif kind == "above":
            first = area.split(":")[0]
            absolute = re.sub(r"([A-Z]+)(\d+)", r"$\1$\2", area)
            ws.conditional_formatting.add(area, FormulaRule(formula=["AND(ISNUMBER(%s),%s>AVERAGE(%s))" % (first, first, absolute)],
                                                            fill=PatternFill("solid", fgColor="BBF7D0")))
        elif kind == "scale":
            ws.conditional_formatting.add(area, ColorScaleRule(start_type="min", start_color="F87171", mid_type="percentile",
                                                               mid_value=50, mid_color="FDE047", end_type="max", end_color="4ADE80"))
        elif kind == "bars":
            ws.conditional_formatting.add(area, DataBarRule(start_type="min", end_type="max", color="818CF8"))


def to_xlsx(title: str, text: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.chart import BarChart, LineChart, PieChart, Reference

    sheet = load(text)
    book = Workbook()
    ws = book.active
    ws.title = (re.sub(r"[\[\]:*?/\\]", "", title or "Sheet") or "Sheet")[:31]
    for key, raw in (sheet.get("cells") or {}).items():
        if _position(key) is None:
            continue
        number = _number(raw)
        # Excel stores only 15 significant digits. Preserve IDs and any leading zero as text.
        integer = re.fullmatch(r"[+-]?(\d+)", raw)
        keep_text = integer and (len(integer[1]) > 15 or re.match(r"0\d", integer[1]))
        ws[key] = number if number is not None and math.isfinite(number) and not keep_text else raw
        if raw.startswith("=") and _EXTERNAL_FORMULA.search(raw):
            ws[key].data_type = "s"
    _dress(ws, sheet.get("cells") or {})
    _apply_formats(ws, sheet.get("formats") if isinstance(sheet.get("formats"), dict) else {})
    _apply_rules(ws, sheet.get("rules") if isinstance(sheet.get("rules"), list) else [])
    for i, chart in enumerate(sheet.get("charts") or []):
        first, last = chart["range"].split(":")
        start, end = _position(first), _position(last)
        if start is None or end is None:
            continue
        (r1, c1), (r2, c2) = start, end
        r1, r2, c1, c2 = min(r1, r2), max(r1, r2), min(c1, c2), max(c1, c2)
        if c2 <= c1 or r2 <= r1:
            continue
        made = {"bar": BarChart, "line": LineChart, "pie": PieChart}[chart["type"]]()
        made.title = chart.get("title") or None
        data = Reference(ws, min_col=c1 + 2, max_col=c2 + 1, min_row=r1 + 1, max_row=r2 + 1)
        made.add_data(data, titles_from_data=True)
        made.set_categories(Reference(ws, min_col=c1 + 1, min_row=r1 + 2, max_row=r2 + 1))
        ws.add_chart(made, "%s%d" % (col_name(min(MAX_COLS - 1, c2 + 2)), r1 + 1 + i * 16))
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def to_pdf(title: str, text: str) -> bytes:
    import pymupdf
    from app.pages import _html_escape, _render_pdf

    grid = shown(load(text))
    cols = len(grid[0]) if grid else 0
    parts = []
    for first in range(0, max(cols, 1), 5):
        stop = min(cols, first + 5)
        headings = "".join("<th>%s</th>" % col_name(c) for c in range(first, stop))
        label = "%s · %s–%s" % (title, col_name(first), col_name(stop - 1)) if cols > 5 else title
        rows = []
        for index, row in enumerate(grid, 1):
            lines = [textwrap.wrap(str(value), 26, replace_whitespace=False) or [""]
                     for value in row[first:stop]]
            # A cell can be longer than a page. Split its visual lines across table rows.
            for offset in range(0, max(map(len, lines)), 6):
                cells = "".join("<td>%s</td>" % "<br>".join(map(_html_escape, cell[offset:offset + 6]))
                                for cell in lines)
                rows.append("<tr><th>%d</th>%s</tr>" % (index, cells))
        parts.append("<h1>%s</h1><table><tr><th></th>%s</tr>%s</table>"
                     % (_html_escape(label), headings, "".join(rows)))
    css = ("body{font-family:sans-serif;font-size:9pt} h1{font-size:15pt}"
           "table{border-collapse:collapse} th{background:#eef0f4;color:#555;font-weight:normal}"
           "td,th{border:1px solid #c8ccd4;padding:2pt 4pt;vertical-align:top}")
    return _render_pdf(parts, css, pymupdf.paper_rect("a4-l"), 36)


def from_upload(name: str, data: bytes) -> Tuple[str, str]:
    """(title, sheet JSON) from an uploaded .xlsx or .csv. Formulas in an
    Excel file come across as formulas; their last values are kept so the
    sheet can be searched before it is opened."""
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="That file is over 10 MB.")
    stem, _, suffix = (name or "Sheet").rpartition(".")
    cells, values = {}, {}
    suffix = suffix.lower()
    if suffix == "csv":
        try:
            decoded = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            decoded = data.decode("cp1252", errors="replace")
        for r, row in enumerate(csv.reader(io.StringIO(decoded))):
            if r >= MAX_ROWS:
                break
            for c, value in enumerate(row[:MAX_COLS]):
                if value != "":
                    cells["%s%d" % (col_name(c), r + 1)] = value[:MAX_CELL]
    elif suffix in ("xlsx", "xlsm"):
        import defusedxml  # noqa: F401 - openpyxl reads Excel's XML safely only when this is present
        from openpyxl import load_workbook

        try:
            formulas = load_workbook(io.BytesIO(data), read_only=True, data_only=False).worksheets[0]
            cached = load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        except Exception as exc:  # noqa: BLE001 - a damaged or password-locked file
            raise HTTPException(status_code=400, detail="That Excel file could not be read: %s" % exc) from exc
        for row, kept in zip(formulas.iter_rows(max_row=MAX_ROWS, max_col=MAX_COLS),
                             cached.iter_rows(max_row=MAX_ROWS, max_col=MAX_COLS)):
            for cell, value in zip(row, kept):
                if cell.value is None or not hasattr(cell, "column_letter"):
                    continue
                key = "%s%d" % (cell.column_letter, cell.row)
                raw = cell.value
                if isinstance(raw, float) and raw.is_integer():
                    raw = int(raw)
                cells[key] = str(raw)[:MAX_CELL]
                if value.value is not None:
                    values[key] = value.value if isinstance(value.value, (int, float, bool)) else str(value.value)[:MAX_CELL]
    else:
        raise HTTPException(status_code=400, detail="Open an Excel (.xlsx) or CSV file.")
    return (stem or "Sheet").strip()[:200], clean(json.dumps({"cells": cells, "values": values}))


def only_new_rows(reply_csv: str, sheet_csv: str) -> str:
    """The AI's rows without the ones the sheet already has. Models often sent
    the whole table back with one new row, and pasting that would have put
    the table into the sheet twice (seen testing with a small model)."""
    def key(row):
        cells = [c.strip() for c in row]
        while cells and not cells[-1]:
            cells.pop()                       # the sheet's rows are padded to its widest one
        return tuple(cells)

    have = [key(row) for row in csv.reader(io.StringIO(sheet_csv)) if any(c.strip() for c in row)]

    def repeated(row):
        cells = key(row)
        # The same row, or the first cells of one (the sheet has a column more).
        return bool(cells) and any(h == cells or (len(cells) >= 2 and h[:len(cells)] == cells) for h in have)

    rows = list(csv.reader(io.StringIO(reply_csv)))
    kept = [row for row in rows if not repeated(row)]
    if len(kept) == len(rows):
        return reply_csv
    out = io.StringIO()
    csv.writer(out, lineterminator="\n").writerows(kept)
    return out.getvalue().rstrip("\n")
