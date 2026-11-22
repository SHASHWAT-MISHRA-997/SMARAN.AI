"""The in-built browser's Run drives that same browser, and leaves it open.

It used to start the Live Browser - a separate window that refused
localhost and closed afterwards - so nothing it did appeared in the panel.
"""
from app.live_browser_routes import BrowseRequest, _CodeBrowser


class FakeBrowser:
    def __init__(self):
        self.closed = False
        self.opened = []

    def open(self, url):
        self.opened.append(url)
        return "Opened %s" % url

    def snapshot(self):
        return {"url": self.opened[-1] if self.opened else ""}

    def close(self):
        self.closed = True


class FakeComputer:
    def __init__(self):
        self.browser = FakeBrowser()
        self.action = ""
        self.remembered = []

    def _ensure(self, visible=False):
        return self.browser

    def _remember(self, browser, action):
        self.action = action
        self.remembered.append(action)


def test_run_uses_the_panel_browser_and_keeps_it_open():
    computer = FakeComputer()
    lent = _CodeBrowser(computer)
    lent.start()
    assert lent.open("http://localhost:3000") == "Opened http://localhost:3000"
    assert computer.remembered == ["Opened http://localhost:3000"]     # the panel's picture follows
    assert lent.snapshot()["url"] == "http://localhost:3000"
    lent.close()
    assert not computer.browser.closed                                  # still there to look at


def test_the_panel_asks_for_its_own_browser():
    assert BrowseRequest(task="x", target="code").target == "code"
    assert BrowseRequest(task="x").target == "live"
