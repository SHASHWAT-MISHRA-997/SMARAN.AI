"""Signed pure-Python + ONNX Runtime Stable Diffusion engine for Windows Smart App Control.

Runs standard ONNX Stable Diffusion pipelines (SD 1.5, Anything V5 INT8, LCM
DreamShaper v7, Absolute Reality Hyper, SD-Turbo) directly inside Python using
installed signed `onnxruntime`, `numpy`, and `Pillow` — zero unsigned `.exe`.
"""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)


def is_available() -> Dict[str, Any]:
    """Check whether signed `onnxruntime` can initialize cleanly in this environment."""
    try:
        import onnxruntime as ort

        providers = list(ort.get_available_providers())
        return {
            "ready": True,
            "version": str(getattr(ort, "__version__", "")),
            "providers": providers,
            "has_dml": "DmlExecutionProvider" in providers,
            "has_cuda": "CUDAExecutionProvider" in providers,
        }
    except Exception as exc:  # noqa: BLE001
        return {
            "ready": False,
            "version": "",
            "providers": [],
            "has_dml": False,
            "has_cuda": False,
            "error": str(exc),
        }


def _bytes_to_unicode() -> Dict[int, str]:
    bs = (
        list(range(ord("!"), ord("~") + 1))
        + list(range(ord("¡"), ord("¬") + 1))
        + list(range(ord("®"), ord("ÿ") + 1))
    )
    cs = list(bs)
    n = 0
    for b in range(256):
        if b not in bs:
            bs.append(b)
            cs.append(256 + n)
            n += 1
    return {b: chr(c) for b, c in zip(bs, cs)}


class ClipTokenizer:
    """Minimal self-contained CLIP BPE tokenizer compatible with HF CLIP vocab.json + merges.txt."""

    _PATTERN = re.compile(
        r"<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[A-Za-z]+|[0-9]|[^\sA-Za-z0-9]+",
        re.IGNORECASE,
    )

    def __init__(self, vocab_path: Path, merges_path: Path, max_length: int = 77) -> None:
        self.max_length = max_length
        self.byte_encoder = _bytes_to_unicode()
        self.encoder: Dict[str, int] = json.loads(Path(vocab_path).read_text(encoding="utf-8"))
        merges_lines = Path(merges_path).read_text(encoding="utf-8").splitlines()
        merges = [tuple(line.split()) for line in merges_lines[1:49152] if line and " " in line]
        self.bpe_ranks = {pair: idx for idx, pair in enumerate(merges)}
        self.bos_token_id = self.encoder.get("<|startoftext|>", 49406)
        self.eos_token_id = self.encoder.get("<|endoftext|>", 49407)
        self._cache: Dict[str, List[str]] = {
            "<|startoftext|>": ["<|startoftext|>"],
            "<|endoftext|>": ["<|endoftext|>"],
        }

    def _bpe(self, token: str) -> List[str]:
        if token in self._cache:
            return self._cache[token]
        word = list(token[:-1]) + [token[-1] + "</w>"]
        while len(word) > 1:
            pairs = [(word[i], word[i + 1]) for i in range(len(word) - 1)]
            bigram = min(pairs, key=lambda p: self.bpe_ranks.get(p, float("inf")))
            if bigram not in self.bpe_ranks:
                break
            first, second = bigram
            new_word: List[str] = []
            i = 0
            while i < len(word):
                if i < len(word) - 1 and word[i] == first and word[i + 1] == second:
                    new_word.append(first + second)
                    i += 2
                else:
                    new_word.append(word[i])
                    i += 1
            word = new_word
        self._cache[token] = word
        return word

    def encode(self, text: str) -> np.ndarray:
        cleaned = re.sub(r"\s+", " ", (text or "").strip()).lower()
        ids: List[int] = [self.bos_token_id]
        for raw_tok in self._PATTERN.findall(cleaned):
            encoded = "".join(self.byte_encoder[b] for b in raw_tok.encode("utf-8"))
            for sub in self._bpe(encoded):
                if sub in self.encoder:
                    ids.append(self.encoder[sub])
                if len(ids) >= self.max_length - 1:
                    break
            if len(ids) >= self.max_length - 1:
                break
        ids = ids[: self.max_length - 1]
        ids.append(self.eos_token_id)
        while len(ids) < self.max_length:
            ids.append(self.eos_token_id)
        return np.array([ids], dtype=np.int32)


def _alphas_cumprod(num_train_timesteps: int = 1000) -> np.ndarray:
    betas = np.linspace(0.00085**0.5, 0.012**0.5, num_train_timesteps, dtype=np.float64) ** 2
    alphas = 1.0 - betas
    return np.cumprod(alphas, axis=0)


class EulerDiscreteScheduler:
    """Pure-numpy Euler discrete diffusion scheduler matching diffusers configs."""

    def __init__(self, num_train_timesteps: int = 1000, timestep_spacing: str = "trailing") -> None:
        self.num_train_timesteps = num_train_timesteps
        self.timestep_spacing = timestep_spacing
        self.alphas_cumprod = _alphas_cumprod(num_train_timesteps)
        self.sigmas_table = np.sqrt((1.0 - self.alphas_cumprod) / self.alphas_cumprod)
        self.timesteps = np.array([], dtype=np.float64)
        self.sigmas = np.array([], dtype=np.float64)
        self.init_noise_sigma = 1.0

    def set_timesteps(self, num_inference_steps: int) -> None:
        steps = max(1, int(num_inference_steps))
        if self.timestep_spacing == "trailing":
            step_ratio = self.num_train_timesteps / float(steps)
            ts = np.round(np.arange(self.num_train_timesteps, 0, -step_ratio)).astype(np.float64) - 1.0
        else:
            step_ratio = self.num_train_timesteps // steps
            ts = (np.arange(0, steps) * step_ratio)[::-1].astype(np.float64) + 1.0
        ts = np.clip(ts, 0.0, self.num_train_timesteps - 1.0)
        sigmas = np.interp(ts, np.arange(self.num_train_timesteps, dtype=np.float64), self.sigmas_table)
        self.timesteps = ts
        self.sigmas = np.concatenate([sigmas, [0.0]])
        self.init_noise_sigma = float(np.sqrt(self.sigmas[0] ** 2 + 1.0))

    def scale_model_input(self, sample: np.ndarray, step_idx: int) -> np.ndarray:
        sigma = float(self.sigmas[step_idx])
        return sample / np.sqrt(sigma**2 + 1.0)

    def step(self, model_output: np.ndarray, step_idx: int, sample: np.ndarray, rng: np.random.Generator) -> np.ndarray:
        sigma = float(self.sigmas[step_idx])
        sigma_next = float(self.sigmas[step_idx + 1])
        pred_original = sample - sigma * model_output
        derivative = (sample - pred_original) / max(sigma, 1e-8)
        dt = sigma_next - sigma
        return sample + derivative * dt


class LCMScheduler:
    """Pure-numpy Latent Consistency Model (4-6 step) scheduler."""

    def __init__(self, num_train_timesteps: int = 1000, original_inference_steps: int = 50) -> None:
        self.num_train_timesteps = num_train_timesteps
        self.original_inference_steps = original_inference_steps
        self.alphas_cumprod = _alphas_cumprod(num_train_timesteps)
        self.timesteps = np.array([], dtype=np.int64)
        self.init_noise_sigma = 1.0

    def set_timesteps(self, num_inference_steps: int) -> None:
        steps = max(1, min(int(num_inference_steps), self.original_inference_steps))
        c = self.num_train_timesteps // self.original_inference_steps
        lcm_origin = np.arange(1, self.original_inference_steps + 1) * c - 1
        k = max(1, len(lcm_origin) // steps)
        self.timesteps = lcm_origin[::-1][::k][:steps].astype(np.int64)

    def scale_model_input(self, sample: np.ndarray, step_idx: int) -> np.ndarray:
        return sample

    def step(self, model_output: np.ndarray, step_idx: int, sample: np.ndarray, rng: np.random.Generator) -> np.ndarray:
        t = int(self.timesteps[step_idx])
        alpha_t = float(self.alphas_cumprod[t])
        beta_t = 1.0 - alpha_t
        pred_x0 = (sample - np.sqrt(beta_t) * model_output) / np.sqrt(alpha_t)

        sigma_data = 0.5
        scaled_t = float(t) * 10.0
        denom = scaled_t**2 + sigma_data**2
        c_skip = (sigma_data**2) / denom
        c_out = scaled_t / np.sqrt(denom)
        denoised = c_skip * sample + c_out * pred_x0

        if step_idx < len(self.timesteps) - 1:
            t_prev = int(self.timesteps[step_idx + 1])
            alpha_prev = float(self.alphas_cumprod[t_prev])
            noise = rng.standard_normal(sample.shape, dtype=np.float64)
            return np.sqrt(alpha_prev) * denoised + np.sqrt(1.0 - alpha_prev) * noise
        return denoised


def _np_dtype_from_ort(type_str: str) -> np.dtype:
    t = (type_str or "").lower()
    if "float16" in t:
        return np.float16
    if "int64" in t:
        return np.int64
    if "int32" in t:
        return np.int32
    return np.float32


def _make_session(onnx_path: Path):
    import onnxruntime as ort

    avail = set(ort.get_available_providers())
    preferred = [p for p in ("DmlExecutionProvider", "CUDAExecutionProvider", "CPUExecutionProvider") if p in avail]
    if not preferred:
        preferred = ["CPUExecutionProvider"]
    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(onnx_path), sess_options=opts, providers=preferred)


def _format_timestep(inp, value: float, batch: int) -> np.ndarray:
    dt = _np_dtype_from_ort(getattr(inp, "type", "tensor(float)"))
    shape = getattr(inp, "shape", None) or []
    if len(shape) == 0:
        return np.array(value, dtype=dt)
    if len(shape) == 1 and shape[0] == 1:
        return np.array([value], dtype=dt)
    return np.full((batch,), value, dtype=dt)


def _detect_batch_fixed_one(unet_sess) -> bool:
    for inp in unet_sess.get_inputs():
        shape = getattr(inp, "shape", None) or []
        if shape and isinstance(shape[0], int) and shape[0] == 1:
            return True
    return False


def generate_onnx_image(
    model_dir: str | Path,
    prompt: str,
    negative_prompt: str = "",
    width: int = 512,
    height: int = 512,
    steps: int = 6,
    cfg_scale: float = 1.5,
    seed: int = -1,
    scheduler: str = "euler",
    timestep_spacing: str = "trailing",
    out_path: str | Path = "",
    should_stop: Optional[Callable[[], bool]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
) -> Dict[str, Any]:
    """Run full offline text-to-image diffusion using signed `onnxruntime`."""
    mdir = Path(model_dir)
    for rel in ("text_encoder/model.onnx", "unet/model.onnx", "vae_decoder/model.onnx", "tokenizer/vocab.json", "tokenizer/merges.txt"):
        if not (mdir / rel).is_file():
            raise RuntimeError(f"ONNX model is incomplete (missing {rel}). Re-download the model.")

    if should_stop and should_stop():
        raise RuntimeError("Stopped.")

    w = max(256, min(1024, (int(width) // 64) * 64))
    h = max(256, min(1024, (int(height) // 64) * 64))
    num_steps = max(1, min(40, int(steps)))
    cfg = float(cfg_scale)

    if on_progress:
        on_progress(0, num_steps, "Loading tokenizer & CLIP text encoder…")

    tokenizer = ClipTokenizer(mdir / "tokenizer" / "vocab.json", mdir / "tokenizer" / "merges.txt")
    text_sess = _make_session(mdir / "text_encoder" / "model.onnx")
    t_inp = text_sess.get_inputs()[0]
    t_dtype = _np_dtype_from_ort(getattr(t_inp, "type", "tensor(int32)"))

    cond_ids = tokenizer.encode(prompt).astype(t_dtype)
    cond_emb = text_sess.run(None, {t_inp.name: cond_ids})[0].astype(np.float64)

    do_cfg = cfg > 1.05
    if do_cfg:
        neg_ids = tokenizer.encode(negative_prompt).astype(t_dtype)
        uncond_emb = text_sess.run(None, {t_inp.name: neg_ids})[0].astype(np.float64)
    else:
        uncond_emb = None
    del text_sess

    if should_stop and should_stop():
        raise RuntimeError("Stopped.")

    if on_progress:
        on_progress(0, num_steps, "Loading ONNX UNet model…")

    unet_sess = _make_session(mdir / "unet" / "model.onnx")
    u_inputs = unet_sess.get_inputs()
    sample_inp, step_inp, hidden_inp = u_inputs[0], u_inputs[1], u_inputs[2]
    sample_dtype = _np_dtype_from_ort(getattr(sample_inp, "type", "tensor(float)"))
    hidden_dtype = _np_dtype_from_ort(getattr(hidden_inp, "type", "tensor(float)"))
    fixed_batch_one = _detect_batch_fixed_one(unet_sess)

    if scheduler == "lcm":
        sched: Any = LCMScheduler()
    else:
        sched = EulerDiscreteScheduler(timestep_spacing=timestep_spacing)
    sched.set_timesteps(num_steps)

    actual_seed = int(seed) if int(seed) >= 0 else int.from_bytes(os.urandom(4), "little")
    rng = np.random.default_rng(actual_seed)
    latents = rng.standard_normal((1, 4, h // 8, w // 8), dtype=np.float64) * float(sched.init_noise_sigma)

    for idx in range(len(sched.timesteps)):
        if should_stop and should_stop():
            raise RuntimeError("Stopped.")
        t_val = float(sched.timesteps[idx])
        scaled = sched.scale_model_input(latents, idx)

        if do_cfg and uncond_emb is not None and not fixed_batch_one:
            batch_lat = np.concatenate([scaled, scaled], axis=0).astype(sample_dtype)
            batch_emb = np.concatenate([uncond_emb, cond_emb], axis=0).astype(hidden_dtype)
            ts_arr = _format_timestep(step_inp, t_val, 2)
            raw_pred = unet_sess.run(None, {sample_inp.name: batch_lat, step_inp.name: ts_arr, hidden_inp.name: batch_emb})[0]
            noise_uncond, noise_cond = raw_pred[0:1].astype(np.float64), raw_pred[1:2].astype(np.float64)
            noise_pred = noise_uncond + cfg * (noise_cond - noise_uncond)
        elif do_cfg and uncond_emb is not None:
            ts_arr = _format_timestep(step_inp, t_val, 1)
            lat_cast = scaled.astype(sample_dtype)
            noise_uncond = unet_sess.run(
                None, {sample_inp.name: lat_cast, step_inp.name: ts_arr, hidden_inp.name: uncond_emb.astype(hidden_dtype)}
            )[0].astype(np.float64)
            noise_cond = unet_sess.run(
                None, {sample_inp.name: lat_cast, step_inp.name: ts_arr, hidden_inp.name: cond_emb.astype(hidden_dtype)}
            )[0].astype(np.float64)
            noise_pred = noise_uncond + cfg * (noise_cond - noise_uncond)
        else:
            ts_arr = _format_timestep(step_inp, t_val, 1)
            noise_pred = unet_sess.run(
                None,
                {
                    sample_inp.name: scaled.astype(sample_dtype),
                    step_inp.name: ts_arr,
                    hidden_inp.name: cond_emb.astype(hidden_dtype),
                },
            )[0].astype(np.float64)

        latents = sched.step(noise_pred, idx, latents, rng)
        if on_progress:
            on_progress(idx + 1, len(sched.timesteps), f"ONNX sampling step {idx + 1}/{len(sched.timesteps)}")

    del unet_sess
    if should_stop and should_stop():
        raise RuntimeError("Stopped.")

    if on_progress:
        on_progress(num_steps, num_steps, "Decoding image pixels with VAE…")

    vae_sess = _make_session(mdir / "vae_decoder" / "model.onnx")
    v_inp = vae_sess.get_inputs()[0]
    v_dtype = _np_dtype_from_ort(getattr(v_inp, "type", "tensor(float)"))
    decoded = vae_sess.run(None, {v_inp.name: (latents / 0.18215).astype(v_dtype)})[0].astype(np.float64)
    img_arr = np.clip((decoded[0] / 2.0 + 0.5), 0.0, 1.0)
    rgb_u8 = np.round(img_arr.transpose(1, 2, 0) * 255.0).astype(np.uint8)

    out_file = Path(out_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb_u8, mode="RGB").save(out_file, format="PNG")
    return {
        "path": str(out_file),
        "width": int(rgb_u8.shape[1]),
        "height": int(rgb_u8.shape[0]),
        "used": ("local-dream", "onnx"),
        "backend": "onnx",
        "seed": actual_seed,
    }
