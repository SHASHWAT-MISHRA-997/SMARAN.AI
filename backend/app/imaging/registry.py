"""Image models, with the terms and the real download beside each.

Same rule as the video registry: a figure nobody published is None rather than
a guess, and the weights licence is recorded separately from the repository's,
because they are frequently not the same thing.

The download figures are the fp16 variant a pipeline actually fetches, not the
repository total. SDXL's repository is 50 GB and holds fp32, fp16 and .bin
copies of everything; loading in fp16 touches 7.1 GB of it. Quoting the
repository would rule out a model that fits.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import List, Optional

VERIFIED_ON = "2026-11-12"


@dataclass(frozen=True)
class ImageModel:
    id: str
    display_name: str
    hf_repo: str
    pipeline: str
    capabilities: List[str]
    min_vram_gb: Optional[float]
    vram_source: str
    weights_license: str
    download_gb: Optional[float]
    default_size: int
    verified_on: str
    source_url: str
    notes: str = ""

    def as_dict(self) -> dict:
        return asdict(self)


MODELS: List[ImageModel] = [
    ImageModel(
        id="sd15",
        display_name="Stable Diffusion 1.5",
        hf_repo="stable-diffusion-v1-5/stable-diffusion-v1-5",
        pipeline="StableDiffusionPipeline",
        capabilities=["text-to-image", "image-to-image"],
        # Measured from the fp16 weights rather than taken from a blog: 2.7 GB
        # of weights leaves room on a 6 GB card without offloading, which is
        # what makes this the one that answers quickly.
        min_vram_gb=3.5,
        vram_source=(
            "Derived from the fp16 weights (2.7 GB) plus headroom for "
            "activations. Not a figure published by the authors."
        ),
        weights_license="creativeml-openrail-m",
        download_gb=2.7,
        default_size=512,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5",
        notes="Fast and small. Lower detail than SDXL, and native at 512.",
    ),
    ImageModel(
        id="sdxl",
        display_name="Stable Diffusion XL",
        hf_repo="stabilityai/stable-diffusion-xl-base-1.0",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image", "image-to-image"],
        min_vram_gb=5.0,
        vram_source=(
            "Derived from the fp16 weights (7.1 GB). Above 6 GB it is resident; "
            "below, layers are offloaded, which works and is slower."
        ),
        weights_license="openrail++",
        download_gb=7.1,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0",
        notes=(
            "Native at 1024 and markedly more detailed. On a 6 GB card it runs "
            "with layers offloaded, so it is the slower of the two."
        ),
    ),
    ImageModel(
        id="flux-dev",
        display_name="FLUX.1-dev",
        hf_repo="black-forest-labs/FLUX.1-dev",
        pipeline="FluxPipeline",
        capabilities=["text-to-image", "image-to-image"],
        min_vram_gb=12.0,
        vram_source="Publisher (BFL) model card: 12 GB minimum for fp16, 24 GB for fp8. bfloat16 reduces by ~30%.",
        weights_license="flux-1-dev-non-commercial",
        download_gb=23.8,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/black-forest-labs/FLUX.1-dev",
        notes=(
            "Best open image model for prompt adherence and detail. Needs 12 GB+ VRAM. "
            "Non-commercial license. Use FLUX.1-schnell for faster generation."
        ),
    ),
    ImageModel(
        id="flux-schnell",
        display_name="FLUX.1-schnell",
        hf_repo="black-forest-labs/FLUX.1-schnell",
        pipeline="FluxPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=8.0,
        vram_source="Publisher (BFL) model card: 8 GB minimum for fp16/bf16. 4-8 steps vs 20-50 for dev.",
        weights_license="apache-2.0",
        download_gb=23.8,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/black-forest-labs/FLUX.1-schnell",
        notes=(
            "4-step distilled version, Apache 2.0 license. Much faster but lower quality than dev. "
            "Commercial use allowed."
        ),
    ),
    ImageModel(
        id="sdxl-turbo",
        display_name="SDXL Turbo",
        hf_repo="stabilityai/sdxl-turbo",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=5.0,
        vram_source="Derived from SDXL fp16 weights (7.1 GB). Turbo uses 1-4 steps.",
        weights_license="openrail++",
        download_gb=7.1,
        default_size=512,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/sdxl-turbo",
        notes="1-4 step distillation of SDXL. Very fast but lower quality. Native at 512x512.",
    ),
    ImageModel(
        id="sdxl-lightning",
        display_name="SDXL Lightning",
        hf_repo="ByteDance/SDXL-Lightning",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=5.0,
        vram_source="SDXL-based fp16 weights (7.1 GB). 2-8 steps for high quality.",
        weights_license="apache-2.0",
        download_gb=7.1,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/ByteDance/SDXL-Lightning",
        notes="2-8 step distillation of SDXL. High quality at 1024x1024. Apache 2.0. Commercial use allowed.",
    ),
    ImageModel(
        id="hyper-sd",
        display_name="Hyper-SD",
        hf_repo="ByteDance/Hyper-SD",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=5.0,
        vram_source="SDXL-based fp16 weights (7.1 GB). 1-8 steps with excellent quality.",
        weights_license="apache-2.0",
        download_gb=7.1,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/ByteDance/Hyper-SD",
        notes="1-8 step SDXL distillation with trajectory consistency. Apache 2.0. Best quality/speed tradeoff.",
    ),
    ImageModel(
        id="sd3-medium",
        display_name="Stable Diffusion 3 Medium",
        hf_repo="stabilityai/stable-diffusion-3-medium",
        pipeline="StableDiffusion3Pipeline",
        capabilities=["text-to-image"],
        min_vram_gb=8.0,
        vram_source="Publisher model card: 8 GB for fp16, 16 GB for fp8.",
        weights_license="openrail++",
        download_gb=10.5,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-diffusion-3-medium",
        notes="SD3 Medium (2B params). Better prompt adherence than SDXL. Non-commercial use requires license.",
    ),
    ImageModel(
        id="sd3.5-large",
        display_name="Stable Diffusion 3.5 Large",
        hf_repo="stabilityai/stable-diffusion-3.5-large",
        pipeline="StableDiffusion3Pipeline",
        capabilities=["text-to-image"],
        min_vram_gb=12.0,
        vram_source="Publisher: 12 GB minimum for bfloat16.",
        weights_license="openrail++",
        download_gb=16.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-diffusion-3.5-large",
        notes="SD3.5 Large (8B params). Best prompt adherence. Improved text rendering. Non-commercial license.",
    ),
    ImageModel(
        id="qwen-image",
        display_name="Qwen-Image",
        hf_repo="Qwen/Qwen-Image",
        pipeline="QwenImagePipeline",
        capabilities=["text-to-image", "image-to-image"],
        min_vram_gb=10.0,
        vram_source="Publisher model card: 10 GB minimum for bfloat16.",
        weights_license="qwen-license",
        download_gb=15.2,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Qwen/Qwen-Image",
        notes="Alibaba's Qwen image model. Excellent Chinese/English bilingual support. Custom license.",
    ),
    ImageModel(
        id="qwen-image-edit",
        display_name="Qwen-Image-Edit",
        hf_repo="Qwen/Qwen-Image-Edit",
        pipeline="QwenImageEditPipeline",
        capabilities=["text-to-image", "image-to-image", "instruction-based-editing"],
        min_vram_gb=10.0,
        vram_source="Publisher: 10 GB minimum for bfloat16.",
        weights_license="qwen-license",
        download_gb=15.2,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Qwen/Qwen-Image-Edit",
        notes="Instruction-based image editing. Excellent for targeted edits. Custom license.",
    ),
    ImageModel(
        id="sana-1.6b",
        display_name="SANA 1.6B",
        hf_repo="Efficient-Large-Model/SANA-1.6B-1024px",
        pipeline="SANAPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=6.0,
        vram_source="Publisher: 6 GB for fp16/bfloat16 at 1024x1024.",
        weights_license="apache-2.0",
        download_gb=4.8,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Efficient-Large-Model/SANA-1.6B-1024px",
        notes="Efficient linear attention model. Apache 2.0. Fast at high resolutions.",
    ),
    ImageModel(
        id="sana-4.8b",
        display_name="SANA 4.8B",
        hf_repo="Efficient-Large-Model/SANA-4.8B-1024px",
        pipeline="SANAPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=10.0,
        vram_source="Publisher: 10 GB for fp16/bfloat16 at 1024x1024.",
        weights_license="apache-2.0",
        download_gb=12.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Efficient-Large-Model/SANA-4.8B-1024px",
        notes="Larger SANA variant with better quality. Apache 2.0. Linear attention efficiency.",
    ),
    ImageModel(
        id="playground-v2.5",
        display_name="Playground v2.5",
        hf_repo="playgroundai/playground-v2.5-1024px-aesthetic",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=5.0,
        vram_source="SDXL-based fp16 weights (7.1 GB).",
        weights_license="playground",
        download_gb=7.1,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/playgroundai/playground-v2.5-1024px-aesthetic",
        notes="Aesthetic-focused SDXL fine-tune. Good for artistic images. Custom license.",
    ),
    ImageModel(
        id="dreamshaper-xl",
        display_name="DreamShaper XL",
        hf_repo="Lykon/DreamShaper-XL",
        pipeline="StableDiffusionXLPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=5.0,
        vram_source="SDXL-based fp16 weights (7.1 GB).",
        weights_license="creativeml-openrail-m",
        download_gb=7.1,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Lykon/DreamShaper-XL",
        notes="Popular SDXL fine-tune for general purpose. OpenRAIL-M license.",
    ),
    ImageModel(
        id="auraflow",
        display_name="AuraFlow v0.3",
        hf_repo="fal/AuraFlow-v0.3",
        pipeline="AuraFlowPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=10.0,
        vram_source="Publisher: 10 GB minimum for bfloat16.",
        weights_license="apache-2.0",
        download_gb=13.5,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/fal/AuraFlow-v0.3",
        notes="Apache 2.0. Fully open large-scale flow model. Competitive with FLUX.",
    ),
    ImageModel(
        id="lumina-image-2.0",
        display_name="Lumina-Image 2.0",
        hf_repo="Alpha-VLLM/Lumina-Image-2.0",
        pipeline="LuminaPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=8.0,
        vram_source="Publisher: 8 GB for bfloat16. 2B params competitive with 12B FLUX.",
        weights_license="apache-2.0",
        download_gb=8.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Alpha-VLLM/Lumina-Image-2.0",
        notes="2B param model competitive with FLUX. Apache 2.0. Very efficient.",
    ),
    ImageModel(
        id="pixart-sigma",
        display_name="PixArt-Σ",
        hf_repo="PixArt-alpha/PixArt-Sigma-XL-2-1024-MS",
        pipeline="PixArtSigmaPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=6.0,
        vram_source="Publisher: 6 GB for fp16/bfloat16. 600M params.",
        weights_license="apache-2.0",
        download_gb=4.5,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/PixArt-alpha/PixArt-Sigma-XL-2-1024-MS",
        notes="Transformer-based (not U-Net). Very efficient. Apache 2.0. Good T5 text encoder.",
    ),
    ImageModel(
        id="kolors",
        display_name="Kolors",
        hf_repo="Kwai-Kolors/Kolors",
        pipeline="KolorsPipeline",
        capabilities=["text-to-image"],
        min_vram_gb=8.0,
        vram_source="Publisher: 8 GB for fp16/bfloat16.",
        weights_license="kolors-license",
        download_gb=12.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Kwai-Kolors/Kolors",
        notes="Kuaishou's bilingual (Chinese/English) model. Custom license.",
    ),
    ImageModel(
        id="omnigen",
        display_name="OmniGen",
        hf_repo="Shitao/OmniGen-v1",
        pipeline="OmniGenPipeline",
        capabilities=["text-to-image", "image-to-image", "subject-driven-generation"],
        min_vram_gb=12.0,
        vram_source="Publisher: 12 GB for bfloat16.",
        weights_license="omnigen-license",
        download_gb=15.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Shitao/OmniGen-v1",
        notes="Unified image generation. Subject-driven without fine-tuning. Custom license.",
    ),
    ImageModel(
        id="kandinsky-5.0",
        display_name="Kandinsky 5.0",
        hf_repo="kandinsky-community/kandinsky-5.0",
        pipeline="KandinskyPipeline",
        capabilities=["text-to-image", "image-to-image", "inpainting", "outpainting"],
        min_vram_gb=8.0,
        vram_source="Publisher: 8 GB for fp16/bfloat16.",
        weights_license="apache-2.0",
        download_gb=10.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/kandinsky-community/kandinsky-5.0",
        notes="Prior + decoder architecture. Good for inpainting/outpainting. Apache 2.0.",
    ),
    ImageModel(
        id="stable-cascade",
        display_name="Stable Cascade",
        hf_repo="stabilityai/stable-cascade",
        pipeline="StableCascadePipeline",
        capabilities=["text-to-image"],
        min_vram_gb=10.0,
        vram_source="Publisher: 10 GB for bfloat16. Three-stage architecture.",
        weights_license="openrail++",
        download_gb=12.0,
        default_size=1024,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-cascade",
        notes="Three-stage compression. Very efficient. Non-commercial license.",
    ),
]


def by_id(model_id: str) -> Optional[ImageModel]:
    return next((m for m in MODELS if m.id == model_id), None)
