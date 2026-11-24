"""
Paperclip Plugin
================
A plugin that integrates paperclipai/paperclip as a tool for AI agent orchestration.
"""

from app.plugin_system import ToolPlugin, PluginMetadata, PluginConfig, PluginType
import logging
import os
import subprocess
import sys
import asyncio
import re
from typing import List, Dict, Any

logger = logging.getLogger("paperclip_plugin")


ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def _plain(text):
    """Terminal colour codes out."""
    return ANSI.sub("", text or "")

class PaperclipPlugin(ToolPlugin):
    #: How its program is installed, for the Install button (app/plugin_routes.py).
    INSTALL = {"runner": "npm", "args": ["install", "-g", "paperclipai"], "program": "paperclipai"}
    """Plugin for paperclip"""
    
    def __init__(self, config: PluginConfig, metadata: PluginMetadata):
        super().__init__(config, metadata)
        self.paperclip_path = None
        # Not looked for here. Constructing the plugin happens at import,
        # before the server starts, and "paperclipai --version" through npm
        # took long enough that the app window sat blank for minutes.
        # initialize() looks, on a worker thread, after startup.
    
    def after_install(self, wait: float = 300.0) -> str:
        """Paperclip's own first-run setup, for this computer only.

        Installed but never set up, its `doctor` said "Config file not found -
        run paperclipai onboard" and nothing worked. `onboard --yes --bind
        loopback` writes the config (reachable from this PC only, no
        background service) - and then starts Paperclip's server with its own
        PostgreSQL, which never exits. So: wait for the config, then stop the
        server and its database. Nothing is left running; `paperclipai run`
        starts it when wanted. Returns what happened, in words.
        """
        import time
        from pathlib import Path

        config = Path.home() / ".paperclip" / "instances" / "default" / "config.json"
        if config.is_file():
            return "Paperclip is already set up."
        if not self.paperclip_path:
            return "Paperclip is not installed."
        flags = (subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP) if sys.platform == "win32" else 0
        process = subprocess.Popen([self.paperclip_path, "onboard", "--yes", "--bind", "loopback",
                                    "--no-install-service"], stdout=subprocess.DEVNULL,
                                   env={**os.environ, "PAPERCLIP_TELEMETRY_DISABLED": "1", "DO_NOT_TRACK": "1"},
                                   stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, creationflags=flags)
        deadline = time.time() + wait
        while time.time() < deadline and not config.is_file() and process.poll() is None:
            time.sleep(1)
        time.sleep(3)                       # the rest of its files, after the config
        self._stop_tree(process.pid)
        return "Paperclip is set up for this computer." if config.is_file() else \
            "Paperclip's setup did not finish - run `paperclipai onboard` yourself."

    @staticmethod
    def _stop_tree(pid: int) -> None:
        """The setup, its server and the database it started - and only those."""
        try:
            import psutil
            try:
                root = psutil.Process(pid)
                family = [root] + root.children(recursive=True)
            except psutil.NoSuchProcess:
                family = []
            # The embedded PostgreSQL can outlive its parent on Windows; it is
            # recognised by its data folder under ~/.paperclip.
            for proc in psutil.process_iter(["name", "cmdline"]):
                try:
                    if (proc.info["name"] or "").lower().startswith("postgres") and \
                            ".paperclip" in " ".join(proc.info["cmdline"] or []):
                        family.append(proc)
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    continue
            for proc in family:
                try:
                    proc.kill()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
        except Exception:  # noqa: BLE001 - best effort; the config is what mattered
            logger.debug("stopping paperclip setup failed", exc_info=True)

    def has_program(self) -> bool:
        """Whether the Paperclip CLI was found on this machine."""
        if not self.paperclip_path:
            return False
        import shutil
        return os.path.isfile(self.paperclip_path) or bool(shutil.which(self.paperclip_path))

    def refind(self) -> bool:
        """Look for the CLI again - after the Install button put it there."""
        self.paperclip_path = None
        self._check_installation()
        return bool(self.paperclip_path)

    def _check_installation(self):
        """Whether the Paperclip CLI is on this machine, asked of the machine.

        Two places it hides. Installed from npm it is a .cmd shim on Windows,
        and subprocess without a shell does not apply PATHEXT - so running
        ["paperclipai", "--version"] raised FileNotFoundError on a machine
        where paperclipai runs perfectly from a prompt. shutil.which does
        apply PATHEXT, so it is asked first. Installed by the project's own
        install.sh it lands in ~/.paperclip/cli, which is never added to PATH
        at all, so that is checked directly.
        """
        import shutil
        from pathlib import Path

        home = Path.home()
        candidates = [shutil.which("paperclipai")]
        candidates += [
            str(p) for p in (
                home / ".paperclip" / "cli" / "paperclipai.cmd",
                home / ".paperclip" / "cli" / "paperclipai",
                home / ".paperclip" / "cli" / "index.js",
                Path(os.path.dirname(__file__)) / "paperclip_repo" / "cli",
            ) if p.exists()
        ]

        for candidate in filter(None, candidates):
            try:
                result = subprocess.run([candidate, "--version"],
                                        capture_output=True, text=True, timeout=20)
                if result.returncode == 0:
                    self.paperclip_path = candidate
                    logger.info("Paperclip CLI found at %s (%s)",
                                candidate, (result.stdout or "").strip()[:30])
                    return
            except Exception:
                continue

        logger.info("Paperclip CLI is not installed; the plugin stays off.")
        self.paperclip_path = None
    
    async def initialize(self, app_context: Dict[str, Any]) -> bool:
        """Initialize the plugin."""
        if self.paperclip_path is None:
            await asyncio.to_thread(self._check_installation)
        
        if self.paperclip_path is not None:
            logger.info("Paperclip plugin initialized")
            return True
        else:
            # Not an error. The CLI is simply not installed here, and
            # logging that at error level is how the interface came to
            # show a red "Failed" for a machine that is perfectly fine.
            logger.info("Paperclip CLI is not installed; the plugin stays off.")
            self.unavailable_reason = (
                'Paperclip is not installed on this machine, so there is nothing for this to drive. It is a separate MIT project - install it with `npx paperclipai onboard` and turn this on again. Nothing is broken; the tool simply is not here.'
            )
            return False
    
    async def shutdown(self) -> bool:
        """Cleanup"""
        self.paperclip_path = None
        return True
    
    def get_tools(self) -> List[Dict]:
        """Return the tools provided by this plugin."""
        if not self.paperclip_path:
            return []
        if hasattr(self, '_tools_cache'):
            return self._tools_cache
        
        # Get available commands from paperclip help
        try:
            result = subprocess.run([self.paperclip_path, "--help"], 
                                  capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=10)
            if result.returncode == 0:
                # Expose only commands the installed version actually lists.
                command_section = result.stdout.partition('Commands:')[2]
                commands = re.findall(r'^  ([a-z][a-z0-9:-]*)(?:\|\S+)?\s', command_section, re.MULTILINE)
                
                tools = []
                for cmd in commands:
                    tools.append({
                        "name": f"paperclip_{cmd}",
                        "description": f"Run paperclipai {cmd} command",
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "args": {
                                    "type": "array",
                                    "items": {"type": "string"},
                                    "description": f"Arguments to pass to paperclipai {cmd}"
                                }
                            }
                        }
                    })
                self._tools_cache = tools
                return tools
        except Exception as e:
            logger.error(f"Failed to get paperclip commands: {e}")
        
        # Fallback to generic tool
        return [
            {
                "name": "paperclip_run",
                "description": "Run a command using paperclipai",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "The paperclipai command to run"
                        },
                        "args": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Arguments to pass to the command"
                        }
                    },
                    "required": ["command"]
                }
            }
        ]
    
    async def execute_tool(self, tool_name: str, arguments: Dict) -> Any:
        """Execute a tool by name."""
        if not self.paperclip_path:
            raise RuntimeError("Paperclip CLI not available")
        
        # Handle specific command tools (e.g., paperclip_agent)
        if tool_name == "paperclip_run" and arguments.get("command"):
            command = arguments["command"]
            args = arguments.get("args", [])
        elif tool_name.startswith("paperclip_"):
            command = tool_name[len("paperclip_"):]
            args = arguments.get("args", [])
        elif tool_name == "paperclip_run":
            command = arguments.get("command")
            args = arguments.get("args", [])
            if not command:
                raise ValueError("command is required for paperclip_run tool")
        else:
            raise ValueError(f"Unknown tool: {tool_name}")
        
        # The command becomes argv[1] of a real process. Not through a shell,
        # but an unchecked value could still smuggle in an option
        # ("--config=...") - only plain command names, as agents-cli has.
        if not re.fullmatch(r"[A-Za-z][\w:-]*", command or ""):
            raise ValueError(f"'{command}' is not a valid paperclip command name.")
        if not all(isinstance(a, str) for a in (args or [])):
            raise ValueError("args must be a list of strings.")

        # Build the full command
        full_command = [self.paperclip_path, command] + (args or [])
        
        try:
            # Paperclip reports usage unless told not to; SMARAN.AI sends nothing on your behalf.
            result = await asyncio.to_thread(subprocess.run, full_command,
                                            capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=60, env={**os.environ, "PAPERCLIP_TELEMETRY_DISABLED": "1", "DO_NOT_TRACK": "1"})
            if result.returncode:
                raise RuntimeError((result.stderr or result.stdout or 'CLI failed')[-1500:])
            # Its output is coloured for a terminal; the escape codes showed
            # as junk ("ESC[1m") wherever SMARAN printed it.
            return {
                "stdout": _plain(result.stdout),
                "stderr": _plain(result.stderr),
                "returncode": result.returncode,
                "command": " ".join(full_command)
            }
        except subprocess.TimeoutExpired:
            raise RuntimeError(f"Paperclip CLI command '{command}' timed out after 60 seconds")
        except Exception as e:
            raise RuntimeError(f"Failed to execute paperclip: {e}")

# Plugin metadata
metadata = PluginMetadata(
    name="paperclip",
    version="0.3.1",
    description="Integrates paperclipai/paperclip for AI agent orchestration",
    # Written for SMARAN.AI. Paperclip is a separate MIT project by
    # paperclipai; this drives its CLI and vendors none of it.
    author="SMARAN.AI",
    plugin_type=PluginType.TOOL,
    entry_point="paperclip:PaperclipPlugin",
    dependencies=[],
    config_schema={},
    tags=["paperclip", "ai", "agents", "orchestration", "cli"],
    homepage="https://github.com/paperclipai/paperclip",
    repository="https://github.com/paperclipai/paperclip",
    license="MIT"
)
