"""Generating images locally.

The hardware probe is the video module's — the question "what can this card
do" has one answer, and asking it twice would be two places to get it wrong.

Two lessons from the video work are applied here rather than relearned. A
model that names a precision gets it, because choosing the faster type on a
card that only emulates the right one produced a blank frame. And dimensions
are snapped to what the architecture accepts and reported back as produced,
because a silent correction is how a caller ends up believing it got something
it did not.
"""

from __future__ import annotations

import logging
import os
import threading
from typing import Callable, Optional

from app.video.hardware import Hardware, probe

from .registry import ImageModel, by_id

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "sd15"

# Above this much free VRAM the pipeline stays resident, which is faster.
# Below it, layers move in as they run. This threshold is chosen here, not
# published by anyone, and is described that way.
RESIDENT_VRAM_GB = 9.0

_pipes: dict = {}
_lock = threading.Lock()


def release() -> None:
    """Drop the loaded pipelines and hand the VRAM back.

    Same reasoning as the video engine, and the same bug: a finished job left
    its pipeline resident, so the card stayed occupied and the next request -
    another image, a video, a local model - was refused for want of memory
    this process was itself holding. Restarting the app was the only cure.

    Called when a job ends, whichever way it ends.
    """
    with _lock:
        if not _pipes:
            return
        _pipes.clear()
    try:
        import gc

        # torch is imported lazily throughout this module; it is a heavy
        # optional dependency and must not be paid for by installs that never
        # generate an image.
        import torch

        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
    except Exception:  # noqa: BLE001
        # Reclaiming memory must never be what fails a finished job.
        pass


class ImageError(RuntimeError):
    """A failure worth showing the user in the words it happened in."""


def evaluate(model: ImageModel, hw: Hardware) -> dict:
    """Whether this card can run it, with the numbers behind the answer."""
    if not hw.has_cuda:
        return {"runnable": False, "reason": hw.reason or "No usable GPU."}

    if model.min_vram_gb is None:
        return {
            "runnable": False,
            "reason": "No memory requirement is recorded, so it is not offered.",
        }

    have = hw.vram_free_gb
    if model.min_vram_gb <= have:
        return {
            "runnable": True,
            "reason": "Needs about %.1f GB; %.1f GB is free."
                      % (model.min_vram_gb, have),
            "offloaded": model.download_gb is not None and model.download_gb > have,
        }
    return {
        "runnable": False,
        "reason": "Needs about %.1f GB and %.1f GB is free."
                  % (model.min_vram_gb, have),
    }


def _dtype(hw: Hardware):
    import torch

    if not hw.has_cuda:
        return torch.float32
    # float16 is right for these: unlike the video transformer, SD's UNet does
    # not overflow it, and it halves both the download and the memory.
    return torch.float16


def load(model_id: str = DEFAULT_MODEL,
         progress: Optional[Callable[[str], None]] = None):
    with _lock:
        if model_id in _pipes:
            return _pipes[model_id]

        model = by_id(model_id)
        if not model:
            raise ImageError("No image model called %r." % model_id)

        hw = probe()
        verdict = evaluate(model, hw)
        if not verdict["runnable"]:
            raise ImageError(verdict["reason"])

        try:
            import torch
            from diffusers import StableDiffusionPipeline, StableDiffusionXLPipeline
        except ImportError as exc:
            raise ImageError(
                "The image packages are not installed: %s. They come with the "
                "video packages; fetch those and this works too." % exc
            ) from exc

        dtype = _dtype(hw)
        if progress:
            # Only mention the download when there is one to make.
            cached = is_downloaded(model.hf_repo)
            progress(
                "Loading %s from this computer." % model.display_name if cached else
                "Loading %s. This first use downloads about %.1f GB, once."
                % (model.display_name, model.download_gb or 0)
            )

        cls = StableDiffusionXLPipeline if model.id == "sdxl" else StableDiffusionPipeline
        # These models ship a checker that returns black frames for false
        # positives. Silently handing back a black image and calling it a
        # result is the failure this project keeps removing, so outside the
        # Store it is off. The Store edition keeps it, and a flagged picture is
        # refused with a message (_refuse_flagged), never saved. SDXL ships no
        # checker at all; there the prompt check in content_policy is the line.
        from app.content_policy import is_store_edition
        checker = {} if is_store_edition() else {"safety_checker": None, "requires_safety_checker": False}
        try:
            pipe = cls.from_pretrained(
                model.hf_repo,
                torch_dtype=dtype,
                # Ask for the fp16 files rather than downloading fp32 and
                # casting: same result, half the download.
                variant="fp16",
                use_safetensors=True,
                **checker,
            )
        except Exception as exc:
            raise ImageError("Could not load %s: %s" % (model.hf_repo, exc)) from exc

        if hw.vram_free_gb >= RESIDENT_VRAM_GB:
            pipe.to("cuda")
            if progress:
                progress("Pipeline kept in VRAM.")
        else:
            pipe.enable_model_cpu_offload()
            if progress:
                progress(
                    "Only %.1f GB of VRAM is free, so parts are moved onto the "
                    "card as they run. Slower, but it fits." % hw.vram_free_gb
                )

        for opt in ("enable_vae_slicing", "enable_vae_tiling", "enable_attention_slicing"):
            fn = getattr(pipe, opt, None)
            if callable(fn):
                fn()

        _pipes[model_id] = pipe
        return pipe


def edit(
    prompt: str,
    source_path: str,
    output_path: str,
    model_id: str = DEFAULT_MODEL,
    strength: float = 0.6,
    steps: int = 30,
    guidance_scale: float = 7.0,
    seed: Optional[int] = None,
    negative_prompt: str = "blurry, low quality, distorted, watermark, text",
    progress: Optional[Callable[[str], None]] = None,
) -> dict:
    """Change a picture by instruction: the picture is the starting point and
    `strength` says how far the result may move from it (0.2 a light touch,
    0.9 nearly a new picture). The image-to-image pipeline is built from the
    one already loaded (from_pipe), so no second model is downloaded."""
    import torch
    from PIL import Image

    model = by_id(model_id)
    if not model:
        raise ImageError("No image model called %r." % model_id)
    try:
        from diffusers import AutoPipelineForImage2Image
    except ImportError as exc:
        raise ImageError("The image packages are not installed: %s." % exc) from exc

    try:
        source = Image.open(source_path).convert("RGB")
    except Exception as exc:
        raise ImageError("That file could not be read as a picture: %s" % exc) from exc

    # The model's own size, same shape as the picture, multiples of 8.
    size = model.default_size
    scale = size / max(source.width, source.height)
    width = _round_to(int(source.width * scale))
    height = _round_to(int(source.height * scale))
    source = source.resize((width, height), Image.LANCZOS)

    pipe = AutoPipelineForImage2Image.from_pipe(load(model_id, progress))
    generator = torch.Generator(device="cpu").manual_seed(int(seed)) if seed is not None else None
    strength = min(0.95, max(0.1, float(strength)))
    if progress:
        progress("Changing the picture at %dx%d, strength %.2f, %d steps." % (width, height, strength, steps))
    try:
        result = pipe(prompt=prompt, image=source, strength=strength, negative_prompt=negative_prompt,
                      num_inference_steps=steps, guidance_scale=guidance_scale, generator=generator)
    except torch.cuda.OutOfMemoryError as exc:
        torch.cuda.empty_cache()
        raise ImageError("The card ran out of memory at %dx%d." % (width, height)) from exc
    except Exception as exc:
        raise ImageError("Editing failed: %s" % exc) from exc

    _refuse_flagged(result)
    os.makedirs(os.path.dirname(os.path.abspath(output_path)) or ".", exist_ok=True)
    result.images[0].save(output_path)
    return {"path": output_path, "width": width, "height": height, "steps": steps, "strength": strength,
            "guidance_scale": guidance_scale, "seed": seed, "model": model_id}


def _refuse_flagged(result) -> None:
    """The safety checker (on only in the Store edition) blacks out what it
    flags; say so instead of saving a black square as if it were the picture."""
    if any(getattr(result, "nsfw_content_detected", None) or []):
        raise ImageError("This copy of SMARAN (Microsoft Store edition) does not make explicit "
                         "images; the model's safety checker flagged this one, so it was not saved.")


def is_downloaded(repo: str) -> bool:
    """Whether a model's files are already in the download folder (Settings ->
    General decides where). Read from the folder, not remembered."""
    try:
        from huggingface_hub import constants
        snapshots = os.path.join(constants.HF_HUB_CACHE, "models--" + repo.replace("/", "--"), "snapshots")
        return any(os.scandir(snapshots))
    except (OSError, ImportError, AttributeError):
        return False


def native_size(width: int, height: int, native: int) -> tuple:
    """The requested shape at the model's own scale: the shorter side brought
    down to `native` (never up), the longer side held to 1.5x of it."""
    shortest = min(width, height)
    if shortest <= native:
        return _round_to(width), _round_to(height)
    factor = native / shortest
    w, h = width * factor, height * factor
    longest = max(w, h)
    if longest > native * 1.5:
        cap = native * 1.5 / longest
        w, h = w * cap, h * cap
    return _round_to(int(w)), _round_to(int(h))


def _round_to(value: int, base: int = 8) -> int:
    return max(base, int(round(value / base)) * base)


def generate(
    prompt: str,
    output_path: str,
    model_id: str = DEFAULT_MODEL,
    width: Optional[int] = None,
    height: Optional[int] = None,
    steps: int = 28,
    guidance_scale: float = 7.0,
    seed: Optional[int] = None,
    negative_prompt: str = "blurry, low quality, distorted, watermark, text",
    progress: Optional[Callable[[str], None]] = None,
) -> dict:
    """Make one image. Returns what was produced, not what was asked for."""
    import torch

    model = by_id(model_id)
    if not model:
        raise ImageError("No image model called %r." % model_id)

    pipe = load(model_id, progress)

    # These are latent models with an 8x downsample: dimensions must be
    # multiples of 8, and going far below the size a model was trained at
    # degrades it badly, which is why the default comes from the model.
    size = model.default_size
    asked = (_round_to(width or size), _round_to(height or size))
    # A picture far larger than the model was trained at repeats its subject:
    # Stable Diffusion 1.5 asked for 1024x1024 drew two kites for one, and
    # took almost 7 minutes on a 6 GB card (seen in the Images tab). The
    # shape is kept; the size comes down to the model's own scale.
    width, height = native_size(asked[0], asked[1], size)
    if progress and (width, height) != asked:
        progress("Made at %dx%d, the size %s is trained at - asked for %dx%d, it would repeat the subject."
                 % (width, height, model.display_name, asked[0], asked[1]))

    generator = None
    if seed is not None:
        generator = torch.Generator(device="cpu").manual_seed(int(seed))

    if progress:
        from app.prompt_fit import clip_note
        cut = clip_note(prompt, getattr(pipe, "tokenizer", None), model.display_name)
        if cut:
            progress(cut)
        progress("Generating %dx%d, %d steps." % (width, height, steps))

    try:
        result = pipe(
            prompt=prompt,
            negative_prompt=negative_prompt,
            width=width,
            height=height,
            num_inference_steps=steps,
            guidance_scale=guidance_scale,
            generator=generator,
        )
    except torch.cuda.OutOfMemoryError as exc:
        torch.cuda.empty_cache()
        raise ImageError(
            "The card ran out of memory at %dx%d. A smaller size will fit; "
            "this is a hardware limit, not a setting that can be forced."
            % (width, height)
        ) from exc
    except Exception as exc:
        raise ImageError("Generation failed: %s" % exc) from exc

    _refuse_flagged(result)
    image = result.images[0]
    os.makedirs(os.path.dirname(os.path.abspath(output_path)) or ".", exist_ok=True)
    image.save(output_path)

    return {
        "path": output_path,
        "width": width,
        "height": height,
        "steps": steps,
        "guidance_scale": guidance_scale,
        "seed": seed,
        "model": model_id,
    }
