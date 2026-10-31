"""SSH profiles: every field is checked, because each becomes an ssh argument."""

import pytest

from app import terminal
from app.config import settings


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(terminal.shutil, "which", lambda name: "C:/ssh.exe")


def test_saved_and_listed():
    saved = terminal.save_ssh_profile({"name": "box", "user": "deploy", "host": "10.0.0.5", "port": 2222})
    assert terminal.ssh_profiles() == [saved]
    terminal.delete_ssh_profile(saved["id"])
    assert terminal.ssh_profiles() == []


@pytest.mark.parametrize("host", ["-oProxyCommand=calc", "", "a b", "host;rm -rf", "$(whoami)"])
def test_host_that_could_be_an_option_or_shell_is_refused(host):
    with pytest.raises(ValueError):
        terminal.save_ssh_profile({"host": host})


@pytest.mark.parametrize("user", ["-l root", "a;b", "us er"])
def test_bad_user_is_refused(user):
    with pytest.raises(ValueError):
        terminal.save_ssh_profile({"host": "example.com", "user": user})


@pytest.mark.parametrize("port", [0, 70000, "abc"])
def test_bad_port_is_refused(port):
    with pytest.raises(ValueError):
        terminal.save_ssh_profile({"host": "example.com", "port": port})


def test_command_follows_double_dash_and_batch_mode():
    profile = terminal.save_ssh_profile({"user": "me", "host": "example.com"})
    argv = terminal.ssh_argv(profile, "-oProxyCommand=evil; ls")
    assert argv[:3] == ["C:/ssh.exe", "-o", "BatchMode=yes"]
    dash = argv.index("--")
    assert argv[dash + 1:] == ["me@example.com", "-oProxyCommand=evil; ls"]


def test_tampered_profile_on_disk_is_refused():
    with pytest.raises(ValueError):
        terminal.ssh_argv({"host": "-oProxyCommand=calc", "user": "", "port": 22}, "ls")


def test_model_command_on_ssh_still_needs_approval():
    import asyncio
    profile = terminal.save_ssh_profile({"host": "example.com"})

    async def collect():
        return [e async for e in terminal.run("ls", source="model", ssh_profile=profile["id"])]

    events = asyncio.run(collect())
    assert [e["type"] for e in events] == ["needs_approval"]
