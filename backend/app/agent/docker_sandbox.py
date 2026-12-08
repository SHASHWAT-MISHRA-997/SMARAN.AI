"""Containerized command execution for Docker & self-hosted Linux hosts.

When ``SandboxMode.DOCKER`` is enabled, workspace commands run inside an
ephemeral Docker container with CPU, memory, PID, and privilege limits while
mounting only the active workspace at ``/workspace``.
"""
from __future__ import annotations

import os
import shlex
import subprocess
import sys
import time
from typing import Dict, Optional, Tuple

_CACHE_TTL_S = 30.0
_cached_status: Tuple[float, bool, str] = (0.0, False, "")


def _flags() -> int:
    return subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]


def docker_available(force: bool = False) -> Tuple[bool, str]:
    """Return ``(is_available, version_or_reason)`` cached for 30 seconds."""
    global _cached_status
    now = time.time()
    ts, ok, detail = _cached_status
    if not force and (now - ts) < _CACHE_TTL_S:
        return ok, detail
    try:
        proc = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=4,
            creationflags=_flags(),
        )
        if proc.returncode == 0:
            ver = proc.stdout.strip() or "available"
            _cached_status = (now, True, ver)
            return True, ver
        reason = (proc.stderr or proc.stdout).strip()[:200] or f"exit code {proc.returncode}"
        _cached_status = (now, False, reason)
        return False, reason
    except (OSError, subprocess.SubprocessError) as exc:
        reason = str(exc)[:200]
        _cached_status = (now, False, reason)
        return False, reason


def run_in_docker(
    command: str,
    cwd: str,
    *,
    timeout: int = 120,
    max_bytes: int = 100_000,
    image: str = "",
    memory_limit: str = "2g",
    cpus: str = "2.0",
    network: str = "none",
    read_only: bool = False,
    env: Optional[Dict[str, str]] = None,
):
    """Run ``command`` inside an ephemeral Docker container mounting ``cwd``."""
    from app.agent.sandbox import CommandResult, run_tree

    net = (network or "none").strip().lower()
    if net not in ("none", "bridge"):
        raise ValueError("Docker sandbox network must be 'none' or 'bridge'.")

    selected_image = (image or os.getenv("SMARAN_SANDBOX_IMAGE", "python:3.11-slim")).strip()
    abs_cwd = os.path.abspath(cwd)
    # Normalise Windows backslashes when passing to Docker Desktop / Linux daemon
    mount_src = abs_cwd.replace("\\", "/")

    cmd_parts = [
        "docker", "run", "--rm", "-i",
        "--workdir", "/workspace",
        "-v", f"{mount_src}:/workspace",
        "-v", "smaran_pip_cache:/root/.cache/pip",
        "-v", "smaran_npm_cache:/root/.npm",
        "--memory", str(memory_limit or "2g"),
        "--cpus", str(cpus or "2.0"),
        "--pids-limit", "256",
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--tmpfs", "/tmp:rw,nosuid,size=256m",
        "--network", net,
    ]
    if read_only:
        cmd_parts.append("--read-only")
    if env:
        for k, v in env.items():
            if re_safe_env(k):
                cmd_parts.extend(["-e", f"{k}={v}"])
    cmd_parts.extend([selected_image, "sh", "-lc", command])

    shell_cmd = subprocess.list2cmdline(cmd_parts) if sys.platform == "win32" else shlex.join(cmd_parts)
    res = run_tree(
        shell_cmd,
        cwd=abs_cwd,
        env=dict(os.environ),
        timeout=float(timeout),
        max_bytes=int(max_bytes),
        creationflags=_flags(),
    )
    if not isinstance(res, CommandResult):
        return CommandResult(-1, "", "Invalid container response")
    return res


def re_safe_env(name: str) -> bool:
    return bool(name) and name.replace("_", "").isalnum() and not name[0].isdigit()
