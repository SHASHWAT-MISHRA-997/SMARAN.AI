"""Exact answers from business files: every table into a real database.

The problem this solves (owner, 2026-11-23, from a factory deployment): staff
upload Excel sheets, invoices, PDFs and Word files - dispatch lists, pending
orders, attendance - and ask "how many packages are pending?", "who was
absent on 12 Nov?". A RAG system hands the model the 24 most similar text
chunks, so a count over 1,200 rows is a guess, files of different formats get
mixed up, and the answer changes every time it is asked.

So the numbers do not come from the model. Every table in an uploaded file
(Excel sheets, CSV, tables in Word documents, tables in PDFs and invoices) is
loaded row by row into a local SQLite database. A question becomes one
read-only SQL query - written by the model, checked here, run by the
database - and the answer shows the exact result, the rows behind it, the
file, its version and the query. When the tables cannot answer, it says so
and the ordinary document search takes over; it never guesses.

Same name, new content: a new version. The newest is used, older ones are
kept (and can be asked about), and an identical re-upload is not duplicated.
Everything stays on this computer.
"""
from __future__ import annotations

import csv
import datetime as _dt
import hashlib
import io
import json
import logging
import os
import re
import sqlite3
import threading
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
MAX_ROWS_PER_TABLE = 200_000
MAX_TABLES_IN_PROMPT = 14
TABULAR = (".xlsx", ".xlsm", ".csv", ".tsv", ".docx", ".pdf")


# ── storage ──────────────────────────────────────────────────────────────────

def _db_path(user_id) -> str:
    from app.config import settings
    root = os.path.join(getattr(settings, "DATA_DIR", None) or os.environ.get("DATA_DIR") or ".", "filedesk")
    os.makedirs(root, exist_ok=True)
    return os.path.join(root, "user_%s.db" % int(user_id))


def _connect(user_id, readonly: bool = False) -> sqlite3.Connection:
    path = _db_path(user_id)
    if readonly:
        con = sqlite3.connect("file:%s?mode=ro" % path.replace("\\", "/"), uri=True, timeout=10)
    else:
        con = sqlite3.connect(path, timeout=10)
        con.executescript(
            "CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL,"
            " sha TEXT NOT NULL, uploaded_at TEXT NOT NULL, session_id TEXT, document_id INTEGER, active INTEGER NOT NULL);"
            "CREATE TABLE IF NOT EXISTS tables_meta (tname TEXT PRIMARY KEY, file_id INTEGER NOT NULL, label TEXT NOT NULL,"
            " columns_json TEXT NOT NULL, row_count INTEGER NOT NULL);")
    con.row_factory = sqlite3.Row
    return con


# ── reading tables out of files ──────────────────────────────────────────────

_NUM = re.compile(r"^[-+]?(?:₹|rs\.?|inr|\$|€|£)?\s*[-+]?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?\s*%?$", re.I)
_DATES = ("%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%d-%b-%Y", "%d %b %Y", "%d-%B-%Y",
          "%d %B %Y", "%b %d, %Y", "%B %d, %Y", "%d-%m-%y", "%d/%m/%y")


def cell_value(v: Any) -> Any:
    """A cell as SQLite should hold it: numbers as numbers (₹1,20,000 -> 120000),
    dates as YYYY-MM-DD, text trimmed, empty as NULL."""
    if v is None:
        return None
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, _dt.datetime):
        return v.strftime("%Y-%m-%d") if (v.hour, v.minute, v.second) == (0, 0, 0) else v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, _dt.date):
        return v.strftime("%Y-%m-%d")
    s = re.sub(r"\s+", " ", str(v)).strip()
    if not s or s in ("-", "—", "–", "N/A", "n/a", "NA"):
        return None
    if _NUM.match(s) and not re.match(r"^0\d{3,}$", s):          # keep codes like 00123 as text
        n = re.sub(r"[^\d.\-+]", "", s.replace(",", ""))
        try:
            f = float(n)
            return int(f) if f.is_integer() and "." not in n else f
        except ValueError:
            pass
    for fmt in _DATES:
        try:
            return _dt.datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return s


def _header_row(rows: List[List[Any]]) -> int:
    """Index of the header: the first of the top rows that is mostly filled,
    mostly text, and followed by data."""
    width = max((len(r) for r in rows[:30]), default=0)
    for i, r in enumerate(rows[:10]):
        filled = [c for c in r if c not in (None, "")]
        if width and len(filled) >= max(2, int(width * 0.5)) and sum(isinstance(c, str) for c in filled) >= len(filled) * 0.7:
            return i
    return 0


def _column_names(header: List[Any], width: int) -> Tuple[List[str], List[str]]:
    names, originals, seen = [], [], set()
    for i in range(width):
        orig = str(header[i]).strip() if i < len(header) and header[i] not in (None, "") else "column_%d" % (i + 1)
        base = re.sub(r"[^a-z0-9]+", "_", orig.lower()).strip("_") or "column_%d" % (i + 1)
        if base[0].isdigit():
            base = "c_" + base
        name, n = base, 2
        while name in seen:
            name, n = "%s_%d" % (base, n), n + 1
        seen.add(name)
        names.append(name)
        originals.append(orig)
    return names, originals


def _shape(label: str, rows: List[List[Any]]) -> Optional[Dict]:
    rows = [list(r) for r in rows if any(c not in (None, "") for c in r)]
    if len(rows) < 2:
        return None
    h = _header_row(rows)
    width = max(len(r) for r in rows[h:])
    names, originals = _column_names(rows[h], width)
    data = [[cell_value(r[i]) if i < len(r) else None for i in range(width)] for r in rows[h + 1:]]
    data = [r for r in data if any(c is not None for c in r)][:MAX_ROWS_PER_TABLE]
    # Columns with nothing in them are dropped.
    keep = [i for i in range(width) if any(r[i] is not None for r in data)]
    if not keep or not data:
        return None
    return {"label": label, "columns": [names[i] for i in keep], "originals": [originals[i] for i in keep],
            "rows": [[r[i] for i in keep] for r in data]}


def tables_in(path: str, name: str) -> List[Dict]:
    """Every table in a file: [{label, columns, originals, rows}]."""
    low = name.lower()
    out: List[Dict] = []
    try:
        if low.endswith((".xlsx", ".xlsm")):
            from openpyxl import load_workbook
            wb = load_workbook(path, read_only=True, data_only=True)
            for ws in wb.worksheets:
                t = _shape("sheet '%s'" % ws.title, [list(r) for r in ws.iter_rows(values_only=True)])
                if t:
                    out.append(t)
            wb.close()
        elif low.endswith((".csv", ".tsv")):
            raw = open(path, "rb").read()
            text = raw.decode("utf-8-sig", errors="replace")
            dialect = csv.excel_tab if low.endswith(".tsv") else csv.Sniffer().sniff(text[:4000], delimiters=",;\t|") if text.strip() else csv.excel
            t = _shape("table", list(csv.reader(io.StringIO(text), dialect)))
            if t:
                out.append(t)
        elif low.endswith(".docx"):
            import docx
            d = docx.Document(path)
            for n, table in enumerate(d.tables, 1):
                t = _shape("table %d" % n, [[c.text for c in row.cells] for row in table.rows])
                if t:
                    out.append(t)
        elif low.endswith(".pdf"):
            import pymupdf
            doc = pymupdf.open(path)
            n = 0
            for p, page in enumerate(doc, 1):
                try:
                    found = page.find_tables()
                except Exception:  # noqa: BLE001 - a page that cannot be read for tables
                    continue
                for tab in found.tables:
                    n += 1
                    t = _shape("table %d (page %d)" % (n, p), tab.extract())
                    if t:
                        out.append(t)
            doc.close()
    except Exception as exc:  # noqa: BLE001 - a file with no readable table is still a document
        logger.info("no tables read from %s: %s", name, exc)
    return out


# ── ingest, with versions ────────────────────────────────────────────────────

def ingest(user_id, path: str, name: str, session_id: Optional[str] = None, document_id: Optional[int] = None) -> Dict:
    """Load a file's tables. Returns {file_id, version, tables, rows, duplicate}."""
    if not name.lower().endswith(TABULAR):
        return {"tables": 0, "rows": 0}
    sha = hashlib.sha256(open(path, "rb").read()).hexdigest()
    with _LOCK:
        con = _connect(user_id)
        try:
            same = con.execute("SELECT * FROM files WHERE lower(name)=lower(?) ORDER BY version DESC", (name,)).fetchall()
            current = next((f for f in same if f["active"]), None)
            if current and current["sha"] == sha:
                n = con.execute("SELECT COUNT(*), COALESCE(SUM(row_count),0) FROM tables_meta WHERE file_id=?", (current["id"],)).fetchone()
                return {"file_id": current["id"], "version": current["version"], "tables": n[0], "rows": n[1], "duplicate": True}
            tables = tables_in(path, name)
            if not tables:
                return {"tables": 0, "rows": 0}
            version = (same[0]["version"] + 1) if same else 1
            con.execute("UPDATE files SET active=0 WHERE lower(name)=lower(?)", (name,))
            cur = con.execute("INSERT INTO files (name, version, sha, uploaded_at, session_id, document_id, active) VALUES (?,?,?,?,?,?,1)",
                              (name, version, sha, _dt.datetime.now().strftime("%Y-%m-%d %H:%M"), session_id, document_id))
            fid = cur.lastrowid
            total = 0
            for k, t in enumerate(tables, 1):
                tname = "f%d_t%d" % (fid, k)
                cols = ", ".join('"%s"' % c for c in t["columns"])
                con.execute('CREATE TABLE "%s" (%s)' % (tname, cols))
                con.executemany('INSERT INTO "%s" VALUES (%s)' % (tname, ",".join("?" * len(t["columns"]))), t["rows"])
                con.execute("INSERT INTO tables_meta VALUES (?,?,?,?,?)",
                            (tname, fid, t["label"], json.dumps(list(zip(t["columns"], t["originals"]))), len(t["rows"])))
                total += len(t["rows"])
            con.commit()
            return {"file_id": fid, "version": version, "tables": len(tables), "rows": total, "duplicate": False}
        finally:
            con.close()


def forget(user_id, name: str) -> None:
    """A deleted file's tables, all versions."""
    with _LOCK:
        con = _connect(user_id)
        try:
            for f in con.execute("SELECT id FROM files WHERE lower(name)=lower(?)", (name,)).fetchall():
                for t in con.execute("SELECT tname FROM tables_meta WHERE file_id=?", (f["id"],)).fetchall():
                    con.execute('DROP TABLE IF EXISTS "%s"' % t["tname"])
                con.execute("DELETE FROM tables_meta WHERE file_id=?", (f["id"],))
            con.execute("DELETE FROM files WHERE lower(name)=lower(?)", (name,))
            con.commit()
        finally:
            con.close()


def catalog(user_id, names: Optional[List[str]] = None, include_old: bool = False) -> List[Dict]:
    """The tables to answer from: newest versions (of `names`, when given)."""
    if not os.path.exists(_db_path(user_id)):
        return []
    con = _connect(user_id)
    try:
        q = ("SELECT m.*, f.name, f.version, f.uploaded_at, f.active FROM tables_meta m JOIN files f ON f.id=m.file_id"
             + ("" if include_old else " WHERE f.active=1") + " ORDER BY f.name, f.version DESC, m.tname")
        rows = [dict(r) for r in con.execute(q).fetchall()]
    finally:
        con.close()
    if names is not None:
        wanted = {n.lower() for n in names}
        rows = [r for r in rows if r["name"].lower() in wanted]
    return rows


# ── answering ────────────────────────────────────────────────────────────────

#: Questions whose answer is a number or a list taken from data. These are
#: never answered by reading retrieved text: that is how a count over 1,200
#: rows became a guess (the owner's factory deployment).
QUANTITATIVE = re.compile(
    r"\b(how many|how much|number of|count|total|sum|average|avg|maximum|minimum|highest|lowest|"
    r"list (?:all|the)|which (?:orders|employees|customers|invoices|items)|who (?:was|were|is|are)|"
    r"pending|absent|present|dispatched|delivered|ordered|kitne|kitni|kitna|kaun|of those|and for)\b", re.I)

def _schema_text(user_id, tables: List[Dict]) -> str:
    con = _connect(user_id, readonly=True)
    parts = []
    try:
        for t in tables[:MAX_TABLES_IN_PROMPT]:
            cols = json.loads(t["columns_json"])
            lines = ['TABLE "%s"  -- %s v%d (uploaded %s), %s, %d rows'
                     % (t["tname"], t["name"], t["version"], t["uploaded_at"], t["label"], t["row_count"])]
            for col, orig in cols:
                typ = con.execute('SELECT typeof("%s") AS ty, COUNT(*) AS n FROM "%s" WHERE "%s" IS NOT NULL GROUP BY ty ORDER BY n DESC LIMIT 1'
                                  % (col, t["tname"], col)).fetchone()
                kind = {"integer": "number", "real": "number"}.get(typ["ty"] if typ else "", "text")
                distinct = con.execute('SELECT COUNT(DISTINCT "%s") FROM "%s"' % (col, t["tname"])).fetchone()[0]
                note = ""
                if kind == "text" and distinct <= 25:
                    vals = [r[0] for r in con.execute('SELECT DISTINCT "%s" FROM "%s" WHERE "%s" IS NOT NULL LIMIT 25' % (col, t["tname"], col))]
                    note = " values: %s" % json.dumps(vals, ensure_ascii=False)
                elif kind == "text":
                    ex = [r[0] for r in con.execute('SELECT "%s" FROM "%s" WHERE "%s" IS NOT NULL LIMIT 3' % (col, t["tname"], col))]
                    note = " e.g. %s" % json.dumps(ex, ensure_ascii=False)
                else:
                    lo, hi = con.execute('SELECT MIN("%s"), MAX("%s") FROM "%s"' % (col, col, t["tname"])).fetchone()
                    note = " range %s..%s" % (lo, hi)
                lines.append('  "%s" %s  (header: %s)%s' % (col, kind, orig, note))
            parts.append("\n".join(lines))
    finally:
        con.close()
    return "\n\n".join(parts)


SQL_SYSTEM = (
    "You turn a question about business data into ONE SQLite query over the tables listed. Rules:\n"
    "- Reply with JSON only: {\"sql\": \"SELECT ...\", \"answers\": \"what the result means, in a few words\"}.\n"
    "- If these tables cannot answer the question (it is about text in a letter, a policy, a general topic), reply {\"sql\": null}.\n"
    "- Only SELECT (WITH is fine). Use only the listed tables and columns, quoted with double quotes.\n"
    "- Text values: match the values listed exactly, or with LOWER(TRIM(col)) = 'value' / LIKE for partial names.\n"
    "- Dates are 'YYYY-MM-DD' text. Today is %s.\n"
    "- Counting or totals: use COUNT/SUM/AVG over all rows - never LIMIT a count. Listing: return the useful columns, "
    "ORDER BY something sensible, LIMIT 200.\n"
    "- When several tables hold the same kind of data (e.g. one sheet per month), UNION ALL them.\n"
    "- Never invent a column or a value that is not listed.")

_FORBIDDEN = re.compile(r"\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|load_extension)\b", re.I)


def check_sql(sql: str, allowed: List[str]) -> str:
    """The query if it is one read-only SELECT over allowed tables; raises ValueError otherwise."""
    s = (sql or "").strip().rstrip(";").strip()
    if not re.match(r"^(select|with)\b", s, re.I):
        raise ValueError("only SELECT queries are allowed")
    if ";" in s:
        raise ValueError("one statement only")
    if _FORBIDDEN.search(re.sub(r"'[^']*'", "''", s)):
        raise ValueError("the query may only read")
    used = set(re.findall(r'\b(?:from|join)\s+"?([A-Za-z_][\w]*)"?', s, re.I))
    ctes = set(re.findall(r'\b([A-Za-z_]\w*)\s+as\s*\(', s, re.I))
    bad = [t for t in used if t not in allowed and t not in ctes and t.lower() not in ("select",)]
    if bad:
        raise ValueError("unknown table %s" % ", ".join(bad))
    return s


def run_sql(user_id, sql: str, limit: int = 500) -> Tuple[List[str], List[List[Any]]]:
    con = _connect(user_id, readonly=True)
    steps = {"n": 0}

    def stop():
        steps["n"] += 1
        return 1 if steps["n"] > 2000 else 0          # ~20 M VM steps: a runaway query is stopped
    con.set_progress_handler(stop, 10_000)
    try:
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description or []]
        rows = [list(r) for r in cur.fetchmany(limit)]
        return cols, rows
    finally:
        con.close()


def _fmt(v: Any) -> str:
    if v is None:
        return "—"
    if isinstance(v, float):
        return ("%.2f" % v).rstrip("0").rstrip(".") if not v.is_integer() else "{:,}".format(int(v))
    if isinstance(v, int):
        return "{:,}".format(v)
    return str(v).replace("|", "/")


def _numbers_in(text: str) -> set:
    return {n.replace(",", "") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", text or "")}


Ask = Callable[[List[Dict]], Awaitable[str]]


async def answer(user_id, question: str, ask: Ask, names: Optional[List[str]] = None,
                 history: Optional[List[Dict]] = None) -> Optional[Dict]:
    """An exact answer from the tables, or None when they cannot answer.

    {"text": markdown answer, "sql", "columns", "rows", "sources": [..]}"""
    tables = catalog(user_id, names)
    if not tables:
        return None
    allowed = [t["tname"] for t in tables]
    schema = _schema_text(user_id, tables)
    convo = ""
    if history:
        def said(m):
            c = str(m.get("content", ""))
            q = re.search(r"```sql\n(.*?)\n```", c, re.S)
            # An earlier data answer: its first line and its full query, so
            # "of those", "and for L&T?" can build on it.
            return c.split("\n")[0][:300] + " [query: %s]" % q.group(1) if q else c[:300]
        convo = ("\n\nEarlier in this conversation - a follow-up such as 'of those', 'and for X?' narrows the "
                 "previous query (keep its conditions and add the new one):\n"
                 + "\n".join("%s: %s" % (m.get("role"), said(m)) for m in history[-6:]))
    # A short follow-up right after a data answer is a data question too:
    # "and how many of those are for L&T?" was judged "not about the tables".
    prev = [re.search(r"```sql\n(.*?)\n```", str(m.get("content", "")), re.S) for m in (history or []) if m.get("role") == "assistant"]
    prev_sql = next((m.group(1) for m in reversed(prev) if m), "")
    follow = ""
    if prev_sql and len(question.split()) <= 16:
        follow = ("\n\nThis question CONTINUES the previous data question, whose query was:\n%s\n"
                  "Write a query that keeps its conditions and adds what this question asks. It IS about the tables." % prev_sql)
    messages = [{"role": "system", "content": SQL_SYSTEM % _dt.date.today().isoformat()},
                {"role": "user", "content": "Tables:\n%s%s%s\n\nQuestion: %s" % (schema, convo, follow, question)}]
    sql = cols = rows = None
    meaning = ""
    for attempt in range(3):
        reply = await ask(messages)
        data = _json_of(reply)
        if not isinstance(data, dict) or not data.get("sql"):
            return None                                   # not a question for the tables
        meaning = str(data.get("answers") or "")[:200]
        try:
            sql = check_sql(str(data["sql"]), allowed)
            cols, rows = run_sql(user_id, sql)
            break
        except (ValueError, sqlite3.Error) as exc:
            messages += [{"role": "assistant", "content": reply},
                         {"role": "user", "content": "That query failed: %s. Write a corrected query, same JSON." % exc}]
            sql = None
    if sql is None:
        return None
    used = [t for t in tables if re.search(r'\b"?%s"?\b' % re.escape(t["tname"]), sql)]
    # One sentence from the model about the exact result - kept only if every
    # number in it is in the result; otherwise a plain sentence is written here.
    headline = ""
    if rows and len(rows) <= 50:
        try:
            said = await ask([
                {"role": "system", "content": "Answer the question in one or two plain sentences using ONLY the query result given. "
                 "Copy numbers exactly. No guessing, no advice, no Markdown."},
                {"role": "user", "content": "Question: %s\nResult columns: %s\nResult rows: %s"
                 % (question, cols, json.dumps(rows[:50], ensure_ascii=False, default=str))}])
            said = re.sub(r"\s+", " ", (said or "").strip())
            result_numbers = {n.replace(",", "") for r in rows for c in r for n in _numbers_in(_fmt(c)) | _numbers_in(str(c))}
            if said and _numbers_in(said) <= result_numbers | _numbers_in(question):
                headline = said
        except Exception:  # noqa: BLE001 - the plain sentence below is used
            headline = ""
    if not headline:
        if not rows:
            headline = "No rows in your files match this."
        elif len(rows) == 1 and len(cols) == 1:
            headline = "**%s** - %s." % (_fmt(rows[0][0]), meaning or cols[0].replace("_", " "))
        else:
            headline = "%d matching row%s." % (len(rows), "" if len(rows) == 1 else "s")
    text = [headline, ""]
    if rows and not (len(rows) == 1 and len(cols) == 1):
        shown = rows[:50]
        text += ["| %s |" % " | ".join(c.replace("_", " ") for c in cols), "|%s|" % "|".join(" --- " for _ in cols)]
        text += ["| %s |" % " | ".join(_fmt(v) for v in r) for r in shown]
        if len(rows) > 50:
            text.append("\n%d more rows not shown - ask to narrow it down or export." % (len(rows) - 50))
        text.append("")
    src = "; ".join("%s (version %d, uploaded %s), %s - %s rows" % (t["name"], t["version"], t["uploaded_at"], t["label"], "{:,}".format(t["row_count"])) for t in used) or "your files"
    text.append("**Source:** %s. Computed by the database over every row, not estimated." % src)
    text += ["", "How it was computed (check it yourself):", "", "```sql", sql, "```"]
    return {"text": "\n".join(text), "sql": sql, "columns": cols, "rows": rows,
            "sources": [{"name": t["name"], "version": t["version"], "table": t["label"]} for t in used]}


def _json_of(text: str):
    s = re.sub(r"```(?:json)?", "", text or "")
    i, j = s.find("{"), s.rfind("}")
    if i < 0 or j <= i:
        return None
    try:
        return json.loads(s[i:j + 1])
    except ValueError:
        return None
