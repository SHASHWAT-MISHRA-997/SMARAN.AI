"""github-reader reports what GitHub said - never an invented answer."""
import asyncio

import httpx

from app.plugins import mcp_github


def _plugin():
    # The operation needs no state from the plugin system.
    return mcp_github.MCPGitHubPlugin.__new__(mcp_github.MCPGitHubPlugin)


def _run(monkeypatch, status, payload):
    class Resp:
        status_code = status
        def json(self):
            return payload

    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, url, headers=None):
            Client.url = url
            return Resp()

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    plugin = _plugin()
    out = asyncio.run(plugin.execute_operation("github_get_repo_info", {"repo": "python/cpython"}))
    return out, Client.url


def test_a_missing_repository_is_an_error_not_an_invented_description(monkeypatch):
    out, url = _run(monkeypatch, 404, {})
    assert url.endswith("/repos/python/cpython")
    assert out["status"] == "error" and "no public repository" in out["error"]
    assert "SMARAN" not in str(out)


def test_a_found_repository_returns_githubs_own_data(monkeypatch):
    out, _ = _run(monkeypatch, 200, {"full_name": "python/cpython", "description": "The Python programming language",
                                    "default_branch": "main", "stargazers_count": 1})
    assert out["status"] == "success" and out["description"] == "The Python programming language"
