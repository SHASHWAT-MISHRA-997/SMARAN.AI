"""A computer of its own for each dot: its browser profile is its own and is
kept; Take over pauses the dot until the person hands back; paused time does
not count against the check-in; browser tools exist only for dots.

The browser here is a stand-in, so these run anywhere. The real-browser
checks (a sign-in really survives a restart, and really does not reach another
dot) are at the end, skipped where no Chrome or Edge is installed.
"""
import asyncio
import os
import threading
import time

import pytest

from app import dot_computer, dots, live_browser
from app.agent import safety
from app.agent import tools as toolbox


class FakeBrowser:
    made = []

    def __init__(self, profile="", keep_profile=False, headless=False):
        self.profile, self.keep_profile, self.headless = profile, keep_profile, headless
        self.opened = []
        self.running = False
        self.last = {}
        FakeBrowser.made.append(self)

    def start(self):
        os.makedirs(self.profile, exist_ok=True)
        self.running = True

    def alive(self):
        return self.running

    def close(self):
        self.running = False

    def open(self, url):
        url = live_browser.check_url(url)
        self.opened.append(url)
        self.last = {"url": url, "title": "Page", "elements": [{"id": 1, "tag": "button", "label": "Go"}],
                     "text": "hello"}
        return "Opened %s" % url

    def snapshot(self):
        return self.last or {"url": "about:blank", "title": "", "elements": [], "text": ""}

    def click(self, element):
        return "Clicked \"Go\""

    def type(self, element, text, enter=False):
        return "Typed"

    def screenshot(self):
        return "data:image/jpeg;base64,AAAA"

    def send(self, method, params=None, timeout=1):
        return {}

    def evaluate(self, expression):
        return self.last.get("url", "about:blank") if "href" in expression else "Page"


@pytest.fixture(autouse=True)
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(dots.settings, "DATA_DIR", str(tmp_path))
    dots.Engine._instance = None
    FakeBrowser.made = []
    dot_computer._computers.clear()
    real_init = dot_computer.Computer.__init__

    def with_fake(self, dot_id, factory=None):
        real_init(self, dot_id, factory=FakeBrowser)
    monkeypatch.setattr(dot_computer.Computer, "__init__", with_fake)

    async def quiet(dot, report, requests):
        return None
    monkeypatch.setattr(dots, "notify", quiet)
    yield
    dot_computer._computers.clear()


def test_each_dot_has_its_own_kept_profile_outside_its_folder():
    a, b = dots.create("A", "watch a"), dots.create("B", "watch b")
    pa, pb = dot_computer.profile_dir(a["id"]), dot_computer.profile_dir(b["id"])
    assert pa != pb
    # Outside the dot's folder: its file tools cannot read its own cookies.
    folder = os.path.realpath(dots.workspace(a["id"]))
    assert not os.path.realpath(pa).startswith(folder + os.sep)
    out = toolbox.execute("browser_open", {"url": "example.com"}, dots.workspace(a["id"]))
    assert "Opened https://example.com" in out and "#1 button \"Go\"" in out
    made = FakeBrowser.made[-1]
    assert made.profile == pa and made.keep_profile and made.headless   # no window while working alone


def test_browser_tools_exist_only_for_dots(tmp_path):
    out = toolbox.execute("browser_open", {"url": "example.com"}, str(tmp_path / "some-project"))
    assert "Only dots" in out and not FakeBrowser.made
    assert "browser_open" not in toolbox.describe_tools()                  # Code is not shown them
    assert "browser_open" in toolbox.describe_tools(["browser_open"])


def test_the_local_network_is_still_refused():
    d = dots.create("A", "watch a")
    out = toolbox.execute("browser_open", {"url": "http://192.168.1.1/admin"}, dots.workspace(d["id"]))
    assert "local network" in out or "this computer" in out


def test_browsing_needs_no_approval_but_manual_mode_still_asks():
    assert safety.decide("browser_open", {"url": "x"}, "smart", [])["verdict"] == "allow"
    assert safety.decide("browser_click", {"element": 1}, "smart", [])["verdict"] == "allow"
    assert safety.decide("browser_click", {"element": 1}, "manual", [])["verdict"] == "ask"


def test_take_over_pauses_every_tool_until_hand_back():
    d = dots.create("A", "watch a")
    root = dots.workspace(d["id"])
    toolbox.execute("browser_open", {"url": "example.com"}, root)
    computer = dot_computer.get(d["id"])
    state = computer.take_over()
    assert state["taken"] and state["window"]                               # reopened with a window
    assert FakeBrowser.made[-1].headless is False and FakeBrowser.made[-1].opened == ["https://example.com"]

    done = {}

    def dot_step():
        done["out"] = toolbox.execute("list_files", {}, root)               # not a browser tool: still waits
        done["at"] = time.time()

    worker = threading.Thread(target=dot_step)
    worker.start()
    time.sleep(1.2)
    assert "out" not in done, "the dot must wait while the person has its computer"
    handed = time.time()
    computer.hand_back()
    worker.join(5)
    assert done["at"] >= handed and "Only dots" not in done["out"]


def test_after_hand_back_old_element_numbers_are_refused():
    d = dots.create("A", "watch a")
    root = dots.workspace(d["id"])
    toolbox.execute("browser_open", {"url": "example.com"}, root)
    computer = dot_computer.get(d["id"])
    computer.take_over()
    computer.hand_back()
    assert "browser_read first" in toolbox.execute("browser_click", {"element": "1"}, root)
    toolbox.execute("browser_read", {}, root)
    assert "Clicked" in toolbox.execute("browser_click", {"element": "1"}, root)


def test_a_person_holding_it_too_long_ends_the_step_not_the_app():
    d = dots.create("A", "watch a")
    computer = dot_computer.get(d["id"])
    computer.take_over()
    said = computer.wait_turn(limit=0.6)
    assert said and "taken over" in said


def test_paused_time_does_not_count_against_the_check_in(monkeypatch):
    monkeypatch.setattr(dots, "RUN_TIMEOUT", 2)
    d = dots.create("A", "watch a")
    computer = dot_computer.get(d["id"])

    async def agent_run(task, root, approve, mode, max_steps, tools=None):
        computer.take_over()
        # The person holds the computer for longer than the whole time limit.
        def release():
            time.sleep(3)
            computer.hand_back()
        threading.Thread(target=release).start()
        out = await asyncio.to_thread(toolbox.execute, "list_files", {}, root)
        yield {"type": "message", "text": "Checked. " + out[:10]}

    out = asyncio.run(dots.run_once(d["id"], agent_run))
    assert out["status"] == "done", out
    assert computer.paused_seconds() >= 2.5


def test_a_check_in_closes_the_window_but_not_while_the_person_has_it():
    d = dots.create("A", "watch a")

    async def browses(task, root, approve, mode, max_steps, tools=None):
        await asyncio.to_thread(toolbox.execute, "browser_open", {"url": "example.com"}, root)
        yield {"type": "message", "text": "done"}

    asyncio.run(dots.run_once(d["id"], browses))
    assert not FakeBrowser.made[-1].running                               # closed after the check-in
    assert os.path.isdir(dot_computer.profile_dir(d["id"]))               # the profile is kept

    computer = dot_computer.get(d["id"])
    computer.take_over()
    computer.finish_run()
    assert FakeBrowser.made[-1].running                                   # the person's window stays


def test_deleting_a_dot_deletes_its_browser_and_sign_ins():
    d = dots.create("A", "watch a")
    toolbox.execute("browser_open", {"url": "example.com"}, dots.workspace(d["id"]))
    assert os.path.isdir(dot_computer.profile_dir(d["id"]))
    dots.remove(d["id"])
    assert not os.path.exists(os.path.dirname(dot_computer.profile_dir(d["id"])))
    assert dot_computer.existing(d["id"]) is None


def test_the_api(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI()
    app.include_router(dots.router)
    app.dependency_overrides[dots._user] = lambda: {"id": 1}
    client = TestClient(app)
    d = dots.create("A", "watch a")
    status = client.get("/api/dots/%s/computer" % d["id"]).json()
    assert status["open"] is False and status["folder"] == dots.workspace(d["id"])
    taken = client.post("/api/dots/%s/computer/take-over" % d["id"]).json()
    assert taken["taken"] and taken["window"]
    assert client.get("/api/dots/%s/computer" % d["id"]).json()["screenshot"].startswith("data:image/jpeg")
    assert client.post("/api/dots/%s/computer/hand-back" % d["id"]).json()["taken"] is False
    assert client.post("/api/dots/%s/computer/close" % d["id"]).json() == {"closed": True}
    assert client.delete("/api/dots/%s/computer/browser-data" % d["id"]).json() == {"forgotten": True}
    assert client.get("/api/dots/nosuchdot1/computer").status_code == 404


# --- with a real browser -----------------------------------------------------------

real = pytest.mark.skipif(not live_browser.find_browser(), reason="no Chromium-family browser on this machine")


@real
def test_real_a_sign_in_is_kept_for_that_dot_and_only_that_dot(tmp_path):
    """A cookie stands in for a sign-in. It must survive the browser closing
    and opening again for the same dot, and must not exist for another dot."""
    def cookies(profile):
        b = live_browser.LiveBrowser(profile=profile, keep_profile=True, headless=True)
        b.start()
        try:
            b.send("Network.enable")
            return b, {c["name"] for c in b.send("Network.getAllCookies").get("cookies", [])}
        except Exception:
            b.close()
            raise

    a, other = str(tmp_path / "a" / "browser"), str(tmp_path / "b" / "browser")
    b, before = cookies(a)
    b.send("Network.setCookie", {"name": "signed_in", "value": "yes", "domain": "example.com",
                                 "path": "/", "secure": True, "expires": time.time() + 86400})
    b.close()
    assert os.path.isdir(a), "a kept profile is not deleted on close"

    b, after = cookies(a)
    b.close()
    assert "signed_in" in after, "the sign-in must still be there next time"

    b, elsewhere = cookies(other)
    b.close()
    assert "signed_in" not in elsewhere, "another dot must not have it"


def test_a_link_in_markdown_backticks_that_it_read_is_not_called_unverified():
    seen = ["ADDRESS: https://example.com/\nELEMENTS:\n  #1 a \"Learn more\" -> https://iana.org/help/example-domains"]
    out = dots.mark_unverified_links("Opened `https://example.com`; it links to **https://iana.org/help/example-domains**. "
                                     "See `https://made-up.example/x`.", seen)
    assert out.count("unverified") == 1 and "made-up.example/x (unverified" in out
