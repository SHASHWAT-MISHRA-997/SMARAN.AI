"""A connected bot comes back after a restart; its token is never on disk in the clear."""
import asyncio
import sys

import pytest

from app.gateway import saved


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    return tmp_path


def test_saved_sealed_and_forgotten(data_dir):
    saved.save("telegram", {"token": "123456:SECRET-token", "default_chat_id": "42"})
    on_disk = (data_dir / "gateway_saved.json").read_text()
    if sys.platform == "win32":
        assert "SECRET" not in on_disk and "dpapi:" in on_disk
    assert saved.load() == {"telegram": {"token": "123456:SECRET-token", "default_chat_id": "42"}}
    saved.forget("telegram")
    assert saved.load() == {}


def test_nothing_is_saved_without_a_token_or_for_webhooks(data_dir):
    saved.save("telegram", {})
    saved.save("webhook", {"token": "x"})
    assert saved.load() == {}


def test_reconnect_starts_each_saved_bot(data_dir, monkeypatch):
    from app.gateway.telegram_bot import TelegramGateway
    started = []

    class Fake:
        last_error = ""

        async def start(self, config):
            started.append(config["token"])
            return True
    monkeypatch.setattr(TelegramGateway, "get_instance", classmethod(lambda cls: Fake()))
    saved.save("telegram", {"token": "123456:abc"})
    assert asyncio.run(saved.reconnect()) == {"telegram": True}
    assert started == ["123456:abc"]
