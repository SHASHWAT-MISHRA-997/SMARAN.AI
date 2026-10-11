"""Gemini Live can act: its function calls run on the Whole computer engine or
SMARAN's own controls - and only for a signed-in window or paired phone."""
import asyncio

from app import computer_agent, control_prefs, live_tools


def _run(coro):
    return asyncio.run(coro)


def test_do_on_computer_runs_the_task_and_reports_the_result(monkeypatch):
    sent = []

    async def send(msg):
        sent.append(msg)

    async def fake_run(goal, emit, token, **kw):
        emit({"type": "step", "label": "Opened WhatsApp", "ok": True})
        emit({"type": "done", "summary": "Opened WhatsApp."})

    monkeypatch.setattr(computer_agent, "run", fake_run)
    monkeypatch.setattr(control_prefs, "switched_off", lambda: False)
    got = _run(live_tools.answer({"id": "1", "name": "do_on_computer", "args": {"task": "whatsapp kholo"}}, send))
    assert got == {"id": "1", "name": "do_on_computer", "response": {"result": "Opened WhatsApp."}}
    assert sent == [{"type": "action_step", "label": "Opened WhatsApp", "ok": True}]


def test_a_question_from_the_computer_is_passed_back(monkeypatch):
    async def fake_run(goal, emit, token, **kw):
        emit({"type": "question", "question": "Which account?"})

    monkeypatch.setattr(computer_agent, "run", fake_run)
    monkeypatch.setattr(control_prefs, "switched_off", lambda: False)
    got = _run(live_tools.answer({"id": "2", "name": "do_on_computer", "args": {"task": "x"}}, lambda m: asyncio.sleep(0)))
    assert got["response"]["result"] == "Stopped to ask: Which account?"


def test_the_capabilities_switch_stops_it(monkeypatch):
    ran = []
    monkeypatch.setattr(computer_agent, "run", lambda *a, **k: ran.append(1))
    monkeypatch.setattr(control_prefs, "switched_off", lambda: True)
    got = _run(live_tools.answer({"id": "3", "name": "do_on_computer", "args": {"task": "open chrome"}},
                                 lambda m: asyncio.sleep(0)))
    assert got["response"]["result"] == control_prefs.OFF_MESSAGE and not ran


def test_smaran_controls_go_to_the_page_and_deletes_are_confirmed_there():
    sent = []

    async def send(msg):
        sent.append(msg)

    got = _run(live_tools.answer({"id": "4", "name": "smaran_control",
                                  "args": {"action": "open_settings", "tab": "voice"}}, send))
    assert sent == [{"type": "ui_action", "action": "open_settings", "tab": "voice"}]
    assert got["response"]["result"] == "Done in the app."
    got = _run(live_tools.answer({"id": "5", "name": "smaran_control", "args": {"action": "clear_history"}}, send))
    assert "nothing is deleted until the person confirms" in got["response"]["result"]
    got = _run(live_tools.answer({"id": "6", "name": "smaran_control", "args": {"action": "format_disk"}}, send))
    assert got["response"]["result"] == "Unknown control."


def test_unknown_function():
    got = _run(live_tools.answer({"id": "7", "name": "rm_rf", "args": {}}, lambda m: asyncio.sleep(0)))
    assert "no function" in got["response"]["result"]


def test_an_unsigned_local_caller_gets_no_hands():
    from app.main import _websocket_may_act

    class FakeSocket:
        cookies = {}
        query_params = {}

    assert _websocket_may_act(FakeSocket()) is False
