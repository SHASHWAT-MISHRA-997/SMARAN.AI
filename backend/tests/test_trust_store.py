"""Linux builds point ssl at certifi when the system CA file is missing - the
1.1.6 AppImage on Ubuntu failed every urllib HTTPS call without it."""
import os
import ssl
import sys
from pathlib import Path

import certifi

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import desktop_app  # noqa: E402


def _paths(cafile, capath):
    return ssl.DefaultVerifyPaths(cafile, capath, "SSL_CERT_FILE", "", "SSL_CERT_DIR", "")


def test_missing_store_uses_certifi(monkeypatch, tmp_path):
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    monkeypatch.setattr(ssl, "get_default_verify_paths",
                        lambda: _paths(None, str(tmp_path / "nowhere")))
    desktop_app._trust_store()
    assert os.environ["SSL_CERT_FILE"] == certifi.where()


def test_working_store_is_left_alone(monkeypatch, tmp_path):
    ca = tmp_path / "ca.pem"
    ca.write_text("x")
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    monkeypatch.setattr(ssl, "get_default_verify_paths", lambda: _paths(str(ca), None))
    desktop_app._trust_store()
    assert "SSL_CERT_FILE" not in os.environ


def test_windows_and_user_choice_untouched(monkeypatch):
    monkeypatch.setattr(desktop_app.sys, "platform", "win32")
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    desktop_app._trust_store()
    assert "SSL_CERT_FILE" not in os.environ
    monkeypatch.setattr(desktop_app.sys, "platform", "linux")
    monkeypatch.setenv("SSL_CERT_FILE", "/mine.pem")
    desktop_app._trust_store()
    assert os.environ["SSL_CERT_FILE"] == "/mine.pem"
