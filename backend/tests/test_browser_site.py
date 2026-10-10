"""'Chrome kholo aur Gmail open karo': the named browser with the site, checked
by its window title - and nothing more than opening is taken this way."""
import pytest

from app import pc_direct as d


@pytest.mark.parametrize("goal, browser, site", [
    ("Chrome kholo aur Gmail open karo", "chrome", "gmail"), ("open gmail in chrome", "chrome", "gmail"),
    ("Chrome kholo phir Gmail kholo", "chrome", "gmail"), ("Brave mein WhatsApp kholo", "brave", "whatsapp"),
    ("open edge and go to github", "edge", "github"), ("YouTube kholo", None, "youtube"),
    ("Google Chrome kholo", "chrome", None), ("Google kholo", None, "google"),
])
def test_opening_is_understood(goal, browser, site):
    b, s = d.browser_site(goal)
    assert b == browser and (s[0] if s else None) == site


@pytest.mark.parametrize("goal", [
    "open youtube and play lofi", "chrome me gmail kholo aur naya mail likho", "open my gmail draft about tax",
    "search google for weather", "open notepad", "gmail par login karo",
])
def test_anything_more_is_left_to_the_loop(goal):
    assert d.browser_site(goal) is None


def test_a_sign_in_page_is_not_called_open(monkeypatch):
    from app import cowork_prefs
    monkeypatch.setattr(cowork_prefs, "browser_path", lambda b: "C:/chrome.exe")
    monkeypatch.setattr(d.subprocess, "Popen", lambda *a, **k: None)
    monkeypatch.setattr(d.time, "sleep", lambda s: None)
    monkeypatch.setattr(d, "_windows_of", lambda exe: ["Gmail: Secure, AI-Powered Email for Everyone | Google Workspace - Google Chrome"])
    events = []
    out = d.open_in_browser("chrome", d.SITES[5], lambda *a, **k: events.append(a))
    assert "not signed in to Gmail" in out
    monkeypatch.setattr(d, "_windows_of", lambda exe: ["Inbox (3) - me@x.com - Gmail - Google Chrome"])
    assert d.open_in_browser("chrome", d.SITES[5], lambda *a, **k: None).endswith("its window shows Gmail.")


def test_a_browser_that_is_not_installed_is_said_so(monkeypatch):
    from app import cowork_prefs
    monkeypatch.setattr(cowork_prefs, "browser_path", lambda b: None)
    assert "Firefox is not installed" in d.open_in_browser("firefox", None, lambda *a, **k: None)
