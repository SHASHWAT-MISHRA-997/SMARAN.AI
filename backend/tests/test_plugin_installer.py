"""The Install button for bridge plugins (HyperFrames, Paperclip, Google's
agents-cli): only the declared command runs, a missing runner is named with
its link, a second route is taken when the first is not here, and the
plugins themselves cope with what Windows did on the owner's PC.

A real run on 2026-11-09 installed all three through the app and ran each:
HyperFrames rendered a 1280x720 MP4, Paperclip's doctor passed 11 checks after
its setup, and agents-cli `info` answered through Python because Smart App
Control blocked its .exe launcher."""
import subprocess

import pytest

from app import plugin_installer
from app.plugins import hyperframes


class Bridge:
    INSTALL = {"runner": "npm", "args": ["install", "-g", "thing"], "program": "thing"}


class TwoWays:
    INSTALL = {"runner": "uv", "args": ["tool", "install", "thing"], "program": "thing",
               "also": [{"runner": "python", "args": ["-m", "pip", "install", "--user", "thing"]}]}


def test_info_names_the_runner_and_whether_it_is_here(monkeypatch):
    monkeypatch.setattr(plugin_installer, "_runner_path", lambda r: None)
    info = plugin_installer.info(Bridge())
    assert info["command"] == "npm install -g thing" and info["runner_found"] is False
    assert info["runner_url"].startswith("https://nodejs.org")


def test_a_missing_runner_is_said_with_its_link_and_nothing_runs(monkeypatch):
    monkeypatch.setattr(plugin_installer, "_runner_path", lambda r: None)
    ran = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: ran.append(a))
    with pytest.raises(plugin_installer.InstallError) as err:
        plugin_installer.install(Bridge())
    assert "Node.js" in str(err.value) and "nodejs.org" in str(err.value) and ran == []


def test_only_the_declared_command_runs_and_never_through_a_shell(monkeypatch):
    monkeypatch.setattr(plugin_installer, "_runner_path", lambda r: "C:/node/npm.cmd")
    seen = {}

    def run(cmd, **kwargs):
        seen["cmd"], seen["shell"] = cmd, kwargs.get("shell", False)
        return subprocess.CompletedProcess(cmd, 0, "added 1 package", "")
    monkeypatch.setattr(subprocess, "run", run)
    plugin_installer.install(Bridge())
    assert seen == {"cmd": ["C:/node/npm.cmd", "install", "-g", "thing"], "shell": False}


def test_without_uv_python_pip_is_used_but_only_if_it_really_works(monkeypatch):
    monkeypatch.setattr(plugin_installer, "_runner_path", lambda r: "C:/py/python.exe" if r == "python" else None)
    monkeypatch.setattr(plugin_installer, "_PIP_WORKS", {})
    monkeypatch.setattr(subprocess, "run", lambda cmd, **k: subprocess.CompletedProcess(cmd, 0, "", ""))
    assert plugin_installer.info(TwoWays())["command"] == "python -m pip install --user thing"
    # The Store's python.exe stub: present on PATH, but cannot run pip.
    monkeypatch.setattr(plugin_installer, "_PIP_WORKS", {})
    monkeypatch.setattr(subprocess, "run", lambda cmd, **k: subprocess.CompletedProcess(cmd, 9009, "", ""))
    info = plugin_installer.info(TwoWays())
    assert info["runner"] == "uv" and info["runner_found"] is False


def test_a_failed_install_says_what_the_installer_said(monkeypatch):
    monkeypatch.setattr(plugin_installer, "_runner_path", lambda r: "npm")
    monkeypatch.setattr(subprocess, "run", lambda cmd, **k: subprocess.CompletedProcess(cmd, 1, "", "E404 not found"))
    with pytest.raises(plugin_installer.InstallError) as err:
        plugin_installer.install(Bridge())
    assert "E404" in str(err.value)


def test_hyperframes_gets_the_duration_it_needs():
    """The first real render failed: "Composition has zero duration"."""
    page = "<html><body><h1>Hi</h1></body></html>"
    timed = hyperframes.with_duration(page, 3)
    assert 'data-composition-id="smaran"' in timed and 'data-duration="3"' in timed and "<h1>Hi</h1></div>" in timed
    own = '<div data-composition-id="x" data-duration="9">x</div>'
    assert hyperframes.with_duration(own, 3) == own


def test_every_bridge_plugin_declares_how_it_is_installed():
    from app.plugins import google_agents_cli, paperclip
    for cls in (hyperframes.HyperFramesPlugin, paperclip.PaperclipPlugin, google_agents_cli.GoogleAgentsCLIPlugin):
        assert cls.INSTALL["program"] and callable(getattr(cls, "refind")) and callable(getattr(cls, "has_program"))
    assert callable(getattr(paperclip.PaperclipPlugin, "after_install"))
