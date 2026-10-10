"""Hosted MCP servers that do not register apps themselves (Slack): metadata
found at the host root, a client ID asked for, a fixed redirect address, and
a secret sent only when one was given."""
import asyncio

import pytest

from app.mcp import oauth


@pytest.fixture(autouse=True)
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(oauth, "_store_path", lambda: str(tmp_path / "mcp_oauth.json"))


def _slack_like(monkeypatch):
    pages = {
        "https://mcp.example.com/.well-known/oauth-protected-resource": {
            "resource": "https://mcp.example.com", "authorization_servers": ["https://mcp.example.com"],
            "scopes_supported": ["chat:write"]},
        "https://mcp.example.com/.well-known/oauth-authorization-server": {
            "authorization_endpoint": "https://example.com/authorize", "token_endpoint": "https://example.com/token"},
    }

    async def get_json(url):
        return pages.get(url)            # nothing at .../oauth-protected-resource/mcp
    monkeypatch.setattr(oauth, "_get_json", get_json)


def test_metadata_at_the_host_root_is_found(monkeypatch):
    _slack_like(monkeypatch)
    resource, meta = asyncio.run(oauth.discover("https://mcp.example.com/mcp"))
    assert meta["token_endpoint"] == "https://example.com/token"


def test_no_registration_asks_for_a_client_id_with_the_redirect(monkeypatch):
    _slack_like(monkeypatch)
    with pytest.raises(oauth.ClientIdNeeded, match="127.0.0.1:33418/callback"):
        asyncio.run(oauth.sign_in("https://mcp.example.com/mcp"))


def test_a_client_id_signs_in_on_the_fixed_port(monkeypatch):
    _slack_like(monkeypatch)
    seen = {}

    def authorize(auth_meta, client_id, resource, scopes, port=0):
        seen["port"], seen["client_id"] = port, client_id
        return "code", "verifier", oauth.MANUAL_REDIRECT_URI

    async def token(auth_meta, form):
        seen["form"] = dict(form)
        return {"access_token": "at", "refresh_token": "rt", "expires_in": 3600}
    monkeypatch.setattr(oauth, "_authorize_in_browser", authorize)
    monkeypatch.setattr(oauth, "_token_request", token)
    assert asyncio.run(oauth.sign_in("https://mcp.example.com/mcp", client_id="123.456")) == "at"
    assert seen["port"] == oauth.MANUAL_REDIRECT_PORT and seen["client_id"] == "123.456"
    assert "client_secret" not in seen["form"]                          # PKCE app: no secret sent
    asyncio.run(oauth.sign_in("https://mcp.example.com/mcp", client_id="123.456", client_secret="s3"))
    assert seen["form"]["client_secret"] == "s3"
    assert oauth.signed_in("https://mcp.example.com/mcp")
