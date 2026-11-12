"""The Cloud tabs: offered by the keys actually held, and they make something."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

from app import cloud_media


class _Resp:
    def __init__(self, status=200, content=b"", ctype="image/jpeg", text=""):
        self.status_code = status
        self.content = content
        self.headers = {"content-type": ctype}
        self.text = text


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for env in ("NVIDIA_API_KEY", "POLLINATIONS_API_KEY", "REPLICATE_API_TOKEN"):
        monkeypatch.delenv(env, raising=False)
    # The free limit's real waits (up to 90 s each) are not waited in tests.
    monkeypatch.setattr(cloud_media.time, "sleep", lambda _s: None)
    monkeypatch.setattr(cloud_media, "_pollinations_catalog", lambda kind: [
        {"name": "free/model", "title": "Free one", "health": {"status": "healthy"}},
        {"name": "paid/model", "paid_only": True},
        {"name": "community/x", "community": True},
    ])


def test_images_work_with_no_key_at_all_and_nvidia_leads_when_saved(monkeypatch):
    listed = {p["id"]: p for p in cloud_media.providers("image")}
    assert listed["pollinations"]["ready"] and listed["pollinations"]["models"][0]["id"] == "keyless"
    assert not listed["nvidia"]["ready"] and "replicate" not in listed
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    first = cloud_media.providers("image")[0]
    assert first["id"] == "nvidia" and first["ready"] and first["cost"] == "free"


def test_video_is_free_with_no_key_and_pollinations_only_when_it_has_free_models(monkeypatch):
    listed = cloud_media.providers("video")
    assert listed[0]["id"] == "huggingface" and listed[0]["ready"] and listed[0]["cost"] == "free"
    assert [m["id"] for m in listed[0]["models"]] == ["wan-2.2", "ltx-video"]
    assert "nvidia" not in {p["id"] for p in listed}
    # No key: Pollinations has no free video, so it is not offered at all.
    assert "pollinations" not in {p["id"] for p in listed}
    monkeypatch.setenv("POLLINATIONS_API_KEY", "sk_test")
    polli = next(p for p in cloud_media.providers("video") if p["id"] == "pollinations")
    assert polli["ready"] and [m["id"] for m in polli["models"]] == ["free/model"]
    # Every video model paid (what Pollinations lists now): gone again.
    monkeypatch.setattr(cloud_media, "_pollinations_catalog", lambda kind: [{"name": "paid/model", "paid_only": True}])
    assert "pollinations" not in {p["id"] for p in cloud_media.providers("video")}


def test_video_never_offers_replicate_even_with_a_key(monkeypatch):
    monkeypatch.setenv("REPLICATE_API_TOKEN", "r8_test")
    assert "replicate" not in {p["id"] for p in cloud_media.providers("video")}
    with pytest.raises(cloud_media.CloudMediaError):
        cloud_media.generate_video("replicate", "any/model", "a kite", "16:9", 4, "x.mp4", lambda _m: None)


def test_busy_wan_falls_back_to_ltx(monkeypatch, tmp_path):
    tried = []

    def fake(model, *args, **kwargs):
        tried.append(model)
        if model == "wan-2.2":
            raise cloud_media.CloudMediaError("Wan 2.2 on Hugging Face could not make it this time.")
        return {"path": "made.mp4"}

    monkeypatch.setattr(cloud_media, "_hf_video", fake)
    notes = []
    made = cloud_media.generate_video("huggingface", "wan-2.2", "a kite", "16:9", 4,
                                      str(tmp_path / "v.mp4"), notes.append)
    assert made == {"path": "made.mp4"} and tried == ["wan-2.2", "ltx-video"]
    assert "LTX-Video instead" in notes[-1]


def test_keyless_image_is_saved_with_its_real_format(monkeypatch, tmp_path):
    seen = {}

    def fake_get(url, params=None, headers=None, **_):
        seen.update(url=url, params=params, headers=headers)
        return _Resp(content=b"\xff\xd8\xff" + b"0" * 100)

    monkeypatch.setattr(cloud_media.httpx, "get", fake_get)
    made = cloud_media.generate_image("pollinations", "keyless", "a red apple", "16:9",
                                      str(tmp_path / "a.png"), lambda _m: None)
    assert made["path"].endswith(".jpg") and Path(made["path"]).exists()
    assert seen["url"].startswith(cloud_media.POLLINATIONS_KEYLESS)
    assert (seen["params"]["width"], seen["params"]["height"]) == (1344, 768)
    assert not seen["headers"]


def test_a_refused_or_exhausted_key_is_said_plainly(monkeypatch, tmp_path):
    monkeypatch.setenv("POLLINATIONS_API_KEY", "sk_test")
    monkeypatch.setattr(cloud_media.httpx, "get",
                        lambda *a, **k: _Resp(status=402, ctype="application/json", text='{"error":"no pollen"}'))
    with pytest.raises(cloud_media.CloudMediaError, match="free credit is used up"):
        cloud_media.generate_image("pollinations", "free/model", "x y", "1:1", str(tmp_path / "b.png"), lambda _m: None)
    monkeypatch.setattr(cloud_media.httpx, "get",
                        lambda *a, **k: _Resp(status=401, ctype="application/json", text="{}"))
    with pytest.raises(cloud_media.CloudMediaError, match="did not accept the key"):
        cloud_media.generate_image("pollinations", "free/model", "x y", "1:1", str(tmp_path / "c.png"), lambda _m: None)


def test_video_without_a_key_does_not_try(tmp_path):
    with pytest.raises(cloud_media.CloudMediaError, match="Pollinations key"):
        cloud_media.generate_video("pollinations", "free/model", "a kite", "16:9", 5,
                                   str(tmp_path / "v.mp4"), lambda _m: None)


def test_nvidia_busy_is_tried_again(monkeypatch, tmp_path):
    from app import media_router
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setattr(cloud_media.time, "sleep", lambda _s: None)
    calls = []

    def flaky(entry, prompt, w, h, seed, out, note):
        calls.append(1)
        if len(calls) < 2:
            raise media_router._SourceFailed(504, "HTTP 504")
        return {"path": out}

    monkeypatch.setattr(media_router, "_nvidia_image", flaky)
    notes = []
    made = cloud_media.generate_image("nvidia", "black-forest-labs/flux.1-dev", "x y", "1:1",
                                      str(tmp_path / "n.png"), notes.append)
    assert made["path"].endswith("n.png") and len(calls) == 2
    assert any("trying again" in n for n in notes)


def test_used_up_pollinations_credit_falls_back_to_the_keyless_picture(monkeypatch, tmp_path):
    monkeypatch.setenv("POLLINATIONS_API_KEY", "sk_test")
    calls = []

    def fake_get(url, params=None, headers=None, **_):
        calls.append(bool(headers))
        if headers:
            return _Resp(status=402, text='{"error": "credit"}', content=b"")
        return _Resp(content=bytes([0xFF, 0xD8, 0xFF]) + b"0" * 100)

    monkeypatch.setattr(cloud_media.httpx, "get", fake_get)
    notes = []
    made = cloud_media.generate_image("pollinations", "free/model", "a red apple", "1:1",
                                      str(tmp_path / "a.png"), notes.append, allow_watermark=True)
    assert calls == [True, False] and made["path"].endswith(".jpg")
    assert any("without the key" in n for n in notes)


def test_keyless_waits_when_asked_and_says_which_made_it(monkeypatch, tmp_path):
    refused = _Resp(status=402, text="{}", content=b"")
    refused.headers["retry-after"] = "31"
    answers = [refused, _Resp(content=bytes([0xFF, 0xD8, 0xFF]) + b"0" * 100)]
    monkeypatch.setattr(cloud_media.httpx, "get", lambda *a, **k: answers.pop(0))
    slept = []
    monkeypatch.setattr(cloud_media.time, "sleep", slept.append)
    notes = []
    made = cloud_media.generate_image("pollinations", "keyless", "a kite", "1:1", str(tmp_path / "k.png"), notes.append)
    # The time the service asks for, plus a second.
    assert made["used"] == ("pollinations", "keyless") and slept == [32]
    assert any("every 45 seconds" in n and "31 s" in n for n in notes)
