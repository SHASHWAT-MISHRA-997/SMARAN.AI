"""Whole computer presses controls by Windows' own name for them, and the
safety rules see that name."""
import asyncio

from app import computer_agent as ca
from app import ui_tree


def test_pressing_a_buy_button_by_number_still_needs_the_owner():
    step = {"action": "press", "element": 5, "element_name": "Buy now", "thought": "continue"}
    assert ca.needs_owner(step, "get me this phone")


def test_filling_a_password_box_needs_the_owner():
    step = {"action": "fill", "element": 2, "element_name": "Password", "text": "hunter2"}
    assert ca.needs_owner(step, "log in")


def test_an_ordinary_press_is_allowed():
    step = {"action": "press", "element": 19, "element_name": "About", "thought": "open About"}
    assert ca.needs_owner(step, "show me the About page") is None


def test_a_number_that_is_not_in_the_list_is_refused_without_pressing(monkeypatch):
    from app import control_prefs, control_session
    monkeypatch.setattr(control_prefs, "load", lambda: {"computer_use_enabled": True})
    monkeypatch.setattr(control_session, "is_running", lambda token: True)
    monkeypatch.setattr(ui_tree, "operate", lambda *a, **k: (_ for _ in ()).throw(AssertionError("pressed")))
    result = asyncio.run(ca.act({"action": "press", "element": 99, "element_name": ""}, 1.0, "t"))
    assert result["success"] is False and "no control [99]" in result["error"]


def test_the_list_reads_as_numbered_named_controls():
    tree = {"window": "Settings", "elements": [{"i": 0, "name": "Back", "type": "Button", "x": 1, "y": 1},
                                               {"i": 7, "name": "System", "type": "ListItem", "x": 2, "y": 2}]}
    assert ui_tree.listing(tree) == '[0] Button "Back"\n[7] ListItem "System"'


def test_describe_names_the_control():
    assert ca.describe({"action": "press", "element": 7, "element_name": "System"}) == 'Press "System"'
    assert ca.describe({"action": "fill", "element": 3, "element_name": "Search", "text": "wifi"}) == \
        'Fill "Search" with "wifi"'


def test_an_incomplete_step_from_the_fast_path_is_not_carried_out():
    tree = {"elements": [{"i": 3, "name": "Apps"}]}
    assert ca._complete({"action": "press", "element": 3}, tree)
    assert not ca._complete({"action": "press", "element": 9}, tree)        # not in the list
    assert not ca._complete({"action": "key"}, tree)                        # "Press None"
    assert not ca._complete({"action": "fill", "element": 3}, tree)         # no text
    assert ca._complete({"action": "done", "summary": "ok"}, tree)
