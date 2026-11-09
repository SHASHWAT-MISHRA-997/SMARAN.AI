"""Where a picture is made: NVIDIA's FLUX with a key, then the free Pollinations -
tried in order, and said. (The on-device engine was removed on 2026-11-09.)"""
import base64

import pytest

from app import cloud_media, media_router, model_router


class FakeResponse:
    def __init__(self, status, data=None, headers=None):
        self.status_code = status
        self._data = data or {}
        self.headers = headers or {}
        self.text = str(self._data)

    def json(self):
        return self._data


JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64
FLUX_OK = {"artifacts": [{"base64": base64.b64encode(JPEG).decode(), "finishReason": "SUCCESS"}]}


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(model_router, "_path", lambda: str(tmp_path / "route_health.json"))
    monkeypatch.setattr(model_router, "_health", {})
    monkeypatch.setattr(model_router, "_loaded", False)
    monkeypatch.setenv("NVIDIA_API_KEY", "test-key")
    yield


@pytest.fixture
def pollinations(monkeypatch):
    """The free service, recorded instead of called."""
    asked = []

    def make(provider, model, prompt, aspect, out_path, note, quality="standard"):
        asked.append((provider, prompt, aspect))
        with open(out_path, "wb") as fh:
            fh.write(JPEG)
        return {"path": out_path, "width": 1024, "height": 1024, "seed": 7}
    monkeypatch.setattr(cloud_media, "generate_image", make)
    return asked


def use_http(monkeypatch, response):
    import httpx
    calls = []

    def post(url, headers=None, json=None, timeout=None):
        calls.append((url, json))
        return response
    monkeypatch.setattr(httpx, "post", post)
    return calls


def test_a_key_uses_flux_on_nvidia_and_says_so(tmp_path, monkeypatch):
    calls = use_http(monkeypatch, FakeResponse(200, FLUX_OK))
    made = media_router.generate_image("a fox", str(tmp_path / "a.png"), width=1280, height=720)
    assert made["where"] == "cloud" and made["made_by"] == "FLUX.1-dev (NVIDIA)"
    assert made["path"].endswith(".jpg") and open(made["path"], "rb").read() == JPEG
    assert (calls[0][1]["width"], calls[0][1]["height"]) == (1280, 768)   # within 768-1344, multiples of 64


def test_out_of_credit_falls_back_to_the_free_service_and_is_passed_over_next_time(tmp_path, monkeypatch, pollinations):
    use_http(monkeypatch, FakeResponse(402, {"detail": "Payment required"}))
    made = media_router.generate_image("a fox", str(tmp_path / "b.png"))
    assert made["made_by"] == "Pollinations (free cloud)" and pollinations
    assert "FLUX.1-dev (NVIDIA): Payment required" in made["fallback_reason"]
    flux = [s for s in media_router.image_sources() if s["model"] == "black-forest-labs/flux.1-dev"][0]
    assert not flux["usable"] and "credit" in flux["why"]


def test_a_safety_refusal_is_about_the_prompt_not_the_model(tmp_path, monkeypatch, pollinations):
    use_http(monkeypatch, FakeResponse(200, {"artifacts": [{"base64": "", "finishReason": "CONTENT_FILTERED"}]}))
    media_router.generate_image("a fox", str(tmp_path / "d.png"))
    assert model_router.blocked("nvidia", "black-forest-labs/flux.1-dev") is None


def test_without_a_key_the_free_service_makes_it_and_says_so(tmp_path, monkeypatch, pollinations):
    monkeypatch.delenv("NVIDIA_API_KEY")
    calls = use_http(monkeypatch, FakeResponse(200, {}))
    said = []
    made = media_router.generate_image("a fox", str(tmp_path / "e.png"), width=1344, height=768, progress=said.append)
    assert calls == [] and pollinations == [("pollinations", "a fox", "16:9")]
    assert made["made_by"] == "Pollinations (free cloud)" and made["fallback_reason"] == ""
    assert any("pollinations.ai" in s for s in said)


def test_no_seed_means_a_new_picture_each_time(tmp_path, monkeypatch):
    calls = use_http(monkeypatch, FakeResponse(200, FLUX_OK))
    media_router.generate_image("a fox", str(tmp_path / "f.png"))
    media_router.generate_image("a fox", str(tmp_path / "g.png"))
    assert calls[0][1]["seed"] != calls[1][1]["seed"]
    media_router.generate_image("a fox", str(tmp_path / "h.png"), seed=7)
    assert calls[2][1]["seed"] == 7


def test_a_server_error_is_tried_again_before_moving_on(tmp_path, monkeypatch):
    import httpx
    monkeypatch.setattr(media_router, "RETRY_PAUSE", 0)
    monkeypatch.setattr(media_router.time, "sleep", lambda _s: None)
    answers = [FakeResponse(504, {"detail": "errored"}), FakeResponse(200, FLUX_OK)]
    monkeypatch.setattr(httpx, "post", lambda *a, **k: answers.pop(0))
    made = media_router.generate_image("a fox", str(tmp_path / "r.png"))
    assert made["made_by"] == "FLUX.1-dev (NVIDIA)"


def test_out_of_credit_is_not_retried(tmp_path, monkeypatch, pollinations):
    calls = use_http(monkeypatch, FakeResponse(402, {"detail": "Payment required"}))
    media_router.generate_image("a fox", str(tmp_path / "s.png"))
    assert len([c for c in calls if "flux.1-dev" in c[0]]) == 1


def test_the_free_service_is_always_last_and_nothing_is_made_on_this_pc():
    rows = media_router.image_sources()
    assert rows[-1]["provider"] == "pollinations"
    assert all(r["kind"] == "cloud" for r in rows)
