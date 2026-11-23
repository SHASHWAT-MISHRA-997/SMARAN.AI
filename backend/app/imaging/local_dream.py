"""Local Dream offline Stable Diffusion manager & runner for PC (Windows/Desktop).

Provides the 9 verified Local Dream models (SD 1.5 + SDXL / DMD2) plus custom
.safetensors/.ckpt/.gguf registration, resumable HTTP Range downloads, and
lightweight inference via leejet/stable-diffusion.cpp (Vulkan GPU + CPU fallback).
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import zipfile
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import httpx

logger = logging.getLogger(__name__)

# Official verified leejet/stable-diffusion.cpp Windows x64 prebuilt binaries
SD_CPP_TAG = "master-1117-0d71f96"
ENGINE_RELEASES: Dict[str, Dict[str, Any]] = {
    "vulkan": {
        "label": "Vulkan GPU + CPU",
        "url": "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1117-0d71f96/sd-master-0d71f96-bin-win-vulkan-x64.zip",
        "bytes": 30_965_090,
    },
    "cpu": {
        "label": "CPU (AVX2 Compatible)",
        "url": "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1117-0d71f96/sd-master-0d71f96-bin-win-cpu-x64.zip",
        "bytes": 19_008_855,
    },
}

DMD2_LORA_FILE = "dmd2_sdxl_4step_lora_fp16.safetensors"
DMD2_LORA_URL = "https://huggingface.co/tianweiy/DMD2/resolve/main/dmd2_sdxl_4step_lora_fp16.safetensors"
DMD2_LORA_BYTES = 393_854_592

ALLOWED_EXTENSIONS = (".safetensors", ".ckpt", ".gguf")
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,63}$")
_STEP_RE = re.compile(r"(?:step[^0-9]{0,8})?(\d+)\s*/\s*(\d+)")

# Exact Local Dream catalog ported to PC weights (verified HTTP 200 on Hugging Face)
CATALOG: List[Dict[str, Any]] = [
    {
        "id": "anything-v5",
        "name": "Anything V5.0",
        "description": "Anime Image Generation",
        "category": "sd15",
        "backend": "CPU / GPU",
        "resolution": "128~512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 20,
        "default_cfg": 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 2_299_933_888,
        "file": "AnythingV5.safetensors",
        "url": "https://huggingface.co/Yntec/AnythingV5/resolve/main/AnythingV5.safetensors",
        "custom": False,
    },
    {
        "id": "qteamix",
        "name": "QteaMix",
        "description": "Chibi Style Anime",
        "category": "sd15",
        "backend": "CPU / GPU",
        "resolution": "128~512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 20,
        "default_cfg": 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 2_546_054_463,
        "file": "QteaMix-fp16.safetensors",
        "url": "https://huggingface.co/chenxluo/QteaMix/resolve/main/QteaMix-fp16.safetensors",
        "custom": False,
    },
    {
        "id": "absolute-reality",
        "name": "Absolute Reality",
        "description": "Realistic Image Generation",
        "category": "sd15",
        "backend": "CPU / GPU",
        "resolution": "128~512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 20,
        "default_cfg": 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 2_132_625_432,
        "file": "AbsoluteReality_1.8.1_pruned.safetensors",
        "url": "https://huggingface.co/Lykon/AbsoluteReality/resolve/main/AbsoluteReality_1.8.1_pruned.safetensors",
        "custom": False,
    },
    {
        "id": "cuteyukimix",
        "name": "CuteYukiMix",
        "description": "Cute Style Anime",
        "category": "sd15",
        "backend": "CPU / GPU",
        "resolution": "128~512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 20,
        "default_cfg": 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 2_378_779_158,
        "file": "cuteyukimixAdorable_kemiaomiao.safetensors",
        "url": "https://huggingface.co/Bakanayatsu/cuteyukimix-Adorable-kemiaomiao/resolve/main/cuteyukimixAdorable_kemiaomiao.safetensors",
        "custom": False,
    },
    {
        "id": "chilloutmix",
        "name": "ChilloutMix",
        "description": "ChilloutMix Series",
        "category": "sd15",
        "backend": "CPU / GPU",
        "resolution": "128~512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 20,
        "default_cfg": 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 2_132_626_071,
        "file": "chilloutmix_NiPrunedFp16Fix.safetensors",
        "url": "https://huggingface.co/digiplay/chilloutmix_NiPrunedFp16Fix/resolve/main/chilloutmix_NiPrunedFp16Fix.safetensors",
        "custom": False,
    },
    {
        "id": "illustrious-v16",
        "name": "Illustrious v16",
        "description": "WAI Illustrious SDXL v16",
        "category": "sdxl",
        "backend": "GPU / SDXL",
        "resolution": "1024×1024",
        "default_width": 1024,
        "default_height": 1024,
        "default_steps": 20,
        "default_cfg": 6.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 6_938_040_682,
        "file": "waiIllustriousSDXL_v160.safetensors",
        "url": "https://huggingface.co/Ezrenoro/XDXL_Model_Used14_waiIllustriousSDXL_v160/resolve/main/waiIllustriousSDXL_v160.safetensors",
        "custom": False,
    },
    {
        "id": "illustrious-v16-dmd2",
        "name": "Illustrious v16 DMD2",
        "description": "Merged with DMD2 LoRA (Fast 4-6 steps)",
        "category": "sdxl",
        "backend": "GPU / DMD2",
        "resolution": "1024×1024",
        "default_width": 1024,
        "default_height": 1024,
        "default_steps": 6,
        "default_cfg": 1.2,
        "sampler": "lcm",
        "dmd2": True,
        "bytes": 6_938_040_682 + DMD2_LORA_BYTES,
        "file": "waiIllustriousSDXL_v160.safetensors",
        "url": "https://huggingface.co/Ezrenoro/XDXL_Model_Used14_waiIllustriousSDXL_v160/resolve/main/waiIllustriousSDXL_v160.safetensors",
        "custom": False,
    },
    {
        "id": "cyberrealistic-v10",
        "name": "CyberRealistic v10",
        "description": "Realistic Image Generation",
        "category": "sdxl",
        "backend": "GPU / SDXL",
        "resolution": "1024×1024",
        "default_width": 1024,
        "default_height": 1024,
        "default_steps": 20,
        "default_cfg": 6.0,
        "sampler": "euler_a",
        "dmd2": False,
        "bytes": 6_938_041_288,
        "file": "CyberRealisticXLPlay_V10.0_FP16.safetensors",
        "url": "https://huggingface.co/cyberdelia/CyberRealisticXL/resolve/main/CyberRealisticXLPlay_V10.0_FP16.safetensors",
        "custom": False,
    },
    {
        "id": "cyberrealistic-v10-dmd2",
        "name": "CyberRealistic v10 DMD2",
        "description": "Merged with DMD2 LoRA (Fast 4-6 steps)",
        "category": "sdxl",
        "backend": "GPU / DMD2",
        "resolution": "1024×1024",
        "default_width": 1024,
        "default_height": 1024,
        "default_steps": 6,
        "default_cfg": 1.2,
        "sampler": "lcm",
        "dmd2": True,
        "bytes": 6_938_041_288 + DMD2_LORA_BYTES,
        "file": "CyberRealisticXLPlay_V10.0_FP16.safetensors",
        "url": "https://huggingface.co/cyberdelia/CyberRealisticXL/resolve/main/CyberRealisticXLPlay_V10.0_FP16.safetensors",
        "custom": False,
    },
    # Signed Pure-Python + ONNX Runtime models (Smart App Control safe on Windows)
    {
        "id": "onnx-anything-v5-int8",
        "name": "Anything V5.0 (ONNX INT8)",
        "description": "Signed ONNX Runtime · Anime Image Generation",
        "category": "onnx",
        "runtime": "onnx",
        "backend": "Signed ONNX",
        "resolution": "512×512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 12,
        "default_cfg": 7.0,
        "sampler": "euler",
        "timestep_spacing": "leading",
        "dmd2": False,
        "repo": "latentdivergence/anything-v5-int8-onnx",
        "files": [
            ("text_encoder/model.onnx", 419_223),
            ("text_encoder/model_int8.onnx.data", 123_424_512),
            ("tokenizer/merges.txt", 573_514),
            ("tokenizer/vocab.json", 1_109_372),
            ("unet/model.onnx", 1_891_087),
            ("unet/model_int8.onnx.data", 860_852_480),
            ("vae_decoder/model.onnx", 198_078_197),
        ],
        "bytes": 1_186_348_385,
        "file": "",
        "url": "https://huggingface.co/latentdivergence/anything-v5-int8-onnx",
        "custom": False,
    },
    {
        "id": "onnx-absolute-reality-hyper",
        "name": "Absolute Reality Hyper (ONNX)",
        "description": "Signed ONNX Runtime · Realistic Hyper 6-Step",
        "category": "onnx",
        "runtime": "onnx",
        "backend": "Signed ONNX",
        "resolution": "512×512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 6,
        "default_cfg": 1.5,
        "sampler": "euler",
        "timestep_spacing": "trailing",
        "dmd2": True,
        "repo": "Heliosoph/absolute-reality-hyper-onnx",
        "files": [
            ("text_encoder/model.onnx", 492_588_311),
            ("tokenizer/merges.txt", 573_514),
            ("tokenizer/vocab.json", 1_109_372),
            ("unet/model.onnx", 1_206_821),
            ("unet/model.onnx_data", 3_438_083_840),
            ("vae_decoder/model.onnx", 198_078_175),
        ],
        "bytes": 4_131_640_033,
        "file": "",
        "url": "https://huggingface.co/Heliosoph/absolute-reality-hyper-onnx",
        "custom": False,
    },
    {
        "id": "onnx-lcm-dreamshaper-v7",
        "name": "LCM DreamShaper v7 (ONNX)",
        "description": "Signed ONNX Runtime · Fast Artistic & Photo 6-Step",
        "category": "onnx",
        "runtime": "onnx",
        "backend": "Signed ONNX",
        "resolution": "512×512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 6,
        "default_cfg": 1.5,
        "sampler": "lcm",
        "timestep_spacing": "leading",
        "dmd2": True,
        "repo": "TheyCallMeHex/LCM-Dreamshaper-V7-ONNX",
        "files": [
            ("text_encoder/model.onnx", 492_588_002),
            ("tokenizer/merges.txt", 524_619),
            ("tokenizer/vocab.json", 1_059_962),
            ("unet/model.onnx", 1_948_508),
            ("unet/model.onnx_data", 3_438_411_520),
            ("vae_decoder/model.onnx", 198_078_038),
        ],
        "bytes": 4_132_610_649,
        "file": "",
        "url": "https://huggingface.co/TheyCallMeHex/LCM-Dreamshaper-V7-ONNX",
        "custom": False,
    },
    {
        "id": "onnx-sd-turbo",
        "name": "SD-Turbo Fast (ONNX)",
        "description": "Signed ONNX Runtime · 4-Step Fast Scene Generation",
        "category": "onnx",
        "runtime": "onnx",
        "backend": "Signed ONNX",
        "resolution": "512×512",
        "default_width": 512,
        "default_height": 512,
        "default_steps": 4,
        "default_cfg": 1.0,
        "sampler": "euler",
        "timestep_spacing": "trailing",
        "dmd2": True,
        "repo": "Heliosoph/sd-turbo-onnx",
        "files": [
            ("text_encoder/model.onnx", 1_361_986_798),
            ("tokenizer/merges.txt", 573_514),
            ("tokenizer/vocab.json", 1_109_372),
            ("unet/model.onnx", 1_086_817),
            ("unet/model.onnx_data", 3_463_659_136),
            ("vae_decoder/model.onnx", 198_078_154),
        ],
        "bytes": 5_026_493_791,
        "file": "",
        "url": "https://huggingface.co/Heliosoph/sd-turbo-onnx",
        "custom": False,
    },
]

_state_lock = threading.Lock()
_run_lock = threading.Lock()
_download_progress: Dict[str, Dict[str, Any]] = {}
_download_cancel: Dict[str, bool] = {}
_download_threads: Dict[str, threading.Thread] = {}
_probe_cache: Dict[tuple[str, int], tuple[bool, bool, str]] = {}
_APP_CONTROL_MSG = (
    "Windows Smart App Control blocked this unsigned engine binary (WinError 4551). "
    "On this PC, use Text to Image / Figure (Smart Studio) which needs no unsigned local executable."
)
_engine_state: Dict[str, Any] = {
    "downloading": False,
    "backend": "",
    "done": 0,
    "total": 0,
    "error": "",
    "blocked_by_app_control": False,
}


def _root() -> Path:
    from app.config import settings

    root = Path(settings.DATA_DIR) / "local_sd"
    for sub in ("bin/vulkan", "bin/cpu", "models", "loras", "onnx"):
        (root / sub).mkdir(parents=True, exist_ok=True)
    return root


def _custom_path() -> Path:
    return _root() / "custom_models.json"


def _load_custom() -> List[Dict[str, Any]]:
    path = _custom_path()
    try:
        if not path.is_file() or path.stat().st_size > 256_000:
            return []
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _save_custom(items: List[Dict[str, Any]]) -> None:
    _custom_path().write_text(json.dumps(items, indent=2), encoding="utf-8")


def _all_entries() -> List[Dict[str, Any]]:
    return [*CATALOG, *_load_custom()]


def get_model(model_id: str) -> Optional[Dict[str, Any]]:
    for item in _all_entries():
        if item["id"] == model_id:
            return dict(item)
    return None


def _model_file_path(entry: Dict[str, Any]) -> Path:
    local_path = entry.get("local_path")
    if local_path:
        return Path(local_path)
    return _root() / "models" / entry["file"]


def _dmd2_lora_path() -> Path:
    return _root() / "loras" / DMD2_LORA_FILE


def _onnx_dir(model_id: str) -> Path:
    return _root() / "onnx" / model_id


def _is_downloaded(entry: Dict[str, Any]) -> bool:
    if entry.get("runtime") == "onnx":
        odir = _onnx_dir(entry["id"])
        return (odir / ".ready").is_file() and (odir / "unet/model.onnx").is_file()
    mf = _model_file_path(entry)
    if not (mf.is_file() and not mf.is_symlink() and mf.stat().st_size > 1_000_000):
        return False
    if entry.get("dmd2"):
        lf = _dmd2_lora_path()
        return lf.is_file() and not lf.is_symlink() and lf.stat().st_size > 1_000_000
    return True


def _find_binary(backend: str) -> Optional[Path]:
    if backend not in ("vulkan", "cpu"):
        return None
    bin_dir = _root() / "bin" / backend
    names = ("sd-cli.exe", "sd.exe", "sd-cli", "sd") if os.name == "nt" else ("sd-cli", "sd")
    if bin_dir.is_dir():
        for name in names:
            for match in bin_dir.rglob(name):
                if match.is_file() and not match.is_symlink():
                    return match
    for name in names:
        system_bin = shutil.which(name)
        if system_bin:
            return Path(system_bin)
    return None


def _probe_binary(bin_path: Optional[Path]) -> tuple[bool, bool, str]:
    """Verify an executable can actually start under OS policies (e.g. Windows Smart App Control)."""
    if bin_path is None or not bin_path.is_file():
        return False, False, ""
    try:
        mtime_ns = bin_path.stat().st_mtime_ns
    except OSError:
        mtime_ns = 0
    key = (str(bin_path), mtime_ns)
    cached = _probe_cache.get(key)
    if cached is not None:
        return cached
    try:
        subprocess.run(
            [str(bin_path), "--help"],
            capture_output=True,
            text=True,
            timeout=10,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        res = (True, False, "")
    except OSError as exc:
        if getattr(exc, "winerror", None) == 4551 or isinstance(exc, PermissionError):
            res = (False, True, _APP_CONTROL_MSG)
        else:
            res = (False, False, str(exc))
    except subprocess.SubprocessError as exc:
        res = (False, False, str(exc))
    _probe_cache[key] = res
    return res


def engine_status() -> Dict[str, Any]:
    from app.imaging import onnx_diffusion

    vulkan_bin = _find_binary("vulkan")
    cpu_bin = _find_binary("cpu")
    vulkan_ok, vulkan_blocked, vulkan_err = _probe_binary(vulkan_bin)
    cpu_ok, cpu_blocked, cpu_err = _probe_binary(cpu_bin)
    onnx_info = onnx_diffusion.is_available()
    onnx_ready = bool(onnx_info.get("ready"))
    with _state_lock:
        dl = dict(_engine_state)
    sd_cli_active = "vulkan" if vulkan_ok else ("cpu" if cpu_ok else "")
    active = sd_cli_active or ("onnx" if onnx_ready else "")
    blocked = bool(vulkan_blocked or cpu_blocked or dl.get("blocked_by_app_control"))
    err = dl["error"] or ("" if sd_cli_active else (vulkan_err or cpu_err))
    return {
        "installed": bool(active),
        "sd_cli_installed": bool(sd_cli_active),
        "active_backend": active,
        "vulkan_installed": vulkan_ok,
        "cpu_installed": cpu_ok,
        "onnx_ready": onnx_ready,
        "onnx_version": onnx_info.get("version", ""),
        "onnx_providers": onnx_info.get("providers", []),
        "blocked_by_app_control": blocked and not bool(sd_cli_active),
        "vulkan_path": str(vulkan_bin) if vulkan_ok and vulkan_bin else "",
        "cpu_path": str(cpu_bin) if cpu_ok and cpu_bin else "",
        "downloading": dl["downloading"],
        "downloading_backend": dl["backend"],
        "done": dl["done"],
        "total": dl["total"],
        "error": err,
        "platform": sys.platform,
    }


def _safe_extract_zip(zip_path: Path, dest_dir: Path) -> None:
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            target = (dest_resolved / info.filename).resolve()
            if not str(target).startswith(str(dest_resolved) + os.sep) and target != dest_resolved:
                raise RuntimeError("Unsafe zip archive entry blocked.")
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)
            if os.name != "nt" and target.name in ("sd-cli", "sd"):
                os.chmod(target, 0o755)


def _download_file(
    url: str,
    dest_path: Path,
    progress_cb: Optional[Callable[[int, int], None]] = None,
    should_cancel: Optional[Callable[[], bool]] = None,
    size_hint: int = 0,
) -> Optional[str]:
    """Resumable HTTP Range download into `.part`, atomically moved on success. Returns error or None."""
    if dest_path.is_file() and (
        (size_hint > 0 and dest_path.stat().st_size >= int(size_hint * 0.98))
        or (size_hint == 0 and dest_path.stat().st_size > 1_000_000)
    ):
        return None

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    part_path = Path(str(dest_path) + ".part")

    # Disk space check
    try:
        free = shutil.disk_usage(dest_path.parent).free
        existing = part_path.stat().st_size if part_path.is_file() else 0
        if size_hint > 0 and free < (size_hint - existing + 100_000_000):
            return f"Not enough free disk space for {dest_path.name}."
    except OSError:
        pass

    skip_range = False
    for attempt in range(3):
        if should_cancel and should_cancel():
            return "Paused."
        have = 0 if (skip_range or not part_path.is_file()) else part_path.stat().st_size
        headers: Dict[str, str] = {"User-Agent": "SMARAN.AI/1.1"}
        if have > 0:
            headers["Range"] = f"bytes={have}-"
        try:
            with httpx.stream("GET", url, headers=headers, follow_redirects=True, timeout=60.0) as resp:
                if resp.status_code == 416:
                    if size_hint > 0 and have >= int(size_hint * 0.98):
                        os.replace(part_path, dest_path)
                        if progress_cb:
                            progress_cb(have, have)
                        return None
                    part_path.unlink(missing_ok=True)
                    skip_range = True
                    continue
                if resp.status_code not in (200, 206):
                    return f"Download refused (HTTP {resp.status_code})."
                append = resp.status_code == 206
                content_len = int(resp.headers.get("content-length") or 0)
                total = (have + content_len) if (append and content_len > 0) else (content_len or size_hint or have)
                got = have if append else 0
                if progress_cb:
                    progress_cb(got, total)
                mode = "ab" if append else "wb"
                last_report = got
                with open(part_path, mode) as fh:
                    for chunk in resp.iter_bytes(chunk_size=1 << 16):
                        if should_cancel and should_cancel():
                            return "Paused."
                        if not chunk:
                            continue
                        fh.write(chunk)
                        got += len(chunk)
                        if progress_cb and (got - last_report >= 512_000 or (total and got >= total)):
                            last_report = got
                            progress_cb(got, total)
                if content_len > 0 and got < total:
                    if attempt < 2:
                        time.sleep(1.5)
                        continue
                    return "Download interrupted before finishing — click Download to resume."
                os.replace(part_path, dest_path)
                final_size = dest_path.stat().st_size
                if progress_cb:
                    progress_cb(final_size, final_size)
                return None
        except (httpx.TransportError, OSError) as exc:
            if should_cancel and should_cancel():
                return "Paused."
            if attempt < 2:
                time.sleep(2.0)
                continue
            return f"Network error during download ({exc}). Click Download to resume."
    return "Download failed."


def install_engine_sync(backend: str = "auto") -> Dict[str, Any]:
    """Download & unpack the Windows stable-diffusion.cpp binary cleanly."""
    chosen = "vulkan" if backend == "auto" else backend
    if chosen not in ENGINE_RELEASES:
        raise ValueError(f"Unsupported engine backend: {backend}")

    existing = _find_binary(chosen)
    if existing:
        ok, blocked, probe_err = _probe_binary(existing)
        if ok:
            return engine_status()
        if blocked:
            with _state_lock:
                _engine_state.update(downloading=False, blocked_by_app_control=True, error=probe_err)
            raise RuntimeError(probe_err)

    if os.name != "nt":
        raise RuntimeError(
            "Automatic engine download bundles Windows x64 binaries. Install `sd-cli` (stable-diffusion.cpp) on PATH for this OS."
        )

    rel = ENGINE_RELEASES[chosen]
    dest_dir = _root() / "bin" / chosen
    zip_path = _root() / "bin" / f"engine_{chosen}.zip"

    with _state_lock:
        _engine_state.update(
            downloading=True, backend=chosen, done=0, total=rel["bytes"], error="", blocked_by_app_control=False
        )

    def _on_prog(done: int, total: int) -> None:
        with _state_lock:
            _engine_state.update(done=done, total=total)

    err = _download_file(rel["url"], zip_path, progress_cb=_on_prog, size_hint=rel["bytes"])
    if err:
        with _state_lock:
            _engine_state.update(downloading=False, error=err)
        raise RuntimeError(err)

    try:
        _safe_extract_zip(zip_path, dest_dir)
    finally:
        zip_path.unlink(missing_ok=True)

    installed_bin = _find_binary(chosen)
    if not installed_bin:
        msg = "Engine archive unpacked without an sd-cli executable."
        with _state_lock:
            _engine_state.update(downloading=False, error=msg)
        raise RuntimeError(msg)

    ok, blocked, probe_err = _probe_binary(installed_bin)
    if not ok:
        shutil.rmtree(dest_dir, ignore_errors=True)
        dest_dir.mkdir(parents=True, exist_ok=True)
        msg = probe_err or "Installed local engine binary failed startup verification."
        with _state_lock:
            _engine_state.update(downloading=False, blocked_by_app_control=blocked, error=msg)
        raise RuntimeError(msg)

    with _state_lock:
        _engine_state.update(
            downloading=False, blocked_by_app_control=False, error="", done=rel["bytes"], total=rel["bytes"]
        )
    return engine_status()


def start_engine_install(backend: str = "auto") -> Dict[str, Any]:
    chosen = "vulkan" if backend == "auto" else backend
    if chosen not in ENGINE_RELEASES:
        raise ValueError("Choose auto, vulkan, or cpu.")
    with _state_lock:
        if _engine_state["downloading"]:
            return {"started": True, "already_running": True}

    def _worker() -> None:
        try:
            install_engine_sync(chosen)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Local SD engine install failed: %s", exc)
            with _state_lock:
                _engine_state.update(downloading=False, error=str(exc)[:300])

    threading.Thread(target=_worker, daemon=True, name="local-sd-engine-install").start()
    return {"started": True}


def start_download(model_id: str) -> Dict[str, Any]:
    entry = get_model(model_id)
    if not entry:
        raise KeyError(f"Unknown local model: {model_id}")
    if _is_downloaded(entry):
        return {"started": False, "downloaded": True}
    url = entry.get("url") or ""
    if not url:
        raise ValueError("This local file model has no download URL.")

    with _state_lock:
        if model_id in _download_threads and _download_threads[model_id].is_alive():
            return {"started": True, "already_running": True}
        _download_cancel[model_id] = False
        _download_progress[model_id] = {
            "downloading": True,
            "done": 0,
            "total": int(entry.get("bytes") or 0),
            "error": "",
        }

    def _cancelled() -> bool:
        with _state_lock:
            return bool(_download_cancel.get(model_id))

    def _worker() -> None:
        try:
            if entry.get("runtime") == "onnx":
                odir = _onnx_dir(model_id)
                odir.mkdir(parents=True, exist_ok=True)
                files = entry.get("files") or []
                total_all = int(entry.get("bytes") or sum(sz for _, sz in files))
                completed_bytes = 0
                for relpath, fsize in files:
                    fpath = odir / relpath
                    if fpath.is_file() and fsize > 0 and fpath.stat().st_size >= int(fsize * 0.98):
                        completed_bytes += fpath.stat().st_size
                        with _state_lock:
                            _download_progress[model_id].update(done=completed_bytes, total=total_all)
                        continue
                    furl = f"https://huggingface.co/{entry['repo']}/resolve/main/{relpath}"

                    def _prog_onnx(done: int, _total: int, base: int = completed_bytes) -> None:
                        with _state_lock:
                            _download_progress[model_id].update(done=base + done, total=total_all)

                    err = _download_file(furl, fpath, progress_cb=_prog_onnx, should_cancel=_cancelled, size_hint=int(fsize))
                    if err:
                        with _state_lock:
                            _download_progress[model_id].update(downloading=False, error=err)
                        return
                    completed_bytes += fpath.stat().st_size if fpath.is_file() else int(fsize)

                (odir / ".ready").write_text("ok", encoding="utf-8")
                with _state_lock:
                    _download_progress.pop(model_id, None)
                return

            target = _model_file_path(entry)
            base_total = int(entry.get("bytes") or 0)
            lora_needed = bool(entry.get("dmd2"))
            model_bytes_hint = base_total - (DMD2_LORA_BYTES if lora_needed else 0)

            def _prog_main(done: int, total: int) -> None:
                combined_total = (total + DMD2_LORA_BYTES) if (lora_needed and total > 0) else (base_total or total)
                with _state_lock:
                    _download_progress[model_id].update(done=done, total=combined_total)

            err = _download_file(
                url,
                target,
                progress_cb=_prog_main,
                should_cancel=_cancelled,
                size_hint=max(0, model_bytes_hint),
            )
            if err:
                with _state_lock:
                    _download_progress[model_id].update(downloading=False, error=err)
                return

            main_size = target.stat().st_size if target.is_file() else 0
            if lora_needed and not (_dmd2_lora_path().is_file() and _dmd2_lora_path().stat().st_size > 1_000_000):
                def _prog_lora(done: int, total: int) -> None:
                    with _state_lock:
                        _download_progress[model_id].update(
                            done=main_size + done,
                            total=main_size + (total or DMD2_LORA_BYTES),
                        )

                err_lora = _download_file(
                    DMD2_LORA_URL,
                    _dmd2_lora_path(),
                    progress_cb=_prog_lora,
                    should_cancel=_cancelled,
                    size_hint=DMD2_LORA_BYTES,
                )
                if err_lora:
                    with _state_lock:
                        _download_progress[model_id].update(downloading=False, error=err_lora)
                    return

            with _state_lock:
                _download_progress.pop(model_id, None)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Local model download error (%s): %s", model_id, exc)
            with _state_lock:
                _download_progress[model_id] = {"downloading": False, "done": 0, "total": 0, "error": str(exc)[:300]}

    t = threading.Thread(target=_worker, daemon=True, name=f"local-sd-dl-{model_id}")
    with _state_lock:
        _download_threads[model_id] = t
    t.start()
    return {"started": True}


def cancel_download(model_id: str) -> Dict[str, Any]:
    with _state_lock:
        _download_cancel[model_id] = True
        st = _download_progress.get(model_id)
        if st:
            st["downloading"] = False
            st["error"] = "Paused."
    return {"cancelled": True, "id": model_id}


def delete_model(model_id: str) -> Dict[str, Any]:
    entry = get_model(model_id)
    if not entry:
        raise KeyError(f"Unknown local model: {model_id}")

    cancel_download(model_id)
    with _state_lock:
        _download_progress.pop(model_id, None)

    if entry.get("runtime") == "onnx":
        shutil.rmtree(_onnx_dir(model_id), ignore_errors=True)
    else:
        mf = _model_file_path(entry)
        Path(str(mf) + ".part").unlink(missing_ok=True)
        if entry.get("local_path"):
            # Never unlink external user-supplied custom path on disk; only forget registration.
            pass
        elif mf.is_file() and not mf.is_symlink():
            mf.unlink(missing_ok=True)

    if entry.get("custom"):
        remaining = [m for m in _load_custom() if m.get("id") != model_id]
        _save_custom(remaining)

    return {"deleted": True, "id": model_id}


def add_custom_model(
    name: str,
    description: str = "",
    category: str = "sd15",
    source: str = "",
    resolution: str = "",
) -> Dict[str, Any]:
    clean_name = re.sub(r"\s+", " ", (name or "").strip())
    if len(clean_name) < 2 or len(clean_name) > 80:
        raise ValueError("Enter a model name (2-80 characters).")
    if category not in ("sd15", "sdxl"):
        raise ValueError("Category must be sd15 or sdxl.")
    src = (source or "").strip()
    if not src:
        raise ValueError("Provide a local .safetensors/.gguf path or an HTTPS URL.")

    slug_base = re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-")[:40] or "custom"
    existing_ids = {m["id"] for m in _all_entries()}
    model_id = f"custom-{slug_base}"
    suffix = 2
    while model_id in existing_ids:
        model_id = f"custom-{slug_base[:35]}-{suffix}"
        suffix += 1
    if not _ID_RE.fullmatch(model_id):
        raise ValueError("Invalid model identifier.")

    is_sdxl = category == "sdxl"
    default_dim = 1024 if is_sdxl else 512
    entry: Dict[str, Any] = {
        "id": model_id,
        "name": clean_name,
        "description": (description or ("Custom SDXL Model" if is_sdxl else "Custom SD 1.5 Model")).strip()[:120],
        "category": category,
        "backend": "Custom GPU / CPU",
        "resolution": (resolution or (f"{default_dim}×{default_dim}" if is_sdxl else "128~512")).strip()[:32],
        "default_width": default_dim,
        "default_height": default_dim,
        "default_steps": 20,
        "default_cfg": 6.5 if is_sdxl else 7.0,
        "sampler": "euler_a",
        "dmd2": False,
        "custom": True,
    }

    if src.lower().startswith("https://"):
        from app.utils import _validate_public_url

        try:
            _validate_public_url(src)
        except Exception as exc:  # noqa: BLE001
            raise ValueError(f"URL rejected: {exc}") from exc
        fname = os.path.basename(src.split("?")[0].split("#")[0]) or f"{model_id}.safetensors"
        if not fname.lower().endswith(ALLOWED_EXTENSIONS):
            fname = f"{model_id}.safetensors"
        entry.update({"url": src, "file": fname, "bytes": 0})
    elif src.lower().startswith("http://"):
        raise ValueError("Only HTTPS URLs are allowed for remote custom models.")
    else:
        p = Path(src).expanduser()
        if not p.is_file() or p.is_symlink():
            raise ValueError("Custom local file was not found or is a symlink.")
        if p.suffix.lower() not in ALLOWED_EXTENSIONS:
            raise ValueError("Supported formats: .safetensors, .ckpt, .gguf")
        entry.update({"local_path": str(p.resolve()), "file": p.name, "url": "", "bytes": p.stat().st_size})

    custom = _load_custom()
    custom.append(entry)
    _save_custom(custom)
    return dict(entry)


def list_state() -> Dict[str, Any]:
    root = _root()
    try:
        free_bytes = shutil.disk_usage(root).free
    except OSError:
        free_bytes = 0

    models: List[Dict[str, Any]] = []
    for entry in _all_entries():
        downloaded = _is_downloaded(entry)
        if entry.get("runtime") == "onnx":
            odir = _onnx_dir(entry["id"])
            partial_bytes = (
                sum(p.stat().st_size for p in odir.rglob("*") if p.is_file())
                if (not downloaded and odir.is_dir())
                else 0
            )
            actual_size = int(entry.get("bytes") or 0)
        else:
            mf = _model_file_path(entry)
            part = Path(str(mf) + ".part")
            partial_bytes = part.stat().st_size if (not downloaded and part.is_file()) else 0
            actual_size = mf.stat().st_size if downloaded and mf.is_file() else int(entry.get("bytes") or 0)
        with _state_lock:
            dl = dict(_download_progress.get(entry["id"]) or {})
        models.append(
            {
                "id": entry["id"],
                "name": entry["name"],
                "description": entry["description"],
                "category": entry["category"],
                "runtime": entry.get("runtime", "sd_cli"),
                "backend": entry.get("backend", "CPU / GPU"),
                "resolution": entry.get("resolution", "512×512"),
                "default_width": entry.get("default_width", 512),
                "default_height": entry.get("default_height", 512),
                "default_steps": entry.get("default_steps", 20),
                "default_cfg": entry.get("default_cfg", 7.0),
                "sampler": entry.get("sampler", "euler_a"),
                "dmd2": bool(entry.get("dmd2")),
                "custom": bool(entry.get("custom")),
                "bytes": actual_size,
                "downloaded": downloaded,
                "downloading": bool(dl.get("downloading")),
                "done": int(dl.get("done", partial_bytes)),
                "total": int(dl.get("total") or entry.get("bytes") or 0),
                "partial_bytes": partial_bytes,
                "error": dl.get("error", ""),
            }
        )
    return {
        "engine": engine_status(),
        "models": models,
        "free_bytes": free_bytes,
        "data_dir": str(root),
    }


def _run_sd_cli(
    bin_path: Path,
    entry: Dict[str, Any],
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    steps: int,
    cfg_scale: float,
    seed: int,
    out_path: Path,
    should_stop: Optional[Callable[[], bool]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
) -> tuple[int, bool, str]:
    mf = _model_file_path(entry)
    full_prompt = prompt.strip()
    if entry.get("dmd2") and "<lora:" not in full_prompt.lower():
        lora_stem = os.path.splitext(DMD2_LORA_FILE)[0]
        full_prompt = f"{full_prompt}, <lora:{lora_stem}:1.0>"

    cmd: List[str] = [
        str(bin_path),
        "-m", str(mf),
        "-p", full_prompt,
        "-n", negative_prompt or "blurry, low quality, distorted, watermark, deformed",
        "-W", str(width),
        "-H", str(height),
        "--steps", str(steps),
        "--cfg-scale", str(cfg_scale),
        "--sampling-method", entry.get("sampler") or ("lcm" if entry.get("dmd2") else "euler_a"),
        "-s", str(seed),
        "--vae-tiling",
        "-o", str(out_path),
    ]
    if entry.get("dmd2"):
        cmd.extend(["--lora-model-dir", str(_root() / "loras")])

    env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY") and k not in ("HF_TOKEN", "HUGGING_FACE_HUB_TOKEN")}
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(bin_path.parent),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )
    except OSError as exc:
        if getattr(exc, "winerror", None) == 4551 or isinstance(exc, PermissionError):
            raise RuntimeError(_APP_CONTROL_MSG) from exc
        raise
    saw_step = False
    tail_lines: List[str] = []
    try:
        while True:
            if should_stop and should_stop():
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
                raise RuntimeError("Stopped.")
            line = proc.stdout.readline() if proc.stdout else ""
            if not line:
                if proc.poll() is not None:
                    break
                time.sleep(0.1)
                continue
            stripped = line.strip()
            if stripped:
                tail_lines.append(stripped)
                if len(tail_lines) > 12:
                    tail_lines.pop(0)
            m = _STEP_RE.search(stripped)
            if m:
                step_num, step_tot = int(m.group(1)), int(m.group(2))
                if 0 < step_tot <= 200 and 0 <= step_num <= step_tot:
                    saw_step = True
                    if on_progress:
                        on_progress(step_num, step_tot, f"Sampling step {step_num}/{step_tot}")
        rc = proc.wait(timeout=5)
        return rc, saw_step, "\n".join(tail_lines[-5:])
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
        if proc.stdout:
            proc.stdout.close()


def generate_image(
    model_id: str,
    prompt: str,
    negative_prompt: str = "",
    width: Optional[int] = None,
    height: Optional[int] = None,
    steps: Optional[int] = None,
    cfg_scale: Optional[float] = None,
    seed: int = -1,
    out_path: str = "",
    should_stop: Optional[Callable[[], bool]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
) -> Dict[str, Any]:
    """Run offline Stable Diffusion inference on PC via stable-diffusion.cpp."""
    entry = get_model(model_id)
    if not entry:
        raise ValueError(f"Unknown local model: {model_id}")
    if not _is_downloaded(entry):
        raise RuntimeError(f"{entry['name']} is not downloaded yet. Click Download first.")

    w = max(128, min(2048, ((int(width or entry["default_width"]) + 31) // 64) * 64))
    h = max(128, min(2048, ((int(height or entry["default_height"]) + 31) // 64) * 64))
    num_steps = max(1, min(60, int(steps or entry["default_steps"])))
    cfg = max(0.5, min(20.0, float(cfg_scale if cfg_scale is not None else entry["default_cfg"])))
    out_file = Path(out_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)

    began = time.monotonic()
    while not _run_lock.acquire(timeout=0.2):
        if should_stop and should_stop():
            raise RuntimeError("Stopped.")
        if time.monotonic() - began > 900:
            raise RuntimeError("Local diffusion engine is busy with another task.")

    try:
        if entry.get("runtime") == "onnx":
            from app.imaging import onnx_diffusion

            return onnx_diffusion.generate_onnx_image(
                model_dir=_onnx_dir(entry["id"]),
                prompt=prompt,
                negative_prompt=negative_prompt,
                width=w,
                height=h,
                steps=num_steps,
                cfg_scale=cfg,
                seed=seed,
                scheduler=entry.get("sampler") or "euler",
                timestep_spacing=entry.get("timestep_spacing") or "trailing",
                out_path=str(out_file),
                should_stop=should_stop,
                on_progress=on_progress,
            )

        bin_vulkan = _find_binary("vulkan")
        bin_cpu = _find_binary("cpu")
        vulkan_ok, vulkan_blocked, vulkan_err = _probe_binary(bin_vulkan)
        cpu_ok, cpu_blocked, cpu_err = _probe_binary(bin_cpu)
        used_backend = "vulkan" if vulkan_ok else "cpu"
        bin_path = bin_vulkan if vulkan_ok else (bin_cpu if cpu_ok else None)

        if bin_path is None:
            if vulkan_blocked or cpu_blocked:
                raise RuntimeError(vulkan_err or cpu_err or _APP_CONTROL_MSG)
            if on_progress:
                on_progress(0, num_steps, "Installing lightweight local AI engine (~30 MB)…")
            install_engine_sync("vulkan")
            bin_path = _find_binary("vulkan")
            used_backend = "vulkan"

        if bin_path is None:
            raise RuntimeError("Local AI engine could not be installed.")

        rc, saw_step, tail = _run_sd_cli(
            bin_path, entry, prompt, negative_prompt, w, h, num_steps, cfg, seed, out_file,
            should_stop=should_stop, on_progress=on_progress,
        )
        # If Vulkan GPU init fails before sampling starts, silently fall back to CPU binary once.
        if (rc != 0 or not out_file.is_file()) and used_backend == "vulkan" and not saw_step:
            logger.info("Vulkan backend exited cleanly before sampling (rc=%s); falling back to CPU backend.", rc)
            if on_progress:
                on_progress(0, num_steps, "Switching to CPU compatibility engine…")
            if not bin_cpu:
                install_engine_sync("cpu")
                bin_cpu = _find_binary("cpu")
            if bin_cpu:
                used_backend = "cpu"
                rc, _, tail = _run_sd_cli(
                    bin_cpu, entry, prompt, negative_prompt, w, h, num_steps, cfg, seed, out_file,
                    should_stop=should_stop, on_progress=on_progress,
                )

        if rc != 0 or not out_file.is_file():
            detail = f" ({tail})" if tail else ""
            raise RuntimeError(f"Local diffusion failed on {used_backend}{detail}")

        from PIL import Image

        with Image.open(out_file) as im:
            rw, rh = im.size
        return {
            "path": str(out_file),
            "width": rw,
            "height": rh,
            "used": ("local-dream", entry["id"]),
            "backend": used_backend,
        }
    finally:
        _run_lock.release()
