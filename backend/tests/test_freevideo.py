"""SMARAN drives a local FreeVideo (MiniMax H3) through its agent API.

A small stand-in server answers the same routes FreeVideo serves under
/freevideo/agent/v1, so discovery, submit, progress, download, stop and the
not-running message are checked without a GPU or the real install.
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

VIDEO = b"\x00\x00\x00\x18ftypmp42" + b"x" * 5000


def _server(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, payload, raw=False):
            body = payload if raw else json.dumps(payload).encode()
            self.send_response(code)
            self.send_header("Content-Type", "video/mp4" if raw else "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authorised(self):
            if self.headers.get("Authorization") != "Bearer test-token":
                self._send(401, {"error": {"code": "unauthorized", "message": "bad token"}})
                return False
            return True

        def do_GET(self):
            if not self._authorised():
                return
            path = self.path.split("?")[0]
            if path == "/freevideo/agent/v1/capabilities":
                return self._send(200, {"max_seconds": 20})
            if path.startswith("/freevideo/agent/v1/jobs/"):
                state["polls"] += 1
                if state.get("cancelled"):
                    return self._send(200, {"id": "j000000000001", "status": "cancelled"})
                if state["polls"] < 3:
                    return self._send(200, {"id": "j000000000001", "status": "running",
                                            "progress": {"phase": "sampling", "fraction": state["polls"] / 3}})
                return self._send(200, {"id": "j000000000001", "status": "succeeded",
                                        "result": {"video": {"url": "/freevideo/agent/v1/media/output/a.mp4/file"}}})
            if path == "/freevideo/agent/v1/media/output/a.mp4/file":
                return self._send(200, VIDEO, raw=True)
            self._send(404, {"error": {"message": "no route"}})

        def do_POST(self):
            if not self._authorised():
                return
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            if self.path == "/freevideo/agent/v1/plan":
                return self._send(200, {"estimate": {"status": "ready", "seconds": 600}})
            if self.path == "/freevideo/agent/v1/jobs":
                state["spec"] = body
                return self._send(200, {"job": {"id": "j000000000001", "status": "queued"}})
            if self.path.endswith("/cancel"):
                state["cancelled"] = True
                return self._send(200, {"id": "j000000000001", "status": "cancelling"})
            self._send(404, {"error": {"message": "no route"}})

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture
def install(tmp_path, monkeypatch):
    state = {"polls": 0}
    server = _server(state)
    agent = tmp_path / "agent"
    agent.mkdir()
    (agent / "endpoint.json").write_text(json.dumps({"url": "http://127.0.0.1:%d" % server.server_port}))
    (agent / "token").write_text("test-token")
    monkeypatch.setenv("FREEVIDEO_HOME", str(tmp_path))
    monkeypatch.delenv("FREEVIDEO_URL", raising=False)
    yield state
    server.shutdown()


def test_status_finds_a_running_install(install):
    from app import freevideo
    state = freevideo.status()
    assert state["installed"] and state["running"] and state["model"] == "MiniMax H3"


def test_a_video_is_made_saved_and_reported(install, tmp_path):
    from app import freevideo
    notes = []
    out = tmp_path / "v.mp4"
    made = freevideo.generate("A robot waves", "9:16", 6, "light", str(out), notes.append)
    assert out.read_bytes() == VIDEO
    assert made["model"].startswith("MiniMax H3")
    assert install["spec"]["aspect"] == "9:16" and install["spec"]["seconds"] == 6 and install["spec"]["quality"] == "light"
    assert any("10 minutes" in n for n in notes)            # FreeVideo's own estimate is passed on
    assert any("%" in n for n in notes)                     # progress is shown


def test_stop_cancels_the_job(install, tmp_path):
    from app import freevideo
    with pytest.raises(freevideo.FreeVideoError, match="Stopped"):
        freevideo.generate("x", "16:9", 5, "light", str(tmp_path / "v.mp4"), lambda _t: None, should_stop=lambda: True)
    assert install.get("cancelled")


def test_not_running_says_so(tmp_path, monkeypatch):
    from app import freevideo
    (tmp_path / "agent").mkdir()
    (tmp_path / "agent" / "token").write_text("t")
    (tmp_path / "agent" / "endpoint.json").write_text(json.dumps({"url": "http://127.0.0.1:9"}))
    monkeypatch.setenv("FREEVIDEO_HOME", str(tmp_path))
    state = freevideo.status()
    assert state["installed"] and not state["running"] and "not running" in state["message"]


def test_only_a_local_freevideo_is_used(tmp_path, monkeypatch):
    from app import freevideo
    (tmp_path / "agent").mkdir()
    (tmp_path / "agent" / "token").write_text("t")
    (tmp_path / "agent" / "endpoint.json").write_text(json.dumps({"url": "http://example.com:8188"}))
    monkeypatch.setenv("FREEVIDEO_HOME", str(tmp_path))
    with pytest.raises(freevideo.FreeVideoError, match="not on this computer"):
        freevideo.plan("x", "16:9", 5, "light")


def test_video_studio_lists_freevideo_first(install):
    from app import cloud_media
    listed = cloud_media.providers("video")
    assert listed[0]["id"] == "freevideo" and listed[0]["ready"] and listed[0]["models"]
