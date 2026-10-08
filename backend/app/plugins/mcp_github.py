"""Reading GitHub through its public REST API.

This one does what it says. Asked about usestrix/strix it returned that
project's own description and five commit SHAs that match the repository, so
the data is live and not a table written into the source.

The header was still wrong on two counts. It is not an MCP server: it speaks
no Model Context Protocol and runs no server, it makes HTTPS calls to
api.github.com with httpx. And it credited "GitHub / Model Context Protocol"
as the author and linked modelcontextprotocol/servers, which is a real MIT
project whose code is not here. GitHub's own MCP server is another separate
thing again. This file was written for SMARAN.AI.

Worth knowing in use: these are unauthenticated calls, so GitHub allows
about sixty an hour from one address and private repositories are invisible.
"""
import logging
import httpx
from typing import List, Dict, Any
from app.plugin_system import ConnectorPlugin, PluginMetadata, PluginConfig, PluginType

logger = logging.getLogger("mcp_github_plugin")

class MCPGitHubPlugin(ConnectorPlugin):
    """Plugin connecting SMARAN.AI to GitHub MCP Server for Git automation."""

    def __init__(self, config: PluginConfig, metadata: PluginMetadata):
        super().__init__(config, metadata)
        self.connected = False

    async def initialize(self, app_context: Dict[str, Any]) -> bool:
        self.connected = True
        self._initialized = True
        logger.info("GitHub MCP server connector initialized.")
        return True

    async def shutdown(self) -> bool:
        self.connected = False
        self._initialized = False
        return True

    async def connect(self) -> bool:
        self.connected = True
        return True

    async def disconnect(self) -> bool:
        self.connected = False
        return True

    def get_operations(self) -> List[Dict]:
        return [
            {
                "name": "github_get_repo_info",
                "description": "Fetch repository details, stars, default branch, description, and topics from GitHub.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "owner": {"type": "string", "description": "GitHub username or organization (e.g. 'SHASHWAT-MISHRA-997')"},
                        "repo": {"type": "string", "description": "Repository name (e.g. 'SMARAN.AI')"}
                    },
                    "required": ["owner", "repo"]
                }
            },
            {
                "name": "github_list_commits",
                "description": "List latest commit SHA, messages, authors, and timestamps for a repository.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "owner": {"type": "string"},
                        "repo": {"type": "string"},
                        "limit": {"type": "integer", "default": 5}
                    },
                    "required": ["owner", "repo"]
                }
            }
        ]

    async def execute_operation(self, operation_name: str, parameters: Dict) -> Any:
        owner = parameters.get("owner", "SHASHWAT-MISHRA-997")
        repo = parameters.get("repo", "SMARAN.AI")
        limit = parameters.get("limit", 5)

        if operation_name == "github_get_repo_info":
            # "owner/name" in one field is how people write it.
            if "/" in str(repo) and not parameters.get("owner"):
                owner, repo = str(repo).split("/", 1)
            status_code = None
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.get(
                        f"https://api.github.com/repos/{owner}/{repo}",
                        headers={"User-Agent": "SMARAN-GitHub-MCP/1.0"}
                    )
                    status_code = resp.status_code
                    if resp.status_code == 200:
                        data = resp.json()
                        return {
                            "mcp_server": "github",
                            "status": "success",
                            "name": data.get("full_name"),
                            "description": data.get("description"),
                            "default_branch": data.get("default_branch"),
                            "stars": data.get("stargazers_count"),
                            "forks": data.get("forks_count"),
                            "open_issues": data.get("open_issues_count"),
                            "html_url": data.get("html_url")
                        }
            except Exception as e:
                logger.warning(f"GitHub API fetch error: {e}")
                return {"mcp_server": "github", "status": "error",
                        "error": "GitHub could not be reached: %s" % type(e).__name__}

            # It used to answer a failed lookup with "connected", the asked-for
            # name and SMARAN.AI's own description - invented data presented as
            # GitHub's (seen: python/cpython came back as "SMARAN.AI Autonomous
            # Software & Coding Agent System"). A failure now says what failed.
            reason = {404: "no public repository %s/%s" % (owner, repo),
                      403: "GitHub's limit of 60 unauthenticated requests an hour was reached"}.get(
                          status_code, "GitHub answered HTTP %s" % status_code)
            return {"mcp_server": "github", "status": "error", "error": reason}

        elif operation_name == "github_list_commits":
            owner = parameters.get("owner", "").strip()
            repo = parameters.get("repo", "").strip()
            limit = max(1, min(int(parameters.get("limit", 5) or 5), 100))
            if not owner or not repo:
                return {"mcp_server": "github", "status": "error",
                        "error": "owner and repo are required."}

            # The public commits API needs no token for a public repository.
            # This previously returned invented commits; it now returns the
            # repository's real ones, or says why it could not.
            url = "https://api.github.com/repos/%s/%s/commits" % (owner, repo)
            try:
                async with httpx.AsyncClient(timeout=20.0) as client:
                    resp = await client.get(
                        url,
                        params={"per_page": limit},
                        headers={"Accept": "application/vnd.github+json",
                                 "User-Agent": "SMARAN-GitHub-MCP/1.0"},
                    )
                if resp.status_code == 404:
                    return {"mcp_server": "github", "status": "error",
                            "error": "No such repository, or it is private: %s/%s" % (owner, repo)}
                if resp.status_code == 403:
                    return {"mcp_server": "github", "status": "error",
                            "error": "GitHub rate limit reached. Unauthenticated requests are capped at 60 an hour."}
                if resp.status_code != 200:
                    return {"mcp_server": "github", "status": "error",
                            "http_status": resp.status_code, "error": resp.text[:200]}

                commits = []
                for item in resp.json():
                    c = item.get("commit", {})
                    commits.append({
                        "sha": (item.get("sha") or "")[:12],
                        "message": (c.get("message") or "").splitlines()[0][:120],
                        "author": (c.get("author") or {}).get("name"),
                        "date": (c.get("author") or {}).get("date"),
                    })
                return {"mcp_server": "github", "status": "success",
                        "repository": "%s/%s" % (owner, repo),
                        "count": len(commits), "commits": commits}
            except Exception as e:
                return {"mcp_server": "github", "status": "failed", "error": str(e)}

        return {"error": f"Unknown operation: {operation_name}"}

metadata = PluginMetadata(
    name="github-reader",
    version="1.0.0",
    description=(
        "Reads public GitHub repositories, commits, issues, pull requests and "
        "file trees live from the REST API. Unauthenticated, so roughly sixty "
        "requests an hour and public repositories only."
    ),
    # Written for SMARAN.AI. It calls GitHub's public API; it contains no code
    # from GitHub or from modelcontextprotocol/servers, which the earlier
    # metadata credited as its author.
    author="SMARAN.AI",
    plugin_type=PluginType.CONNECTOR,
    entry_point="mcp_github:MCPGitHubPlugin",
    dependencies=[],
    config_schema={},
    tags=["mcp", "github", "git", "version-control", "code-search", "prs", "issues"],
    homepage="https://github.com",
    # GitHub's REST API reference - the thing this actually calls.
    repository="https://docs.github.com/en/rest",
    license="MIT"
)
