"""A real terminal, and a deliberate line about who is allowed to use it.

There was no terminal at all. What looked like one on the extensions screen -
"PowerShell & Terminal Executor", shown as Running - was a name in a
hardcoded array with no code behind it, and it is gone. desktop_agent has
sixty actions, but each does one fixed thing; there was nowhere to type a
command.

The line that matters here is who typed it.

A command **you** type is yours. It is your machine, your shell, and an
allowlist would only get in the way of the reason you opened a terminal -
so there is no allowlist and no confirmation step.

A command the **model** produced is a different thing. A model can be wrong,
and it reads web pages, documents and repositories that can carry
instructions written to be obeyed. So a model-issued command is never run
here; it is returned for you to approve, and only then does it run through
the same path as anything you typed. That is why `source` is required rather
than assumed - a caller that forgets to say gets the careful branch.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import sys
import uuid
from typing import AsyncIterator, Dict, List, Optional

logger = logging.getLogger(__name__)

#: Long enough for a build, short enough that a hung process is not for ever.
DEFAULT_TIMEOUT = 600

#: Output is streamed, but a runaway loop can produce megabytes a second and
#: there is no point holding it all.
MAX_OUTPUT_BYTES = 400_000


def default_shell() -> list[str]:
    """The shell to run a command through.

    PowerShell where it exists, because that is what a Windows user's
    instructions will assume; cmd is the fallback rather than the default
    because half of what people paste - `ls`, `curl`, pipelines - behaves
    differently or not at all there.
    """
    if sys.platform == "win32":
        for candidate in ("pwsh.exe", "powershell.exe"):
            found = shutil.which(candidate)
            if found:
                return [found, "-NoLogo", "-NoProfile", "-Command"]
        return ["cmd.exe", "/c"]
    return [os.environ.get("SHELL", "/bin/sh"), "-lc"]


def working_directory() -> str:
    """Where a command runs.

    The open project folder if there is one, because that is what a person
    means by "here" while working on something; their home directory
    otherwise. Never the directory SMARAN.AI itself was launched from, which
    is an implementation detail and, in the packaged build, a temporary
    extraction folder.
    """
    try:
        from app.workspace.core import workspace

        if workspace.root:
            return str(workspace.root)
    except Exception:
        pass
    return os.path.expanduser("~")


# --- SSH profiles ---------------------------------------------------------------
#
# A saved host to run commands on instead of this computer. Key-based login
# only (BatchMode): there is no prompt here to type a password into, and a
# password saved by SMARAN would be one more secret on disk.

_HOST = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9._:\-\[\]]{0,252}$")
_USER = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9._\-]{0,63}$")


def _profiles_path() -> str:
    from app.config import settings
    return os.path.join(settings.DATA_DIR, "ssh_profiles.json")


def ssh_profiles() -> List[Dict]:
    try:
        with open(_profiles_path(), encoding="utf-8") as fh:
            saved = json.load(fh)
        return [p for p in saved if isinstance(p, dict) and p.get("id")]
    except (OSError, ValueError):
        return []


def save_ssh_profile(profile: Dict) -> Dict:
    """Check every field, because each becomes an argument to ssh."""
    name = str(profile.get("name") or "").strip()[:60]
    host = str(profile.get("host") or "").strip()
    user = str(profile.get("user") or "").strip()
    key = str(profile.get("key") or "").strip()
    raw_port = profile.get("port")
    try:
        # Only a missing port means 22; an explicit 0 is a mistake to report.
        port = 22 if raw_port in (None, "") else int(raw_port)
    except (TypeError, ValueError):
        port = 0
    if not _HOST.match(host):
        raise ValueError("Give a host name or IP address, like server.example.com or 192.168.1.20.")
    if user and not _USER.match(user):
        raise ValueError("The user name may use letters, digits, dot, dash and underscore.")
    if not 1 <= port <= 65535:
        raise ValueError("The port is a number from 1 to 65535.")
    if key and not os.path.isfile(os.path.expanduser(key)):
        raise ValueError("No key file at %s." % key)
    saved = {"id": str(profile.get("id") or uuid.uuid4().hex[:12]), "name": name or host,
             "host": host, "user": user, "port": port, "key": key}
    profiles = [p for p in ssh_profiles() if p["id"] != saved["id"]] + [saved]
    os.makedirs(os.path.dirname(_profiles_path()), exist_ok=True)
    with open(_profiles_path(), "w", encoding="utf-8") as fh:
        json.dump(profiles, fh, indent=2)
    return saved


def delete_ssh_profile(profile_id: str) -> None:
    profiles = [p for p in ssh_profiles() if p["id"] != profile_id]
    with open(_profiles_path(), "w", encoding="utf-8") as fh:
        json.dump(profiles, fh, indent=2)


def ssh_argv(profile: Dict, command: str) -> List[str]:
    """ssh with the command as one argument after "--": nothing in it is an option here."""
    ssh = shutil.which("ssh") or shutil.which("ssh.exe")
    if not ssh:
        raise RuntimeError("The SSH client is not installed. On Windows: Settings > System > "
                           "Optional features > OpenSSH Client.")
    if not _HOST.match(profile.get("host", "")) or (profile.get("user") and not _USER.match(profile["user"])):
        raise ValueError("That saved host is not valid any more. Edit it and save again.")
    target = "%s@%s" % (profile["user"], profile["host"]) if profile.get("user") else profile["host"]
    argv = [ssh, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-p", str(int(profile.get("port") or 22))]
    if profile.get("key"):
        argv += ["-i", os.path.expanduser(profile["key"])]
    return argv + ["--", target, command]


async def run(command: str, *, source: str, cwd: Optional[str] = None,
              timeout: int = DEFAULT_TIMEOUT, ssh_profile: Optional[str] = None) -> AsyncIterator[Dict]:
    """Run a command, yielding its output as it arrives.

    `source` must be "user" or "model". A model-issued command is refused
    here; approval happens above this layer, and an approved command arrives
    back as a user command because by then a person has read it and said yes.
    """
    if source not in ("user", "model"):
        raise ValueError("source must be 'user' or 'model'")

    command = (command or "").strip()
    if not command:
        yield {"type": "error", "text": "There is no command to run."}
        return

    if source == "model":
        yield {
            "type": "needs_approval",
            "command": command,
            "text": ("SMARAN.AI wants to run this. Read it, then approve it "
                     "if you are happy - it runs with your account and can "
                     "change anything you can change."),
        }
        return

    directory = cwd or working_directory()
    if not os.path.isdir(directory):
        yield {"type": "error", "text": "That folder does not exist: %s" % directory}
        return

    if ssh_profile:
        profile = next((p for p in ssh_profiles() if p["id"] == ssh_profile), None)
        if not profile:
            yield {"type": "error", "text": "That saved host is gone. Choose another."}
            return
        try:
            argv = ssh_argv(profile, command)
        except (RuntimeError, ValueError) as exc:
            yield {"type": "error", "text": str(exc)}
            return
        yield {"type": "start", "command": command, "cwd": profile["name"], "shell": "ssh"}
    else:
        shell = default_shell()
        argv = [*shell, command]
        yield {"type": "start", "command": command, "cwd": directory,
               "shell": os.path.basename(shell[0])}

    try:
        process = await asyncio.create_subprocess_exec(
            *argv,
            cwd=directory,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
    except Exception as exc:
        yield {"type": "error", "text": "Could not start the shell: %s" % str(exc)[:160]}
        return

    sent = 0
    truncated = False
    try:
        async def pump():
            nonlocal sent, truncated
            while True:
                chunk = await process.stdout.read(4096)
                if not chunk:
                    return
                if sent >= MAX_OUTPUT_BYTES:
                    truncated = True
                    continue
                sent += len(chunk)
                yield chunk.decode("utf-8", "replace")

        async for text in pump():
            yield {"type": "output", "text": text}

        await asyncio.wait_for(process.wait(), timeout=timeout)
    except asyncio.TimeoutError:
        # Killed rather than left running: a process this app started and
        # then forgot about would keep holding files and CPU with nothing
        # watching it.
        try:
            process.kill()
        except Exception:
            pass
        yield {"type": "error",
               "text": "Stopped after %d seconds. The command was still running." % timeout}
        return
    except Exception as exc:
        yield {"type": "error", "text": str(exc)[:200]}
        return

    if truncated:
        yield {"type": "output",
               "text": "\n[output past %d KB is not shown]\n" % (MAX_OUTPUT_BYTES // 1000)}

    yield {"type": "exit", "code": process.returncode,
           "text": "Finished with exit code %d." % process.returncode}
