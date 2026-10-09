"""Whole-computer tasks with an exact answer are done directly, not by
guessing pixels on a screenshot."""
import pytest

from app import pc_direct as d


@pytest.mark.parametrize("goal, page", [
    ("Open Settings and tell me which Windows version this is", "ms-settings:about"),
    ("open bluetooth settings", "ms-settings:bluetooth"),
    ("open wifi settings", "ms-settings:network-wifi"),
    ("settings kholo display ke", "ms-settings:display"),
])
def test_settings_pages_open_by_address(goal, page):
    assert d.settings_page(goal)[0] == page


@pytest.mark.parametrize("goal, wanted", [
    ("Open Settings and tell me which Windows version this is", ["windows"]),
    ("kitni RAM hai is computer mein?", ["ram"]),
    ("what is my battery level", ["battery"]),
    ("Open Notepad and write a short note saying the build passed", []),
])
def test_questions_about_this_computer(goal, wanted):
    assert d.asked_facts(goal) == wanted


@pytest.mark.parametrize("goal, value", [
    ("Open the Calculator and work out 1234 x 56", 69104),
    ("calculate 12.5 * 4", 50),
    ("what is 100 divided by 8", 12.5),
    ("work out 2 ^ 10", 1024),
])
def test_sums_are_worked_out_exactly(goal, value):
    assert d.arithmetic(goal)["value"] == value


def test_text_that_is_not_a_sum_is_left_alone():
    assert d.arithmetic("open calculator") is None
    assert d.arithmetic("calculate the meaning of life") is None


def test_facts_are_described_from_what_windows_said():
    facts = {"os_name": "Microsoft Windows 11 Home", "display_version": "24H2", "build": "26100.1",
             "architecture": "64-bit", "ram_gb": 15.4, "battery_percent": None}
    text = d.describe_facts(facts, ["windows", "ram", "battery"])
    assert "Windows 11 Home 24H2 (build 26100.1, 64-bit)" in text
    assert "15.4 GB" in text and "No battery" in text


@pytest.mark.parametrize("goal, text", [
    ("Open Notepad and write a short note saying the build passed", "The build passed."),
    ("notepad mein likho ki meeting kal 5 baje hai", "Meeting kal 5 baje hai."),
    ("Open Notepad and type: Hello from SMARAN", "Hello from SMARAN."),
])
def test_what_to_write_is_taken_from_the_goal(goal, text):
    assert d.note_text(goal) == text


def test_anything_else_goes_to_the_screen_loop(monkeypatch):
    monkeypatch.setattr(d.sys, "platform", "win32")
    events = []
    assert d.handle("open youtube and play some lofi music", events.append) is None
    assert events == []


@pytest.mark.parametrize("goal", [
    "In the Settings window, go to Personalization and then open Colors",
    "open bluetooth settings and turn bluetooth on",
    "settings kholo phir display mein jao",
])
def test_a_goal_with_more_steps_is_not_called_done_after_the_first(goal, monkeypatch):
    monkeypatch.setattr(d.sys, "platform", "win32")
    monkeypatch.setattr(d, "open_uri", lambda uri: (_ for _ in ()).throw(AssertionError("opened " + uri)))
    assert d.handle(goal, [].append) is None
