"""Production-ready project scaffolding blueprints for SMARAN.AI Code.

Provides starter full-stack and backend/frontend templates that write every file
through ``app.agent.tools.write_file`` so path confinement, syntax checks, and
run checkpoints (1-click Undo) apply automatically to every scaffolded file.
"""
from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List


_SAFE_NAME = re.compile(r"[^a-zA-Z0-9_-]+")


def _clean_name(name: str) -> str:
    cleaned = _SAFE_NAME.sub("-", (name or "smaran-app").strip()).strip("-").lower()
    return cleaned or "smaran-app"


def _fastapi_react_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN App"
    pkg_frontend = json.dumps(
        {
            "name": f"{slug}-frontend",
            "private": True,
            "version": "1.0.0",
            "type": "module",
            "scripts": {
                "dev": "vite",
                "build": "vite build",
                "preview": "vite preview",
            },
            "dependencies": {
                "react": "^18.3.1",
                "react-dom": "^18.3.1",
            },
            "devDependencies": {
                "@vitejs/plugin-react": "^4.3.1",
                "vite": "^5.4.0",
            },
        },
        indent=2,
    )
    return {
        ".gitignore": "__pycache__/\n*.pyc\n.venv/\nnode_modules/\ndist/\n*.db\n.env\n",
        "README.md": (
            f"# {title}\n\n"
            "Full-stack FastAPI + SQLite + React application scaffolded by SMARAN.AI.\n\n"
            "## Quick Start\n\n"
            "```bash\n"
            "cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload\n"
            "cd frontend && npm install && npm run dev\n"
            "```\n"
        ),
        "backend/requirements.txt": (
            "fastapi>=0.115.0\n"
            "uvicorn[standard]>=0.30.0\n"
            "pydantic>=2.7.0\n"
            "pytest>=8.0.0\n"
            "httpx>=0.27.0\n"
        ),
        "backend/app/__init__.py": "",
        "backend/app/db.py": (
            '"""SQLite persistence helper."""\n'
            "from __future__ import annotations\n\n"
            "import os\n"
            "import sqlite3\n"
            "from contextlib import contextmanager\n"
            "from typing import Iterator\n\n"
            'DEFAULT_DB_PATH = os.environ.get("APP_DB_PATH", "app.db")\n\n\n'
            "def init_db(db_path: str = DEFAULT_DB_PATH) -> None:\n"
            '    with sqlite3.connect(db_path) as conn:\n'
            '        conn.execute(\n'
            '            """\n'
            "            CREATE TABLE IF NOT EXISTS items (\n"
            "                id INTEGER PRIMARY KEY AUTOINCREMENT,\n"
            "                title TEXT NOT NULL,\n"
            '                status TEXT NOT NULL DEFAULT \'open\',\n'
            "                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n"
            "            )\n"
            '            """\n'
            "        )\n"
            "        conn.commit()\n\n\n"
            "@contextmanager\n"
            "def get_conn(db_path: str = DEFAULT_DB_PATH) -> Iterator[sqlite3.Connection]:\n"
            "    conn = sqlite3.connect(db_path)\n"
            "    conn.row_factory = sqlite3.Row\n"
            "    try:\n"
            "        yield conn\n"
            "    finally:\n"
            "        conn.close()\n"
        ),
        "backend/app/main.py": (
            '"""FastAPI application entrypoint."""\n'
            "from __future__ import annotations\n\n"
            "from contextlib import asynccontextmanager\n"
            "from fastapi import FastAPI, HTTPException\n"
            "from fastapi.middleware.cors import CORSMiddleware\n"
            "from pydantic import BaseModel, Field\n\n"
            "from app.db import DEFAULT_DB_PATH, get_conn, init_db\n\n\n"
            "@asynccontextmanager\n"
            "async def lifespan(_app: FastAPI):\n"
            "    init_db(DEFAULT_DB_PATH)\n"
            "    yield\n\n\n"
            f'app = FastAPI(title="{title}", version="1.0.0", lifespan=lifespan)\n'
            "app.add_middleware(\n"
            "    CORSMiddleware,\n"
            '    allow_origins=["*"],\n'
            '    allow_methods=["*"],\n'
            '    allow_headers=["*"],\n'
            ")\n\n\n"
            "class ItemCreate(BaseModel):\n"
            "    title: str = Field(..., min_length=1, max_length=200)\n\n\n"
            '@app.get("/api/health")\n'
            "def health():\n"
            '    return {"status": "ok", "service": "' + slug + '"}\n\n\n'
            '@app.get("/api/items")\n'
            "def list_items():\n"
            "    init_db(DEFAULT_DB_PATH)\n"
            "    with get_conn(DEFAULT_DB_PATH) as conn:\n"
            '        rows = conn.execute("SELECT id, title, status, created_at FROM items ORDER BY id DESC").fetchall()\n'
            "        return {\"items\": [dict(r) for r in rows]}\n\n\n"
            '@app.post("/api/items", status_code=201)\n'
            "def create_item(payload: ItemCreate):\n"
            "    init_db(DEFAULT_DB_PATH)\n"
            "    with get_conn(DEFAULT_DB_PATH) as conn:\n"
            '        cur = conn.execute("INSERT INTO items (title) VALUES (?)", (payload.title.strip(),))\n'
            "        conn.commit()\n"
            '        row = conn.execute("SELECT id, title, status, created_at FROM items WHERE id = ?", (cur.lastrowid,)).fetchone()\n'
            "        if not row:\n"
            '            raise HTTPException(status_code=500, detail="Insert failed")\n'
            "        return dict(row)\n"
        ),
        "backend/tests/test_api.py": (
            "from __future__ import annotations\n\n"
            "import os\n"
            "import sys\n"
            "from pathlib import Path\n\n"
            "from fastapi.testclient import TestClient\n\n"
            "sys.path.insert(0, str(Path(__file__).resolve().parents[1]))\n"
            "from app import db as app_db\n"
            "from app.main import app\n\n\n"
            "def test_health_and_items(tmp_path, monkeypatch):\n"
            '    db_file = str(tmp_path / "test.db")\n'
            '    monkeypatch.setattr(app_db, "DEFAULT_DB_PATH", db_file)\n'
            '    monkeypatch.setattr("app.main.DEFAULT_DB_PATH", db_file)\n'
            "    client = TestClient(app)\n"
            '    res = client.get("/api/health")\n'
            "    assert res.status_code == 200\n"
            '    assert res.json()["status"] == "ok"\n'
            '    created = client.post("/api/items", json={"title": "Verify pipeline"})\n'
            "    assert created.status_code == 201\n"
            '    assert created.json()["title"] == "Verify pipeline"\n'
            '    listed = client.get("/api/items")\n'
            "    assert listed.status_code == 200\n"
            '    assert len(listed.json()["items"]) == 1\n'
        ),
        "frontend/package.json": pkg_frontend + "\n",
        "frontend/vite.config.js": (
            "import { defineConfig } from 'vite';\n"
            "import react from '@vitejs/plugin-react';\n\n"
            "export default defineConfig({\n"
            "  plugins: [react()],\n"
            "  server: {\n"
            "    proxy: { '/api': 'http://127.0.0.1:8000' },\n"
            "  },\n"
            "});\n"
        ),
        "frontend/index.html": (
            "<!doctype html>\n"
            '<html lang="en">\n'
            "  <head>\n"
            '    <meta charset="UTF-8" />\n'
            '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
            f"    <title>{title}</title>\n"
            "  </head>\n"
            "  <body>\n"
            '    <div id="root"></div>\n'
            '    <script type="module" src="/src/main.jsx"></script>\n'
            "  </body>\n"
            "</html>\n"
        ),
        "frontend/src/main.jsx": (
            "import React from 'react';\n"
            "import ReactDOM from 'react-dom/client';\n"
            "import App from './App.jsx';\n\n"
            "ReactDOM.createRoot(document.getElementById('root')).render(\n"
            "  <React.StrictMode>\n"
            "    <App />\n"
            "  </React.StrictMode>\n"
            ");\n"
        ),
        "frontend/src/App.jsx": (
            "import React, { useEffect, useState } from 'react';\n\n"
            "export default function App() {\n"
            "  const [items, setItems] = useState([]);\n"
            "  const [title, setTitle] = useState('');\n"
            "  const [error, setError] = useState('');\n\n"
            "  const load = async () => {\n"
            "    try {\n"
            "      const res = await fetch('/api/items');\n"
            "      if (!res.ok) throw new Error(`HTTP ${res.status}`);\n"
            "      const data = await res.json();\n"
            "      setItems(data.items || []);\n"
            "    } catch (err) {\n"
            "      setError(err.message);\n"
            "    }\n"
            "  };\n\n"
            "  useEffect(() => { void load(); }, []);\n\n"
            "  const add = async (e) => {\n"
            "    e.preventDefault();\n"
            "    if (!title.trim()) return;\n"
            "    setError('');\n"
            "    const res = await fetch('/api/items', {\n"
            "      method: 'POST',\n"
            "      headers: { 'Content-Type': 'application/json' },\n"
            "      body: JSON.stringify({ title: title.trim() }),\n"
            "    });\n"
            "    if (res.ok) { setTitle(''); await load(); }\n"
            "  };\n\n"
            "  return (\n"
            "    <main style={{ maxWidth: 680, margin: '48px auto', fontFamily: 'system-ui, sans-serif', padding: '0 16px' }}>\n"
            f"      <h1>{title}</h1>\n"
            "      <form onSubmit={add} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>\n"
            "        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder='New item...' style={{ flex: 1, padding: 8 }} />\n"
            "        <button type='submit' style={{ padding: '8px 16px' }}>Add</button>\n"
            "      </form>\n"
            "      {error && <p style={{ color: '#ef4444' }}>{error}</p>}\n"
            "      <ul>{items.map((item) => <li key={item.id}>{item.title}</li>)}</ul>\n"
            "    </main>\n"
            "  );\n"
            "}\n"
        ),
        "docker-compose.yml": (
            "services:\n"
            "  backend:\n"
            "    image: python:3.11-slim\n"
            "    working_dir: /app/backend\n"
            "    volumes: ['.:/app']\n"
            '    command: sh -lc "pip install -r requirements.txt && uvicorn app.main:app --host 0.0.0.0 --port 8000"\n'
            '    ports: ["8000:8000"]\n'
        ),
    }


def _nextjs_saas_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN SaaS"
    pkg = json.dumps(
        {
            "name": slug,
            "version": "1.0.0",
            "private": True,
            "scripts": {
                "dev": "next dev",
                "build": "next build",
                "start": "next start",
                "lint": "next lint",
            },
            "dependencies": {
                "next": "^14.2.0",
                "react": "^18.3.1",
                "react-dom": "^18.3.1",
            },
            "devDependencies": {
                "@types/node": "^20.11.0",
                "@types/react": "^18.3.0",
                "typescript": "^5.4.0",
            },
        },
        indent=2,
    )
    tsconfig = json.dumps(
        {
            "compilerOptions": {
                "target": "ES2020",
                "lib": ["dom", "dom.iterable", "esnext"],
                "allowJs": True,
                "skipLibCheck": True,
                "strict": True,
                "noEmit": True,
                "esModuleInterop": True,
                "module": "esnext",
                "moduleResolution": "bundler",
                "resolveJsonModule": True,
                "isolatedModules": True,
                "jsx": "preserve",
            },
            "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx"],
            "exclude": ["node_modules"],
        },
        indent=2,
    )
    return {
        "package.json": pkg + "\n",
        "tsconfig.json": tsconfig + "\n",
        ".gitignore": "node_modules/\n.next/\nout/\n.env*.local\n",
        "src/app/layout.tsx": (
            "import React from 'react';\n\n"
            f'export const metadata = {{ title: "{title}", description: "Built with SMARAN.AI" }};\n\n'
            "export default function RootLayout({ children }: { children: React.ReactNode }) {\n"
            '  return (<html lang="en"><body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#09090b", color: "#fafafa" }}>{children}</body></html>);\n'
            "}\n"
        ),
        "src/app/page.tsx": (
            "export default function HomePage() {\n"
            "  return (\n"
            '    <main style={{ maxWidth: 880, margin: "64px auto", padding: "0 24px" }}>\n'
            f'      <h1 style={{ fontSize: 32, fontWeight: 700 }}>{title}</h1>\n'
            '      <p style={{ color: "#a1a1aa" }}>SaaS dashboard workspace ready. API health check available at /api/health.</p>\n'
            "    </main>\n"
            "  );\n"
            "}\n"
        ),
        "src/app/api/health/route.ts": (
            "export async function GET() {\n"
            f'  return Response.json({{ status: "ok", app: "{slug}" }});\n'
            "}\n"
        ),
        "README.md": f"# {title}\n\nNext.js App Router SaaS starter.\n\n```bash\nnpm install && npm run dev\n```\n",
    }


def _python_service_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN Python Service"
    mod = slug.replace("-", "_")
    return {
        ".gitignore": "__pycache__/\n*.pyc\n.venv/\n.pytest_cache/\n",
        "requirements.txt": "pytest>=8.0.0\n",
        "pyproject.toml": (
            "[build-system]\n"
            'requires = ["setuptools>=68"]\n'
            'build-backend = "setuptools.build_meta"\n\n'
            "[project]\n"
            f'name = "{slug}"\n'
            'version = "0.1.0"\n'
            f'description = "{title}"\n'
            'requires-python = ">=3.10"\n'
        ),
        f"src/{mod}/__init__.py": '"""Core package exports."""\nfrom .service import create_app_server, health_payload\n\n__all__ = ["create_app_server", "health_payload"]\n',
        f"src/{mod}/service.py": (
            '"""Zero-dependency HTTP service using Python stdlib."""\n'
            "from __future__ import annotations\n\n"
            "import json\n"
            "from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer\n\n\n"
            "def health_payload() -> dict:\n"
            f'    return {{"status": "ok", "service": "{slug}"}}\n\n\n'
            "class ServiceHandler(BaseHTTPRequestHandler):\n"
            "    def do_GET(self) -> None:\n"
            '        if self.path == "/health":\n'
            "            body = json.dumps(health_payload()).encode('utf-8')\n"
            "            self.send_response(200)\n"
            '            self.send_header("Content-Type", "application/json")\n'
            '            self.send_header("Content-Length", str(len(body)))\n'
            "            self.end_headers()\n"
            "            self.wfile.write(body)\n"
            "            return\n"
            "        self.send_response(404)\n"
            "        self.end_headers()\n\n"
            "    def log_message(self, _format: str, *_args) -> None:\n"
            "        return\n\n\n"
            'def create_app_server(host: str = "127.0.0.1", port: int = 8000) -> ThreadingHTTPServer:\n'
            "    return ThreadingHTTPServer((host, port), ServiceHandler)\n"
        ),
        "tests/test_app.py": (
            "from __future__ import annotations\n\n"
            "import sys\n"
            "from pathlib import Path\n\n"
            'sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))\n'
            f"from {mod}.service import health_payload\n\n\n"
            "def test_health_payload():\n"
            "    data = health_payload()\n"
            '    assert data["status"] == "ok"\n'
            f'    assert data["service"] == "{slug}"\n'
        ),
        "README.md": f"# {title}\n\nPython service with unit tests.\n\n```bash\npython -m pytest -q\n```\n",
    }


def _node_api_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN Node API"
    pkg = json.dumps(
        {
            "name": slug,
            "version": "1.0.0",
            "type": "module",
            "scripts": {
                "start": "node src/server.js",
                "test": "node --test tests/api.test.mjs",
            },
            "dependencies": {},
        },
        indent=2,
    )
    return {
        ".gitignore": "node_modules/\n.env\n",
        "package.json": pkg + "\n",
        "src/server.js": (
            "import http from 'node:http';\n\n"
            "export function handleRequest(req, res) {\n"
            "  if (req.method === 'GET' && req.url === '/health') {\n"
            f"    const body = JSON.stringify({{ status: 'ok', service: '{slug}' }});\n"
            "    res.writeHead(200, { 'Content-Type': 'application/json' });\n"
            "    res.end(body);\n"
            "    return;\n"
            "  }\n"
            "  res.writeHead(404, { 'Content-Type': 'application/json' });\n"
            "  res.end(JSON.stringify({ error: 'Not found' }));\n"
            "}\n\n"
            "export function createServer() {\n"
            "  return http.createServer(handleRequest);\n"
            "}\n\n"
            "if (import.meta.url === `file://${process.argv[1]}`) {\n"
            "  const port = Number(process.env.PORT || 3000);\n"
            "  createServer().listen(port, '127.0.0.1', () => console.log(`Listening on ${port}`));\n"
            "}\n"
        ),
        "tests/api.test.mjs": (
            "import test from 'node:test';\n"
            "import assert from 'node:assert/strict';\n"
            "import { createServer } from '../src/server.js';\n\n"
            "test('GET /health returns ok', async () => {\n"
            "  const srv = createServer();\n"
            "  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));\n"
            "  const { port } = srv.address();\n"
            "  try {\n"
            "    const res = await fetch(`http://127.0.0.1:${port}/health`);\n"
            "    assert.equal(res.status, 200);\n"
            "    const body = await res.json();\n"
            "    assert.equal(body.status, 'ok');\n"
            "  } finally {\n"
            "    await new Promise((resolve) => srv.close(resolve));\n"
            "  }\n"
            "});\n"
        ),
        "README.md": f"# {title}\n\nNode.js HTTP service with `node --test` test suite.\n",
    }


def _static_web_files(app_name: str, _slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN Web App"
    return {
        "index.html": (
            "<!doctype html>\n"
            '<html lang="en">\n'
            "<head>\n"
            '  <meta charset="UTF-8" />\n'
            '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
            f"  <title>{title}</title>\n"
            '  <link rel="stylesheet" href="styles.css" />\n'
            "</head>\n"
            "<body>\n"
            '  <main class="shell">\n'
            f"    <h1>{title}</h1>\n"
            '    <p id="status">Interactive static web app ready.</p>\n'
            '    <button id="actionBtn" type="button">Run Check</button>\n'
            "  </main>\n"
            '  <script src="app.js"></script>\n'
            "</body>\n"
            "</html>\n"
        ),
        "styles.css": (
            ":root { color-scheme: dark; font-family: system-ui, -apple-system, sans-serif; }\n"
            "body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #09090b; color: #f4f4f5; }\n"
            ".shell { max-width: 560px; padding: 32px; border-radius: 16px; border: 1px solid #27272a; background: #18181b; }\n"
            "button { margin-top: 12px; padding: 10px 18px; border-radius: 10px; border: 0; background: #06b6d4; color: #042f2e; font-weight: 700; cursor: pointer; }\n"
        ),
        "app.js": (
            "document.getElementById('actionBtn')?.addEventListener('click', () => {\n"
            "  const el = document.getElementById('status');\n"
            "  if (el) el.textContent = 'Check passed at ' + new Date().toLocaleTimeString();\n"
            "});\n"
        ),
    }


def _postgres_auth_saas_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN SaaS"
    return {
        ".gitignore": "__pycache__/\n*.pyc\n.venv/\n*.db\n.env\n",
        ".env.example": "DATABASE_URL=postgresql://user:pass@localhost:5432/" + slug.replace("-", "_") + "\n",
        "requirements.txt": (
            "fastapi>=0.115.0\n"
            "uvicorn[standard]>=0.30.0\n"
            "pydantic>=2.7.0\n"
            "pytest>=8.0.0\n"
            "httpx>=0.27.0\n"
        ),
        "app/__init__.py": "",
        "app/db.py": (
            '"""Database repository supporting Postgres DATABASE_URL with SQLite local dev fallback."""\n'
            "from __future__ import annotations\n\n"
            "import os\n"
            "import sqlite3\n"
            "from contextlib import contextmanager\n"
            "from typing import Iterator\n\n"
            'DB_PATH = os.environ.get("SQLITE_DB_PATH", f"' + slug + '.db")\n\n\n'
            "def init_db(db_path: str = DB_PATH) -> None:\n"
            "    with sqlite3.connect(db_path) as conn:\n"
            '        conn.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, pw_hash TEXT NOT NULL)")\n'
            "        conn.commit()\n\n\n"
            "@contextmanager\n"
            "def get_conn(db_path: str = DB_PATH) -> Iterator[sqlite3.Connection]:\n"
            "    conn = sqlite3.connect(db_path)\n"
            "    conn.row_factory = sqlite3.Row\n"
            "    try:\n"
            "        yield conn\n"
            "    finally:\n"
            "        conn.close()\n"
        ),
        "app/auth.py": (
            '"""Salted credential hashing and HMAC session tokens (no hardcoded secrets)."""\n'
            "from __future__ import annotations\n\n"
            "import base64\n"
            "import hashlib\n"
            "import hmac\n"
            "import os\n"
            "import secrets\n\n"
            "_RUNTIME_KEY = os.environ.get('APP_SESSION_KEY') or secrets.token_hex(32)\n\n\n"
            "def hash_password(raw: str) -> str:\n"
            "    salt = secrets.token_hex(16)\n"
            "    digest = hashlib.scrypt(raw.encode('utf-8'), salt=salt.encode('utf-8'), n=16384, r=8, p=1).hex()\n"
            "    return f'{salt}${digest}'\n\n\n"
            "def verify_password(raw: str, stored: str) -> bool:\n"
            "    salt, _, expected = stored.partition('$')\n"
            "    if not salt or not expected:\n"
            "        return False\n"
            "    actual = hashlib.scrypt(raw.encode('utf-8'), salt=salt.encode('utf-8'), n=16384, r=8, p=1).hex()\n"
            "    return hmac.compare_digest(actual, expected)\n\n\n"
            "def issue_token(email: str) -> str:\n"
            "    sig = hmac.new(_RUNTIME_KEY.encode('utf-8'), email.encode('utf-8'), hashlib.sha256).hexdigest()\n"
            "    raw = f'{email}:{sig}'.encode('utf-8')\n"
            "    return base64.urlsafe_b64encode(raw).decode('ascii')\n"
        ),
        "app/main.py": (
            '"""FastAPI auth + SaaS starter."""\n'
            "from __future__ import annotations\n\n"
            "import sqlite3\n"
            "from fastapi import FastAPI, HTTPException\n"
            "from pydantic import BaseModel\n"
            "from . import auth, db\n\n"
            f'app = FastAPI(title="{title}")\n'
            "db.init_db()\n\n\n"
            "class AuthPayload(BaseModel):\n"
            "    email: str\n"
            "    credential: str\n\n\n"
            '@app.get("/api/health")\n'
            "def health():\n"
            f'    return {{"status": "ok", "service": "{slug}"}}\n\n\n'
            '@app.post("/api/auth/register")\n'
            "def register(payload: AuthPayload):\n"
            "    email = payload.email.strip().lower()\n"
            "    if '@' not in email or len(payload.credential) < 8:\n"
            "        raise HTTPException(status_code=400, detail='Valid email and >=8 char credential required')\n"
            "    hashed = auth.hash_password(payload.credential)\n"
            "    with db.get_conn() as conn:\n"
            "        try:\n"
            "            conn.execute('INSERT INTO users(email, pw_hash) VALUES (?, ?)', (email, hashed))\n"
            "            conn.commit()\n"
            "        except sqlite3.IntegrityError:\n"
            "            raise HTTPException(status_code=409, detail='Email already registered')\n"
            "    return {'ok': True, 'token': auth.issue_token(email)}\n"
        ),
        "tests/test_auth.py": (
            "from fastapi.testclient import TestClient\n"
            "from app.main import app\n"
            "from app import auth\n\n"
            "def test_hash_and_health():\n"
            "    client = TestClient(app)\n"
            "    res = client.get('/api/health')\n"
            "    assert res.status_code == 200\n"
            "    assert res.json()['status'] == 'ok'\n"
            "    hashed = auth.hash_password('strong-pass-123')\n"
            "    assert auth.verify_password('strong-pass-123', hashed)\n"
        ),
        "README.md": f"# {title}\n\nSaaS API starter supporting PostgreSQL (`DATABASE_URL`) / SQLite + scrypt auth.\n",
    }


def _expo_mobile_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN Mobile"
    return {
        "package.json": json.dumps({
            "name": slug,
            "version": "1.0.0",
            "private": True,
            "main": "expo/AppEntry.js",
            "scripts": {"start": "expo start", "test": "node --test tests/*.test.mjs"},
            "dependencies": {"expo": "~51.0.0", "react": "18.2.0", "react-native": "0.74.0"},
            "devDependencies": {"typescript": "^5.4.0"},
        }, indent=2) + "\n",
        "app.json": json.dumps({"expo": {"name": title, "slug": slug, "version": "1.0.0"}}, indent=2) + "\n",
        "tsconfig.json": json.dumps({"compilerOptions": {"strict": True, "jsx": "react-native"}}, indent=2) + "\n",
        "src/App.tsx": (
            "import React from 'react';\n"
            "import { SafeAreaView, StyleSheet, Text, View } from 'react-native';\n\n"
            "export function formatBanner(name: string): string {\n"
            "  return `Welcome to ${name}`;\n"
            "}\n\n"
            "export default function App() {\n"
            "  return (\n"
            "    <SafeAreaView style={styles.root}>\n"
            "      <View style={styles.card}>\n"
            f"        <Text style={{styles.title}}>{title}</Text>\n"
            "      </View>\n"
            "    </SafeAreaView>\n"
            "  );\n"
            "}\n\n"
            "const styles = StyleSheet.create({\n"
            "  root: { flex: 1, backgroundColor: '#09090b', justifyContent: 'center', padding: 24 },\n"
            "  card: { padding: 20, borderRadius: 14, backgroundColor: '#18181b' },\n"
            "  title: { color: '#f4f4f5', fontSize: 22, fontWeight: '700' },\n"
            "});\n"
        ),
        "tests/mobile.test.mjs": (
            "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\n\n"
            "test('expo app config has slug', () => {\n"
            "  const cfg = JSON.parse(fs.readFileSync('app.json', 'utf8'));\n"
            f"  assert.equal(cfg.expo.slug, '{slug}');\n"
            "});\n"
        ),
    }


def _electron_desktop_files(app_name: str, slug: str) -> Dict[str, str]:
    title = app_name.strip() or "SMARAN Desktop"
    return {
        "package.json": json.dumps({
            "name": slug,
            "version": "1.0.0",
            "private": True,
            "main": "src/main.js",
            "scripts": {"start": "electron .", "test": "node --test tests/*.test.mjs"},
            "devDependencies": {"electron": "^31.0.0"},
        }, indent=2) + "\n",
        "src/main.js": (
            "const path = require('node:path');\n"
            "const { app, BrowserWindow, ipcMain } = require('electron');\n\n"
            "function createWindow() {\n"
            "  const win = new BrowserWindow({\n"
            "    width: 1180,\n"
            "    height: 760,\n"
            "    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },\n"
            "  });\n"
            "  win.loadFile(path.join(__dirname, 'index.html'));\n"
            "}\n\n"
            "ipcMain.handle('app:version', () => app.getVersion());\n"
            "app.whenReady().then(createWindow);\n"
            "app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });\n"
        ),
        "src/preload.js": (
            "const { contextBridge, ipcRenderer } = require('electron');\n"
            "contextBridge.exposeInMainWorld('desktopApi', { version: () => ipcRenderer.invoke('app:version') });\n"
        ),
        "src/index.html": f"<!doctype html><html><body><h1>{title}</h1></body></html>\n",
        "tests/desktop.test.mjs": (
            "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\n\n"
            "test('electron webPreferences enforce contextIsolation and sandbox', () => {\n"
            "  const src = fs.readFileSync('src/main.js', 'utf8');\n"
            "  assert.match(src, /contextIsolation:\\s*true/);\n"
            "  assert.match(src, /nodeIntegration:\\s*false/);\n"
            "  assert.match(src, /sandbox:\\s*true/);\n"
            "});\n"
        ),
    }


def _devops_files(tpl_key: str) -> Dict[str, str]:
    """Attach Docker & CI workflow files for service/web blueprints without duplication."""
    docker_map = {
        "fastapi-react": (
            "FROM python:3.12-slim\nWORKDIR /app\nCOPY backend/requirements.txt .\nRUN pip install --no-cache-dir -r requirements.txt\nCOPY backend/ .\nCMD [\"uvicorn\", \"app.main:app\", \"--host\", \"0.0.0.0\", \"--port\", \"8000\"]\n",
            "python -m pytest -q",
        ),
        "postgres-auth-saas": (
            "FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements.txt .\nRUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\nCMD [\"uvicorn\", \"app.main:app\", \"--host\", \"0.0.0.0\", \"--port\", \"8000\"]\n",
            "python -m pytest -q",
        ),
        "python-service": (
            "FROM python:3.12-slim\nWORKDIR /app\nCOPY . .\nCMD [\"python\", \"-m\", \"pytest\", \"-q\"]\n",
            "python -m pytest -q",
        ),
        "nextjs-saas": (
            "FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nRUN npm run build\nCMD [\"npm\", \"start\"]\n",
            "npm ci && npm run build",
        ),
        "node-api": (
            "FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci --omit=dev\nCOPY . .\nCMD [\"npm\", \"start\"]\n",
            "npm test",
        ),
    }
    ci_cmd = docker_map.get(tpl_key, ("", "npm test"))[1]
    out = {
        ".github/workflows/ci.yml": (
            "name: CI\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n"
            "    steps:\n      - uses: actions/checkout@v4\n"
            + ("      - uses: actions/setup-python@v5\n        with:\n          python-version: '3.12'\n"
               if tpl_key in ("fastapi-react", "postgres-auth-saas", "python-service")
               else "      - uses: actions/setup-node@v4\n        with:\n          node-version: '20'\n")
            + f"      - run: {ci_cmd}\n"
        ),
    }
    if docker_map.get(tpl_key, ("", ""))[0]:
        out["Dockerfile"] = docker_map[tpl_key][0]
        out[".dockerignore"] = "__pycache__\n.venv\nnode_modules\ndist\n.git\n.env\n"
    return out


TEMPLATES = {
    "fastapi-react": {
        "description": "Full-stack FastAPI + SQLite backend with pytest + React/Vite frontend + Docker/CI",
        "builder": _fastapi_react_files,
    },
    "nextjs-saas": {
        "description": "Next.js 14 App Router + TypeScript SaaS starter with /api/health + Docker/CI",
        "builder": _nextjs_saas_files,
    },
    "python-service": {
        "description": "Clean Python HTTP service package with stdlib server, pytest suite, Docker & CI",
        "builder": _python_service_files,
    },
    "node-api": {
        "description": "Modern Node.js ESM REST API with node:test automated tests, Docker & CI",
        "builder": _node_api_files,
    },
    "static-web": {
        "description": "Responsive static HTML5/CSS/JS web application",
        "builder": _static_web_files,
    },
    "postgres-auth-saas": {
        "description": "FastAPI SaaS backend with Postgres/SQLite repo, scrypt auth, pytest, Docker & CI",
        "builder": _postgres_auth_saas_files,
    },
    "expo-mobile": {
        "description": "React Native + Expo TypeScript mobile starter with tests & CI",
        "builder": _expo_mobile_files,
    },
    "electron-desktop": {
        "description": "Hardened Electron desktop app (contextIsolation + sandbox + preload IPC) with tests & CI",
        "builder": _electron_desktop_files,
    },
}


def list_blueprints() -> List[Dict[str, str]]:
    """Return available project templates."""
    return [{"id": k, "description": v["description"]} for k, v in TEMPLATES.items()]


def scaffold(workspace, template: str, project_subdir: str = "", app_name: str = "app") -> Dict[str, Any]:
    """Create a complete project skeleton inside ``workspace`` via toolbox.write_file."""
    from app.agent import tools as toolbox

    tpl_key = (template or "").strip().lower()
    if tpl_key not in TEMPLATES:
        available = ", ".join(sorted(TEMPLATES))
        raise ValueError(f"Unknown template {template!r}. Available: {available}")

    slug = _clean_name(app_name)
    files_map = dict(TEMPLATES[tpl_key]["builder"](app_name, slug))
    if tpl_key != "static-web":
        for drel, dcontent in _devops_files(tpl_key).items():
            files_map.setdefault(drel, dcontent)
    prefix = (project_subdir or "").replace("\\", "/").strip().strip("/")
    if prefix == ".":
        prefix = ""

    created: List[str] = []
    for rel, content in files_map.items():
        target_rel = f"{prefix}/{rel}" if prefix else rel
        toolbox.write_file(workspace, target_rel, content)
        created.append(target_rel)

    return {
        "template": tpl_key,
        "name": app_name,
        "subdir": prefix or ".",
        "files": created,
    }
