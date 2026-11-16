"""The Terminal window really runs commands - through the same route it uses.

Only SSH profile safety was tested; nothing ran a command end to end."""
import json
import sys

import pytest
from fastapi.testclient import TestClient

from app.main import app

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="the Terminal runs powershell.exe on Windows")


def _run(command, source="user"):
    with TestClient(app, client=("127.0.0.1", 50000)) as client:  # the window on this PC
        res = client.post("/api/terminal/run", json={"command": command, "source": source, "timeout": 30})
        assert res.status_code == 200, res.text
        return [json.loads(line) for line in res.text.splitlines() if line.strip()]


def _text(events):
    return "".join(str(e.get("data") or e.get("text") or e.get("output") or "") for e in events)


def test_a_typed_command_runs_and_its_output_comes_back():
    events = _run("Write-Output smaran-terminal-ok; 2 + 3")
    out = _text(events)
    assert "smaran-terminal-ok" in out and "5" in out, events


def test_a_failing_command_reports_its_exit_code():
    events = _run("exit 7")
    assert any(e.get("exit_code") == 7 or e.get("code") == 7 for e in events), events


def test_a_command_from_a_model_is_not_run_without_approval():
    events = _run("Write-Output should-not-run", source="model")
    assert "should-not-run" not in _text(events).replace("Write-Output should-not-run", "")
