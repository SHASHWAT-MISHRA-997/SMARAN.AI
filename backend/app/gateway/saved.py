"""Bots stay connected across restarts.

Connecting the Telegram bot used to last only until SMARAN closed: the
token lived in memory, and after any restart the bot answered nobody until it
was connected again by hand. A connected bot is now kept in
DATA_DIR/gateway_saved.json - the token sealed by app.secret_store (DPAPI on
Windows) - and reconnected when SMARAN starts. Disconnect forgets it.
"""
from __future__ import annotations

import json
import logging
import os
from typing import Dict

logger = logging.getLogger(__name__)

PLATFORMS = ("telegram", "slack", "discord", "whatsapp")
_FIELDS = ("default_chat_id", "default_channel_id", "trigger_mode", "enabled")
_SEALED = ("app_token",)          # a second secret: Slack's app-level token
_TOKENLESS = ("whatsapp",)        # uses a local Linked Devices browser profile instead of a bot token


def _path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "gateway_saved.json")


def _read() -> Dict[str, Dict]:
    try:
        with open(_path(), encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(data: Dict[str, Dict]) -> None:
    path = _path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def save(platform: str, config: Dict) -> None:
    from app.secret_store import seal
    if platform not in PLATFORMS:
        return
    if platform in _TOKENLESS:
        data = _read()
        data[platform] = {
            "enabled": True,
            **{k: config[k] for k in _FIELDS if k != "enabled" and config.get(k) is not None},
        }
        _write(data)
        return
    if not config.get("token"):
        return
    data = _read()
    data[platform] = {"token": seal(str(config["token"]).strip()),
                      **{k: str(config[k]) for k in _FIELDS if config.get(k)},
                      **{k: seal(str(config[k]).strip()) for k in _SEALED if config.get(k)}}
    _write(data)


def update(platform: str, **fields) -> None:
    """Change plain fields of a saved bot (where reports go), keeping its tokens."""
    data = _read()
    if platform in data:
        data[platform].update({k: (v if isinstance(v, bool) else str(v)) for k, v in fields.items() if k in _FIELDS})
        _write(data)


def forget(platform: str) -> None:
    data = _read()
    if data.pop(platform, None) is not None:
        _write(data)


def load() -> Dict[str, Dict]:
    """{platform: config with the token opened}; a token that cannot be
    opened (copied from another PC or account) is left out."""
    from app.secret_store import open_secret
    out = {}
    for platform, config in _read().items():
        if platform not in PLATFORMS or not isinstance(config, dict):
            continue
        if platform in _TOKENLESS:
            if config.get("enabled"):
                out[platform] = {k: v for k, v in config.items() if k in _FIELDS}
            continue
        try:
            token = open_secret(str(config.get("token", "")))
        except OSError as exc:
            logger.warning("the saved %s bot could not be opened: %s", platform, exc)
            continue
        if token:
            out[platform] = {**{k: v for k, v in config.items() if k in _FIELDS}, "token": token}
            for k in _SEALED:
                if config.get(k):
                    try:
                        out[platform][k] = open_secret(str(config[k]))
                    except OSError:
                        pass
    return out


async def reconnect() -> Dict[str, bool]:
    """Start every saved bot; what each did."""
    from app.gateway.discord_bot import DiscordGateway
    from app.gateway.slack_bot import SlackGateway
    from app.gateway.telegram_bot import TelegramGateway
    from app.gateway.whatsapp_bot import WhatsAppGateway
    gateways = {
        "telegram": TelegramGateway,
        "slack": SlackGateway,
        "discord": DiscordGateway,
        "whatsapp": WhatsAppGateway,
    }
    started = {}
    for platform, config in load().items():
        gateway = gateways[platform].get_instance()
        try:
            started[platform] = await gateway.start(config)
        except Exception as exc:  # noqa: BLE001 - one bot must not stop the other
            logger.warning("could not reconnect %s: %s", platform, type(exc).__name__)
            started[platform] = False
        if not started[platform]:
            logger.warning("the saved %s bot did not reconnect: %s", platform,
                           getattr(gateway, "last_error", "") or "unknown reason")
    return started
