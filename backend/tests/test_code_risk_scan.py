"""The code-risk-scan plugin must catch the dangers it claims to, and say so
when it was given nothing to scan."""
import asyncio

from app.plugins.strix_security import StrixSecurityPlugin, _scan_text


def rules(code):
    return {f["rule"] for f in _scan_text(code)}


def test_running_typed_input_as_a_command_is_caught():
    assert "shell-command" in rules("import os\nos.system(input())")
    assert "shell-command" in rules("out = os.popen(cmd).read()")


def test_shell_true_split_over_lines_is_caught():
    code = 'subprocess.run(\n    "ls " + path,\n    capture_output=True,\n    shell=True,\n)'
    assert "shell-injection" in rules(code)


def test_other_dangers():
    assert "unsafe-deserialisation" in rules("data = yaml.load(f)")
    assert "insecure-temp-file" in rules("p = tempfile.mktemp()")
    assert "arbitrary-execution" in rules("const f = new Function(body)")
    assert "xss" in rules("el.innerHTML = userText")
    assert "shell-command" in rules("const cp = require('child_process')")


def test_safe_code_is_left_alone():
    safe = ("subprocess.run(['ls', path], check=True)\n"
            "data = yaml.load(f, Loader=yaml.SafeLoader)\n"
            "x = yaml.safe_load(f)\n"
            "if el.innerHTML == '': pass\n")
    assert rules(safe) == set()


def test_nothing_given_is_not_a_pass():
    plugin = StrixSecurityPlugin.__new__(StrixSecurityPlugin)
    empty = asyncio.run(plugin.execute_tool("strix_scan_code", {"code": "  "}))
    assert "error" in empty
    found = asyncio.run(plugin.execute_tool("strix_scan_code", {"code": "os.system(input())"}))
    assert found["total"] >= 1
