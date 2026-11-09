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
    monkeypatch.setattr(updates, "smart_app_control_on", lambda: False)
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


def test_smart_app_control_on_sends_to_the_store_and_opens_nothing(tmp_path, monkeypatch):
    exe, opened = _setup(tmp_path, monkeypatch)
    monkeypatch.setattr(updates, "smart_app_control_on", lambda: True)
    out = updates.install(str(exe))
    assert out["started"] is False and opened == []
    assert out["store_url"] == updates.STORE_URL and "Smart App Control" in out["error"]


def test_check_offers_the_store_when_smart_app_control_is_on(monkeypatch):
    monkeypatch.setattr(updates, "_fetch_latest", lambda: {
        "tag_name": "v99.0.0", "assets": [{"name": "SMARAN.AI-Setup.exe",
                                           "browser_download_url": "https://x/s.exe"}]})
    monkeypatch.setattr(updates, "_already_downloaded", lambda payload: None)
    monkeypatch.setattr(updates, "_cache", {"payload": None, "checked_at": 0})
    for on in (True, False):
        monkeypatch.setattr(updates, "smart_app_control_on", lambda on=on: on)
        info = updates.check(force=True)
        assert info["update_available"] is True
        assert bool(info.get("smart_app_control")) is on
        assert (info.get("store_url") == updates.STORE_URL) is on


def test_reads_the_real_registry_without_error():
    assert updates.smart_app_control_on() in (True, False)
