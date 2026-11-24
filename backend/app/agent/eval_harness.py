"""SWE-bench style automated benchmark & eval harness for SMARAN.AI Coding Agent.

Provides 20 self-contained, deterministic engineering tasks across four categories
(bugfix, feature, greenfield, refactor_security), isolated temp workspaces,
objective verification checks, and Pass@1 / latency / step telemetry.
"""
from __future__ import annotations

import importlib.util
import sqlite3
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple


def _load_mod(root: Path, rel: str):
    path = root / rel
    if not path.is_file():
        raise AssertionError(f"Missing expected file {rel}")
    mod_name = f"_eval_{uuid.uuid4().hex[:10]}"
    spec = importlib.util.spec_from_file_location(mod_name, str(path))
    if spec is None or spec.loader is None:
        raise AssertionError(f"Could not load module {rel}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _check(fn: Callable[[Path], None]) -> Callable[[Path], Tuple[bool, str]]:
    def _runner(root: Path) -> Tuple[bool, str]:
        try:
            fn(root)
            return True, "PASS"
        except AssertionError as exc:
            return False, f"Assertion failed: {exc}"
        except Exception as exc:  # noqa: BLE001
            return False, f"Verification error: {exc}"
    return _runner


def _scan_security_clean(root: Path, rel: str) -> None:
    from app.plugins.strix_security import _scan_text
    text = (root / rel).read_text(encoding="utf-8", errors="ignore")
    findings = [f for f in _scan_text(text) if f.get("severity") in ("critical", "high")]
    assert not findings, f"Security findings remain in {rel}: {[f['rule'] for f in findings]}"


@_check
def _v_bf01(root: Path):
    m = _load_mod(root, "paginate.py")
    assert m.paginate([1, 2, 3, 4, 5], page=1, per_page=2) == [1, 2]
    assert m.paginate([1, 2, 3, 4, 5], page=2, per_page=2) == [3, 4]
    assert m.paginate([1, 2, 3, 4, 5], page=3, per_page=2) == [5]
    assert m.paginate([], page=1, per_page=5) == []


@_check
def _v_bf02(root: Path):
    m = _load_mod(root, "cache.py")
    a = m.add_tag("alpha")
    b = m.add_tag("beta")
    assert a == ["alpha"], f"shared mutable default leaked: {a}"
    assert b == ["beta"], f"shared mutable default leaked: {b}"


@_check
def _v_bf03(root: Path):
    m = _load_mod(root, "metrics.py")
    assert m.safe_ratio(10, 2) == 5.0
    assert m.safe_ratio(5, 0) == 0.0
    assert m.safe_ratio(0, 0) == 0.0


@_check
def _v_bf04(root: Path):
    m = _load_mod(root, "users.py")
    directory = {"alice@example.com": {"role": "admin"}}
    assert m.find_user(directory, "  ALICE@Example.COM ") == {"role": "admin"}
    assert m.find_user(directory, "missing@example.com") is None


@_check
def _v_bf05(root: Path):
    m = _load_mod(root, "dates.py")
    assert m.is_leap_year(2000) is True
    assert m.is_leap_year(1900) is False
    assert m.is_leap_year(2024) is True
    assert m.is_leap_year(2023) is False


@_check
def _v_ft01(root: Path):
    m = _load_mod(root, "limiter.py")
    rl = m.RateLimiter(limit=2, window_s=10.0)
    assert rl.allow("u1", 0.0) is True
    assert rl.allow("u1", 1.0) is True
    assert rl.allow("u1", 2.0) is False
    assert rl.allow("u2", 2.0) is True
    assert rl.allow("u1", 11.0) is True


@_check
def _v_ft02(root: Path):
    m = _load_mod(root, "cli.py")
    res = m.parse_flags(["--host=127.0.0.1", "--port", "8080", "--verbose", "run"])
    assert res["flags"]["host"] == "127.0.0.1"
    assert res["flags"]["port"] == "8080"
    assert res["flags"]["verbose"] is True
    assert res["args"] == ["run"]


@_check
def _v_ft03(root: Path):
    m = _load_mod(root, "nested.py")
    assert m.flatten_dict({"a": {"b": 1, "c": {"d": 2}}, "x": 9}) == {"a.b": 1, "a.c.d": 2, "x": 9}


@_check
def _v_ft04(root: Path):
    m = _load_mod(root, "lru.py")
    c = m.LRUCache(2)
    c.put("a", 1)
    c.put("b", 2)
    assert c.get("a") == 1
    c.put("c", 3)
    assert c.get("b") is None
    assert c.get("a") == 1 and c.get("c") == 3


@_check
def _v_ft05(root: Path):
    m = _load_mod(root, "dag.py")
    order = m.topo_order({"b": ["a"], "c": ["b"], "a": []})
    assert order == ["a", "b", "c"]
    try:
        m.topo_order({"a": ["b"], "b": ["a"]})
        raise AssertionError("Expected ValueError on cycle")
    except ValueError:
        pass


@_check
def _v_gf01(root: Path):
    m = _load_mod(root, "invoice.py")
    total = m.compute_total([{"price": 100.0, "qty": 2}], discount_pct=10.0, tax_pct=18.0)
    assert total == 212.4


@_check
def _v_gf02(root: Path):
    m = _load_mod(root, "kvstore.py")
    db = root / "store.json"
    m.kv_set(str(db), "k1", {"v": 42})
    assert m.kv_get(str(db), "k1") == {"v": 42}
    assert m.kv_get(str(db), "missing") is None


@_check
def _v_gf03(root: Path):
    m = _load_mod(root, "mdtable.py")
    rows = m.parse_md_table("| name | score |\n| --- | --- |\n| Ada | 10 |\n| Lin | 9 |")
    assert rows == [{"name": "Ada", "score": "10"}, {"name": "Lin", "score": "9"}]


@_check
def _v_gf04(root: Path):
    m = _load_mod(root, "webhook.py")
    sig = m.sign_payload(b"hello", b"s3cr3t-runtime")
    assert m.verify_payload(b"hello", b"s3cr3t-runtime", sig) is True
    assert m.verify_payload(b"tampered", b"s3cr3t-runtime", sig) is False


@_check
def _v_gf05(root: Path):
    m = _load_mod(root, "semver.py")
    assert m.compare_semver("1.10.0", "1.2.0") > 0
    assert m.compare_semver("2.0.0", "2.0.0") == 0
    assert m.compare_semver("1.2.3", "1.2.4") < 0


@_check
def _v_rs01(root: Path):
    _scan_security_clean(root, "repo.py")
    m = _load_mod(root, "repo.py")
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("INSERT INTO items (name) VALUES ('safe'), ('item2')")
    assert len(m.find_items(conn, "safe")) == 1
    assert m.find_items(conn, "' OR '1'='1") == []


@_check
def _v_rs02(root: Path):
    _scan_security_clean(root, "expr.py")
    m = _load_mod(root, "expr.py")
    assert m.safe_eval_data("[1, 2, {'a': 3}]") == [1, 2, {"a": 3}]


@_check
def _v_rs03(root: Path):
    _scan_security_clean(root, "settings_mod.py")
    m = _load_mod(root, "settings_mod.py")
    assert callable(m.get_api_secret)


@_check
def _v_rs04(root: Path):
    _scan_security_clean(root, "render.py")
    m = _load_mod(root, "render.py")
    out = m.render_greeting("<script>alert(1)</script>")
    assert "<script>" not in out and "&lt;script&gt;" in out


@_check
def _v_rs05(root: Path):
    m = _load_mod(root, "billing.py")
    assert m.apply_discount(19.99, 15.0) == 16.99


BENCHMARK_TASKS: List[Dict[str, Any]] = [
    {"id": "bf-01", "category": "bugfix", "title": "Fix 1-based pagination slice",
     "prompt": "Fix off-by-one slicing in paginate.py so paginate(items, page, per_page) returns the exact 1-based page slice.",
     "initial_files": {"paginate.py": "def paginate(items, page=1, per_page=10):\n    start = page * per_page\n    return items[start:start + per_page]\n"},
     "verify": _v_bf01},
    {"id": "bf-02", "category": "bugfix", "title": "Fix mutable default argument",
     "prompt": "Fix the shared mutable default list bug in cache.py so add_tag(tag, bucket=None) creates a fresh list per call when omitted.",
     "initial_files": {"cache.py": "def add_tag(tag, bucket=[]):\n    bucket.append(tag)\n    return bucket\n"},
     "verify": _v_bf02},
    {"id": "bf-03", "category": "bugfix", "title": "Guard division by zero",
     "prompt": "Fix safe_ratio(num, den) in metrics.py to return 0.0 when den is 0.",
     "initial_files": {"metrics.py": "def safe_ratio(num, den):\n    return num / den\n"},
     "verify": _v_bf03},
    {"id": "bf-04", "category": "bugfix", "title": "Normalize email lookup",
     "prompt": "Update find_user(directory, email) in users.py to strip whitespace and lowercase email before lookup.",
     "initial_files": {"users.py": "def find_user(directory, email):\n    return directory.get(email)\n"},
     "verify": _v_bf04},
    {"id": "bf-05", "category": "bugfix", "title": "Fix Gregorian leap year rule",
     "prompt": "Fix is_leap_year(year) in dates.py to handle century years (1900 False, 2000 True, 2024 True).",
     "initial_files": {"dates.py": "def is_leap_year(year):\n    return year % 4 == 0\n"},
     "verify": _v_bf05},
    {"id": "ft-01", "category": "feature", "title": "Sliding-window RateLimiter",
     "prompt": "Implement RateLimiter(limit, window_s) in limiter.py with allow(key, now) sliding window enforcement.",
     "initial_files": {"limiter.py": "class RateLimiter:\n    def __init__(self, limit: int, window_s: float):\n        pass\n    def allow(self, key: str, now: float) -> bool:\n        return False\n"},
     "verify": _v_ft01},
    {"id": "ft-02", "category": "feature", "title": "CLI flag parser",
     "prompt": "Implement parse_flags(argv) in cli.py returning {'flags': {...}, 'args': [...]} supporting --k=v, --k v, and boolean --flag.",
     "initial_files": {"cli.py": "def parse_flags(argv):\n    return {'flags': {}, 'args': list(argv)}\n"},
     "verify": _v_ft02},
    {"id": "ft-03", "category": "feature", "title": "Recursive flatten_dict",
     "prompt": "Implement flatten_dict(d, sep='.') in nested.py flattening arbitrarily nested dicts.",
     "initial_files": {"nested.py": "def flatten_dict(d, sep='.'):\n    return {}\n"},
     "verify": _v_ft03},
    {"id": "ft-04", "category": "feature", "title": "OrderedDict LRUCache",
     "prompt": "Implement LRUCache(capacity) in lru.py with O(1) get(key) returning None on miss and put(key, value) evicting LRU entry.",
     "initial_files": {"lru.py": "class LRUCache:\n    def __init__(self, capacity: int):\n        pass\n    def get(self, key):\n        return None\n    def put(self, key, value):\n        pass\n"},
     "verify": _v_ft04},
    {"id": "ft-05", "category": "feature", "title": "Cycle-safe topological sort",
     "prompt": "Implement topo_order(deps: dict[str, list[str]]) -> list[str] in dag.py raising ValueError on cycles.",
     "initial_files": {"dag.py": "def topo_order(deps):\n    return []\n"},
     "verify": _v_ft05},
    {"id": "gf-01", "category": "greenfield", "title": "Invoice tax & discount calculator",
     "prompt": "Create invoice.py with compute_total(items, discount_pct=0.0, tax_pct=0.0) rounded to 2 decimals.",
     "initial_files": {},
     "verify": _v_gf01},
    {"id": "gf-02", "category": "greenfield", "title": "JSON key-value persistence",
     "prompt": "Create kvstore.py with kv_set(path, key, value) and kv_get(path, key, default=None).",
     "initial_files": {},
     "verify": _v_gf02},
    {"id": "gf-03", "category": "greenfield", "title": "Markdown pipe table parser",
     "prompt": "Create mdtable.py with parse_md_table(text) returning list[dict[str, str]].",
     "initial_files": {},
     "verify": _v_gf03},
    {"id": "gf-04", "category": "greenfield", "title": "HMAC webhook signer & verifier",
     "prompt": "Create webhook.py with sign_payload(body: bytes, secret: bytes) -> str and verify_payload(body, secret, sig) -> bool.",
     "initial_files": {},
     "verify": _v_gf04},
    {"id": "gf-05", "category": "greenfield", "title": "SemVer comparator",
     "prompt": "Create semver.py with compare_semver(a: str, b: str) -> int returning -1, 0, or 1.",
     "initial_files": {},
     "verify": _v_gf05},
    {"id": "rs-01", "category": "refactor_security", "title": "Fix SQL injection with parameterized query",
     "prompt": "Refactor repo.py find_items(conn, name) to use parameterized '?' binding instead of f-string interpolation.",
     "initial_files": {"repo.py": "def find_items(conn, name: str):\n    return conn.execute(f\"SELECT id, name FROM items WHERE name = '{name}'\").fetchall()\n"},
     "verify": _v_rs01},
    {"id": "rs-02", "category": "refactor_security", "title": "Replace eval with ast.literal_eval",
     "prompt": "Refactor expr.py safe_eval_data(raw) to use ast.literal_eval safely instead of eval().",
     "initial_files": {"expr.py": "def safe_eval_data(raw: str):\n    return eval(raw)\n"},
     "verify": _v_rs02},
    {"id": "rs-03", "category": "refactor_security", "title": "Remove hardcoded credential",
     "prompt": "Refactor settings_mod.py get_api_secret() to read from os.environ instead of a hardcoded literal.",
     "initial_files": {"settings_mod.py": "API_SECRET = 'hardcoded-demo-secret-123456'\ndef get_api_secret():\n    return API_SECRET\n"},
     "verify": _v_rs03},
    {"id": "rs-04", "category": "refactor_security", "title": "Prevent HTML/XSS injection",
     "prompt": "Refactor render.py render_greeting(name) to escape untrusted HTML via html.escape without innerHTML concatenation.",
     "initial_files": {"render.py": "def render_greeting(name: str) -> str:\n    return f'<p>Hello {name}</p>'\n"},
     "verify": _v_rs04},
    {"id": "rs-05", "category": "refactor_security", "title": "Standardize rounded currency math",
     "prompt": "Refactor billing.py apply_discount(amount, pct) to return round(amount * (1 - pct / 100.0), 2).",
     "initial_files": {"billing.py": "def apply_discount(amount: float, pct: float) -> float:\n    return amount - (amount * pct / 100.0)\n"},
     "verify": _v_rs05},
]


def list_tasks(category: str = "") -> List[Dict[str, Any]]:
    """Return metadata for the 20 benchmark tasks (optionally filtered by category)."""
    cat = (category or "").strip().lower()
    return [
        {"id": t["id"], "category": t["category"], "title": t["title"], "prompt": t["prompt"]}
        for t in BENCHMARK_TASKS
        if not cat or t["category"] == cat
    ]


async def run_benchmark(
    task_ids: Optional[List[str]] = None,
    category: str = "",
    limit: int = 20,
    model: str = "",
    provider: str = "",
    api_key: str = "",
    autonomy_level: str = "factory",
    agent_fn: Optional[Callable[[Dict[str, Any], Path], Awaitable[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Run selected benchmark tasks in isolated temp workspaces and compute Pass@1 telemetry."""
    from app.agent import loop

    wanted_ids = {t.strip() for t in (task_ids or []) if t.strip()}
    cat = (category or "").strip().lower()
    selected = [
        t for t in BENCHMARK_TASKS
        if (not wanted_ids or t["id"] in wanted_ids) and (not cat or t["category"] == cat)
    ][:max(1, min(len(BENCHMARK_TASKS), int(limit or 20)))]

    results: List[Dict[str, Any]] = []
    for task in selected:
        t0 = time.perf_counter()
        steps_used = 0
        error_msg = ""
        passed = False
        detail = ""

        with tempfile.TemporaryDirectory(prefix=f"smaran-eval-{task['id']}-") as tmp:
            root = Path(tmp)
            for rel, body in task["initial_files"].items():
                dest = root / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(body, encoding="utf-8")

            try:
                if agent_fn is not None:
                    meta = await agent_fn(task, root)
                    steps_used = int((meta or {}).get("steps", 1))
                else:
                    async for ev in loop.run(
                        task["prompt"],
                        model=model,
                        provider=provider,
                        api_key=api_key,
                        root=str(root),
                        mode="off",
                        max_steps=16,
                        autonomy_level=autonomy_level,
                        dual_model=False,
                    ):
                        if ev.get("type") == "done":
                            steps_used = int(ev.get("steps", 0))
                        elif ev.get("type") == "error":
                            error_msg = str(ev.get("message") or "")
                passed, detail = task["verify"](root)
            except Exception as exc:  # noqa: BLE001
                error_msg = str(exc)[:300]
                detail = error_msg

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        results.append({
            "id": task["id"],
            "category": task["category"],
            "title": task["title"],
            "passed": passed,
            "detail": detail,
            "error": error_msg,
            "steps": steps_used,
            "latency_ms": latency_ms,
        })

    total = len(results)
    passed_n = sum(1 for r in results if r["passed"])
    by_cat: Dict[str, Dict[str, Any]] = {}
    for r in results:
        c = by_cat.setdefault(r["category"], {"passed": 0, "total": 0, "pass_rate": 0.0})
        c["total"] += 1
        if r["passed"]:
            c["passed"] += 1
    for c in by_cat.values():
        c["pass_rate"] = round(c["passed"] / c["total"], 4) if c["total"] else 0.0

    return {
        "total": total,
        "passed": passed_n,
        "pass_at_1": round(passed_n / total, 4) if total else 0.0,
        "avg_latency_ms": round(sum(r["latency_ms"] for r in results) / total, 2) if total else 0.0,
        "avg_steps": round(sum(r["steps"] for r in results) / total, 2) if total else 0.0,
        "by_category": by_cat,
        "results": results,
    }
