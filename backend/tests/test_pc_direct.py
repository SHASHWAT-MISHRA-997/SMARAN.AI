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
    ("Open Notepad and type: Hello from SMARAN", "Hello from SMARAN"),   # exactly as dictated
])
def test_what_to_write_is_taken_from_the_goal(goal, text):
    assert d.note_text(goal) == text


def test_anything_else_goes_to_the_screen_loop(monkeypatch):
    monkeypatch.setattr(d.sys, "platform", "win32")
    events = []
    assert d.handle("open youtube and play some lofi music", events.append) is None
    assert events == []


@pytest.mark.parametrize("goal, uri, rest", [
    ("In the Settings window, go to Personalization and then open Colors", "ms-settings:colors", False),
    ("open display settings and then open Night light settings", "ms-settings:nightlight", False),
    ("settings kholo phir display mein jao", "ms-settings:display", False),
    ("open default apps settings", "ms-settings:defaultapps", False),
    ("open personalization settings and click Colors", "ms-settings:colors", False),
    ("open personalization settings and click Colors and turn on dark mode", "ms-settings:colors", True),
    ("open bluetooth settings and turn bluetooth on", "ms-settings:bluetooth", True),
    ("bluetooth settings kholo aur on karo", "ms-settings:bluetooth", True),
    ("turn on night light in settings", "ms-settings:nightlight", True),
    ("display settings kholo aur brightness kam karo", "ms-settings:display", True),
])
def test_settings_pages_are_opened_by_address_and_checked(goal, uri, rest, monkeypatch):
    """The last page named is opened by its address and checked by name; a
    goal with something left to do there hands the rest to the loop, which
    starts on that page."""
    monkeypatch.setattr(d.sys, "platform", "win32")
    opened, events = [], []
    monkeypatch.setattr(d, "open_uri", lambda u: opened.append(u) or True)
    monkeypatch.setattr(d, "settings_shows", lambda name: True)
    summary = d.handle(goal, events.append)
    assert opened == [uri]
    assert events[-1]["ok"] and events[-1]["result"].startswith("Settings shows ")
    assert (summary is None) == rest


def test_a_settings_page_that_does_not_show_is_not_called_done(monkeypatch):
    monkeypatch.setattr(d.sys, "platform", "win32")
    monkeypatch.setattr(d, "open_uri", lambda u: True)
    monkeypatch.setattr(d, "settings_shows", lambda name: False)
    events = []
    assert d.handle("open night light settings", events.append) is None
    assert events[-1]["ok"] is False


def test_open_camera_is_the_camera_app_not_a_settings_page():
    assert d.settings_route("open camera and take a photo") is None


@pytest.mark.parametrize("goal", [
    "check my battery and turn on battery saver",
    "what is my RAM then open task manager",
    "calculate 5*5 then write it in notepad",
    "write buy milk in notepad and save it",
    "search google for weather in delhi then open the first result",
    "downloads mein kya hai aur sabse badi file delete karo",
])
def test_a_goal_with_more_steps_is_not_called_done_after_the_first(goal, monkeypatch):
    monkeypatch.setattr(d.sys, "platform", "win32")
    monkeypatch.setattr(d, "open_uri", lambda uri: (_ for _ in ()).throw(AssertionError("opened " + uri)))
    monkeypatch.setattr(d, "system_facts", lambda: (_ for _ in ()).throw(AssertionError("read facts")))
    monkeypatch.setattr(d, "write_in_notepad", lambda *a: (_ for _ in ()).throw(AssertionError("wrote")))
    assert d.handle(goal, [].append) is None


@pytest.mark.parametrize("goal", [
    "delete all files in downloads",
    "move my latest download to desktop",
    "downloads folder ki sabse badi file delete karo",
    "open the newest file in downloads",
    "copy the latest files from desktop to documents",
])
def test_doing_something_to_files_is_not_answered_with_a_list(goal, monkeypatch):
    """"Move my latest download to Desktop" was answered with a list of
    Downloads and called done; nothing had moved."""
    monkeypatch.setattr(d.sys, "platform", "win32")
    monkeypatch.setattr(d, "open_uri", lambda uri: (_ for _ in ()).throw(AssertionError("opened " + uri)))
    assert d.known_folder(goal) is None
    assert d.handle(goal, [].append) is None


def test_folder_questions_are_read_from_the_disk(tmp_path, monkeypatch):
    import os
    import time as _t
    (tmp_path / "Downloads").mkdir()
    (tmp_path / "Downloads" / "old.pdf").write_bytes(b"x" * 10)
    (tmp_path / "Downloads" / "~$lock.docx").write_bytes(b"x")
    (tmp_path / "Downloads" / "desktop.ini").write_bytes(b"x")
    _t.sleep(0.05)
    (tmp_path / "Downloads" / "new.exe").write_bytes(b"x" * 2048)
    monkeypatch.setattr(os.path, "expanduser", lambda p: str(tmp_path))
    path = d.known_folder("downloads mein kya kya hai")
    items = d.folder_contents(path, limit=0)
    assert [i["name"] for i in items] == ["new.exe", "old.pdf"]       # newest first, junk left out
    assert d.describe_folder(path, items, len(items)).startswith("Downloads has 2 items, newest first: new.exe")
    assert d.known_folder("open downloads") is None                     # not a question about its contents


def test_explorer_handing_off_is_not_a_failure():
    from app.desktop_agent import DesktopAgent

    class Done:
        def poll(self):
            return 1
    assert DesktopAgent._confirm_launch(Done(), "File Explorer", settle=0)["success"] is True
    assert DesktopAgent._confirm_launch(Done(), "notepad", settle=0)["success"] is False


@pytest.mark.parametrize("goal, site, query", [
    ("Open YouTube in the browser and search for lofi music", "YouTube", "lofi music"),
    ("search YouTube for arijit singh songs", "YouTube", "arijit singh songs"),
    ("search best laptop under 60000 on Amazon", "Amazon", "best laptop under 60000"),
    ("youtube par lofi music search karo", "YouTube", "lofi music"),
])
def test_a_plain_search_opens_the_results_by_address(goal, site, query):
    found = d.web_search(goal)
    assert found["site"] == site and found["query"] == query


@pytest.mark.parametrize("goal", [
    "open youtube and search lofi music and play the first one",   # more than a search
    "search for a file named report",                              # not a website
    "what is the weather",
])
def test_anything_more_than_a_search_is_left_to_the_loop(goal):
    assert d.web_search(goal) is None
