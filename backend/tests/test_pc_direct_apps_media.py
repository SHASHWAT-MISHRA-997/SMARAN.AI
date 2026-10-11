"""Volume and music keys, and any installed app by its Start-menu name."""
import pytest

from app import pc_direct


@pytest.mark.parametrize("goal,key", [
    ("volume kam karo", "down"), ("volume badhao", "up"), ("turn up the volume", "up"), ("mute karo", "mute"),
    ("gaana roko", "play"), ("pause the music", "play"), ("next song", "next"), ("pichla gaana chalao", "previous"),
])
def test_media_keys(goal, key):
    assert pc_direct.media_key(goal)[0] == key


@pytest.mark.parametrize("goal", ["ruko", "volume kam karo aur spotify kholo", "what is volume in physics"])
def test_not_a_media_key(goal):
    assert pc_direct.media_key(goal) is None


APPS = [{"name": "WhatsApp", "id": "5319275A.WhatsAppDesktop!App"},
        {"name": "File Explorer", "id": "Microsoft.Windows.Explorer"},
        {"name": "Word", "id": "Microsoft.Office.WINWORD.EXE.15"},
        {"name": "Uninstall Word", "id": "x"}]


@pytest.fixture
def apps(monkeypatch):
    monkeypatch.setattr(pc_direct, "_start_apps", lambda: APPS)
    monkeypatch.setattr(pc_direct.sys, "platform", "win32")


@pytest.mark.parametrize("goal,name", [
    ("whatsapp kholo", "WhatsApp"), ("open file explorer", "File Explorer"), ("open word", "Word"),
])
def test_installed_apps_by_name(apps, goal, name):
    assert pc_direct.installed_app(goal)[2] == name


@pytest.mark.parametrize("goal", ["open notion", "whatsapp kholo aur mom ko message bhejo"])
def test_not_installed_or_more_than_opening(apps, goal):
    assert pc_direct.installed_app(goal) is None


def test_the_app_wins_over_its_website(apps, monkeypatch):
    opened = []
    monkeypatch.setattr(pc_direct, "open_installed", lambda target, say: opened.append(target[2]) or "Opened.")
    monkeypatch.setattr(pc_direct, "open_in_browser", lambda *a: opened.append("browser") or "Opened.")
    monkeypatch.setattr(pc_direct, "control_prefs", None, raising=False)
    pc_direct.handle("whatsapp kholo", lambda e: None)
    assert opened == ["WhatsApp"]


def test_generic_words_and_links_are_not_apps(monkeypatch):
    monkeypatch.setattr(pc_direct.sys, "platform", "win32")
    monkeypatch.setattr(pc_direct, "_start_apps", lambda: APPS + [
        {"name": "Tools for Desktop Apps", "id": r"{7C5A}\Windows Kits\DesktopDevCenterToolsDocumentation.url"},
        {"name": "Microsoft Teams", "id": "MSTeams!App"}])
    assert pc_direct.installed_app("go to Apps") is None
    assert pc_direct.installed_app("open teams") is None          # a word from the middle of a name
    assert pc_direct.installed_app("open microsoft teams")[2] == "Microsoft Teams"


@pytest.mark.parametrize("goal", ["mere resume ki file dhoondo", "open my resume", "resume.pdf kholo",
                                  "pause for a moment and think", "ruko"])
def test_resume_the_document_is_not_resume_the_music(goal):
    assert pc_direct.media_key(goal) is None, goal


@pytest.mark.parametrize("goal", ["pause", "resume karo", "gaana roko", "music resume karo", "pause the video"])
def test_music_pause_and_resume(goal):
    assert pc_direct.media_key(goal)[0] == "play", goal
