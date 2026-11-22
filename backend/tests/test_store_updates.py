from app import updates


def _no_feed(monkeypatch):
    calls = []
    monkeypatch.setattr(updates, "_fetch_latest", lambda: calls.append(1) or {"tag_name": "v99.0.0", "assets": []})
    updates._cache.update(checked_at=0, payload=None)
    return calls


def test_store_copy_never_asks_github(monkeypatch):
    calls = _no_feed(monkeypatch)
    monkeypatch.setenv("SMARAN_STORE_EDITION", "1")
    info = updates.check(force=True)
    assert calls == []
    assert info["managed_by_store"] is True and info["update_available"] is False
    assert info["store_url"] == updates.STORE_URL and "Microsoft Store" in info["store_reason"]
    assert not info.get("windows_url")


def test_snap_copy_is_left_to_the_snap_store(monkeypatch):
    calls = _no_feed(monkeypatch)
    monkeypatch.delenv("SMARAN_STORE_EDITION", raising=False)
    monkeypatch.setattr("app.content_policy.is_store_edition", lambda: False)
    monkeypatch.setenv("SNAP_NAME", "smaran-ai")
    info = updates.check(force=True)
    assert calls == [] and info["managed_by_store"] and "snapcraft.io" in info["store_url"]


def test_store_copy_refuses_download_and_install(monkeypatch, tmp_path):
    monkeypatch.setenv("SMARAN_STORE_EDITION", "1")
    started = updates.start_download("https://example.com/SMARAN.AI-Setup.exe", "99.0.0")
    assert started["state"] == "error" and "Microsoft Store" in started["error"]
    fake = tmp_path / "SMARAN.AI-Setup.exe"
    fake.write_bytes(b"x")
    result = updates.install(str(fake))
    assert result["started"] is False and "Microsoft Store" in result["error"]


def test_installer_copy_still_checks_github(monkeypatch):
    calls = _no_feed(monkeypatch)
    monkeypatch.delenv("SMARAN_STORE_EDITION", raising=False)
    monkeypatch.delenv("SNAP_NAME", raising=False)
    monkeypatch.setattr("app.content_policy.is_store_edition", lambda: False)
    monkeypatch.setattr(updates, "smart_app_control_on", lambda: False)
    info = updates.check(force=True)
    assert calls == [1] and info["update_available"] is True and not info.get("managed_by_store")
