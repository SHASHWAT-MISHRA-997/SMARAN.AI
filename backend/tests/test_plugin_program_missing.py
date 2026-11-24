"""A bridge plugin whose program is not installed is not "active".

google-agents-cli and Strix read "active" on a PC without agents-cli or
strix, so every tool they listed failed when used (2026-11-16)."""
from app import plugin_system


class _Bridge:
    INSTALL = {"runner": "npm", "args": ["install", "-g", "x"], "program": "smaran-surely-not-installed-xyz"}


class _Present:
    INSTALL = {"runner": "npm", "args": [], "program": "python"}


class _Plain:
    pass


def test_missing_program_is_named():
    assert plugin_system._missing_program(_Bridge()) == "smaran-surely-not-installed-xyz"


def test_installed_program_and_plain_plugins_pass():
    assert plugin_system._missing_program(_Present()) == ""
    assert plugin_system._missing_program(_Plain()) == ""
    assert plugin_system._missing_program(None) == ""


def test_bridge_plugin_with_non_path_install_uses_has_program(monkeypatch, tmp_path):
    """agents-cli installed into user Scripts (off PATH) or run via Python must stay active."""
    import asyncio
    import shutil
    from app.plugins import google_agents_cli

    fake_exe = tmp_path / "agents-cli.exe"
    fake_exe.write_text("exe", encoding="utf-8")

    monkeypatch.setattr(shutil, "which", lambda name: None)
    plugin = google_agents_cli.GoogleAgentsCLIPlugin(
        plugin_system.PluginConfig(enabled=True),
        google_agents_cli.metadata,
    )
    assert plugin_system._missing_program(plugin) == "agents-cli"

    plugin.agents_cli_path = str(fake_exe)
    plugin.agents_cli_cmd = [str(fake_exe)]
    assert plugin_system._missing_program(plugin) == ""

    mgr = plugin_system.PluginManager()
    mgr.register_plugin(google_agents_cli.GoogleAgentsCLIPlugin, google_agents_cli.metadata)
    inst = mgr.plugins["google-agents-cli"]
    monkeypatch.setattr(inst, "_check_installation", lambda: setattr(inst, "agents_cli_path", str(fake_exe)) or setattr(inst, "agents_cli_cmd", [str(fake_exe)]))
    monkeypatch.setattr(inst, "_discover_commands", lambda: [{"name": "info", "description": "Info"}])
    assert asyncio.run(mgr.load_plugin("google-agents-cli")) is True
    st = mgr.get_status()["google-agents-cli"]
    assert st["runtime_status"] == "active"
    assert st["loaded"] is True
    assert st["install"] is None
