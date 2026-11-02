"""The CUDA installer must run pip with a real Python, not the packaged app."""

import sys

from app import gpu_speech
from app.config import settings


def _run_install(monkeypatch, tmp_path, python):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr("app.video.install._python_that_can_install", lambda: python)
    started = []

    class FakeProcess:
        returncode = 0
        stdout = iter(["Successfully installed nvidia-cublas-cu12"])

        def wait(self):
            return 0

    def fake_popen(command, **kwargs):
        started.append(command)
        return FakeProcess()

    monkeypatch.setattr(gpu_speech.subprocess, "Popen", fake_popen)
    gpu_speech._install()
    return started


def test_frozen_app_runs_pip_with_the_python_it_found(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    started = _run_install(monkeypatch, tmp_path, r"C:\Python314\python.exe")
    assert started[0][:4] == [r"C:\Python314\python.exe", "-m", "pip", "install"]
    assert gpu_speech.status()["status"] == "done"


def test_no_python_says_so_instead_of_running_the_app(monkeypatch, tmp_path):
    started = _run_install(monkeypatch, tmp_path, None)
    assert started == []
    state = gpu_speech.status()
    assert state["status"] == "failed" and "Python" in state["error"]
