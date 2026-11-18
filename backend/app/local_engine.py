"""Why local models are or are not usable, said plainly.

"unavailable" covered three different situations that need three different
actions: Ollama not installed, installed but not running, and running with
nothing pulled. Collapsing them into one word is why the app appeared to
require an API key — it quietly fell through to a cloud provider and never
mentioned that the local engine was one command away from working.
"""

from __future__ import annotations

import json
import logging
import shutil
import urllib.error
import urllib.request
from typing import Optional

logger = logging.getLogger(__name__)

def in_docker() -> bool:
    import os
    return os.path.exists("/.dockerenv") or bool(os.getenv("DOCKER_CONTAINER"))


def ollama_bases() -> list:
    """Where Ollama may be listening, configured address first.

    The one list every caller asks. The Docker names are tried only inside
    Docker: on a Windows PC each one is a DNS lookup that fails after
    seconds, and a request timeout does not cover the lookup - Settings took
    19 s to open, and every model-status poll 10 s, while Ollama was off.
    """
    import os
    from app.config import settings
    bases = [os.getenv("OLLAMA_URL", ""), getattr(settings, "OLLAMA_URL", "") or "",
             "http://127.0.0.1:11434"]
    if in_docker():
        bases += ["http://host.docker.internal:11434", "http://ollama:11434"]
    return [b.rstrip("/") for b in dict.fromkeys(bases) if b]


def reachable(base: str, timeout: float = 0.1) -> bool:
    """Whether anything listens at a local address, answered in a blink.

    On Windows a refused connection to 127.0.0.1 is not refused at once: the
    stack retries the SYN and gives up after about 2 s. Every probe of a
    server that is not running (Ollama, LM Studio, vLLM) cost that, several
    per status check - the model chip and Settings waited 7 to 19 s. Locally
    a listening port accepts in well under a millisecond, so a short connect
    settles it. Addresses on other machines are left to the caller's timeout.
    """
    import socket
    from urllib.parse import urlparse
    parsed = urlparse(base)
    host = parsed.hostname or ""
    if host not in ("127.0.0.1", "localhost", "::1"):
        # A one-word name ("vllm", "ollama", "smaran-inference") is a Docker
        # Compose service: outside Docker it never resolves, and the failed DNS
        # lookup alone took 2.7 s. host.docker.internal likewise.
        docker_only = "." not in host or host == "host.docker.internal"
        return not docker_only or in_docker()
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _tags(base: str, timeout: float = 2.5) -> Optional[dict]:
    if not reachable(base):
        return None
    try:
        with urllib.request.urlopen(base + "/api/tags", timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8", "replace"))
    except (urllib.error.URLError, OSError, ValueError):
        return None


def _openai_served(timeout: float = 1.5) -> tuple[list, Optional[str]]:
    """Models being served right now by an OpenAI-compatible local server.

    Returns what was actually reported and the address it came from, or an
    empty list. Imported lazily because main imports this module.
    """
    try:
        from app.main import _openai_compatible_bases
    except Exception:
        return [], None

    for base in _openai_compatible_bases():
        if not reachable(base):
            continue
        try:
            with urllib.request.urlopen(base + "/models", timeout=timeout) as res:
                data = json.loads(res.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError, ValueError):
            continue
        names = [m.get("id") for m in data.get("data", []) if m.get("id")]
        if names:
            return names, base
    return [], None


def status() -> dict:
    """The state of local inference, with the next step named.

    `state` is for code to branch on; `detail` and `fix` are written to be
    shown to a person. Nothing here guesses: each branch is reached only by
    having actually reached, or failed to reach, the service.
    """
    installed = shutil.which("ollama") is not None

    try:
        from app.models_catalog import removed_models
        removed = {str(r).lower() for r in removed_models()}
    except Exception:
        removed = set()

    reachable, models = None, []
    for base in ollama_bases():
        data = _tags(base)
        if data is not None:
            reachable = base
            models = [m for m in (data.get("models") or []) if str(m.get("name", "")).lower() not in removed]
            break

    # Ollama is not the only thing that runs models on this machine. LM Studio
    # and vLLM serve an OpenAI-compatible API, and someone using one of them
    # was told local inference was unavailable and to go and install Ollama -
    # while a model sat loaded and answering a few ports away. Asked only when
    # Ollama has nothing to offer, so nothing about the Ollama path changes.
    if not models:
        served, where = _openai_served()
        served = [s for s in served if str(s).lower() not in removed]
        if served:
            return {
                "state": "ready",
                "url": where,
                "models": served,
                "detail": "%d local model%s available, served on %s."
                          % (len(served), "" if len(served) == 1 else "s", where),
                "fix": None,
            }

    if reachable and models:
        chat_models = []
        embedding_models = []
        for m in models:
            name = m.get("name", "")
            caps = m.get("capabilities") or []
            details = m.get("details") or {}
            family = str(details.get("family", "")).lower()
            is_embed = (
                (caps and "completion" not in caps and "embedding" in caps)
                or "embed" in name.lower()
                or "bert" in family
            )
            if is_embed:
                embedding_models.append(name)
            else:
                chat_models.append(name)

        return {
            "state": "ready",
            "url": reachable,
            "models": chat_models,
            "embedding_models": embedding_models,
            "detail": "%d local chat model%s available."
                      % (len(chat_models), "" if len(chat_models) == 1 else "s"),
            "fix": None,
        }

    if reachable and not models:
        return {
            "state": "no_models",
            "url": reachable,
            "models": [],
            "detail": (
                "Ollama is running but no model has been downloaded, so there "
                "is nothing local to answer with."
            ),
            "fix": "Download one, for example: ollama pull qwen2.5-coder:3b",
        }

    if installed:
        return {
            "state": "not_running",
            "url": None,
            "models": [],
            "detail": (
                "Ollama is installed but is not running, so local models cannot "
                "be reached."
            ),
            "fix": "Start it: ollama serve",
        }

    return {
        "state": "not_installed",
        "url": None,
        "models": [],
        "detail": (
            "Ollama is not installed. It is what runs models on this machine; "
            "without it only cloud providers, which need your own key, can "
            "answer."
        ),
        "fix": "Install it from https://ollama.com/download",
    }
