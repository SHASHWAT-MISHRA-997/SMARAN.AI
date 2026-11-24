"""Comprehensive 8-layer enterprise tests for SMARAN.AI Coding Agent."""
from __future__ import annotations

import asyncio
import http.server
import json
import os
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app import agent_steer, jobs  # noqa: E402
from app.agent import (  # noqa: E402
    blueprints,
    checkpoints,
    docker_sandbox,
    eval_harness,
    loop as agent_loop,
    processes,
    routes as agent_routes,
    safety,
    sandbox,
    tools as toolbox,
    worktree,
)
from app.companion import get_current_user_dep  # noqa: E402
from app.mcp import routes as mcp_routes  # noqa: E402
from app.orchestrator.graph import GraphError, Task, TaskGraph, build_graph  # noqa: E402
from app.orchestrator.prompts import parse_plan  # noqa: E402
from app.orchestrator.routing import Candidate, ROLE_CAPABILITY, Router  # noqa: E402
from app.orchestrator.run import FileStore, Run, RunConfig  # noqa: E402


@pytest.fixture(autouse=True)
def _isolated_data_dir(tmp_path, monkeypatch):
    data_dir = tmp_path / "smaran_data"
    data_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(checkpoints.settings, "DATA_DIR", str(data_dir))
    monkeypatch.setattr(worktree.settings, "DATA_DIR", str(data_dir))
    monkeypatch.setattr(safety.settings, "DATA_DIR", str(data_dir))


def _ws(tmp_path: Path):
    ws_dir = tmp_path / "repo"
    ws_dir.mkdir(parents=True, exist_ok=True)
    return toolbox.workspace_for(str(ws_dir)), ws_dir


def _api_client() -> TestClient:
    app = FastAPI()
    app.include_router(agent_routes.router)
    app.include_router(mcp_routes.router)
    app.dependency_overrides[get_current_user_dep] = lambda: SimpleNamespace(id="test-user")
    return TestClient(app)


# ── Layer 1: Dual-Model Plan -> Execute -> 2-Strike Hand-Back -> Security Gate ────

def test_parse_tool_calls_and_compact_messages():
    reply = (
        'Inspecting files.\n'
        '<tool_call name="read_file"><path>a.py</path><start_line>1</start_line></tool_call>\n'
        '<tool_call name="glob_files"><pattern>**/*.py</pattern></tool_call>'
    )
    calls = agent_loop.parse_tool_calls(reply, limit=4)
    assert len(calls) == 2
    assert calls[0]["name"] == "read_file"
    assert calls[1]["name"] == "glob_files"

    long_msgs = [
        {"role": "system", "content": "sys"},
        {"role": "user", "content": "Build it"},
    ]
    for i in range(18):
        long_msgs.append({"role": "assistant" if i % 2 else "user", "content": f"Step {i}: " + ("x" * 6000)})
    compacted, saved = agent_loop._compact_messages(
        long_msgs,
        keep_recent=6,
        max_chars=25_000,
        todos=[{"id": "1", "title": "API", "status": "done"}],
        touched_files=["app.py"],
    )
    assert saved > 0
    assert len(compacted) == 9
    assert "COMPACTED RUN STATE" in compacted[2]["content"]
    assert "app.py" in compacted[2]["content"]
    assert "Checklist (1/1 done)" in compacted[2]["content"]


def test_dual_model_plan_two_strike_handback_and_security_gate(tmp_path, monkeypatch):
    ws, root = _ws(tmp_path)
    seq = {"n": 0}

    async def fake_ask_role(messages, role="executor", **kwargs):
        seq["n"] += 1
        idx = seq["n"]
        if role == "planner" and idx == 1:
            return "Architecture: 1) Check files, 2) Write app.py safely, 3) Run diagnostics."
        if role == "planner":
            return "Planner revision: write safe app.py using ast.literal_eval rather than eval."
        if idx == 2:
            return '<tool_call name="read_file"><path>missing1.py</path></tool_call>'
        if idx == 3:
            return '<tool_call name="read_file"><path>missing2.py</path></tool_call>'
        if idx == 5:
            return '<tool_call name="write_file"><path>app.py</path><content>def run(s):\n    return eval(s)\n</content></tool_call>'
        if idx == 6:
            return "Wrote initial app.py."
        if idx == 7:
            return '<tool_call name="write_file"><path>app.py</path><content>import ast\ndef run(s):\n    return ast.literal_eval(s)\n</content></tool_call>'
        if idx == 8:
            return '<tool_call name="diagnostics"></tool_call>'
        return "Completed safely and verified."

    monkeypatch.setattr(agent_loop, "_ask_role", fake_ask_role)

    async def _collect():
        evs = []
        async for ev in agent_loop.run(
            "Build safe parser in app.py",
            model="test-exec",
            root=str(root),
            mode="off",
            run_id="RunTest12345",
            autonomy_level="factory",
            dual_model=True,
        ):
            evs.append(ev)
        return evs

    events = asyncio.run(_collect())
    types = [e["type"] for e in events]
    assert "plan" in types
    assert "replan" in types
    sec_events = [e for e in events if e["type"] == "security_review"]
    assert len(sec_events) >= 2
    assert sec_events[0]["passed"] is False
    assert sec_events[-1]["passed"] is True
    assert any(e["type"] == "done" for e in events)


# ── Layer 2: Deep Codebase Intelligence (AST call-graph, glob, grep, diagnostics) ─

def test_codebase_intelligence_tools_and_diagnostics(tmp_path):
    ws, root = _ws(tmp_path)
    (root / "src").mkdir()
    (root / "src" / "helper.py").write_text("def clean_val(x):\n    return str(x).strip()\n", encoding="utf-8")
    (root / "src" / "service.py").write_text(
        "import json\nfrom .helper import clean_val\n\nclass UserRepo:\n    def get_name(self, raw):\n        return clean_val(raw)\n\ndef process(raw):\n    return clean_val(json.dumps({'v': raw}))\n",
        encoding="utf-8",
    )
    (root / "src" / "ui.js").write_text("import { api } from './api';\nexport function renderCard() {\n  return api();\n}\n", encoding="utf-8")

    sliced = toolbox.read_file(ws, "src/service.py", start_line="4", end_line="6")
    assert "4  class UserRepo:" in sliced
    assert "Showing lines 4-6" in sliced

    globs = toolbox.glob_files(ws, "**/*.py")
    assert "src/service.py" in globs and "src/ui.js" not in globs

    rmap = toolbox.repo_map(ws)
    assert "imports:" in rmap
    assert "def process(raw) -> calls: clean_val, dumps" in rmap
    assert "fn renderCard -> calls: api" in rmap

    grep_ok = toolbox.grep_regex(ws, r"def\s+process", file_pattern="*.py", context_lines="1")
    assert "src/service.py" in grep_ok and "def process" in grep_ok
    assert "Invalid regex" in toolbox.grep_regex(ws, "[unclosed")

    clean_diag = toolbox.diagnostics(ws)
    assert "No syntax or diagnostic issues found" in clean_diag

    (root / "broken.py").write_text("def broken(:\n    pass\n", encoding="utf-8")
    bad_diag = toolbox.diagnostics(ws)
    assert "Found diagnostic issues" in bad_diag and "broken.py" in bad_diag


# ── Layer 3: Processes stdin, Worktrees, Docker fallback, Checkpoints Undo ──────

def test_interactive_process_stdin_and_stop(tmp_path):
    ws, root = _ws(tmp_path)
    cmd = f'"{sys.executable}" -u -c "import sys; print(\'READY\'); sys.stdout.flush(); line = sys.stdin.readline().strip(); print(\'ECHO:\' + line); sys.stdout.flush()"'
    started = processes.start(cmd, str(root))
    pid = started["id"]
    try:
        for _ in range(25):
            if "READY" in processes.read(pid)["output"]:
                break
            time.sleep(0.1)
        out = toolbox.read_process(ws, str(pid), stdin="hello-smaran")
        for _ in range(15):
            if "ECHO:hello-smaran" in out:
                break
            time.sleep(0.1)
            out = toolbox.read_process(ws, str(pid))
        assert "ECHO:hello-smaran" in out
    finally:
        processes.stop(pid)


def test_git_worktree_lifecycle_and_docker_fallback(tmp_path):
    repo = tmp_path / "gitproj"
    repo.mkdir()
    subprocess.run(["git", "init"], cwd=str(repo), check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.email", "t@smaran.local"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.name", "Tester"], check=True, capture_output=True)
    (repo / "README.md").write_text("init\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-m", "init"], check=True, capture_output=True)

    assert worktree.is_git_repo(str(repo)) is True
    wt = worktree.create_worktree(str(repo), name="feature-auth")
    (Path(wt["path"]) / "auth.py").write_text("def ok(): return True\n", encoding="utf-8")
    st = worktree.worktree_status(str(repo), wt["id"])
    assert any("auth.py" in f for f in st["dirty_files"])
    assert len(worktree.list_worktrees(str(repo))) == 1

    merged = worktree.merge_worktree(str(repo), wt["id"], cleanup=True)
    assert merged["merged"] is True
    assert (repo / "auth.py").is_file()
    assert worktree.list_worktrees(str(repo)) == []

    # Docker sandbox mode cleanly falls back when daemon is absent/forced off
    orig_avail = docker_sandbox.docker_available
    docker_sandbox.docker_available = lambda: (False, "no daemon in unit test")
    try:
        sb = sandbox.Sandbox(sandbox.SandboxConfig(mode=sandbox.SandboxMode.DOCKER))
        res = sb.run_command(f'"{sys.executable}" -c "print(7*6)"', cwd=str(repo))
        assert res.returncode == 0 and "42" in res.stdout
    finally:
        docker_sandbox.docker_available = orig_avail


# ── Layer 4: Swarm Orchestrator Roles + Security Consolidation + Parallel Worktrees ─

def test_swarm_orchestrator_roles_and_security_downgrade():
    plan_json = json.dumps({
        "tasks": [
            {"id": "arch", "title": "Architecture", "role": "architect", "instruction": "Design system", "scopes": []},
            {"id": "api", "title": "Backend API", "role": "backend", "instruction": "Write repo.py", "scopes": ["repo.py"], "depends_on": ["arch"]},
            {"id": "qa1", "title": "Tests", "role": "qa", "instruction": "Write tests", "scopes": ["tests/**"], "depends_on": ["api"]},
            {"id": "sec", "title": "Security", "role": "security", "instruction": "Audit", "scopes": [], "depends_on": ["api"]},
            {"id": "rev", "title": "Review", "role": "review", "instruction": "Final review", "scopes": [], "depends_on": ["qa1", "sec"]},
        ]
    })
    parsed = parse_plan(plan_json)
    graph = build_graph(parsed)
    assert len(graph.tasks()) == 5
    assert ROLE_CAPABILITY["architect"] == "reasoning" and ROLE_CAPABILITY["qa"] == "code"

    with pytest.raises(GraphError, match="not one of"):
        TaskGraph([Task(id="bad", title="Bad", role="devops", instruction="x", scopes=["a.py"])])

    class MemStore(FileStore):
        def __init__(self):
            self.files = {}
            self.pending = {}

        def read(self, p):
            return self.files.get(p)

        def propose(self, p, c, s=""):
            cid = f"c{len(self.pending) + 1}"
            self.pending[cid] = (p, c)
            return {"id": cid, "path": p, "summary": s}

        def apply(self, cid):
            p, c = self.pending[cid]
            self.files[p] = c

        def remove(self, p, s=""):
            self.files.pop(p, None)

    async def double_call(messages, candidate, timeout):
        sys_msg = messages[0]["content"]
        if "Director" in sys_msg[:80]:
            return plan_json
        if "You are the reviewer" in sys_msg:
            return '{"verdict": "pass", "summary": "Looks okay.", "problems": []}'
        if "architect specialist" in sys_msg:
            return "Architect notes: split repo and tests."
        if "security specialist" in sys_msg:
            return "<notes>Checked repo.py.</notes>"
        if "qa specialist" in sys_msg:
            return '<file path="tests/test_repo.py">assert True</file><notes>Tests done</notes>'
        return '<file path="repo.py">\ndef q(conn, name):\n    return conn.execute(f"SELECT * FROM t WHERE n={name}")\n</file><notes>API done</notes>'

    async def no_sleep(_):
        return None

    local = Candidate(provider="", model="double", capabilities=["code", "reasoning"])
    run = Run(RunConfig(request="Build API", candidates=[local]), store=MemStore(), router=Router([local], call=double_call, sleep=no_sleep))
    snap = asyncio.run(run.start())
    assert snap["state"] == "done"
    assert snap["review"]["verdict"] == "changes-needed"
    assert any(f["rule"] == "sql-injection" for f in snap["review"]["security_findings"])


# ── Layer 5: Closed-Loop Verify App + SSRF + Cleanup + Headless Browser QA Hook ──

def test_verify_app_live_server_ssrf_and_cleanup(tmp_path):
    ws, root = _ws(tmp_path)
    assert "Refused" in toolbox.verify_app(ws, url="https://example.com")
    assert "Refused" in toolbox.verify_app(ws, url="http://127.0.0.1:3003/health")

    class _Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<title>VerifyOK</title>Server Running")

        def log_message(self, *args):
            pass

    srv = socketserver.TCPServer(("127.0.0.1", 0), _Handler)
    port = srv.server_address[1]
    srv.server_close()

    app_py = root / "srv.py"
    app_py.write_text(
        "import http.server, socketserver\n"
        "class H(http.server.BaseHTTPRequestHandler):\n"
        "    def do_GET(self):\n"
        "        self.send_response(200); self.end_headers(); self.wfile.write(b'<title>OK</title>live-ok')\n"
        "    def log_message(self, *a): pass\n"
        f"socketserver.TCPServer(('127.0.0.1', {port}), H).serve_forever()\n",
        encoding="utf-8",
    )
    report = toolbox.verify_app(
        ws,
        test_command=f'"{sys.executable}" -c "print(\'TEST_PASS\')"',
        start_command=f'"{sys.executable}" srv.py',
        url=f"http://127.0.0.1:{port}/",
        startup_wait="6",
    )
    assert "TESTS: PASS" in report and "TEST_PASS" in report
    assert "HTTP 200" in report and "live-ok" in report
    assert "stopped cleanly" in report


# ── Layer 6: Durable Jobs, Interrupted Recovery, Governance Audit, Steer Routes ──

def test_durable_jobs_audit_log_and_routes(tmp_path):
    # Simulate an interrupted durable job saved from a crashed server
    dfile = jobs._durable_dir() / "job_crashed_1.json"
    dfile.write_text(json.dumps({
        "id": "job_crashed_1",
        "kind": "agent",
        "meta": {"run_id": "run_crash_99", "task": "Build REST API", "root": str(tmp_path)},
        "done": False,
        "error": "",
        "started": time.time() - 30,
        "finished": None,
        "lines": [json.dumps({"type": "tool_call", "name": "write_file", "arguments": {"path": "main.py"}}) + "\n"],
    }), encoding="utf-8")

    listed = jobs.list_durable()
    assert any(j["id"] == "job_crashed_1" and j["interrupted"] and j["resumable"] for j in listed)
    loaded = jobs.get_durable("run_crash_99")
    assert loaded and loaded["interrupted"] is True and loaded["resumable"] is True

    safety.record_audit("run_1", 2, "run_command", "ask", "Custom command", approved=True, note="Go ahead")
    audit = safety.get_audit_log()
    assert audit and audit[0]["tool"] == "run_command" and audit[0]["approved"] is True

    client = _api_client()
    assert client.get("/api/agent/jobs/durable").status_code == 200
    assert client.get("/api/agent/governance/audit").json()["entries"][0]["run_id"] == "run_1"
    assert client.post("/api/agent/runs/r-live/steer", json={"note": "Add tests"}).status_code == 200
    assert agent_steer.take_for_run("r-live") == ["Add tests"]
    assert client.post("/api/agent/runs/r-live/cancel").status_code == 200
    assert agent_steer.is_cancelled("r-live") is True
    agent_steer.clear_run("r-live")


# ── Layer 7: All 8 Production Blueprints + Undo + MCP Presets ─────────────────

def test_all_blueprints_and_mcp_presets(tmp_path):
    ws, root = _ws(tmp_path)
    bps = blueprints.list_blueprints()
    ids = {b["id"] for b in bps}
    assert {"fastapi-react", "nextjs-saas", "python-service", "node-api", "static-web", "postgres-auth-saas", "expo-mobile", "electron-desktop"} <= ids

    run_id = "BpUndoRun001"
    tok = checkpoints.ACTIVE_RUN_ID.set(run_id)
    try:
        out = toolbox.scaffold_project(ws, template="postgres-auth-saas", path="saas", name="DemoSaaS")
        assert "Scaffolded 'postgres-auth-saas'" in out
        assert (root / "saas" / "app" / "main.py").is_file()
        assert (root / "saas" / "Dockerfile").is_file()
        assert (root / "saas" / ".github" / "workflows" / "ci.yml").is_file()
    finally:
        checkpoints.ACTIVE_RUN_ID.reset(tok)

    undo_res = checkpoints.undo(run_id)
    assert len(undo_res["removed"]) >= 8
    assert not (root / "saas" / "app" / "main.py").exists()

    client = _api_client()
    presets = client.get("/api/mcp/presets")
    assert presets.status_code == 200
    preset_ids = {p["id"] for p in presets.json()["presets"]}
    assert {"github", "postgres", "vercel", "netlify", "linear", "slack", "docker"} <= preset_ids


# ── Layer 8: 20-Task SWE-Bench Style Eval Harness ───────────────────────────────

def test_eval_harness_20_tasks_and_routes():
    tasks = eval_harness.list_tasks()
    assert len(tasks) == 20
    cats = {c: len(eval_harness.list_tasks(category=c)) for c in ("bugfix", "feature", "greenfield", "refactor_security")}
    assert cats == {"bugfix": 5, "feature": 5, "greenfield": 5, "refactor_security": 5}

    solutions = {
        "bf-01": {"paginate.py": "def paginate(items, page=1, per_page=10):\n    s = max(0, (page - 1) * per_page)\n    return items[s:s + per_page]\n"},
        "bf-02": {"cache.py": "def add_tag(tag, bucket=None):\n    b = [] if bucket is None else bucket\n    b.append(tag)\n    return b\n"},
        "bf-03": {"metrics.py": "def safe_ratio(num, den):\n    return 0.0 if den == 0 else num / den\n"},
        "bf-04": {"users.py": "def find_user(directory, email):\n    return directory.get((email or '').strip().lower())\n"},
        "bf-05": {"dates.py": "def is_leap_year(year):\n    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)\n"},
        "ft-01": {"limiter.py": "class RateLimiter:\n    def __init__(self, limit, window_s):\n        self.limit = limit; self.window_s = window_s; self.seen = {}\n    def allow(self, key, now):\n        q = [t for t in self.seen.get(key, []) if now - t < self.window_s]\n        if len(q) >= self.limit:\n            self.seen[key] = q; return False\n        q.append(now); self.seen[key] = q; return True\n"},
        "ft-02": {"cli.py": "def parse_flags(argv):\n    flags, args = {}, []\n    i = 0\n    while i < len(argv):\n        a = argv[i]\n        if a.startswith('--') and '=' in a:\n            k, v = a[2:].split('=', 1); flags[k] = v\n        elif a.startswith('--'):\n            k = a[2:]\n            if i + 1 < len(argv) and not argv[i+1].startswith('--') and i + 1 < len(argv) - 1:\n                flags[k] = argv[i+1]; i += 1\n            else:\n                flags[k] = True\n        else:\n            args.append(a)\n        i += 1\n    return {'flags': flags, 'args': args}\n"},
        "ft-03": {"nested.py": "def flatten_dict(d, sep='.'):\n    out = {}\n    for k, v in d.items():\n        if isinstance(v, dict):\n            for sk, sv in flatten_dict(v, sep).items(): out[f'{k}{sep}{sk}'] = sv\n        else:\n            out[str(k)] = v\n    return out\n"},
        "ft-04": {"lru.py": "from collections import OrderedDict\nclass LRUCache:\n    def __init__(self, capacity):\n        self.cap = capacity; self.d = OrderedDict()\n    def get(self, key):\n        if key not in self.d: return None\n        self.d.move_to_end(key); return self.d[key]\n    def put(self, key, value):\n        self.d[key] = value; self.d.move_to_end(key)\n        if len(self.d) > self.cap: self.d.popitem(last=False)\n"},
        "ft-05": {"dag.py": "def topo_order(deps):\n    state, order = {}, []\n    def visit(n):\n        st = state.get(n, 0)\n        if st == 1: raise ValueError('cycle')\n        if st == 2: return\n        state[n] = 1\n        for d in deps.get(n, []): visit(d)\n        state[n] = 2; order.append(n)\n    for k in deps: visit(k)\n    return order\n"},
        "gf-01": {"invoice.py": "def compute_total(items, discount_pct=0.0, tax_pct=0.0):\n    sub = sum(i['price'] * i['qty'] for i in items)\n    sub *= (1.0 - discount_pct / 100.0)\n    return round(sub * (1.0 + tax_pct / 100.0), 2)\n"},
        "gf-02": {"kvstore.py": "import json, os\ndef kv_set(path, key, value):\n    d = json.load(open(path)) if os.path.exists(path) else {}\n    d[key] = value\n    with open(path, 'w') as f: json.dump(d, f)\ndef kv_get(path, key, default=None):\n    return json.load(open(path)).get(key, default) if os.path.exists(path) else default\n"},
        "gf-03": {"mdtable.py": "def parse_md_table(text):\n    lines = [l.strip().strip('|') for l in text.strip().splitlines() if l.strip()]\n    hdr = [c.strip() for c in lines[0].split('|')]\n    return [dict(zip(hdr, [c.strip() for c in ln.split('|')])) for ln in lines[2:]]\n"},
        "gf-04": {"webhook.py": "import hmac, hashlib\ndef sign_payload(body, secret):\n    return hmac.new(secret, body, hashlib.sha256).hexdigest()\ndef verify_payload(body, secret, sig):\n    return hmac.compare_digest(sign_payload(body, secret), sig)\n"},
        "gf-05": {"semver.py": "def compare_semver(a, b):\n    pa = tuple(int(x) for x in a.split('.')); pb = tuple(int(x) for x in b.split('.'))\n    return -1 if pa < pb else (1 if pa > pb else 0)\n"},
        "rs-01": {"repo.py": "def find_items(conn, name: str):\n    return conn.execute('SELECT id, name FROM items WHERE name = ?', (name,)).fetchall()\n"},
        "rs-02": {"expr.py": "import ast\ndef safe_eval_data(raw: str):\n    return ast.literal_eval(raw)\n"},
        "rs-03": {"settings_mod.py": "import os\ndef get_api_secret():\n    return os.environ.get('API_SECRET', '')\n"},
        "rs-04": {"render.py": "import html\ndef render_greeting(name: str) -> str:\n    return f'<p>Hello {html.escape(name)}</p>'\n"},
        "rs-05": {"billing.py": "def apply_discount(amount: float, pct: float) -> float:\n    return round(amount * (1.0 - pct / 100.0), 2)\n"},
    }

    async def deterministic_solver(task, root: Path):
        for rel, body in solutions[task["id"]].items():
            (root / rel).write_text(body, encoding="utf-8")
        return {"steps": 2}

    report = asyncio.run(eval_harness.run_benchmark(limit=20, agent_fn=deterministic_solver))
    assert report["total"] == 20
    assert report["passed"] == 20, [r for r in report["results"] if not r["passed"]]
    assert report["pass_at_1"] == 1.0

    client = _api_client()
    r = client.get("/api/agent/eval/tasks")
    assert r.status_code == 200 and r.json()["total"] == 20
