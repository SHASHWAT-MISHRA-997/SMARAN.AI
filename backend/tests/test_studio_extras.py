"""Tests for Image-to-Video upgrades, optional Cloudflare Workers AI, and optional Stock search/import."""
import base64
import io
import json
import sys
import time
from pathlib import Path

import httpx
import pytest
from PIL import Image

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app import cloud_media, media_library  # noqa: E402
from app.imaging import routes as image_routes  # noqa: E402
from app.media import stock  # noqa: E402
from app.video import continuity, routes as video_routes, storyboard  # noqa: E402


@pytest.mark.skipif(not continuity.ffmpeg_path(), reason="ffmpeg is required")
def test_animate_photo_creates_1080p_mp4_from_image(tmp_path):
    photo = tmp_path / "start.png"
    Image.new("RGB", (800, 450), "#2563eb").save(photo, format="PNG")
    out = tmp_path / "animated.mp4"
    notes = []
    res = storyboard.animate_photo(
        str(photo), "slow zoom in over mountain lake", "16:9", 3, str(out), notes.append, resolution="1080p"
    )
    assert res["resolution"] == "1080p"
    assert out.is_file() and out.stat().st_size > 1000
    assert continuity.probe_size(str(out)) == (1920, 1080)


def test_video_run_cloud_image_to_video_falls_back_to_local_motion(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    (tmp_path / "video").mkdir()
    photo = tmp_path / "source.png"
    Image.new("RGB", (640, 360), "#10b981").save(photo, format="PNG")

    calls = []

    def fake_gen(provider, model, prompt, aspect, duration, out_path, note, **kwargs):
        calls.append((provider, kwargs.get("source_image")))
        if provider == "huggingface":
            raise cloud_media.CloudMediaError("HF ZeroGPU daily limit reached")
        Path(out_path).write_bytes(b"\x00\x00\x00\x18ftypisom")
        return {"path": out_path, "model": "Camera Motion", "resolution": "1080p"}

    monkeypatch.setattr(cloud_media, "generate_video", fake_gen)
    job_id = "123456abcdef"
    video_routes._jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None, "started": time.time(), "updated": time.time()}
    req = video_routes.CloudRequest(prompt="gentle zoom", provider="huggingface", resolution="1080p", auto_fallback=True)
    video_routes._run_cloud(job_id, req, str(tmp_path / "video" / f"{job_id}.mp4"), source_image=str(photo))

    assert calls == [("huggingface", str(photo)), ("storyboard", str(photo))]
    assert video_routes._jobs[job_id]["status"] == "completed"
    assert video_routes._jobs[job_id]["result"]["where"] == "storyboard"


def test_cloudflare_provider_visibility_and_image_generation(monkeypatch, tmp_path):
    monkeypatch.delenv("CLOUDFLARE_ACCOUNT_ID", raising=False)
    monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
    assert "cloudflare" not in {p["id"] for p in cloud_media.providers("image")}

    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "acct123:tok456")
    assert cloud_media.cloudflare_credentials() == ("acct123", "tok456")
    assert "cloudflare" in {p["id"] for p in cloud_media.providers("image")}
    image_routes.CloudImageRequest(prompt="a lake", provider="cloudflare")

    buf = io.BytesIO()
    Image.new("RGB", (64, 64), "#f59e0b").save(buf, format="JPEG")
    b64 = base64.b64encode(buf.getvalue()).decode()

    monkeypatch.setattr(
        cloud_media.httpx, "post",
        lambda url, headers=None, json=None, timeout=None: httpx.Response(
            200, headers={"content-type": "application/json"}, json={"success": True, "result": {"image": b64}}
        ),
    )
    out = tmp_path / "cf.png"
    res = cloud_media.generate_image("cloudflare", "@cf/black-forest-labs/flux-1-schnell", "a golden lake", "16:9", str(out), lambda _m: None)
    assert out.is_file() and res["width"] == 64 and res["used"][0] == "cloudflare"


def test_stock_search_and_import_preserves_attribution(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setenv("PEXELS_API_KEY", "px-key")
    monkeypatch.delenv("PIXABAY_API_KEY", raising=False)

    buf = io.BytesIO()
    Image.new("RGB", (320, 180), "#0ea5e9").save(buf, format="JPEG")
    jpeg_bytes = buf.getvalue()

    def fake_get(url, headers=None, params=None, timeout=12.0):
        if "api.pexels.com" in url:
            return httpx.Response(200, json={"photos": [{
                "id": 10, "alt": "Mountain Lake", "width": 1920, "height": 1080,
                "photographer": "Asha", "url": "https://www.pexels.com/photo/10",
                "src": {"large2x": "https://images.pexels.com/photos/10.jpg", "medium": "https://images.pexels.com/photos/10-m.jpg"},
            }]})
        if "images.pexels.com" in url:
            return httpx.Response(200, content=jpeg_bytes)
        return httpx.Response(200, json={})

    found = stock.search_stock("mountain lake", kind="image", limit=5, http_get=fake_get)
    assert found["has_pexels"] is True and found["has_pixabay"] is False
    assert len(found["items"]) == 1 and found["items"][0]["source"] == "pexels"

    monkeypatch.setattr("app.utils._validate_public_url", lambda u: None)
    imported = stock.import_stock_item(
        "image", found["items"][0]["download_url"], "Mountain Lake", "pexels", "Asha", "Pexels License",
        found["items"][0]["page_url"], http_get=fake_get,
    )
    assert imported["provider"] == "stock-pexels"
    assert (tmp_path / "images" / f"{imported['id']}.png").is_file()
    items = media_library.listing("image", {})
    assert len(items) == 1 and items[0]["provider"] == "stock-pexels"
