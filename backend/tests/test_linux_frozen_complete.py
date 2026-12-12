"""Linux packaging must never wrap a half-copied app.

An interrupted build left dist/SMARAN.AI with its binary and web bundle but no
Python runtime. The packager took it as current and built a .deb that could
not start. The copy is now renamed into place only when whole, and the
packager also requires the marker written at that point.
"""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "packaging" / "linux" / "build_linux.sh"


def _frozen_is_current_source() -> str:
    text = SCRIPT.read_text(encoding="utf-8")
    match = re.search(r"^frozen_is_current\(\) \{\n.*?^\}\n", text, re.S | re.M)
    assert match, "frozen_is_current is defined in build_linux.sh"
    return match.group(0)


def _run(frozen: Path, root: Path) -> int:
    bash = shutil.which("bash")
    if not bash:
        pytest.skip("bash is not available")
    script = (
        f'FROZEN_DIR="{frozen.as_posix()}"\nROOT="{root.as_posix()}"\nAPP_NAME=SMARAN.AI\n'
        + _frozen_is_current_source()
        + "frozen_is_current\n"
    )
    return subprocess.run([bash, "-c", script], capture_output=True).returncode


def _fake_app(tmp_path: Path, *, marker: bool, runtime: bool) -> tuple[Path, Path]:
    root = tmp_path / "repo"
    (root / "backend" / "frontend_dist").mkdir(parents=True)
    (root / "backend" / "frontend_dist" / "index.html").write_text(
        '<script type="module" src="/assets/index-v9.9.9-abc.js"></script>', encoding="utf-8")
    frozen = tmp_path / "dist" / "SMARAN.AI"
    assets = frozen / "_internal" / "frontend_dist" / "assets"
    assets.mkdir(parents=True)
    (assets / "index-v9.9.9-abc.js").write_text("", encoding="utf-8")
    binary = frozen / "SMARAN.AI"
    binary.write_text("#!/bin/sh\n", encoding="utf-8")
    binary.chmod(0o755)
    if runtime:
        (frozen / "_internal" / "libpython3.12.so.1.0").write_text("", encoding="utf-8")
    if marker:
        (frozen / ".build-complete").write_text("complete\n", encoding="utf-8")
    return frozen, root


def test_a_half_copied_app_is_not_taken_as_current(tmp_path):
    frozen, root = _fake_app(tmp_path, marker=False, runtime=False)
    assert _run(frozen, root) != 0


def test_an_app_without_its_python_runtime_is_not_current(tmp_path):
    frozen, root = _fake_app(tmp_path, marker=True, runtime=False)
    assert _run(frozen, root) != 0


def test_a_whole_app_is_current(tmp_path):
    frozen, root = _fake_app(tmp_path, marker=True, runtime=True)
    assert _run(frozen, root) == 0


def test_build_exe_renames_a_finished_copy_into_place():
    source = (ROOT / "build_exe.py").read_text(encoding="utf-8")
    assert 'partial = final + ".partial"' in source
    assert "shutil.copytree(produced, partial)" in source
    assert "os.rename(partial, final)" in source
    assert "shutil.copytree(produced, final)" not in source
