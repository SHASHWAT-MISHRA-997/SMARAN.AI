"""SMARAN operating the computer: the loop, and what it will not do alone."""
import asyncio
import base64
import io

import pytest

from app import computer_agent as ca, control_session


def _png(w=1920, h=1080):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (w, h), "white").save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def fake_screen(monkeypatch):
    monkeypatch.setattr(ca, "capture", lambda: _png())
    # The real desktop's windows are not part of these tests (Disk Management
    # open on the machine running them would block every step).
    monkeypatch.setattr(ca, "_visible_window_titles", lambda: [])
    done = []

    async def act(step, scale, token=""):
        done.append((step["action"], round(float(step.get("x", 0)) * scale) if "x" in step else None))
        return {"success": True, "message": "ok"}
    monkeypatch.setattr(ca, "act", act)
    return done


def _run(replies, token=None, goal="goal"):
    it = iter(replies)
    events = []
    token = token or control_session.begin("test")
    asyncio.run(ca.run(goal, events.append, token,
                       see=lambda prompt, image: {"answer": next(it), "model": "m", "where": "local"}))
    return events


def test_steps_scale_back_to_the_real_screen(fake_screen):
    events = _run(['{"action":"click","x":640,"y":360}', '{"action":"done","summary":"ok"}',
                   '{"visible": true, "evidence": "it is there"}'])
    assert fake_screen == [("click", 960)]          # 1280-wide image, 1920-wide screen
    assert events[-1] == {"type": "done", "summary": "ok", "steps": 2}


def test_money_and_passwords_become_a_question(fake_screen):
    events = _run(['{"thought":"press Place order to buy it","action":"click","x":5,"y":5}'])
    assert fake_screen == [] and events[-1]["type"] == "question"
    events = _run(['{"action":"type","text":"Hunter2!xyz"}'])
    assert fake_screen == [] and events[-1]["type"] == "question"
    events = _run(['{"action":"open_app","name":"paytm"}'])
    assert fake_screen == [] and events[-1]["type"] == "question"


def test_stop_ends_the_run_before_the_next_step(fake_screen):
    token = control_session.begin("test")
    control_session.stop(token)
    events = _run(['{"action":"click","x":1,"y":1}'], token)
    assert fake_screen == [] and events == [{"type": "stopped"}]


def test_a_model_that_never_acts_is_given_up_on(fake_screen):
    events = _run(["I think so", "hmm", "maybe"])
    assert events[-1]["type"] == "error" and "without an action" in events[-1]["message"]


def test_the_action_is_found_however_it_is_wrapped():
    assert ca.parse('Sure!\n```json\n{"action": "key", "key": "ctrl+l"}\n```')["key"] == "ctrl+l"
    assert ca.parse('{"note": {"a": 1}} then {"action":"done"}')["action"] == "done"
    assert ca.parse("no json here") is None


def test_the_grid_image_is_model_sized():
    image, scale, size, preview = ca.prepare(_png())
    assert size == (1280, 720) and scale == 1.5
    from PIL import Image
    assert Image.open(io.BytesIO(base64.b64decode(preview))).size[0] <= 720


def test_computer_use_off_stops_keys(monkeypatch):
    from app import control_prefs
    monkeypatch.setattr(control_prefs, "load", lambda: {"computer_use_enabled": False})
    out = asyncio.run(ca.act({"action": "key", "key": "enter"}, 1.0, ""))
    assert out["blocked"]


def test_done_is_checked_on_a_fresh_screenshot(fake_screen):
    events = _run(['{"action":"type","text":"hello"}', '{"action":"done","summary":"typed it"}',
                   '{"visible": false, "evidence": "the document is empty"}',
                   '{"action":"type","text":"hello"}', '{"action":"done","summary":"typed it"}',
                   '{"visible": true, "evidence": "hello is shown"}'])
    assert [a for a, _x in fake_screen] == ["type", "type"]
    assert any(e.get("result", "").startswith("Not done yet: the document is empty") for e in events)
    assert events[-1]["type"] == "done"


def test_select_all_and_save_wait_for_the_owner_unless_asked(fake_screen):
    events = _run(['{"action":"key","key":"ctrl+a"}'], goal="open notepad and type hello")
    assert fake_screen == [] and events[-1]["type"] == "question"
    events = _run(['{"action":"key","key":"ctrl+s"}'], goal="open notepad and type hello")
    assert fake_screen == [] and events[-1]["type"] == "question"
    _run(['{"action":"key","key":"ctrl+a"}', '{"action":"done","summary":"x"}', '{"visible": true}'],
         goal="clear the text box")
    assert fake_screen == [("key", None)]


def test_the_same_click_three_times_stops_and_asks(fake_screen, monkeypatch):
    """Seen on the owner's PC: one dialog, 'Click at (439, 691)' until all 25 steps were gone."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    click = '{"action":"click","x":300,"y":400,"thought":"click Yes"}'
    events = _run([click] * 10)
    assert [e["type"] for e in events if e["type"] == "step"] == ["step"] * 3
    assert events[-1]["type"] == "question" and "three times" in events[-1]["question"]


def test_the_record_keeps_everything_that_was_typed(fake_screen, monkeypatch):
    """A 60-character label in the record made the model type the rest of a path again."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    long_text = 'notepad.exe "C:\\Users\\shash\\AppData\\Local\\Temp\\ph\\smaran-steer-test.txt"'
    prompts = []
    replies = iter([json_type(long_text), '{"action":"done","summary":"typed"}', '{"visible": true, "evidence": "x"}'])

    def see(prompt, image):
        prompts.append(prompt)
        return {"answer": next(replies), "model": "m", "where": "local"}

    asyncio.run(ca.run("type it", lambda e: None, control_session.begin("t"), see=see))
    assert "smaran-steer-test.txt" in prompts[1] and "Typed the full text" in prompts[1]


def json_type(text):
    import json
    return json.dumps({"action": "type", "text": text})


def test_no_click_or_key_while_a_delete_or_disk_window_is_open(fake_screen, monkeypatch):
    """Seen live: Enter pressed three times beside a paused 'Deleting 2,59,074 items'."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "_visible_window_titles",
                        lambda: ["Run", "Paused - 0% complete", "Deleting 2,59,074 items", "Disk Management"])
    events = _run(['{"action":"key","key":"enter"}'])
    assert fake_screen == []                         # nothing was pressed
    assert events[-1]["type"] == "question" and "Deleting 2,59,074 items" in events[-1]["question"]


def test_ordinary_windows_do_not_block(fake_screen, monkeypatch):
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "_visible_window_titles", lambda: ["Run", "Untitled - Notepad", "SMARAN.AI"])
    events = _run(['{"action":"key","key":"enter"}', '{"action":"done","summary":"ok"}',
                   '{"visible": true, "evidence": "x"}'])
    assert fake_screen == [("key", None)]


def test_the_real_window_list_works_here():
    import sys
    titles = ca._visible_window_titles()
    assert isinstance(titles, list)
    if sys.platform == "win32":
        assert titles, "a Windows desktop always has visible windows"
