"""Explicit hardware for regressions about the owner's measured 6 GB limits."""
import pytest


@pytest.fixture
def measured_rtx2060(monkeypatch):
    """Do not turn RTX 2060 assertions into CPU assertions in a sandbox or CI.

    Four duration tests failed when the hardware probe could not see CUDA.
    Keep their memory boundary explicit and avoid the user's timing cache.
    """
    from app.video import calibration
    from app.video.hardware import Hardware

    monkeypatch.setattr(calibration, "units_per_sec", lambda *args, **kwargs: None)
    return Hardware(
        has_cuda=True, gpu_name="NVIDIA GeForce RTX 2060",
        vram_total_gb=6.0, vram_free_gb=5.5,
        compute_capability=(7, 5), supports_bfloat16=False,
        torch_version="fixture", torch_is_cuda_build=True,
        disk_free_gb=100.0, ram_total_gb=16.0, ram_free_gb=8.0,
    )


@pytest.fixture(autouse=True)
def _code_home_in_tmp(tmp_path, monkeypatch):
    """SMARAN Code's no-folder fallback lands in a temp folder, never the real home."""
    monkeypatch.setenv("SMARAN_CODE_HOME", str(tmp_path / "smaran-code"))


@pytest.fixture(autouse=True)
def _never_type_on_the_real_desktop(monkeypatch):
    """No test may send keystrokes to whatever window is in front. One did:
    a typing test sent "a+b{c}" into the owner's browser while the suite ran."""
    from app import desktop_agent

    def refuse(text):
        raise OSError("tests do not type on the real desktop")
    monkeypatch.setattr(desktop_agent, "_type_unicode", refuse)


@pytest.fixture(autouse=True)
def _never_open_the_real_start_menu_apps(monkeypatch):
    """No test may open the owner's installed apps. The real Start-menu list
    made "go to Apps" open a link called "Tools for Desktop Apps" while the
    suite ran (2026-10-11). Tests that need apps give their own list."""
    from app import pc_direct
    monkeypatch.setattr(pc_direct, "_read_start_apps", lambda: [])
    monkeypatch.setitem(pc_direct._APPS_CACHE, "apps", [])


@pytest.fixture(autouse=True)
def _never_probe_the_real_graphics_card(monkeypatch):
    """No test may run the real GPU check (gpu_speech.usable): it downloads a
    model and decodes on the card, and inside the full suite it hung the run
    (2026-11-02). It was hidden while one test happened to run it first and
    cache the answer for the rest. Speech in tests runs on the processor."""
    from app import gpu_speech
    monkeypatch.setattr(gpu_speech, "usable", lambda force=False: (False, "not checked in tests"))


@pytest.fixture(autouse=True)
def _signed_in_window(monkeypatch, request):
    """Test clients on 127.0.0.1 stand for the signed-in SMARAN window. The
    guard that asks for that sign-in (app/local_guard.py) is tested on its
    own in tests/test_local_guard.py, which switches the real check back on."""
    if request.node.get_closest_marker("real_window_guard"):
        return
    from app import local_guard
    monkeypatch.setattr(local_guard, "allows", lambda tokens: True)


def pytest_configure(config):
    config.addinivalue_line("markers", "real_window_guard: run with app/local_guard.py's real sign-in check")
