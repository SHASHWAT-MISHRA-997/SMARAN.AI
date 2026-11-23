"""Tests for PC & route layer of Local Dream offline image models."""
import io
import os
import sys
import time
import zipfile
from pathlib import Path

import httpx
import pytest
from PIL import Image

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app import media_library  # noqa: E402
from app.config import settings  # noqa: E402
from app.imaging import local_dream, routes as image_routes  # noqa: E402


def test_catalog_contains_all_local_dream_and_onnx_models():
    ids = [m["id"] for m in local_dream.CATALOG]
    assert ids == [
        "anything-v5",
        "qteamix",
        "absolute-reality",
        "cuteyukimix",
        "chilloutmix",
        "illustrious-v16",
        "illustrious-v16-dmd2",
        "cyberrealistic-v10",
        "cyberrealistic-v10-dmd2",
        "onnx-anything-v5-int8",
        "onnx-absolute-reality-hyper",
        "onnx-lcm-dreamshaper-v7",
        "onnx-sd-turbo",
    ]
    for m in local_dream.CATALOG:
        assert m["url"].startswith("https://huggingface.co/")
        assert m["bytes"] > 1_000_000_000
    dmd2 = {m["id"]: m for m in local_dream.CATALOG if m["dmd2"] and m.get("runtime") != "onnx"}
    assert set(dmd2) == {"illustrious-v16-dmd2", "cyberrealistic-v10-dmd2"}
    assert all(m["default_steps"] == 6 and m["default_cfg"] == 1.2 for m in dmd2.values())
    onnx_models = [m for m in local_dream.CATALOG if m.get("runtime") == "onnx"]
    assert len(onnx_models) == 4
    assert all(len(m.get("files") or []) >= 6 for m in onnx_models)


def test_custom_model_validation_add_and_delete(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))

    weight = tmp_path / "external_mix.safetensors"
    weight.write_bytes(b"0" * 1_500_000)

    added = local_dream.add_custom_model(
        name="My Mix v2",
        description="Custom realistic",
        category="sd15",
        source=str(weight),
    )
    assert added["id"] == "custom-my-mix-v2"
    assert added["custom"] is True

    state = local_dream.list_state()
    matched = [m for m in state["models"] if m["id"] == "custom-my-mix-v2"]
    assert len(matched) == 1 and matched[0]["downloaded"] is True

    # Invalid URL / extension rejections
    with pytest.raises(ValueError):
        local_dream.add_custom_model(name="Bad Http", source="http://example.com/a.safetensors")
    bad_ext = tmp_path / "bad.exe"
    bad_ext.write_bytes(b"mz")
    with pytest.raises(ValueError):
        local_dream.add_custom_model(name="Bad Ext", source=str(bad_ext))

    # Deleting custom external model unregisters it without deleting external disk file
    local_dream.delete_model("custom-my-mix-v2")
    assert weight.is_file()
    assert local_dream.get_model("custom-my-mix-v2") is None


def test_safe_extract_zip_blocks_zip_slip(tmp_path):
    good_zip = tmp_path / "good.zip"
    with zipfile.ZipFile(good_zip, "w") as zf:
        zf.writestr("nested/sd-cli.exe", b"binary")
    dest = tmp_path / "out"
    dest.mkdir()
    local_dream._safe_extract_zip(good_zip, dest)
    assert (dest / "nested" / "sd-cli.exe").read_bytes() == b"binary"

    evil_zip = tmp_path / "evil.zip"
    with zipfile.ZipFile(evil_zip, "w") as zf:
        zf.writestr("../../outside.txt", b"pwned")
    with pytest.raises(RuntimeError, match="Unsafe zip"):
        local_dream._safe_extract_zip(evil_zip, dest)
    assert not (tmp_path / "outside.txt").exists()


def test_resumable_download_and_pause(monkeypatch, tmp_path):
    dest = tmp_path / "model.safetensors"
    part = tmp_path / "model.safetensors.part"
    part.write_bytes(b"ABCD")  # 4 bytes already saved

    class FakeStreamResp:
        def __init__(self, status_code, headers, chunks):
            self.status_code = status_code
            self.headers = headers
            self._chunks = chunks

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def iter_bytes(self, chunk_size=65536):
            yield from self._chunks

    seen_headers = []

    def fake_stream(method, url, headers=None, follow_redirects=True, timeout=60.0):
        seen_headers.append(headers or {})
        return FakeStreamResp(206, {"content-length": "4"}, [b"EFGH"])

    monkeypatch.setattr(local_dream.httpx, "stream", fake_stream)
    err = local_dream._download_file("https://huggingface.co/test/m.safetensors", dest, size_hint=8)
    assert err is None
    assert seen_headers[0]["Range"] == "bytes=4-"
    assert dest.read_bytes() == b"ABCDEFGH"

    # Cancellation stops cleanly and retains partial file
    dest2 = tmp_path / "model2.safetensors"
    err_cancel = local_dream._download_file(
        "https://huggingface.co/test/m2.safetensors",
        dest2,
        should_cancel=lambda: True,
        size_hint=8,
    )
    assert err_cancel == "Paused."
    assert not dest2.exists()


def test_generate_image_dmd2_lora_and_vulkan_cpu_fallback(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    root = local_dream._root()
    # Place fake binary + model + DMD2 LoRA
    vbin = root / "bin" / "vulkan" / "sd-cli.exe"
    cbin = root / "bin" / "cpu" / "sd-cli.exe"
    vbin.write_bytes(b"v")
    cbin.write_bytes(b"c")
    ckpt = root / "models" / "CyberRealisticXLPlay_V10.0_FP16.safetensors"
    ckpt.write_bytes(b"w" * 1_500_000)
    lora = root / "loras" / local_dream.DMD2_LORA_FILE
    lora.write_bytes(b"l" * 1_500_000)

    cmds = []

    class FakeStdout:
        def __init__(self, lines):
            self._lines = list(lines)

        def readline(self):
            return self._lines.pop(0) if self._lines else ""

        def close(self):
            pass

    class FakeProc:
        def __init__(self, lines, rc, out_file=None):
            self.stdout = FakeStdout(lines)
            self._rc = rc
            self._out = out_file

        def poll(self):
            return None if self.stdout._lines else self._rc

        def wait(self, timeout=None):
            if self._rc == 0 and self._out:
                Path(self._out).parent.mkdir(parents=True, exist_ok=True)
                Image.new("RGB", (512, 512), "#6366f1").save(self._out, format="PNG")
            return self._rc

        def terminate(self):
            pass

        def kill(self):
            pass

    def fake_popen(cmd, **kwargs):
        cmds.append(cmd)
        out_idx = cmd.index("-o") + 1
        out_file = cmd[out_idx]
        if "vulkan" in cmd[0]:
            return FakeProc(["vkAllocateMemory failed\n"], 1)
        return FakeProc(["| 3/6 ...\n", "| 6/6 ...\n"], 0, out_file=out_file)

    monkeypatch.setattr(local_dream, "_probe_binary", lambda p: (True, False, "") if p else (False, False, ""))
    monkeypatch.setattr(local_dream.subprocess, "Popen", fake_popen)

    steps_seen = []
    out_png = tmp_path / "gen.png"
    res = local_dream.generate_image(
        model_id="cyberrealistic-v10-dmd2",
        prompt="a golden retriever in a sunlit park",
        out_path=str(out_png),
        on_progress=lambda s, t, d: steps_seen.append((s, t, d)),
    )
    assert len(cmds) == 2  # Vulkan tried first, auto-fell back to CPU
    assert "vulkan" in cmds[0][0] and "cpu" in cmds[1][0]
    assert "--lora-model-dir" in cmds[1]
    assert any("<lora:dmd2_sdxl_4step_lora_fp16:1.0>" in arg for arg in cmds[1])
    assert "--sampling-method" in cmds[1] and cmds[1][cmds[1].index("--sampling-method") + 1] == "lcm"
    assert res["backend"] == "cpu" and out_png.is_file()
    assert any(s == 6 and t == 6 for s, t, _ in steps_seen)


def test_routes_run_local_dream_writes_library_and_job_status(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    img_dir = tmp_path / "images"
    img_dir.mkdir(parents=True, exist_ok=True)

    def fake_generate(**kwargs):
        out = Path(kwargs["out_path"])
        Image.new("RGB", (512, 512), "#10b981").save(out, format="PNG")
        kwargs["on_progress"](20, 20, "Sampling step 20/20")
        return {"path": str(out), "width": 512, "height": 512, "used": ("local-dream", "anything-v5"), "backend": "vulkan"}

    monkeypatch.setattr(local_dream, "generate_image", fake_generate)

    job_id = "abc123def456"
    image_routes._jobs[job_id] = {
        "id": job_id, "status": "running", "messages": [], "result": None, "error": None,
        "started": time.time(), "updated": time.time(), "where": "local-dream",
        "progress": 2, "stage": "Starting", "stage_detail": "", "stages": [], "research_sources": [],
    }
    req = image_routes.LocalDreamGenerateRequest(
        model_id="anything-v5",
        prompt="anime temple in Kyoto",
        enhance_prompt=False,
        dpi=300,
    )
    image_routes._run_local_dream(job_id, req, str(img_dir / f"{job_id}.png"))

    rec = image_routes._jobs[job_id]
    assert rec["status"] == "completed"
    assert rec["progress"] == 100
    assert rec["result"]["where"] == "local-dream"
    assert (img_dir / f"{job_id}.png").is_file()
    items = media_library.listing("image", {})
    assert len(items) == 1 and items[0]["provider"] == "local-dream" and items[0]["model"] == "anything-v5"


def test_probe_binary_detects_windows_app_control_block(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    local_dream._probe_cache.clear()
    with local_dream._state_lock:
        local_dream._engine_state.update(downloading=False, backend="", done=0, total=0, error="", blocked_by_app_control=False)

    root = local_dream._root()
    vbin = root / "bin" / "vulkan" / "sd-cli.exe"
    vbin.write_bytes(b"unsigned")

    def fake_run(*args, **kwargs):
        err = OSError("An Application Control policy has blocked this file")
        err.winerror = 4551
        raise err

    monkeypatch.setattr(local_dream.subprocess, "run", fake_run)
    status = local_dream.engine_status()
    assert status["sd_cli_installed"] is False
    assert status["blocked_by_app_control"] is True
    assert "WinError 4551" in status["error"]
    # Real signed ONNX Runtime IS available on this machine even when sd-cli is blocked
    assert status["onnx_ready"] is True and status["installed"] is True


def test_onnx_tokenizer_schedulers_and_mock_pipeline(monkeypatch, tmp_path):
    import json as _json
    import numpy as np
    from app.imaging import onnx_diffusion

    avail = onnx_diffusion.is_available()
    assert avail["ready"] is True

    # Build a minimal valid CLIP vocab + merges on disk
    mdir = tmp_path / "onnx_model"
    for d in ("tokenizer", "text_encoder", "unet", "vae_decoder"):
        (mdir / d).mkdir(parents=True, exist_ok=True)
    vocab = {"<|startoftext|>": 49406, "<|endoftext|>": 49407, "a</w>": 1, "cat</w>": 2, "blue</w>": 3}
    (mdir / "tokenizer" / "vocab.json").write_text(_json.dumps(vocab), encoding="utf-8")
    (mdir / "tokenizer" / "merges.txt").write_text(
        "#version: 0.2\nb l\nbl u\nblu e</w>\nc a\nca t</w>\n",
        encoding="utf-8",
    )
    for comp in ("text_encoder", "unet", "vae_decoder"):
        (mdir / comp / "model.onnx").write_bytes(b"fake-onnx")

    tok = onnx_diffusion.ClipTokenizer(mdir / "tokenizer" / "vocab.json", mdir / "tokenizer" / "merges.txt")
    ids = tok.encode("a blue cat")
    assert ids.shape == (1, 77)
    assert list(ids[0, :5]) == [49406, 1, 3, 2, 49407]
    assert int(ids[0, -1]) == 49407

    euler = onnx_diffusion.EulerDiscreteScheduler(timestep_spacing="trailing")
    euler.set_timesteps(4)
    assert len(euler.timesteps) == 4 and len(euler.sigmas) == 5
    rng = np.random.default_rng(7)
    sample = rng.standard_normal((1, 4, 8, 8))
    stepped = euler.step(np.zeros_like(sample), 0, euler.scale_model_input(sample, 0), rng)
    assert stepped.shape == (1, 4, 8, 8) and np.all(np.isfinite(stepped))

    lcm = onnx_diffusion.LCMScheduler()
    lcm.set_timesteps(4)
    assert len(lcm.timesteps) == 4
    stepped_lcm = lcm.step(np.zeros_like(sample), 0, sample, rng)
    assert stepped_lcm.shape == (1, 4, 8, 8) and np.all(np.isfinite(stepped_lcm))

    # End-to-end generate_onnx_image with lightweight fake ORT sessions
    class FakeIO:
        def __init__(self, name, t, shape):
            self.name = name
            self.type = t
            self.shape = shape

    class FakeSess:
        def __init__(self, onnx_path):
            p = str(onnx_path)
            if "text_encoder" in p:
                self.kind = "text"
            elif "unet" in p:
                self.kind = "unet"
            else:
                self.kind = "vae"

        def get_inputs(self):
            if self.kind == "text":
                return [FakeIO("input_ids", "tensor(int32)", [1, 77])]
            if self.kind == "unet":
                return [
                    FakeIO("sample", "tensor(float)", ["batch", 4, 64, 64]),
                    FakeIO("timestep", "tensor(float)", ["batch"]),
                    FakeIO("encoder_hidden_states", "tensor(float)", ["batch", 77, 768]),
                ]
            return [FakeIO("latent_sample", "tensor(float)", [1, 4, 64, 64])]

        def run(self, _out, feed):
            if self.kind == "text":
                return [np.zeros((1, 77, 768), dtype=np.float32)]
            if self.kind == "unet":
                samp = feed["sample"]
                return [np.zeros_like(samp, dtype=np.float32)]
            lat = feed["latent_sample"]
            b, _, lh, lw = lat.shape
            return [np.full((b, 3, lh * 8, lw * 8), 0.2, dtype=np.float32)]

    monkeypatch.setattr(onnx_diffusion, "_make_session", FakeSess)
    prog_calls = []
    out_png = tmp_path / "onnx_out.png"
    res = onnx_diffusion.generate_onnx_image(
        model_dir=mdir,
        prompt="a blue cat",
        width=256,
        height=256,
        steps=4,
        cfg_scale=1.5,
        seed=42,
        scheduler="euler",
        out_path=out_png,
        on_progress=lambda s, t, d: prog_calls.append((s, t, d)),
    )
    assert res["backend"] == "onnx" and res["width"] == 256 and res["height"] == 256
    assert out_png.is_file() and out_png.stat().st_size > 100
    assert any(s == 4 and t == 4 for s, t, _ in prog_calls)


