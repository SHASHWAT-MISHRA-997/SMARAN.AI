"""Exercise installer failures without importing or changing real user packages."""
import importlib.util
from pathlib import Path

import pytest


@pytest.fixture
def installer(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        "isolated_video_install", Path(__file__).parents[1] / "app/video/install.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "packages_dir", lambda: str(tmp_path / "live"))
    return module


def prepare(installer):
    live = Path(installer.packages_dir())
    live.mkdir()
    (live / "old.txt").write_text("working")
    staging = Path(installer.staging_dir())
    staging.mkdir()
    (staging / installer.COMPLETE_MARKER).write_text("complete")
    (staging / "new.txt").write_text("replacement")
    return live, staging


def test_loaded_packages_are_never_replaced(installer):
    live, staging = prepare(installer)
    installer._activated_directory = str(live.resolve())
    assert not installer.promote_staged()
    assert (live / "old.txt").read_text() == "working"
    assert staging.exists()


def test_foreign_wheel_cannot_shadow_bundled_packages(installer, monkeypatch):
    from packaging.tags import Tag
    import packaging.tags
    live = Path(installer.packages_dir())
    metadata = live / "tokenizers-1.0.dist-info" / "WHEEL"
    metadata.parent.mkdir(parents=True)
    metadata.write_text("Wheel-Version: 1.0\nTag: cp312-abi3-win_amd64\n")
    monkeypatch.setattr(packaging.tags, "sys_tags", lambda: iter([
        Tag("cp312", "abi3", "manylinux_2_17_x86_64")]))
    original_path = list(installer.sys.path)
    assert not installer.ensure_on_path()
    assert installer.sys.path == original_path
    assert "incompatible" in installer._activation_error
    assert metadata.exists()


def test_compatible_and_pure_python_wheels_are_accepted(installer):
    from packaging.tags import sys_tags
    live = Path(installer.packages_dir())
    for name, tag in (("native", str(next(sys_tags()))), ("pure", "py3-none-any")):
        metadata = live / f"{name}-1.0.dist-info" / "WHEEL"
        metadata.parent.mkdir(parents=True)
        metadata.write_text(f"Wheel-Version: 1.0\nTag: {tag}\n")
        (metadata.parent / "METADATA").write_text(f"Metadata-Version: 2.1\nName: {name}\nVersion: 1.0\n")
    assert installer._compatibility_error(str(live)) is None


@pytest.mark.parametrize('metadata', [None, 'Name: torch\n', 'Name: torch\nVersion: invalid!\n'])
def test_incomplete_metadata_cannot_shadow_working_packages(installer, metadata):
    """A partial local Torch install shadowed valid metadata and crashed Transformers."""
    info = Path(installer.packages_dir()) / 'torch-2.14.0.dist-info'
    info.mkdir(parents=True)
    if metadata is not None:
        (info / 'METADATA').write_text(metadata)
    original_path = list(installer.sys.path)
    assert installer.ensure_on_path() is False
    assert installer.sys.path == original_path
    assert 'metadata' in installer._activation_error.lower()
    assert info.exists()
    if metadata is not None:
        assert (info / 'METADATA').read_text() == metadata


def test_failed_promotion_restores_working_copy(installer, monkeypatch):
    live, staging = prepare(installer)
    rename = installer.os.rename

    def fail_staging(source, destination):
        if source == str(staging):
            raise PermissionError("locked")
        return rename(source, destination)

    monkeypatch.setattr(installer.os, "rename", fail_staging)
    assert not installer.promote_staged()
    assert (live / "old.txt").read_text() == "working"
    assert staging.exists()


def test_unfinished_install_never_promotes(installer):
    live, staging = prepare(installer)
    (staging / installer.COMPLETE_MARKER).unlink()
    assert not installer.promote_staged()
    assert (live / "old.txt").exists()


def test_retry_preserves_completed_download(installer):
    _, staging = prepare(installer)
    assert installer.start()["started"] is False
    assert installer._state["restart_required"] is True
    assert (staging / "new.txt").exists()


def test_unexpected_worker_failure_is_terminal(installer, monkeypatch):
    def fail(_):
        raise OSError("disk full")
    monkeypatch.setattr(installer, "_install", fail)
    installer._state["status"] = "running"
    installer._run()
    assert installer._state["status"] == "failed"
    assert "disk full" in installer._state["error"]


def test_partial_dependencies_are_not_reported_as_installed(installer, monkeypatch):
    def import_package(name):
        if name == "diffusers":
            raise ImportError("missing dependency")
    monkeypatch.setattr(installer.importlib, "import_module", import_package)
    assert installer._package_error() == "diffusers: ImportError: missing dependency"


def test_binary_load_error_is_reported_without_crashing_status(installer, monkeypatch):
    def import_package(name):
        raise OSError("DLL load failed")
    monkeypatch.setattr(installer.importlib, "import_module", import_package)
    monkeypatch.setattr(installer, "_python_that_can_install", lambda: None)
    result = installer.status()
    assert result["installed"] is False
    assert result["can_install"] is False


def test_progress_counts_received_bytes_not_unfinished_file_sizes(installer, monkeypatch):
    commands = []
    class FailedDownload:
        stdout = ["Downloading first.whl\n", "Progress 100 of 100\n",
                  "Downloading second.whl\n", "Progress 30 of 80\n",
                  "Downloading retry.whl\n", "Progress 20 of 50\n",
                  "ERROR: connection lost\n"]
        returncode = 1
        def wait(self):
            return self.returncode
    def popen(command, **kwargs):
        commands.append(command)
        return FailedDownload()
    monkeypatch.setattr(installer, "_python_that_can_install", lambda: "fixture-python")
    monkeypatch.setattr(installer, "_pinned_torch", lambda py, index: ["torch", "torchvision"])
    monkeypatch.setattr(installer.subprocess, "Popen", popen)
    installer._run()
    assert installer._state["downloaded_bytes"] == 150
    assert installer._state["status"] == "failed"
    assert "connection lost" in installer._state["error"]
    assert installer.staging_dir() in commands[0]
    assert installer.packages_dir() not in commands[0]
    assert not (Path(installer.staging_dir()) / installer.COMPLETE_MARKER).exists()


def test_nvidia_pcs_get_the_cuda_torch_pinned_so_pypi_cannot_win(installer, monkeypatch):
    """PyPI's Windows torch (CPU only) was newer than the CUDA index's, and pip
    took it: every "CUDA" install was torch 2.15.0+cpu (found 2026-11-07)."""
    asked, commands = [], []

    class Report:
        stdout = ('{"install": [{"metadata": {"name": "torch", "version": "2.14.1+cu126"}},'
                  ' {"metadata": {"name": "torchvision", "version": "0.29.1+cu126"}}]}')

    def run(command, **kwargs):
        asked.append(command)
        assert kwargs["env"]["PYTHONIOENCODING"] == "utf-8"
        return Report()

    class Done:
        stdout = []
        returncode = 1

        def wait(self):
            return 1
    monkeypatch.setattr(installer, "_python_that_can_install", lambda: "fixture-python")
    monkeypatch.setattr(installer, "has_nvidia_card", lambda: True)
    monkeypatch.setattr(installer.subprocess, "run", run)
    monkeypatch.setattr(installer.subprocess, "Popen", lambda command, **k: commands.append(command) or Done())
    installer._run()
    assert installer.CUDA_INDEX in asked[0] and "--dry-run" in asked[0]
    command = commands[0]
    assert command[command.index("--index-url") + 1] == installer.CUDA_INDEX
    assert "torch==2.14.1+cu126" in command and "torchvision==0.29.1+cu126" in command
    assert "torch" not in command and "torchvision" not in command        # never unpinned beside the pins


def test_no_nvidia_card_installs_the_processor_build(installer, monkeypatch):
    commands = []

    class Done:
        stdout = []
        returncode = 1

        def wait(self):
            return 1
    monkeypatch.setattr(installer, "_python_that_can_install", lambda: "fixture-python")
    monkeypatch.setattr(installer, "has_nvidia_card", lambda: False)
    monkeypatch.setattr(installer, "_pinned_torch", lambda py, index: ["torch==2.15.0+cpu", "torchvision==0.29.2+cpu"])
    monkeypatch.setattr(installer.subprocess, "Popen", lambda command, **k: commands.append(command) or Done())
    installer._run()
    assert commands[0][commands[0].index("--index-url") + 1] == installer.CPU_INDEX


def test_a_processor_build_on_an_nvidia_pc_offers_the_gpu_version(installer, monkeypatch):
    live = Path(installer.packages_dir()) / "torch"
    live.mkdir(parents=True)
    (live / "version.py").write_text("__version__ = '2.15.0+cpu'\ncuda: Optional[str] = None\n")
    assert installer.installed_torch_build() == "cpu"
    (live / "version.py").write_text("__version__ = '2.14.1+cu126'\ncuda: Optional[str] = '12.6'\n")
    assert installer.installed_torch_build() == "cuda"
    monkeypatch.setattr(installer, "_package_error", lambda: None)
    monkeypatch.setattr(installer, "has_nvidia_card", lambda: True)
    (live / "version.py").write_text("__version__ = '2.15.0+cpu'\ncuda: Optional[str] = None\n")
    assert installer.status()["gpu_upgrade"] is True
