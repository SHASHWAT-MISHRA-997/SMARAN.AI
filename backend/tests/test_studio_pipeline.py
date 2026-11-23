"""Tests for shared Studio pipeline: Prompt Architect, 2K/4K upscaler, StageTracker, silent free waterfall, and HD storyboard."""
import sys
import threading
import time
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app import cloud_media, media_library  # noqa: E402
from app.imaging import diagram_studio, routes as image_routes, studio_pipeline  # noqa: E402
from app.video import continuity, routes as video_routes, storyboard  # noqa: E402


def test_research_and_enhance_prompt_grounds_subject_and_preserves_negative():
    sources = [
        {"title": "Varanasi Ghats", "snippet": "Stone steps leading down to the Ganges river at sunrise.", "url": "https://en.wikipedia.org/wiki/Ghats_in_Varanasi"},
    ]
    out = studio_pipeline.research_and_enhance_prompt(
        "varanasi ghat subah ka scene\nNegative prompt: blurry, watermark",
        kind="image",
        search_fn=lambda q, n: sources,
        ask_llm=lambda sys, usr: "Golden dawn mist over ancient sandstone steps along the Ganges in Varanasi, warm reflection on water, 35mm editorial photography.",
    )
    assert out["researched"] is True
    assert out["enhanced"] is True
    assert "Golden dawn mist" in out["prompt"]
    assert "Negative prompt: blurry, watermark" in out["prompt"]
    assert out["sources"] == [{"title": "Varanasi Ghats", "url": "https://en.wikipedia.org/wiki/Ghats_in_Varanasi"}]

    # Fallback when LLM returns empty
    fallback = studio_pipeline.research_and_enhance_prompt(
        "create image of kawasaki h2r",
        kind="image",
        search_fn=lambda q, n: [],
        ask_llm=lambda sys, usr: "",
    )
    assert "Kawasaki Ninja H2R" in fallback["prompt"]


def test_enhance_and_upscale_image_handles_low_res_2k_4k_and_dpi_metadata(tmp_path):
    def make_sample(name: str, size=(576, 320)) -> str:
        p = tmp_path / name
        im = Image.new("RGB", size, "#1e293b")
        draw = ImageDraw.Draw(im)
        draw.rectangle((40, 40, size[0] - 40, size[1] - 40), fill="#38bdf8", outline="#ffffff", width=4)
        im.save(p, format="PNG")
        return str(p)

    p1 = make_sample("low1k.png")
    r1 = studio_pipeline.enhance_and_upscale_image(p1, image_size="1K", dpi=0)
    assert r1["upscaled"] is True and r1["width"] == 1152 and r1["height"] == 640

    p2 = make_sample("up2k.png")
    r2 = studio_pipeline.enhance_and_upscale_image(p2, image_size="2K", dpi=300)
    assert r2["upscaled"] is True and r2["width"] == 2048 and r2["dpi"] == 300
    with Image.open(p2) as im2:
        assert im2.size == (2048, 1138)
        assert round(im2.info["dpi"][0]) == 300

    p4 = make_sample("up4k.png")
    r4 = studio_pipeline.enhance_and_upscale_image(p4, image_size="4K", dpi=600)
    assert r4["upscaled"] is True and r4["width"] == 3840 and r4["dpi"] == 600
    with Image.open(p4) as im4:
        assert im4.size == (3840, 2133)
        assert round(im4.info["dpi"][0]) == 600


def test_stage_tracker_advances_monotonically_and_respects_stop():
    jobs = {"j1": {"id": "j1", "status": "running", "messages": []}}
    lock = threading.Lock()
    tracker = studio_pipeline.StageTracker(jobs, "j1", lock, [("a", "Step A"), ("b", "Step B"), ("c", "Step C")])
    tracker.init()
    assert jobs["j1"]["progress"] == 0
    assert [s["status"] for s in jobs["j1"]["stages"]] == ["pending", "pending", "pending"]

    tracker.start_stage("a", 20, "Doing A")
    tracker.start_stage("b", 10, "Lower value ignored")
    assert jobs["j1"]["progress"] == 20
    assert [s["status"] for s in jobs["j1"]["stages"]] == ["active" if s["id"] == "b" else "done" if s["id"] == "a" else "pending" for s in jobs["j1"]["stages"]]

    tracker.skip_stage("c")
    assert jobs["j1"]["stages"][2]["status"] == "skipped"

    tracker.finish("All done")
    assert jobs["j1"]["progress"] == 100
    assert [s["status"] for s in jobs["j1"]["stages"]] == ["done", "done", "skipped"]

    # Once stop_requested is True, tracker must not mutate job state
    jobs["j1"]["stop_requested"] = True
    jobs["j1"]["progress"] = 42
    tracker.update(90, "Late update")
    assert jobs["j1"]["progress"] == 42


def test_image_auto_mode_routes_diagram_to_vector_engine_with_real_progress(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    (tmp_path / "images").mkdir()
    monkeypatch.setattr(cloud_media, "generate_image", lambda *a, **k: pytest.fail("Diffusion engine should not be called for diagrams"))
    monkeypatch.setattr(diagram_studio, "_research_topic", lambda prompt, **k: [{"title": "Paper", "snippet": "Encoder decoder", "url": "https://arxiv.org/abs/1"}])
    monkeypatch.setattr(diagram_studio, "_ask_llm_sync", lambda *a, **k: "")

    job_id = "112233445566"
    image_routes._jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None, "started": time.time(), "updated": time.time()}
    req = image_routes.CloudImageRequest(
        prompt="Create a 300 DPI research figure of Transformer architecture: embeddings -> encoder -> decoder -> softmax",
        provider="huggingface",
        mode="auto",
        image_size="2K",
        dpi=300,
    )
    image_routes._run_cloud(job_id, req, str(tmp_path / "images" / f"{job_id}.png"))

    rec = image_routes._jobs[job_id]
    assert rec["status"] == "completed"
    assert rec["progress"] == 100
    assert rec["result"]["where"] == "diagram"
    assert rec["result"]["dpi"] == 300
    assert rec["result"]["svg_files"] == [job_id]
    assert all(st["status"] == "done" for st in rec["stages"])
    assert (tmp_path / "images" / f"{job_id}.png").is_file()
    assert (tmp_path / "images" / f"{job_id}.svg").is_file()


def test_free_waterfall_silently_cascades_nvidia_to_hf_to_aihorde_without_touching_gemini(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    (tmp_path / "images").mkdir()
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setattr(cloud_media, "media_quota_status", lambda p: {"status": "ready", "status_detail": ""})

    tried = []

    def fake_gen(provider, model, prompt, aspect, path, note, *args, **kwargs):
        tried.append(provider)
        if provider in ("nvidia", "huggingface"):
            raise cloud_media.CloudMediaError(f"{provider} quota used")
        if provider == "gemini":
            raise cloud_media.CloudMediaError("Gemini quota exhausted", retryable=False, status=429)
        Image.new("RGB", (512, 512), "#4f46e5").save(path, format="PNG")
        return {"path": path}

    monkeypatch.setattr(cloud_media, "generate_image", fake_gen)

    # Free auto_fallback cascades silently: nvidia -> huggingface -> aihorde
    job_id = "aa11bb22cc33"
    image_routes._jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None, "started": time.time(), "updated": time.time()}
    req = image_routes.CloudImageRequest(prompt="a kite", provider="nvidia", count=1, auto_fallback=True, image_size="1K")
    image_routes._run_cloud(job_id, req, str(tmp_path / "images" / f"{job_id}.png"))

    assert tried == ["nvidia", "huggingface", "aihorde"]
    assert image_routes._jobs[job_id]["status"] == "completed"
    assert image_routes._jobs[job_id]["progress"] == 100
    assert image_routes._jobs[job_id]["result"]["where"] == "aihorde"

    # Paid Gemini MUST NEVER fall back even when auto_fallback=True
    tried.clear()
    gem_id = "dd44ee55ff66"
    image_routes._jobs[gem_id] = {"id": gem_id, "status": "running", "messages": [], "result": None, "error": None, "started": time.time(), "updated": time.time()}
    gem_req = image_routes.CloudImageRequest(prompt="a kite", provider="gemini", count=1, auto_fallback=True)
    image_routes._run_cloud(gem_id, gem_req, str(tmp_path / "images" / f"{gem_id}.png"))
    assert tried == ["gemini"]
    assert image_routes._jobs[gem_id]["status"] == "failed"


@pytest.mark.skipif(not continuity.ffmpeg_path(), reason="ffmpeg is required")
def test_storyboard_supports_1080p_and_progress_callback(tmp_path):
    def fake_draw(prompt, aspect, out_path, note, should_stop, seed):
        Image.new("RGB", (640, 360), "#2563eb").save(out_path, format="PNG")
        return {"path": out_path}

    milestones = []
    out = str(tmp_path / "hd1080.mp4")
    made = storyboard.generate(
        "A sunrise over mountains. A river flows.",
        "16:9", 4, out, lambda _m: None,
        draw=fake_draw,
        resolution="1080p",
        on_progress=lambda idx, total, phase: milestones.append((idx, total, phase)),
    )
    assert made["resolution"] == "1080p"
    assert continuity.probe_size(out) == (1920, 1080)
    assert any(p == "scene" for _, _, p in milestones)
    assert milestones[-1][2] == "render"


def test_video_cloud_fallback_to_storyboard_reports_real_progress_and_resolution(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    (tmp_path / "video").mkdir()

    def fake_gen(provider, model, prompt, aspect, duration, out_path, note, **kwargs):
        if provider == "huggingface":
            raise cloud_media.CloudMediaError("HF ZeroGPU busy")
        on_prog = kwargs.get("on_progress")
        if on_prog:
            on_prog(0, 3, "scene")
            on_prog(3, 3, "render")
        Path(out_path).write_bytes(b"\x00\x00\x00\x18ftypisom")
        return {"path": out_path, "model": "Storyboard", "resolution": kwargs.get("resolution", "1080p")}

    monkeypatch.setattr(cloud_media, "generate_video", fake_gen)
    job_id = "77889900aabb"
    video_routes._jobs[job_id] = {"id": job_id, "status": "running", "messages": [], "result": None, "error": None, "started": time.time(), "updated": time.time()}
    req = video_routes.CloudRequest(prompt="Sunrise over mountains", provider="huggingface", resolution="1080p", enhance_prompt=False)
    video_routes._run_cloud(job_id, req, str(tmp_path / "video" / f"{job_id}.mp4"))

    rec = video_routes._jobs[job_id]
    assert rec["status"] == "completed"
    assert rec["progress"] == 100
    assert rec["result"]["where"] == "storyboard"
    assert rec["result"]["resolution"] == "1080p"
    assert (tmp_path / "video" / f"{job_id}.mp4").is_file()


def test_media_library_tracks_svg_and_dpi_and_deletes_companion_svg(monkeypatch, tmp_path):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    img_dir = tmp_path / "images"
    img_dir.mkdir()
    ident = "abcdef987654"
    (img_dir / f"{ident}.png").write_bytes(b"pngdata")
    (img_dir / f"{ident}.svg").write_text("<svg></svg>", encoding="utf-8")
    media_library.remember("image", ident, prompt="Research diagram", provider="diagram", model="vector-architecture", has_svg=True, dpi=300)

    items = media_library.listing("image", {})
    assert len(items) == 1
    assert items[0]["has_svg"] is True
    assert items[0]["dpi"] == 300

    # Simulate delete route behavior via router
    del_route = next(r for r in image_routes.router.routes if getattr(r, "methods", None) == {"DELETE"} and "library" in r.path)
    res = del_route.endpoint(ident)
    assert res["deleted"] == ident
    assert not (img_dir / f"{ident}.png").exists()
    assert not (img_dir / f"{ident}.svg").exists()
