"""HTTP surface for MCP servers.

The distinction that matters throughout: saving a server is not connecting to
it, and connecting is not the same as it working. Each endpoint says which of
those it did.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .client import MCPError
from .manager import manager

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcp", tags=["mcp"])


class AddServer(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    # Either an http(s) address or a command to run. Both are how servers are
    # published, so both are accepted and the transport is chosen from it.
    target: str = Field(..., min_length=1, max_length=1000)
    env: Optional[Dict[str, str]] = None
    headers: Optional[Dict[str, str]] = None


class CallTool(BaseModel):
    server: str
    tool: str
    arguments: Optional[Dict[str, Any]] = None


# Servers that genuinely exist and genuinely start. Every target here is a
# published package; adding one and probing it runs that package and reads
# the tools it really offers, rather than showing a name with a tool list
# written beside it. Where a server needs a key to do anything, that is said
# here rather than discovered after it fails.
#
# Deliberately short. A long catalogue of names that do not start would be
# the same mistake as the ten "connected" servers this replaced.
CATALOGUE = [
    {
        "name": "filesystem",
        "title": "Filesystem",
        "description": "Read, write and search files in a directory you name.",
        "target": "npx -y @modelcontextprotocol/server-filesystem .",
        "publisher": "Model Context Protocol",
        "needs": None,
        "verified": "Started here: secure-filesystem-server 0.2.0, 14 tools.",
    },
    {
        "name": "memory",
        "title": "Memory graph",
        "description": "A knowledge graph the model can add to and search across sessions.",
        "target": "npx -y @modelcontextprotocol/server-memory",
        "publisher": "Model Context Protocol",
        "needs": None,
        "verified": "Started here: memory-server 0.6.3, 9 tools.",
    },
    {
        "name": "sequential-thinking",
        "title": "Sequential thinking",
        "description": "Lets the model work a problem in explicit numbered steps.",
        "target": "npx -y @modelcontextprotocol/server-sequential-thinking",
        "publisher": "Model Context Protocol",
        "needs": None,
        "verified": None,
    },
    {
        "name": "git",
        "title": "Git",
        "description": "Read a local repository: log, diff, branches, file history.",
        "target": "uvx mcp-server-git",
        "publisher": "Model Context Protocol",
        "needs": "uv installed (pip install uv)",
        "verified": None,
    },
    {
        "name": "fetch",
        "title": "Fetch",
        "description": "Fetch a URL and hand back its content as text.",
        "target": "uvx mcp-server-fetch",
        "publisher": "Model Context Protocol",
        "needs": "uv installed (pip install uv)",
        "verified": None,
    },
    # Services, not just local tools.
    #
    # Everything above works on this machine - files, git, a URL. Nothing
    # connected SMARAN to an account somewhere, which is what an integration
    # usually means and what was being asked for.
    #
    # Both of these were started here before being listed, which is the rule
    # the note at the top of this list sets. GitHub's own npm server was tried
    # first and left out: it starts, but npm reports it deprecated and no
    # longer supported, and a name that is about to stop working is worse than
    # no name. GitHub's hosted server is reachable through the remote entry
    # below instead.
    {
        "name": "notion",
        "title": "Notion",
        "description": "Search, read and write pages and databases in a Notion workspace.",
        "target": "npx -y @notionhq/notion-mcp-server",
        "publisher": "Notion",
        "needs": "A Notion integration token, and the pages shared with that integration.",
        "verified": "Started here: notion-mcp-server 2.5.1.",
    },
    {
        "name": "slack",
        "title": "Slack",
        "description": "Search messages and files, read channels and threads, and post - in your Slack workspace.",
        "target": "https://mcp.slack.com/mcp",
        "publisher": "Slack",
        "needs": (
            "A Slack app of your own (api.slack.com/apps): turn on MCP under Agents & AI Apps, opt in to PKCE "
            "under OAuth & Permissions, add the redirect URL http://127.0.0.1:33418/callback, and your "
            "workspace admin may have to approve it. Then Sign in here with the app's client ID."),
        "verified": ("Reachable here: Slack's server answers and publishes its sign-in details (2026-10-11). "
                     "Signing in itself is not tested yet - it needs a Slack app."),
    },
    {
        "name": "remote",
        "title": "Any hosted MCP server",
        "description": (
            "Connect a service that hosts its own MCP server - GitHub, Linear, "
            "Sentry, Atlassian and others publish one. Replace the URL with theirs."
        ),
        "target": "npx -y mcp-remote https://example.com/mcp",
        "publisher": "Model Context Protocol",
        "needs": (
            "The server's URL from the service you are connecting. Most open a "
            "browser the first time so you can sign in to that account."
        ),
        "verified": "Started here: mcp-remote 0.14.2.",
    },
]


MCP_PRESETS = [
    {"id": "github", "name": "GitHub", "description": "Repositories, pull requests, issues, code search via GitHub hosted MCP.", "target": "https://api.githubcopilot.com/mcp/", "auth": "GitHub OAuth / PAT"},
    {"id": "postgres", "name": "PostgreSQL", "description": "Read-only schema inspection and SQL queries against Postgres.", "target": "npx -y @modelcontextprotocol/server-postgres postgresql://localhost/app", "auth": "DATABASE_URL"},
    {"id": "filesystem", "name": "Filesystem", "description": "Sandboxed file read/write tools inside a permitted root.", "target": "npx -y @modelcontextprotocol/server-filesystem .", "auth": None},
    {"id": "vercel", "name": "Vercel", "description": "Deployments, build logs, projects, and domains via Vercel MCP.", "target": "https://mcp.vercel.com", "auth": "Vercel OAuth"},
    {"id": "netlify", "name": "Netlify", "description": "Site builds, deploy previews, functions, and environment config.", "target": "npx -y @netlify/mcp", "auth": "Netlify Token"},
    {"id": "linear", "name": "Linear", "description": "Issues, cycles, and sprint planning in Linear.", "target": "https://mcp.linear.app/mcp", "auth": "Linear OAuth"},
    {"id": "slack", "name": "Slack", "description": "Read/search channels & threads and post updates.", "target": "https://mcp.slack.com/mcp", "auth": "Slack OAuth PKCE"},
    {"id": "docker", "name": "Docker", "description": "Manage local containers, images, and Compose stacks.", "target": "uvx mcp-server-docker", "auth": None},
]


@router.get("/presets")
async def presets():
    """Curated enterprise MCP connector presets (GitHub, DB, Deploy, Issues, Slack, Docker)."""
    configured = manager.load()
    return {
        "presets": [{**entry, "already_added": entry["id"] in configured} for entry in MCP_PRESETS]
    }


@router.get("/catalogue")
async def catalogue():
    """Servers worth adding, and whether each is already configured."""
    configured = manager.load()
    return {
        "servers": [{**entry, "already_added": entry["name"] in configured}
                    for entry in CATALOGUE],
        "note": (
            "Adding one saves it; probing it actually runs the package and "
            "reads the tools it offers. Nothing here is bundled - each is "
            "downloaded by npx or uvx on first use, so the first probe is "
            "slow and needs a network."
        ),
    }


@router.get("/servers")
async def list_servers():
    """Configured servers and what is known about each, without starting any."""
    servers = manager.load()
    return {
        "servers": [await manager.status(name) for name in servers],
        "note": (
            "A saved server is not a connected one. Use /api/mcp/servers/"
            "{name}/probe to actually start it and read its tools."
        ),
    }


@router.post("/servers")
async def add_server(req: AddServer):
    """Save a server. This does not connect to it."""
    name = req.name.strip()
    if name in manager.load():
        raise HTTPException(status_code=409, detail="A server named %r already exists." % name)

    record = manager.add(name, req.target.strip(), req.env, req.headers)
    return {
        "saved": True,
        "server": record,
        "detail": "Saved. Probe it to check that it actually starts.",
    }


@router.post("/servers/{name}/probe")
async def probe_server(name: str):
    """Start the server, complete the handshake and report what it offers."""
    status = await manager.status(name, probe=True)
    if status.get("state") == "unknown":
        raise HTTPException(status_code=404, detail="No server named %r." % name)
    return status


class SignIn(BaseModel):
    client_id: str = Field("", max_length=300)
    client_secret: str = Field("", max_length=300)


@router.post("/servers/{name}/sign-in")
async def sign_in_server(name: str, body: Optional[SignIn] = None):
    """Take the person through a hosted server's sign-in.

    A hosted MCP server does not take an API key; it answers 401 and points at
    an authorization server. This opens the browser, waits for the approval,
    and keeps the token - after which the server works like any other.

    It blocks while the browser is open, deliberately. Approving is a thing
    somebody is doing right now, and a request that returned immediately would
    leave the interface guessing whether it had worked.
    """
    from app.mcp import oauth

    entry = manager.load().get(name)
    if not entry:
        raise HTTPException(status_code=404, detail="No server named %r." % name)

    target = str(entry.get("target") or "")
    if not target.startswith(("http://", "https://")):
        raise HTTPException(
            status_code=400,
            detail="%s runs as a command on this machine, so it takes its credentials "
                   "from the environment rather than from a sign-in." % name)

    try:
        await oauth.sign_in(target, client_id=(body.client_id if body else ""),
                            client_secret=(body.client_secret if body else ""))
    except oauth.ClientIdNeeded as exc:
        # Not a failure to report as one: the screen asks for the client ID.
        raise HTTPException(status_code=428, detail={"needs": "client_id", "message": str(exc),
                                                     "redirect_uri": oauth.MANUAL_REDIRECT_URI})
    except Exception as exc:  # noqa: BLE001 - the reason is the useful part
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    return await manager.status(name, probe=True)


@router.post("/servers/{name}/sign-out")
async def sign_out_server(name: str):
    """Forget the tokens for one server, keeping how to reach it."""
    from app.mcp import oauth

    entry = manager.load().get(name)
    if not entry:
        raise HTTPException(status_code=404, detail="No server named %r." % name)
    oauth.sign_out(str(entry.get("target") or ""))
    return {"name": name, "signed_in": False}


class SetEnabled(BaseModel):
    enabled: bool


@router.post("/servers/{name}/enabled")
async def set_enabled(name: str, req: SetEnabled):
    """Turn a server on or off without forgetting how to reach it.

    Switching one off also drops its running process, so the toggle means
    what it says rather than only hiding the row.
    """
    servers = manager.load()
    record = servers.get(name)
    if record is None:
        raise HTTPException(status_code=404, detail="No server named %r." % name)

    record["enabled"] = bool(req.enabled)
    manager.save(servers)
    if not req.enabled:
        await manager.disconnect(name)

    return {
        "name": name,
        "enabled": record["enabled"],
        "detail": ("Enabled. Probe it to start it."
                   if req.enabled else "Disabled and its process stopped."),
    }


@router.delete("/servers/{name}")
async def remove_server(name: str):
    if not await manager.remove(name):
        raise HTTPException(status_code=404, detail="No server named %r." % name)
    return {"removed": True, "name": name}


@router.get("/tools")
async def list_tools():
    """Tools from servers that are currently connected."""
    tools = await manager.all_tools()
    return {
        "tools": tools,
        "count": len(tools),
        "note": "Only connected servers are listed. Probe a server to connect it.",
    }


@router.post("/call")
async def call_tool(req: CallTool):
    """Invoke a tool on a server and return exactly what it answered."""
    try:
        result = await manager.call(req.server, req.tool, req.arguments)
    except MCPError as exc:
        # The server's own words, not a generic failure: a missing key, an
        # unknown tool and a crashed process read differently and the person
        # reading this needs to tell them apart.
        raise HTTPException(status_code=502, detail=str(exc))

    # The protocol puts tool failures inside the result, not in a JSON-RPC
    # error: the schema says isError means "the tool call ended in an error",
    # absent meaning success. Passing that through untouched reported an
    # unknown tool as a successful call whose text happened to read "not
    # found", which a caller checking the status code would believe.
    if isinstance(result, dict) and result.get("isError"):
        text = " ".join(
            part.get("text", "")
            for part in (result.get("content") or [])
            if isinstance(part, dict)
        ).strip()
        raise HTTPException(
            status_code=502,
            detail="%s: %s" % (req.server, text or "the tool reported an error"),
        )

    return {"server": req.server, "tool": req.tool, "result": result}
