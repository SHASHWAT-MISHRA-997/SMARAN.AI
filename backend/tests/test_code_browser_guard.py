"""Code's built-in browser: what it may open and what it will not press.

It may look at the project's own dev server on this computer. It may not
browse this app's own API, be led to this computer by a page from the web,
or press something that cannot be taken back on a real site.
"""
import pytest

from app import live_browser
from app.live_browser import LiveBrowser, Refused, check_url


@pytest.fixture(autouse=True)
def own_ports():
    before = set(live_browser.OWN_PORTS)
    live_browser.OWN_PORTS.clear()
    yield
    live_browser.OWN_PORTS.clear()
    live_browser.OWN_PORTS.update(before)


def test_a_dev_server_opens_only_in_codes_browser():
    assert check_url("http://localhost:5173", allow_local=True) == "http://localhost:5173"
    assert check_url("http://127.0.0.1:8000/admin", allow_local=True)
    for address in ("http://localhost:5173", "http://127.0.0.1:8000", "http://[::1]:3000"):
        with pytest.raises(Refused):
            check_url(address)


def test_the_apps_own_port_is_never_a_page():
    live_browser.OWN_PORTS.add(3003)
    with pytest.raises(Refused):
        check_url("http://127.0.0.1:3003/api/chat/sessions", allow_local=True)
    with pytest.raises(Refused):
        check_url("http://localhost:3003", allow_local=True)
    assert check_url("http://localhost:3004", allow_local=True)


def test_the_local_network_is_refused_either_way():
    for address in ("http://192.168.1.1", "http://10.0.0.5:8080", "http://169.254.169.254/latest/meta-data",
                    "http://printer.local", "file:///C:/Windows/win.ini"):
        with pytest.raises(Refused):
            check_url(address, allow_local=True)


def test_a_page_from_the_web_cannot_send_the_browser_to_this_computer():
    browser = LiveBrowser(allow_local=True)
    sent = []
    browser._ws = type("WS", (), {"send": lambda self, text: sent.append(text)})()
    # the agent opened a public page; a frame or redirect then asks for localhost
    browser._on_local = False
    browser._decide({"requestId": "1", "request": {"url": "http://127.0.0.1:11434/api/tags"}})
    assert "Fetch.failRequest" in sent[-1] and browser.blocked
    # on the project's own page, its own frames load
    browser._on_local = True
    browser._decide({"requestId": "2", "request": {"url": "http://127.0.0.1:5173/frame.html"}})
    assert "Fetch.continueRequest" in sent[-1]


def _on_a_page(browser, label, monkeypatch):
    browser.last = {"elements": [{"id": 1, "tag": "button", "type": "", "role": "", "label": label}]}
    monkeypatch.setattr(browser, "evaluate", lambda expression: True)
    monkeypatch.setattr(browser, "_settle", lambda seconds=0: None)
    monkeypatch.setattr(browser, "_guard_where", lambda: None)


@pytest.mark.parametrize("label", ["Send", "Submit order", "Delete repository", "Publish", "Pay now",
                                   "Sign up", "Confirm"])
def test_what_cannot_be_taken_back_is_left_for_the_person_on_the_web(label, monkeypatch):
    browser = LiveBrowser(allow_local=True)
    _on_a_page(browser, label, monkeypatch)
    with pytest.raises(Refused, match="could not be undone"):
        browser.click(1)


def test_a_form_on_the_projects_own_page_is_pressed(monkeypatch):
    browser = LiveBrowser(allow_local=True)
    _on_a_page(browser, "Submit", monkeypatch)
    browser._on_local = True
    assert browser.click(1) == 'Clicked "Submit"'


def test_passwords_are_never_typed_even_on_a_local_page(monkeypatch):
    browser = LiveBrowser(allow_local=True)
    browser._on_local = True
    browser.last = {"elements": [{"id": 1, "tag": "input", "type": "password", "role": "", "label": "Password"}]}
    with pytest.raises(Refused, match="never typed"):
        browser.type(1, "hunter2")
