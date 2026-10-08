"""Multi-Platform Gateway Connector Plugin for SMARAN.AI.

Lets agents and workflows send a message through the Telegram bot (the
only gateway: Discord and webhooks were removed, 2026-10-09).
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List

from app.plugin_system import ConnectorPlugin, PluginConfig, PluginMetadata, PluginType

logger = logging.getLogger("gateway_connector_plugin")


class GatewayConnectorPlugin(ConnectorPlugin):
    """Plugin connecting SMARAN.AI to multi-platform messaging gateways."""

    def __init__(self, config: PluginConfig, metadata: PluginMetadata):
        super().__init__(config, metadata)
        self.connected = False

    async def initialize(self, app_context: Dict[str, Any]) -> bool:
        self.connected = True
        self._initialized = True
        logger.info("Gateway Connector Plugin initialized.")
        return True

    async def shutdown(self) -> bool:
        self.connected = False
        self._initialized = False
        return True

    async def connect(self) -> bool:
        self.connected = True
        return True

    async def disconnect(self) -> bool:
        self.connected = False
        return True

    def get_operations(self) -> List[Dict]:
        return [
            {
                "name": "gateway_send_telegram",
                "description": "Send a notification or update message to Telegram chat via SMARAN gateway.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "chat_id": {"type": "string", "description": "Target Telegram Chat ID (optional if default configured)"},
                        "text": {"type": "string", "description": "Message content in markdown format"}
                    },
                    "required": ["text"]
                }
            },
            {
                "name": "gateway_status",
                "description": "Check whether the Telegram bot is connected.",
                "parameters": {
                    "type": "object",
                    "properties": {}
                }
            }
        ]

    async def execute_operation(self, operation: str, parameters: Dict[str, Any]) -> Dict[str, Any]:
        if operation == "gateway_send_telegram":
            from app.gateway.telegram_bot import TelegramGateway
            tg = TelegramGateway.get_instance()
            chat_id = parameters.get("chat_id") or tg.default_chat_id
            text = parameters.get("text", "")
            if not tg.is_running():
                return {"success": False, "error": "Telegram Gateway is not currently active."}
            success = await tg.send_message(chat_id, text)
            return {"success": success, "chat_id": chat_id}


        elif operation == "gateway_status":
            from app.gateway.telegram_bot import TelegramGateway
            return {"telegram": {"active": TelegramGateway.get_instance().is_running()}}

        return {"success": False, "error": f"Unknown operation: {operation}"}


def create_plugin(config: PluginConfig) -> GatewayConnectorPlugin:
    meta = PluginMetadata(
        id="gateway_connector",
        name="Telegram Gateway Connector",
        description="Send messages through the SMARAN.AI Telegram bot.",
        version="1.0.0",
        author="SMARAN.AI",
        plugin_type=PluginType.CONNECTOR,
        tags=["gateway", "telegram"],
        dependencies=[],
        is_bundle=False
    )
    return GatewayConnectorPlugin(config, meta)
