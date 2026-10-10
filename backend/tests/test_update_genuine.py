"""An update is opened only when it is exactly the installer GitHub publishes."""
import hashlib
import os

from app import updates


def _setup(tmp_path, monkeypatch, content=b"genuine installer", published=None, name="SMARAN.AI-Setup.exe"):
    root = tmp_path / "updates"
    root.mkdir()
    exe = root / name
    exe.write_bytes(content)
    monkeypatch.setattr(updates, "_download_root", lambda: str(root))
    digest = published if published is not None else hashlib.sha256(b"genuine installer").hexdigest()
    monkeypatch.setattr(updates, "check", lambda force=False: {"windows_sha256": digest})
    opened = []
    monkeypatch.setattr(updates.os, "startfile", lambda p: opened.append(p), raising=False)
    monkeypatch.setattr(updates.subprocess, "run", lambda *a, **k: None)
    return exe, opened


def test_the_published_installer_opens(tmp_path, monkeypatch):
    exe, opened = _setup(tmp_path, monkeypatch)
    assert updates.install(str(exe))["started"] is True
    assert opened == [str(exe)]


def test_a_tampered_installer_is_deleted_and_not_opened(tmp_path, monkeypatch):
    exe, opened = _setup(tmp_path, monkeypatch, content=b"something else entirely")
    out = updates.install(str(exe))
    assert out["started"] is False and "does not match" in out["error"]
    assert opened == [] and not os.path.exists(exe)


def test_no_checksum_means_no_install(tmp_path, monkeypatch):
    exe, opened = _setup(tmp_path, monkeypatch, published="")
    out = updates.install(str(exe))
    assert out["started"] is False and "Could not verify" in out["error"] and opened == []


def test_only_the_smaran_installer_name(tmp_path, monkeypatch):
    exe, opened = _setup(tmp_path, monkeypatch, name="other.exe")
    out = updates.install(str(exe))
    assert out["started"] is False and opened == []
