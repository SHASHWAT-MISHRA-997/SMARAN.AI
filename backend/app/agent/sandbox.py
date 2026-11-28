"""Command filters, timeouts, and file checkpoints for agent execution.

Strict mode restricts the environment and PATH. It is not an OS-level
filesystem or network isolation boundary. Checkpoints restore captured files;
new files are retained.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

logger = logging.getLogger("agent.sandbox")


class SandboxMode(str, Enum):
    """How restrictive the sandbox is."""
    OFF = "off"              # No sandboxing — commands run directly
    PERMISSIVE = "permissive"  # Timeout + output capture, no filesystem isolation
    STRICT = "strict"        # Restricted environment and PATH, not OS isolation
    DOCKER = "docker"        # Isolated Docker container (Hostinger KVM 4 / Docker hosts)


@dataclass
class SandboxConfig:
    """Configuration for a sandbox instance."""
    mode: SandboxMode = SandboxMode.PERMISSIVE
    timeout_seconds: int = 120
    max_output_bytes: int = 100_000
    docker_image: str = field(default_factory=lambda: os.getenv("SMARAN_SANDBOX_IMAGE", "python:3.11-slim"))
    docker_memory: str = field(default_factory=lambda: os.getenv("SMARAN_SANDBOX_MEMORY", "2g"))
    docker_cpus: str = field(default_factory=lambda: os.getenv("SMARAN_SANDBOX_CPUS", "2.0"))
    docker_network: str = field(default_factory=lambda: os.getenv("SMARAN_SANDBOX_NETWORK", "none"))
    egress_enforcement: bool = True
    allowed_hosts: List[str] = field(default_factory=lambda: [
        "127.0.0.1", "localhost", "github.com", "pypi.org",
        "npmjs.org", "registry.npmjs.org",
    ])
    restricted_commands: Set[str] = field(default_factory=lambda: {
        "format", "del /s", "rm -rf /", "shutdown", "reboot",
        "reg delete", "diskpart", "cipher /w",
    })
    allowed_path_dirs: List[str] = field(default_factory=lambda: [
        r"C:\Windows\System32",
        r"C:\Program Files\Git\cmd",
        r"C:\Program Files\nodejs",
    ])


@dataclass
class Snapshot:
    """A checkpoint of workspace state."""
    id: str
    workspace_root: str
    created_at: float
    file_checksums: Dict[str, str]
    description: str = ""


class CommandResult:
    """Result from a sandboxed command execution."""

    def __init__(self, returncode: int, stdout: str, stderr: str,
                 timed_out: bool = False, blocked: bool = False,
                 block_reason: str = ""):
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr
        self.timed_out = timed_out
        self.blocked = blocked
        self.block_reason = block_reason

    @property
    def output(self) -> str:
        combined = (self.stdout or "") + (self.stderr or "")
        return combined.strip() or "(no output)"

    def to_agent_string(self) -> str:
        """Format as the string the agent sees."""
        if self.blocked:
            return f"BLOCKED: {self.block_reason}"
        if self.timed_out:
            return (f"The command was still running after the timeout "
                    f"and was stopped.\n{self.output[:2000]}")
        return f"exit code {self.returncode}\n{self.output}"


def run_tree(command: str, cwd: str, env: Optional[Dict], timeout: float,
             max_bytes: int, creationflags: int = 0) -> "CommandResult":
    """Run a shell command; on timeout stop it and everything it started.

    subprocess.run with pipes waited forever when a command started a server:
    on a timeout it killed only the shell, the server kept the pipe open, and
    reading the output never finished - the agent sat on one step for half an
    hour. Output goes to files instead, which nobody can hold open against us,
    and the whole process tree is killed when time runs out.
    """
    import psutil

    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            proc = subprocess.Popen(command, shell=True, cwd=cwd, env=env, stdout=out, stderr=err,
                                    stdin=subprocess.DEVNULL, creationflags=creationflags)
        except OSError as exc:
            return CommandResult(-1, "", str(exc))
        timed_out = False
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            kill_tree(proc.pid)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
        texts = []
        for handle in (out, err):
            handle.seek(0)
            texts.append(handle.read(max_bytes).decode("utf-8", errors="replace"))
        return CommandResult(-1 if timed_out else proc.returncode, texts[0], texts[1], timed_out=timed_out)


def kill_tree(pid: int) -> None:
    """Stop a process and every process it started."""
    import psutil

    try:
        parent = psutil.Process(pid)
    except psutil.Error:
        return
    family = parent.children(recursive=True) + [parent]
    for proc in family:
        try:
            proc.kill()
        except psutil.Error:
            pass
    psutil.wait_procs(family, timeout=5)


class Sandbox:
    """Manages sandboxed command execution with NemoClaw-style protections."""

    def __init__(self, config: Optional[SandboxConfig] = None):
        self.config = config or SandboxConfig()
        self._snapshots: Dict[str, Snapshot] = {}
        from app.config import settings
        self._data_dir = settings.DATA_DIR
        self._snapshot_dir = os.path.join(self._data_dir, "sandbox_snapshots")
        os.makedirs(self._snapshot_dir, exist_ok=True)

    # ── Command execution ───────────────────────────────────────────────

    def run(self, command: str, cwd: str, env: Optional[Dict] = None) -> CommandResult:
        """Run a command inside the sandbox and record it in the audit log."""
        if self.config.mode == SandboxMode.OFF:
            res = self._run_direct(command, cwd, env)
            self._record_audit(command, cwd, "ok" if res.returncode == 0 else "error", res.returncode)
            return res

        # Check for blocked commands
        block_reason = self._check_command(command)
        if block_reason:
            logger.warning("Sandbox blocked command: %s — %s", command[:80], block_reason)
            self._record_audit(command, cwd, "blocked", -1, block_reason)
            return CommandResult(
                returncode=-1, stdout="", stderr="",
                blocked=True, block_reason=block_reason,
            )

        if self.config.mode == SandboxMode.PERMISSIVE:
            res = self._run_permissive(command, cwd, env)
        elif self.config.mode == SandboxMode.DOCKER:
            res = self._run_docker(command, cwd, env)
        else:
            res = self._run_strict(command, cwd, env)

        status = "blocked" if res.blocked else ("timed_out" if res.timed_out else ("ok" if res.returncode == 0 else "error"))
        self._record_audit(command, cwd, status, res.returncode, res.block_reason)
        return res

    def _audit_path(self) -> str:
        from app.config import settings
        return os.path.join(settings.DATA_DIR, "sandbox_audit.jsonl")

    def _record_audit(self, command: str, cwd: str, status: str,
                      returncode: Optional[int] = None, reason: str = "") -> None:
        cmd_preview = (command or "").strip()[:240]
        try:
            from app.guardian import mask_text
            cmd_preview, _ = mask_text(cmd_preview, contacts=False)
        except Exception:
            pass
        entry = {
            "ts": round(time.time(), 3),
            "mode": self.config.mode.value,
            "command": cmd_preview,
            "cwd": cwd,
            "status": status,
            "returncode": returncode,
            "reason": (reason or "")[:200],
        }
        try:
            path = self._audit_path()
            os.makedirs(os.path.dirname(path), exist_ok=True)
            lines = []
            if os.path.isfile(path):
                with open(path, encoding="utf-8") as fh:
                    lines = [ln for ln in fh.read().splitlines() if ln.strip()]
            lines.append(json.dumps(entry, ensure_ascii=False))
            lines = lines[-200:]
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            os.replace(tmp, path)
        except OSError:
            pass

    def audit_log(self, limit: int = 50) -> List[Dict[str, Any]]:
        """Return recent sandbox executions (newest first)."""
        path = self._audit_path()
        if not os.path.isfile(path):
            return []
        try:
            with open(path, encoding="utf-8") as fh:
                lines = [ln for ln in fh.read().splitlines() if ln.strip()]
        except OSError:
            return []
        out: List[Dict[str, Any]] = []
        for ln in reversed(lines[-max(1, min(int(limit), 200)):]):
            try:
                out.append(json.loads(ln))
            except ValueError:
                continue
        return out

    def _run_docker(self, command: str, cwd: str,
                    env: Optional[Dict]) -> CommandResult:
        """Run inside an ephemeral Docker container, or fall back cleanly to strict mode."""
        from app.agent import docker_sandbox

        available, reason = docker_sandbox.docker_available()
        if not available:
            res = self._run_strict(command, cwd, env)
            prefix = f"[Docker unavailable ({reason}) — ran in strict local sandbox]\n"
            return CommandResult(
                returncode=res.returncode,
                stdout=prefix + (res.stdout or ""),
                stderr=res.stderr,
                timed_out=res.timed_out,
                blocked=res.blocked,
                block_reason=res.block_reason,
            )
        return docker_sandbox.run_in_docker(
            command,
            cwd,
            timeout=self.config.timeout_seconds,
            max_bytes=self.config.max_output_bytes,
            image=self.config.docker_image,
            memory_limit=self.config.docker_memory,
            cpus=self.config.docker_cpus,
            network=self.config.docker_network,
            env=env,
        )

    def run_command(self, command: str, cwd: str, env: Optional[Dict] = None) -> CommandResult:
        """Alias for run to maintain compatibility with tools."""
        return self.run(command, cwd, env)

    @staticmethod
    def _extract_hosts(command: str) -> List[str]:
        """Extract external hostnames from URLs and common network CLI commands."""
        hosts: List[str] = []
        for match in re.findall(r"https?://([^\s/'\":?#]+)", command or "", re.I):
            hosts.append(match.strip("[]").lower())
        net_cmd = re.finditer(
            r"\b(?:curl|wget|iwr|invoke-webrequest|nc|ncat|scp|sftp)\b([^;&|\n]+)",
            command or "",
            re.I,
        )
        for m in net_cmd:
            for tok in m.group(1).split():
                tok_clean = tok.strip("\"'`,;")
                if not tok_clean or tok_clean.startswith("-") or "://" in tok_clean:
                    continue
                if re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?|\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?|localhost(?::\d+)?", tok_clean, re.I):
                    hosts.append(tok_clean.split(":")[0].lower())
        return list(dict.fromkeys(hosts))

    def _check_command(self, command: str) -> str:
        """Check if a command is blocked. Returns reason or empty string."""
        cmd_lower = command.lower().strip()
        for restricted in self.config.restricted_commands:
            if restricted.lower() in cmd_lower:
                return (f"Command contains restricted pattern '{restricted}'. "
                        f"This is blocked for safety.")

        # Block attempts to modify system directories
        system_paths = [r"c:\windows", r"c:\program files", "/etc/", "/usr/"]
        for sys_path in system_paths:
            if sys_path.lower() in cmd_lower and any(
                    w in cmd_lower for w in ("del ", "rm ", "rmdir", "move ", "mv ")):
                return f"Modifying system path {sys_path} is not allowed."

        if self.config.mode in (SandboxMode.STRICT, SandboxMode.DOCKER):
            secret_rx = re.compile(
                r"(?:\.ssh[/\\]|\bid_rsa\b|\bid_ed25519\b|\bsqlite\.db\b|\bgateway_saved\.json\b|\.keystore\b|\.jks\b|\bsmaran_kvm4_ed25519\b)",
                re.I,
            )
            sec_m = secret_rx.search(command or "")
            if sec_m:
                return f"Accessing sensitive credential/database path ({sec_m.group(0)}) is blocked in {self.config.mode.value} sandbox mode."

            if self.config.egress_enforcement:
                for host in self._extract_hosts(command):
                    if not self.is_host_allowed(host):
                        allowed_preview = ", ".join(self.config.allowed_hosts[:6]) or "none"
                        return (
                            f"Outbound access to '{host}' is blocked by sandbox network policy "
                            f"(allowed: {allowed_preview})."
                        )

        return ""

    def _run_direct(self, command: str, cwd: str,
                    env: Optional[Dict]) -> CommandResult:
        """Run without any sandboxing."""
        return run_tree(command, cwd, env, self.config.timeout_seconds, self.config.max_output_bytes)

    def _run_permissive(self, command: str, cwd: str,
                        env: Optional[Dict]) -> CommandResult:
        """Run with timeout and output limits but no filesystem isolation."""
        run_env = dict(os.environ)
        if env:
            run_env.update(env)
        return run_tree(command, cwd, run_env, self.config.timeout_seconds, self.config.max_output_bytes)

    def _run_strict(self, command: str, cwd: str,
                    env: Optional[Dict]) -> CommandResult:
        """Run with full sandboxing: restricted PATH, env isolation."""
        run_env = {}

        # Minimal environment — only essentials
        for key in ("SystemRoot", "TEMP", "TMP", "USERPROFILE", "HOME",
                     "APPDATA", "LOCALAPPDATA", "COMPUTERNAME"):
            if key in os.environ:
                run_env[key] = os.environ[key]

        # Restricted PATH — only allowed directories
        existing_path = os.environ.get("PATH", "")
        restricted_path_dirs = []
        for allowed in self.config.allowed_path_dirs:
            if os.path.isdir(allowed):
                restricted_path_dirs.append(allowed)
        # Also include the workspace's node_modules/.bin etc.
        local_bin = os.path.join(cwd, "node_modules", ".bin")
        if os.path.isdir(local_bin):
            restricted_path_dirs.append(local_bin)
        # Python and pip need to work
        python_dir = os.path.dirname(sys.executable)
        restricted_path_dirs.append(python_dir)
        scripts_dir = os.path.join(python_dir, "Scripts")
        if os.path.isdir(scripts_dir):
            restricted_path_dirs.append(scripts_dir)

        run_env["PATH"] = os.pathsep.join(restricted_path_dirs)

        # Apply user overrides
        if env:
            run_env.update(env)

        # CREATE_NO_WINDOW on Windows: no console window flashing up.
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]
        return run_tree(command, cwd, run_env, self.config.timeout_seconds,
                        self.config.max_output_bytes, creationflags=flags)

    # ── Snapshots ───────────────────────────────────────────────────────

    def create_snapshot(self, workspace_root: str,
                        description: str = "") -> Snapshot:
        """Checkpoint the workspace state for later rollback."""
        snap_id = f"snap_{uuid.uuid4().hex[:8]}"
        checksums: Dict[str, str] = {}

        if not workspace_root.strip() or not Path(workspace_root).is_dir():
            raise ValueError("Select an existing workspace directory")
        root = Path(workspace_root).resolve()
        workspace_root = str(root)
        skip = {".git", "node_modules", "__pycache__", ".venv", "dist", ".next"}

        snap_dir = os.path.join(self._snapshot_dir, snap_id)
        os.makedirs(snap_dir, exist_ok=True)
        snapshot_base = Path(self._snapshot_dir).resolve()
        for directory, dirs, files in os.walk(root, followlinks=False):
            parent = Path(directory)
            dirs[:] = [d for d in dirs if d not in skip
                       and not (parent / d).is_symlink()
                       and not (parent / d).is_junction()
                       and (parent / d).resolve() != snapshot_base]
            for name in files:
                src = parent / name
                if src.is_symlink() or name == '_snapshot_meta.json':
                    continue
                relpath = str(src.relative_to(root))
                dst = Path(snap_dir) / relpath
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                with dst.open('rb') as stream:
                    checksums[relpath] = hashlib.file_digest(stream, 'sha256').hexdigest()

        snapshot = Snapshot(
            id=snap_id,
            workspace_root=workspace_root,
            created_at=time.time(),
            file_checksums=checksums,
            description=description,
        )
        self._snapshots[snap_id] = snapshot

        # Save metadata
        meta_path = os.path.join(snap_dir, "_snapshot_meta.json")
        with open(meta_path, "w") as f:
            json.dump({
                "id": snap_id,
                "workspace_root": workspace_root,
                "created_at": snapshot.created_at,
                "description": description,
                "file_count": len(checksums),
            }, f, indent=2)

        logger.info("Created snapshot %s (%d files) for %s",
                     snap_id, len(checksums), workspace_root)
        return snapshot

    def restore_snapshot(self, snap_id: str, target_dir: str = "") -> Dict[str, Any]:
        """Restore workspace to a snapshot state."""
        if not re.fullmatch(r"snap_[0-9a-f]{8}", snap_id):
            return {"success": False, "error": "Invalid snapshot ID"}
        snapshot = self._snapshots.get(snap_id)
        if not snapshot:
            # Try loading from disk
            snap_dir = os.path.join(self._snapshot_dir, snap_id)
            meta_path = os.path.join(snap_dir, "_snapshot_meta.json")
            if not os.path.exists(meta_path):
                return {"success": False, "error": f"Snapshot {snap_id} not found"}
            with open(meta_path) as f:
                meta = json.load(f)
            snapshot = Snapshot(
                id=meta["id"],
                workspace_root=meta["workspace_root"],
                created_at=meta["created_at"],
                file_checksums={},
                description=meta.get("description", ""),
            )

        snap_dir = os.path.join(self._snapshot_dir, snap_id)
        root = Path(target_dir or snapshot.workspace_root).resolve()
        restored = 0
        errors = []

        for relpath in Path(snap_dir).rglob("*"):
            if relpath.is_dir() or relpath.name == "_snapshot_meta.json":
                continue
            rel = relpath.relative_to(snap_dir)
            dst = root / rel
            try:
                if relpath.is_symlink() or not dst.resolve().is_relative_to(root):
                    raise ValueError("Snapshot path escapes workspace")
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(str(relpath), str(dst))
                restored += 1
            except (OSError, ValueError) as exc:
                errors.append(f"{rel}: {exc}")

        logger.info("Restored snapshot %s: %d files restored, %d errors",
                     snap_id, restored, len(errors))
        return {
            "success": len(errors) == 0,
            "restored": restored,
            "errors": errors[:10],
        }

    def list_snapshots(self) -> List[Dict[str, Any]]:
        """List all available snapshots."""
        snapshots = []
        if not os.path.isdir(self._snapshot_dir):
            return snapshots
        for name in sorted(os.listdir(self._snapshot_dir)):
            meta_path = os.path.join(self._snapshot_dir, name, "_snapshot_meta.json")
            if os.path.exists(meta_path):
                try:
                    with open(meta_path) as f:
                        snapshots.append(json.load(f))
                except (OSError, json.JSONDecodeError):
                    continue
        return snapshots

    def delete_snapshot(self, snap_id: str) -> bool:
        """Delete a snapshot and its stored files."""
        if not re.fullmatch(r"snap_[0-9a-f]{8}", snap_id):
            return False
        snap_dir = os.path.join(self._snapshot_dir, snap_id)
        if os.path.isdir(snap_dir):
            shutil.rmtree(snap_dir, ignore_errors=True)
            self._snapshots.pop(snap_id, None)
            return True
        return False

    # ── Network policy ──────────────────────────────────────────────────

    def is_host_allowed(self, host: str) -> bool:
        """Check if outbound connections to a host are allowed."""
        if self.config.mode not in (SandboxMode.STRICT, SandboxMode.DOCKER) or not self.config.egress_enforcement:
            return True
        target = (host or "").strip().lower().split(":")[0]
        if not target:
            return False
        for entry in self.config.allowed_hosts:
            allowed = (entry or "").strip().lower()
            if allowed and (target == allowed or target.endswith("." + allowed)):
                return True
        return False

    def allow_host(self, host: str):
        """Add a host to the allowed list."""
        clean = (host or "").strip().lower()
        if clean and clean not in [h.lower() for h in self.config.allowed_hosts]:
            self.config.allowed_hosts.append(clean)
            logger.info("Added %s to sandbox network whitelist", clean)


# Global sandbox instance
_sandbox: Optional[Sandbox] = None


def _config_path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "sandbox_config.json")


def _load_saved_config() -> Dict[str, Any]:
    try:
        with open(_config_path(), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def configure_sandbox(
    mode: Optional[str] = None,
    timeout_seconds: Optional[int] = None,
    allowed_hosts: Optional[List[str]] = None,
    docker_network: Optional[str] = None,
    egress_enforcement: Optional[bool] = None,
) -> SandboxConfig:
    """Update and persist Sandbox mode, execution timeout, and egress policy."""
    sb = get_sandbox()
    if mode is not None:
        sb.config.mode = SandboxMode(str(mode).strip().lower())
    if timeout_seconds is not None:
        t = int(timeout_seconds)
        if t < 10 or t > 600:
            raise ValueError("Execution timeout must be between 10 and 600 seconds.")
        sb.config.timeout_seconds = t
    if allowed_hosts is not None:
        cleaned = [str(h).strip().lower() for h in allowed_hosts if str(h).strip()][:50]
        sb.config.allowed_hosts = cleaned
    if docker_network is not None:
        net = str(docker_network).strip().lower()
        if net not in ("none", "bridge"):
            raise ValueError("Docker network must be 'none' or 'bridge'.")
        sb.config.docker_network = net
    if egress_enforcement is not None:
        sb.config.egress_enforcement = bool(egress_enforcement)
    path = _config_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(
            {
                "mode": sb.config.mode.value,
                "timeout_seconds": sb.config.timeout_seconds,
                "allowed_hosts": sb.config.allowed_hosts,
                "docker_network": sb.config.docker_network,
                "egress_enforcement": sb.config.egress_enforcement,
            },
            f,
            indent=2,
        )
    os.replace(tmp, path)
    return sb.config


def get_sandbox() -> Sandbox:
    """Get or create the global Sandbox instance."""
    global _sandbox
    if _sandbox is None:
        saved = _load_saved_config()
        mode_str = str(saved.get("mode") or os.getenv("SMARAN_SANDBOX_MODE", "permissive")).lower()
        try:
            mode = SandboxMode(mode_str)
        except ValueError:
            mode = SandboxMode.PERMISSIVE
        timeout = int(saved.get("timeout_seconds") or 120)
        timeout = max(10, min(600, timeout))
        net = str(saved.get("docker_network") or os.getenv("SMARAN_SANDBOX_NETWORK", "none")).lower()
        if net not in ("none", "bridge"):
            net = "none"
        egress = saved.get("egress_enforcement", True)
        cfg = SandboxConfig(
            mode=mode,
            timeout_seconds=timeout,
            docker_network=net,
            egress_enforcement=bool(egress),
        )
        if isinstance(saved.get("allowed_hosts"), list):
            cfg.allowed_hosts = [str(h).strip().lower() for h in saved["allowed_hosts"] if str(h).strip()][:50]
        _sandbox = Sandbox(cfg)
    return _sandbox
