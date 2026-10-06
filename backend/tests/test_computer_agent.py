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
    monkeypatch.setattr(ca, "foreground_title", lambda: "")
    monkeypatch.setattr(ca, "focused_text", lambda: None)
    monkeypatch.setattr(ca, "window_text", lambda title: None)
    monkeypatch.setattr(ca, "shell_in_front", lambda: False)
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


def test_open_file_opens_documents_and_refuses_programs(tmp_path, monkeypatch):
    opened = []
    monkeypatch.setattr(ca.os, "startfile", lambda p: opened.append(p), raising=False)
    monkeypatch.setattr(ca.subprocess, "Popen", lambda args: opened.append(args[-1]))
    note = tmp_path / "note.txt"
    note.write_text("x")
    assert ca.open_file(f'"{note}"')["success"] and opened == [str(note)]
    tool = tmp_path / "evil.bat"
    tool.write_text("x")
    assert not ca.open_file(str(tool))["success"]
    assert not ca.open_file(str(tmp_path / "missing.txt"))["success"]
    assert not ca.open_file("notes.txt")["success"]          # not a full path
    assert len(opened) == 1


def test_open_file_is_an_action_the_agent_can_take(fake_screen, monkeypatch, tmp_path):
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    assert "open_file" in ca.PROMPT
    assert ca.describe({"action": "open_file", "path": "C:/a.txt"}) == "Open the file C:/a.txt"


def test_no_typing_into_another_window_after_opening_a_file(fake_screen, monkeypatch, tmp_path):
    """Seen live: open_file, then typed at once - into Brave, which was in front."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    note = tmp_path / "steer-test.txt"
    note.write_text("x")
    fronts = iter(["SMARAN.AI", "Example - Brave", "*steer-test.txt - Notepad"])
    monkeypatch.setattr(ca, "foreground_title", lambda: next(fronts))
    real_act = ca.act

    async def act(step, scale, token=""):
        if step["action"] == "open_file":
            return {"success": True, "message": "Opened"}
        return await real_act(step, scale, token)

    monkeypatch.setattr(ca, "act", act)
    typed = '{"action":"type","text":"namaste"}'
    events = _run([json_open(str(note)), typed, typed, '{"action":"done","summary":"ok"}',
                   '{"visible": true, "evidence": "x"}'])
    steps = [e for e in events if e["type"] == "step"]
    assert steps[1]["ok"] is False and "is not in front" in steps[1]["result"] and "Brave" in steps[1]["result"]
    assert fake_screen == [("type", None)]          # typed once - when Notepad was in front


def json_open(path):
    import json
    return json.dumps({"action": "open_file", "path": path})


def test_computer_note_stays_in_every_later_prompt(fake_screen, monkeypatch):
    from app import agent_steer
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    prompts = []
    replies = iter(['{"action":"wait","seconds":1}'] * 11 + ['{"action":"ask","question":"?"}'])

    def see(prompt, image):
        prompts.append(prompt)
        if len(prompts) == 1:
            agent_steer.add("computer", "type namaste instead of hello")
        return {"answer": next(replies), "model": "m", "where": "local"}

    real_sleep = asyncio.sleep

    async def no_wait(*_a, **_k):
        await real_sleep(0)
    monkeypatch.setattr(asyncio, "sleep", no_wait)
    asyncio.run(ca.run("type hello", lambda e: None, control_session.begin("t"), see=see))
    assert "type namaste instead of hello" in prompts[-1] and len(prompts) >= 11


def test_the_prompt_forbids_touching_other_apps():
    assert "Never close, minimise, move or click inside another app" in ca.PROMPT


def test_typing_landed_reads_the_field():
    note = {"window": "a.txt - Notepad", "control": "RichEditD2DPT", "text": "first line\r\n"}
    after = {**note, "text": "first line\r\nnamaste from SMARAN"}
    assert ca.typing_landed("namaste from SMARAN", note, after) is True
    assert ca.typing_landed("namaste from SMARAN", note, note) is False
    assert ca.typing_landed("namaste from SMARAN", None, None) is None        # unreadable app
    twice = {**note, "text": "namaste from SMARAN"}
    assert ca.typing_landed("namaste from SMARAN", twice, twice) is False      # was there already


def test_a_type_that_did_not_land_is_reported_as_failed(fake_screen, monkeypatch):
    """Seen live: 'Typed: namaste from SMARAN', then 'done' - and the document unchanged."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    field = {"window": "t.txt - Notepad", "control": "RichEditD2DPT", "text": "SMARAN computer-use test file."}
    monkeypatch.setattr(ca, "focused_text", lambda: field)          # never changes: the text went elsewhere
    events = _run(['{"action":"type","text":"namaste from SMARAN"}', '{"action":"ask","question":"?"}'])
    step = [e for e in events if e["type"] == "step"][0]
    assert step["ok"] is False and "not in the text" in step["result"]


def test_a_type_that_landed_says_it_was_read_back(fake_screen, monkeypatch):
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    reads = iter([{"window": "t.txt - Notepad", "control": "RichEditD2DPT", "text": "x"},
                  {"window": "t.txt - Notepad", "control": "RichEditD2DPT", "text": "x namaste"}])
    monkeypatch.setattr(ca, "focused_text", lambda: next(reads))
    events = _run(['{"action":"type","text":"namaste"}', '{"action":"ask","question":"?"}'])
    step = [e for e in events if e["type"] == "step"][0]
    assert step["ok"] is True and "read back" in step["result"]


def test_focused_text_reads_nothing_off_windows_or_returns_a_dict():
    got = ca.focused_text()
    assert got is None or {"window", "control", "text"} <= set(got)


def test_no_typing_when_only_the_taskbar_is_in_front(fake_screen, monkeypatch):
    """Seen live: a click on Notepad's taskbar button minimised it, then the text went nowhere."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    monkeypatch.setattr(ca, "shell_in_front", lambda: True)
    events = _run(['{"action":"type","text":"namaste"}', '{"action":"ask","question":"?"}'])
    step = [e for e in events if e["type"] == "step"][0]
    assert step["ok"] is False and "no window is in front" in step["result"]
    assert fake_screen == []


def test_done_is_refused_while_the_opened_file_lacks_the_text(fake_screen, monkeypatch, tmp_path):
    """Seen live: 'Goal reached' - the screen check saw 'namaste' in SMARAN's own step list."""
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    note = tmp_path / "steer-test.txt"
    note.write_text("x")
    doc = {"text": "SMARAN computer-use test file."}
    monkeypatch.setattr(ca, "window_text", lambda title: {"window": title + " - Notepad",
                                                          "control": "RichEditD2DPT", "text": doc["text"]})
    real_act = ca.act

    async def act(step, scale, token=""):
        if step["action"] == "open_file":
            return {"success": True, "message": "Opened"}
        return await real_act(step, scale, token)

    monkeypatch.setattr(ca, "act", act)
    yes = '{"visible": true, "evidence": "namaste is shown"}'
    done = '{"action":"done","summary":"ok"}'
    events = _run([json_open(str(note)), '{"action":"type","text":"namaste from SMARAN"}',
                   done, yes, done, yes, done, done])
    checks = [e for e in events if e.get("label") == "Read the document"]
    assert checks and all(c["ok"] is False for c in checks)
    assert not any(e["type"] == "done" for e in events)
    assert events[-1]["type"] == "question" and "steer-test.txt" in events[-1]["question"]


def test_done_is_accepted_once_the_file_has_the_text(fake_screen, monkeypatch, tmp_path):
    monkeypatch.setattr(ca, "second_opinion", lambda goal, step: None)
    monkeypatch.setattr(ca, "needs_owner", lambda step, goal: None)
    note = tmp_path / "steer-test.txt"
    note.write_text("x")
    monkeypatch.setattr(ca, "window_text", lambda title: {"window": title, "control": "Edit",
                                                          "text": "x\r\nnamaste from SMARAN"})

    async def act(step, scale, token=""):
        return {"success": True, "message": "ok"}

    monkeypatch.setattr(ca, "act", act)
    events = _run([json_open(str(note)), '{"action":"type","text":"namaste from SMARAN"}',
                   '{"action":"done","summary":"ok"}', '{"visible": true, "evidence": "x"}'])
    assert events[-1]["type"] == "done"


def test_window_text_reads_nothing_or_a_dict():
    got = ca.window_text("no window has this title 9f3c")
    assert got is None
