"""Cloud images: free providers only. Replicate (paid per run) was removed on
the owner's request, from the list, the request and the key table."""
import pytest
from pydantic import ValidationError

from app import cloud_media
from app.imaging import routes


def test_replicate_is_not_offered_even_with_a_key_saved(monkeypatch):
    monkeypatch.setenv("REPLICATE_API_TOKEN", "r8_x")
    for kind in ("image", "video"):
        assert "replicate" not in {p["id"] for p in cloud_media.providers(kind)}


def test_a_replicate_request_is_refused(monkeypatch):
    with pytest.raises(ValidationError):
        routes.CloudImageRequest(prompt="a kite", provider="replicate", model="x/y")
    with pytest.raises(cloud_media.CloudMediaError):
        cloud_media.generate_image("replicate", "x/y", "a kite", "1:1", "out.png", lambda _m: None)


def test_a_replicate_key_is_not_a_provider_key():
    from app import main
    assert "replicate" not in main._CLOUD_PROVIDER_ENV_VARS


def test_speed_and_quality_change_flux_steps(monkeypatch, tmp_path):
    from app import media_router
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-x")
    seen = []
    monkeypatch.setattr(media_router, "_nvidia_image",
                        lambda entry, *a, **k: seen.append(entry["steps"]) or {"path": str(tmp_path / "a.png")})
    for q in ("speed", "standard", "quality"):
        cloud_media.generate_image("nvidia", "black-forest-labs/flux.1-dev", "a kite", "1:1",
                                   str(tmp_path / "a.png"), lambda _m: None, q)
    assert seen == [16, 28, 50]


def test_quality_asks_pollinations_to_enhance(monkeypatch, tmp_path):
    asked = []

    class R:
        status_code = 200
        headers = {"content-type": "image/jpeg"}
        content = bytes([0xFF, 0xD8, 0xFF]) + b"0" * 50
        text = ""

    monkeypatch.setattr(cloud_media.httpx, "get", lambda url, params=None, **k: asked.append(params) or R())
    cloud_media.generate_image("pollinations", "keyless", "a kite", "1:1", str(tmp_path / "b.png"),
                               lambda _m: None, "quality")
    assert asked[0]["enhance"] == "true"


def test_four_pictures_per_prompt_and_a_failure_keeps_the_rest(monkeypatch, tmp_path):
    import time
    calls = []

    def fake(provider, model, prompt, aspect, path, note, quality="standard", **kwargs):
        calls.append((path, quality))
        if len(calls) == 3:
            raise cloud_media.CloudMediaError("busy")
        open(path, "wb").write(b"x")
        return {"path": path}

    monkeypatch.setattr(cloud_media, "generate_image", fake)
    job = "0123456789ab"
    routes._jobs[job] = {"id": job, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time()}
    req = routes.CloudImageRequest(prompt="a kite", provider="pollinations", model="keyless",
                                   count=4, quality="quality")
    routes._run_cloud(job, req, str(tmp_path / f"{job}.png"))
    rec = routes._jobs[job]
    assert rec["status"] == "completed"
    # picture 3 failed once and was made on the second try
    assert rec["result"]["files"] == [job, f"{job}-1", f"{job}-2", f"{job}-3"]
    assert all(q == "quality" for _p, q in calls) and len(calls) == 5
    assert any("Picture 3 was not made" in m for m in rec["messages"])


def test_after_one_picture_the_rest_skip_what_failed(monkeypatch, tmp_path):
    import time
    asked = []

    def fake(provider, model, prompt, aspect, path, note, quality="standard", **kwargs):
        asked.append(provider)
        if provider == "nvidia":
            raise cloud_media.CloudMediaError("NVIDIA: HTTP 504")
        open(path, "wb").write(b"x")
        return {"path": path}

    monkeypatch.setattr(cloud_media, "generate_image", fake)
    monkeypatch.setattr(cloud_media, "pollinations_key", lambda: "")
    job = "abcdef012345"
    routes._jobs[job] = {"id": job, "status": "running", "messages": [], "result": None, "error": None,
                         "started": time.time(), "updated": time.time()}
    routes._run_cloud(job, routes.CloudImageRequest(prompt="a kite", provider="nvidia", count=4, allow_watermark=True),
                      str(tmp_path / f"{job}.png"))
    assert routes._jobs[job]["result"]["files"] == [job, f"{job}-1", f"{job}-2", f"{job}-3"]
    assert asked == ["nvidia", "pollinations", "pollinations", "pollinations", "pollinations"]
