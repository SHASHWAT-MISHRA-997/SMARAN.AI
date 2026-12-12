"""@agent and /plan change what the Code mode agent does, not only the words.

Reported: mentions and actions "show only names, no real work". In Code mode
an @agent's instructions never reached the agent, and /plan was only a line
of text asking the model not to change anything."""
import inspect

from app.agent import loop, routes, tools


def test_plan_tools_only_look():
    assert tools.READ_ONLY_TOOLS <= set(tools.TOOLS)
    assert not (tools.READ_ONLY_TOOLS & tools.MUTATING)
    for name in ("write_file", "edit_file", "run_command", "git", "use_integration", "save_memory"):
        assert name not in tools.READ_ONLY_TOOLS
    assert {"read_file", "grep_regex", "list_files"} <= tools.READ_ONLY_TOOLS


def test_request_carries_instructions_and_read_only():
    req = routes.AgentRequest(task="x", instructions="Be a security reviewer.", read_only=True)
    assert req.instructions == "Be a security reviewer."
    assert req.read_only is True
    assert routes.AgentRequest(task="x").read_only is False


def test_route_gives_plan_runs_only_read_tools_and_the_instructions():
    src = inspect.getsource(routes._start_agent_stream)
    assert "READ_ONLY_TOOLS" in src and "request.read_only" in src
    assert "instructions=request.instructions" in src


def test_specialist_instructions_reach_the_system_prompt():
    assert "instructions" in inspect.signature(loop.run).parameters
    note = loop._specialist_note("Review for SQL injection only.")
    assert "Review for SQL injection only." in note
    assert loop._specialist_note("") == ""
    assert "_specialist_note(instructions)" in inspect.getsource(loop.run)
