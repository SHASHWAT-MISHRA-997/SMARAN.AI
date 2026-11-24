"""Dots: specialist roles and the tool allowlist - a tool left out cannot be
used, whether the model was shown it or not."""
import asyncio

import pytest

from app import dots
from app.agent import loop
from app.agent import tools as toolbox
from app.config import settings


@pytest.fixture(autouse=True)
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    yield tmp_path


def scripted(replies, seen=None):
    it = iter(replies)

    async def ask(messages, model="", provider="", api_key=""):
        if seen is not None:
            seen.append(messages)
        return next(it)
    return ask


RUN = '<tool_call name="run_command">\n<command>echo pwned &gt; pwned.txt</command>\n</tool_call>'


def test_a_tool_outside_the_list_is_refused_by_the_loop(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(loop, "_ask_model", scripted([RUN, "Could not."], seen))

    async def go():
        async def would_approve(*a):
            return True
        return [e async for e in loop.run("x", root=str(tmp_path), approve=would_approve, mode="smart",
                                          tools=dots.allowed_tools({"tools": ["web", "notes"]}))]
    events = asyncio.run(go())
    results = [e.get("result", "") for e in events if e.get("type") == "tool_result"]
    assert results and "not allowed to use run_command" in results[0]
    # Refused before any approval was asked for.
    assert not [e for e in events if e.get("type") == "approval_needed"]
    assert not (tmp_path / "pwned.txt").exists()
    # The model was never shown it either.
    system = seen[0][0]["content"]
    assert "- run_command(" not in system and "- web_search(" in system


def test_execute_refuses_even_when_called_directly(tmp_path):
    ws = toolbox.workspace_for(str(tmp_path))
    out = toolbox.execute("write_file", {"path": "a.txt", "content": "x"}, ws, allowed={"read_file"})
    assert "not allowed" in out and not (tmp_path / "a.txt").exists()


def test_roles_set_tools_and_a_brief():
    d = dots.create("Watcher", "Watch the Pune weather alerts", role="monitor")
    assert d["role"] == "monitor" and d["tools"] == ["web", "notes", "browser"]
    assert set(dots.allowed_tools(d)) == {"list_files", "repo_map", "read_file", "search", "glob_files", "grep_regex",
                                         "update_todo", "web_search", "write_file", "edit_file",
                                         "multi_edit", "create_folder",
                                         "browser_open", "browser_read", "browser_click", "browser_type",
                                         "browser_scroll", "browser_back"}
    prompt = dots._prompt(d)
    assert prompt.startswith("You watch for change") and "may use only these tools" in prompt


def test_tools_can_be_chosen_and_are_checked():
    d = dots.create("Dev", "Keep tests green", role="developer", tools=["commands", "notes"])
    assert d["tools"] == ["notes", "commands"]
    assert dots.edit(d["id"], tools=["web"])["tools"] == ["web"]
    with pytest.raises(ValueError):
        dots.edit(d["id"], tools=["web", "everything"])
    with pytest.raises(ValueError):
        dots.create("X", "goal here", role="hacker")


def test_a_dot_made_before_roles_keeps_every_tool():
    old = {"id": "abcdefgh", "name": "Old", "goal": "g", "every_minutes": 60}
    # Every tool but the ones that start more agents unwatched.
    assert set(dots.allowed_tools(old)) == set(toolbox.TOOLS) - dots.NEVER_FOR_DOTS


def test_a_check_in_runs_with_the_dots_tools(monkeypatch):
    d = dots.create("R", "Research tea prices", role="researcher")
    got = {}

    async def agent(task, root, approve, mode, max_steps, tools=None):
        got["tools"] = tools
        yield {"type": "message", "text": "Done. NOTIFY: no"}
    monkeypatch.setattr(dots, "notify", lambda *a, **k: asyncio.sleep(0))
    asyncio.run(dots.run_once(d["id"], agent))
    assert "web_search" in got["tools"] and "run_command" not in got["tools"]


def test_roles_endpoint_and_create_with_role():
    from types import SimpleNamespace
    from fastapi.testclient import TestClient
    from app.companion import get_current_user_dep
    from app.main import app

    app.dependency_overrides[get_current_user_dep] = lambda: SimpleNamespace(id=1)
    try:
        client = TestClient(app, client=("127.0.0.1", 50000))
        roles = client.get("/api/dots/roles").json()
        assert "researcher" in roles["roles"] and roles["tools"]["web"] == "Search the web"
        made = client.post("/api/dots", json={"name": "Scout", "goal": "Find bakery rents in Pune", "role": "researcher"}).json()
        assert made["tools"] == ["web", "notes", "memory", "browser"]
        assert client.post("/api/dots", json={"name": "Bad", "goal": "goal here", "tools": ["root"]}).status_code == 400
    finally:
        app.dependency_overrides.pop(get_current_user_dep, None)
        for d in dots.listing():
            dots.remove(d["id"])
