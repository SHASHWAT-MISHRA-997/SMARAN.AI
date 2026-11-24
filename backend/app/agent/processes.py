"""Long-running processes the coding agent starts and comes back to.

run_command waits for a command to finish, which a dev server, a watcher or
`python app.py` never does. Asked to run one, the agent sat on that step until
the time limit. These are started in the background instead: the agent gets
an id straight away, can read what the process has printed so far, and stops
it when done. Everything still running is stopped when SMARAN exits.
"""
from __future__ import annotations

import atexit
import os
import subprocess
import sys
import tempfile
import threading
import time
from typing import Dict, Optional

_MAX_RUNNING = 8
MAX_BUFFER = 200_000
DEFAULT_MAX_LIFETIME = 3600
_lock = threading.Lock()
_procs: Dict[int, Dict] = {}


def _prune_expired(now: Optional[float] = None) -> None:
    ts = now if now is not None else time.time()
    for pid, entry in list(_procs.items()):
        proc = entry["proc"]
        age = ts - float(entry.get("started") or ts)
        max_life = float(entry.get("max_lifetime") or DEFAULT_MAX_LIFETIME)
        if proc.poll() is None and age > max_life:
            try:
                from app.agent.sandbox import kill_tree
                kill_tree(pid)
            except Exception:  # noqa: BLE001
                pass
        elif proc.poll() is not None and age > max_life:
            _procs.pop(pid, None)
            try:
                if os.path.exists(entry.get("log", "")):
                    os.remove(entry["log"])
            except OSError:
                pass


def _trim_log_if_needed(log_path: str) -> None:
    try:
        size = os.path.getsize(log_path)
        if size > MAX_BUFFER * 2:
            with open(log_path, "rb") as fh:
                fh.seek(max(0, size - MAX_BUFFER))
                tail_bytes = fh.read()
            with open(log_path, "wb") as fh:
                fh.write(tail_bytes)
    except OSError:
        pass


def start(command: str, cwd: str, env: Optional[Dict] = None, max_lifetime: int = DEFAULT_MAX_LIFETIME) -> Dict:
    with _lock:
        _prune_expired()
        running = [p for p in _procs.values() if p["proc"].poll() is None]
        if len(running) >= _MAX_RUNNING:
            raise RuntimeError("%d background processes are already running; stop one first." % len(running))
        log = tempfile.NamedTemporaryFile(prefix="smaran-proc-", suffix=".log", delete=False)
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]
        proc = subprocess.Popen(
            command,
            shell=True,
            cwd=cwd,
            env=env,
            stdout=log,
            stderr=subprocess.STDOUT,
            stdin=subprocess.PIPE,
            creationflags=flags,
        )
        _procs[proc.pid] = {
            "proc": proc,
            "command": command,
            "log": log.name,
            "started": time.time(),
            "max_lifetime": max(30, int(max_lifetime or DEFAULT_MAX_LIFETIME)),
            "cwd": cwd,
        }
        log.close()
        return {"id": proc.pid, "command": command}


def send_input(pid: int, text: str) -> Dict:
    """Write interactive input to a running background process stdin pipe and return latest output."""
    entry = _procs.get(int(pid))
    if not entry:
        raise KeyError("No background process %s." % pid)
    proc = entry["proc"]
    if proc.poll() is not None:
        raise RuntimeError("Process %s has already exited with code %s." % (pid, proc.poll()))
    if proc.stdin is None:
        raise RuntimeError("Process %s stdin is not available." % pid)
    payload = text if text.endswith(("\n", "\r")) else (text + "\n")
    proc.stdin.write(payload.encode("utf-8"))
    proc.stdin.flush()
    time.sleep(0.15)
    return read(pid)


def read(pid: int, tail: int = 4000) -> Dict:
    entry = _procs.get(int(pid))
    if not entry:
        raise KeyError("No background process %s." % pid)
    capped_tail = max(1, min(MAX_BUFFER, int(tail or 4000)))
    _trim_log_if_needed(entry["log"])
    try:
        with open(entry["log"], "rb") as fh:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - capped_tail))
            text = fh.read().decode("utf-8", errors="replace")
    except OSError:
        text = ""
    code = entry["proc"].poll()
    return {"id": int(pid), "running": code is None, "exit_code": code, "output": text,
            "seconds": round(time.time() - entry["started"])}


def stop(pid: int) -> Dict:
    entry = _procs.get(int(pid))
    if not entry:
        raise KeyError("No background process %s." % pid)
    proc = entry["proc"]
    if proc.stdin:
        try:
            proc.stdin.close()
        except OSError:
            pass
    if proc.poll() is None:
        from app.agent.sandbox import kill_tree
        kill_tree(proc.pid)
    return read(pid)


def listing() -> list:
    _prune_expired()
    return [{"id": pid, "command": e["command"], "running": e["proc"].poll() is None,
             "seconds": round(time.time() - e["started"])} for pid, e in _procs.items()]


@atexit.register
def _stop_all() -> None:
    for pid, entry in list(_procs.items()):
        if entry["proc"].poll() is None:
            try:
                from app.agent.sandbox import kill_tree
                kill_tree(pid)
            except Exception:  # noqa: BLE001
                pass
