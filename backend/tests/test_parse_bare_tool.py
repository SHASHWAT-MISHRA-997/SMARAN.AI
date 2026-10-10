"""A tool with no arguments written as a bare tag is a call - the free
default model writes <integrations/>, and the run used to end with "did not
use its tools"."""
import pytest

from app.agent import loop


@pytest.mark.parametrize("text", ["<integrations/>", "Let me check. <integrations />", "<integrations></integrations>",
                                  "<integrations>\n</integrations>"])
def test_bare_tag_for_a_no_argument_tool(text):
    call = loop.parse_tool_call(text)
    assert call and call["name"] == "integrations" and call["arguments"] == {}


@pytest.mark.parametrize("text", ["<br/>", "<div></div>", "<write_file/>", "<run_command></run_command>"])
def test_other_bare_tags_are_not_calls(text):
    call = loop.parse_tool_call(text)
    assert not call or call["name"] not in ("write_file", "run_command")
