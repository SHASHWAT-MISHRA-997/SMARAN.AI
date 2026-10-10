from urllib.parse import parse_qs, urlparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import desktop_agent as desktop


def test_browser_rejection_is_not_success(monkeypatch):
    monkeypatch.setattr(desktop.webbrowser, 'open', lambda url: False)
    for action, params in [
        ('open_url', {'url': 'https://example.com'}),
        ('open_website', {'name': 'youtube'}),
        ('search_youtube', {'query': 'a & b'}),
    ]:
        assert not getattr(desktop.DesktopAgent, '_action_' + action)(params)['success']


def test_youtube_query_preserves_special_characters(monkeypatch):
    """Encoding of the search URL, which is the fallback path.

    The resolver is stubbed off rather than left to run. Searching now tries
    to find the first result and open the video itself, and that is a live
    request - left unstubbed this test reached out to YouTube, got a real
    video id back and asserted against a watch?v= URL that has no
    search_query in it at all. A unit test should not depend on the network,
    or on what YouTube happens to return today.
    """
    urls = []
    monkeypatch.setattr(desktop.webbrowser, 'open', lambda url: urls.append(url) or True)
    monkeypatch.setattr(desktop.DesktopAgent, '_first_youtube_video_id',
                        staticmethod(lambda url: None))
    desktop.DesktopAgent._action_search_youtube({'query': 'हिंदी & music #1'})
    assert parse_qs(urlparse(urls[0]).query)['search_query'] == ['हिंदी & music #1']


def test_a_resolved_video_is_opened_instead_of_the_results_page(monkeypatch):
    """The point of the change: "play X" should play X.

    It used to open the results list and stop there, leaving the user to find
    and click the video - the one part they had asked not to do.
    """
    urls = []
    monkeypatch.setattr(desktop.webbrowser, 'open', lambda url: urls.append(url) or True)
    monkeypatch.setattr(desktop.DesktopAgent, '_first_youtube_video_id',
                        staticmethod(lambda url: 'dQw4w9WgXcQ'))
    result = desktop.DesktopAgent._action_search_youtube({'query': 'ganpati bappa song'})
    assert result['success']
    assert urls == ['https://www.youtube.com/watch?v=dQw4w9WgXcQ']


def test_an_unresolvable_search_still_opens_the_results_page(monkeypatch):
    """Playing is an improvement on searching, never a replacement that can
    fail shut: offline, or with the markup changed, the old behaviour stands."""
    urls = []
    monkeypatch.setattr(desktop.webbrowser, 'open', lambda url: urls.append(url) or True)
    monkeypatch.setattr(desktop.DesktopAgent, '_first_youtube_video_id',
                        staticmethod(lambda url: None))
    result = desktop.DesktopAgent._action_search_youtube({'query': 'whatever'})
    assert result['success']
    assert 'results?' in urls[0]


def test_linux_launch_uses_installed_executable_without_shell(monkeypatch):
    monkeypatch.setattr(desktop.sys, 'platform', 'linux')
    monkeypatch.setattr(desktop.shutil, 'which', lambda name: '/usr/bin/kcalc' if name == 'kcalc' else None)
    calls = []
    monkeypatch.setattr(desktop.subprocess, 'Popen', lambda *a, **kw: calls.append((a, kw)))
    assert desktop.DesktopAgent._action_open_application({'name': 'calculator'})['success']
    assert calls == [((['/usr/bin/kcalc'],), {'shell': False})]


def test_linux_unknown_app_does_not_invoke_windows_start(monkeypatch):
    monkeypatch.setattr(desktop.sys, 'platform', 'linux')
    monkeypatch.setattr(desktop.shutil, 'which', lambda name: None)
    def forbidden(*args, **kwargs):
        raise AssertionError('must not launch')
    monkeypatch.setattr(desktop.subprocess, 'Popen', forbidden)
    assert not desktop.DesktopAgent._action_open_application({'name': 'missing;echo hello'})['success']


def test_windows_literal_typing_does_not_reescape_inserted_braces(monkeypatch):
    monkeypatch.setattr(desktop.sys, 'platform', 'win32')
    sent = []
    monkeypatch.setattr(desktop.DesktopAgent, '_send_keys', lambda text, desc: sent.append(text) or {'success': True})

    def no_unicode(text):
        raise OSError('not in a test')     # never real keystrokes from a test
    monkeypatch.setattr(desktop, '_type_unicode', no_unicode)
    desktop.DesktopAgent._action_type_text({'text': 'a+b{c}'})
    assert sent == ['a{+}b{{}c{}}']


def test_windows_typing_sends_each_character_as_itself(monkeypatch):
    monkeypatch.setattr(desktop.sys, 'platform', 'win32')
    typed = []
    monkeypatch.setattr(desktop, '_type_unicode', typed.append)
    monkeypatch.setattr(desktop.DesktopAgent, '_send_keys', lambda text, desc: (_ for _ in ()).throw(AssertionError))
    out = desktop.DesktopAgent._action_type_text({'text': 'SMARAN use test नमस्ते'})
    assert out['success'] and typed == ['SMARAN use test नमस्ते']


def test_wayland_typing_reports_missing_authorized_session(monkeypatch):
    monkeypatch.setattr(desktop.sys, 'platform', 'linux')
    monkeypatch.setenv('XDG_SESSION_TYPE', 'wayland')
    assert not desktop.DesktopAgent._action_type_text({'text': 'hello'})['success']


# ---- a launch is reported as observed, not as assumed ----------------------
#
# Every launcher used to spawn a process and return {"success": True,
# "message": "Launched X."} on the very next line. Popen returning means a
# process was created; it says nothing about whether the application survived.


class _Process:
    """A spawned process whose fate we control."""

    def __init__(self, code):
        self._code = code

    def poll(self):
        return self._code


def test_a_running_application_is_confirmed():
    result = desktop.DesktopAgent._confirm_launch(_Process(None), "Notepad", settle=0)
    assert result["success"] is True
    assert result["confirmed"] is True


def test_an_application_that_dies_immediately_is_a_failure():
    # Blocked by policy, missing a dependency, refusing to start: all of these
    # used to report success identically to a working launch.
    result = desktop.DesktopAgent._confirm_launch(_Process(3), "Paint", settle=0)
    assert result["success"] is False
    assert result["exit_code"] == 3
    assert "3" in result["error"]


def test_a_starter_that_hands_off_is_success_but_not_confirmed():
    # A launcher exiting 0 is normal when it hands off to an existing window.
    # That is not a failure, and it is not proof the application is up either.
    result = desktop.DesktopAgent._confirm_launch(_Process(0), "Chrome", settle=0)
    assert result["success"] is True
    assert result["confirmed"] is False


def test_a_path_with_no_process_admits_it_cannot_confirm():
    result = desktop.DesktopAgent._confirm_launch(None, "Settings", settle=0)
    assert result["success"] is True
    assert result["confirmed"] is False
    assert "cannot confirm" in result["message"]


def test_polling_failure_does_not_become_a_launch_failure():
    class Unpollable:
        def poll(self):
            raise OSError("handle gone")

    result = desktop.DesktopAgent._confirm_launch(Unpollable(), "Terminal", settle=0)
    # Not being able to read the state is not evidence the application failed.
    assert result["success"] is True
    assert result["confirmed"] is False


def test_a_missing_browser_is_reported_missing_rather_than_launched(monkeypatch):
    # `Popen("start chrome", shell=True)` returned 0 on a machine with no
    # Chrome, because `start` is a cmd builtin that succeeds regardless.
    monkeypatch.setattr(desktop.shutil, "which", lambda name: None)
    # Not on PATH is not "not installed" (Windows never puts Chrome there);
    # missing means the install folders and App Paths have it neither.
    from app import cowork_prefs
    monkeypatch.setattr(cowork_prefs, "browser_path", lambda choice: None)
    result = desktop.DesktopAgent._launch_windows_browser("chrome", "Chrome")
    assert result["success"] is False
    assert "not appear to be installed" in result["error"]


def test_a_present_browser_is_spawned_without_a_shell(monkeypatch):
    monkeypatch.setattr(desktop.shutil, "which", lambda name: r"C:\chrome.exe")
    seen = {}

    def fake_popen(argv, **kwargs):
        seen["argv"] = argv
        seen["kwargs"] = kwargs
        return _Process(None)

    monkeypatch.setattr(desktop.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(desktop.DesktopAgent, "_LAUNCH_SETTLE_SECONDS", 0)
    result = desktop.DesktopAgent._launch_windows_browser("chrome", "Chrome")
    assert result["success"] is True and result["confirmed"] is True
    # No shell, and a real path rather than a string for cmd to interpret.
    assert seen["kwargs"].get("shell") is False
    assert seen["argv"] == [r"C:\chrome.exe"]


def test_a_browser_that_cannot_start_is_not_reported_as_launched(monkeypatch):
    monkeypatch.setattr(desktop.shutil, "which", lambda name: r"C:\chrome.exe")

    def refuse(*args, **kwargs):
        raise OSError("access denied")

    monkeypatch.setattr(desktop.subprocess, "Popen", refuse)
    result = desktop.DesktopAgent._launch_windows_browser("chrome", "Chrome")
    assert result["success"] is False
    assert "access denied" in result["error"]
