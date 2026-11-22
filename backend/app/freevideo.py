"""FreeVideo on this computer: free, offline video from MiniMax H3.

FreeVideo (github.com/FlashML-org/FreeVideo, Apache-2.0 code) runs the
MiniMax H3 video model locally through ComfyUI and serves an agent API for
programs like this one. SMARAN does not bundle it or its weights:

* the weights are under the MiniMax H3 Community License, which excludes the
  EU, UK, South Korea and USA - SMARAN ships worldwide, so the person installs
  FreeVideo with its own launcher, which presents those terms;
* it is a ~tens-of-GB install that needs an NVIDIA GPU (8 GB VRAM and 16 GB RAM
  recommended; 6 GB cards work slowly).

Once installed and running, SMARAN finds it the way FreeVideo's own client
does: ``FREEVIDEO_HOME`` or the default install folder holds
``agent/endpoint.json`` (its URL, default http://127.0.0.1:8188) and
``agent/token`` (a bearer token). Only loopback addresses are used.

License duties carried out here: the UI names "MiniMax H3", and every video
made is recorded as AI-generated in the media library.
"""
from __future__ import annotations

import ipaddress
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable, Dict, Optional

PREFIX = "/freevideo/agent/v1"
DONE = ("succeeded", "failed", "cancelled", "interrupted")
RELEASES = "https://github.com/FlashML-org/FreeVideo/releases/latest"
QUALITIES = ("light", "medium", "high", "max")
ASPECTS = ("16:9", "9:16", "1:1", "4:3", "3:4")


class FreeVideoError(RuntimeError):
    pass


def install_root() -> Path:
    if os.environ.get("FREEVIDEO_HOME"):
        return Path(os.environ["FREEVIDEO_HOME"]).expanduser()
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home() / "AppData" / "Local"))) / "FreeVideo"
    return Path.home() / ".local" / "share" / "freevideo"


def _loopback(url: str) -> bool:
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _connection() -> Dict[str, str]:
    root = install_root()
    url = os.environ.get("FREEVIDEO_URL", "")
    try:
        endpoint = json.loads((root / "agent" / "endpoint.json").read_text(encoding="utf-8"))
        url = url or (endpoint.get("url") if isinstance(endpoint, dict) else "") or ""
    except (OSError, ValueError):
        pass
    url = (url or "http://127.0.0.1:8188").rstrip("/")
    try:
        token = (root / "agent" / "token").read_text(encoding="ascii").strip()
    except OSError:
        token = ""
    return {"root": str(root), "url": url, "token": token, "installed": str(root.is_dir())}


# Never through a proxy: the server is on this machine.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _request(method: str, path: str, body: Optional[dict] = None, *, timeout: float = 30,
             raw: bool = False, query: Optional[dict] = None):
    conn = _connection()
    if not _loopback(conn["url"]):
        raise FreeVideoError("FreeVideo's address is not on this computer; SMARAN only connects to a local FreeVideo.")
    if not conn["token"]:
        raise FreeVideoError("FreeVideo is not set up yet (no agent token). Open FreeVideo once and finish its setup.")
    if not path.startswith("/") or path.startswith("//") or ".." in path:
        raise FreeVideoError("Bad FreeVideo path.")
    url = conn["url"] + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Authorization": "Bearer " + conn["token"], "X-FreeVideo-Client": "smaran-ai"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with _opener.open(request, timeout=timeout) as response:
            payload = response.read()
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read() or b"{}")
            error = detail.get("error") if isinstance(detail.get("error"), dict) else detail
            message = error.get("message") or error.get("detail") or str(exc)
        except Exception:  # noqa: BLE001
            message = str(exc)
        raise FreeVideoError("FreeVideo: %s" % str(message)[:400]) from exc
    except (urllib.error.URLError, OSError) as exc:
        raise FreeVideoError("FreeVideo is not running. Start FreeVideo (it opens ComfyUI), then try again.") from exc
    if raw:
        return payload
    return json.loads(payload or b"{}")


def status() -> dict:
    """Installed? Running? What can this computer make? Never raises."""
    conn = _connection()
    info = {"installed": conn["installed"] == "True" or bool(conn["token"]), "running": False, "url": conn["url"],
            "model": "MiniMax H3", "download": RELEASES, "capabilities": None, "message": ""}
    if not info["installed"]:
        info["message"] = "FreeVideo is not installed on this computer."
        return info
    try:
        info["capabilities"] = _request("GET", PREFIX + "/capabilities", timeout=8)
        info["running"] = True
    except FreeVideoError as exc:
        info["message"] = str(exc)
    return info


def plan(prompt: str, aspect: str, seconds: float, quality: str) -> dict:
    """FreeVideo's own estimate for this computer (frames, parts, time)."""
    return _request("POST", PREFIX + "/plan", _spec(prompt, aspect, seconds, quality), timeout=30)


def _spec(prompt: str, aspect: str, seconds: float, quality: str) -> dict:
    return {"kind": "generate", "prompt": prompt[:20000],
            "aspect": aspect if aspect in ASPECTS else "16:9",
            "seconds": max(2.0, min(float(seconds or 5), 60.0)),
            "quality": quality if quality in QUALITIES else "light",
            # The GPU is shared with chat models; give it back when done.
            "release_gpu_after": True}


def generate(prompt: str, aspect: str, seconds: float, quality: str, out_path: str,
             note: Callable[[str], None], should_stop: Callable[[], bool] = lambda: False) -> dict:
    """Make one video and save it to `out_path`. Raises FreeVideoError."""
    try:
        estimate = plan(prompt, aspect, seconds, quality)
        # POST /plan answers {"estimate": {"status": "ready", "seconds": ...}}.
        guess = (estimate.get("estimate") or {}).get("seconds")
        minutes = guess / 60 if isinstance(guess, (int, float)) and guess > 0 else None
        if minutes:
            note("FreeVideo estimates about %d minutes on this computer." % max(1, round(minutes)))
    except FreeVideoError:
        pass   # the plan is advice; the job itself says what is wrong
    answer = _request("POST", PREFIX + "/jobs", _spec(prompt, aspect, seconds, quality), timeout=60)
    job = answer.get("job") or answer
    identity = job.get("id")
    if not identity:
        raise FreeVideoError("FreeVideo did not accept the job.")
    note("Making the video on this computer with MiniMax H3 (FreeVideo, %s quality)…" % quality)
    last_phase, last_tenth = None, -1
    while True:
        if should_stop():
            try:
                _request("POST", PREFIX + "/jobs/%s/cancel" % identity, {}, timeout=15)
            except FreeVideoError:
                pass
            raise FreeVideoError("Stopped.")
        view = _request("GET", PREFIX + "/jobs/" + identity, query={"wait": 25}, timeout=40)
        view = {k: v for k, v in view.items() if k != "job"}
        progress = view.get("progress") or {}
        phase = progress.get("phase") or view.get("status")
        fraction = progress.get("fraction")
        tenth = int(fraction * 10) if isinstance(fraction, (int, float)) else -1
        if phase != last_phase or tenth != last_tenth:
            done = (" - %d%%" % round(fraction * 100)) if isinstance(fraction, (int, float)) else ""
            note("FreeVideo: %s%s" % (str(phase).replace("_", " "), done))
            last_phase, last_tenth = phase, tenth
        if view.get("status") in DONE:
            break
    if view.get("status") != "succeeded":
        error = view.get("error") or {}
        raise FreeVideoError("FreeVideo %s: %s" % (view.get("status"), (error.get("message") if isinstance(error, dict) else error) or "no reason given"))
    result = view.get("result") or {}
    video = result.get("video") or {}
    path = video.get("url") if isinstance(video.get("url"), str) and video["url"].startswith(PREFIX + "/") else ""
    if not path and result.get("library_id"):
        path = PREFIX + "/library/%s/file" % result["library_id"]
    if not path:
        raise FreeVideoError("FreeVideo finished but did not say where the video is.")
    data = _request("GET", path, timeout=600, raw=True)
    if len(data) < 1000:
        raise FreeVideoError("FreeVideo returned an empty video file.")
    with open(out_path, "wb") as handle:
        handle.write(data)
    return {"model": "MiniMax H3 (FreeVideo, %s)" % quality, "job": identity}
