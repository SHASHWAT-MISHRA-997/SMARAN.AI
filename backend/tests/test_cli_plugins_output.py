"""The CLI plugins return readable text and only run plain command names."""
import asyncio

import pytest

from app.plugins import google_agents_cli, paperclip


def test_terminal_colour_codes_are_removed():
    coloured = "\x1b[1mstable\x1b[22m \x1b[33munavailable\x1b[39m"
    assert paperclip._plain(coloured) == "stable unavailable"
    assert google_agents_cli._plain(coloured) == "stable unavailable"


def test_paperclip_refuses_an_option_disguised_as_a_command():
    plugin = paperclip.PaperclipPlugin.__new__(paperclip.PaperclipPlugin)
    plugin.paperclip_path = "paperclipai"
    with pytest.raises(Exception) as caught:
        asyncio.run(plugin.execute_tool("paperclip_run", {"command": "--config=evil.json"}))
    assert "not a valid paperclip command" in str(caught.value)
