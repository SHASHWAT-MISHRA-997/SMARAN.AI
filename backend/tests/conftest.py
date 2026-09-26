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
