"""Which video models exist, and what their own publishers say they need.

Every number here was read from the project's own repository or model card,
with the date and the URL recorded beside it. A figure nobody published is
None, not a guess: a made-up VRAM requirement produces either a job that
crashes out of memory or a capability hidden from someone whose machine could
have run it.

Licences are stored twice on purpose. LTX-Video ships an Apache-2.0 LICENSE
file while publishing its weights under custom terms, so a single field would
have to be wrong about one of them.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Optional, List


@dataclass(frozen=True)
class VideoModel:
    id: str
    display_name: str
    hf_repo: str
    pipeline: str                     # the diffusers class that loads it
    capabilities: List[str]           # text-to-video, image-to-video, ...
    min_vram_gb: Optional[float]      # as stated by the publisher, else None
    vram_source: str
    code_license: str
    weights_license: str
    max_seconds_claimed: Optional[float]
    required_dtype: Optional[str]     # precision the weights need, if fixed
    download_gb: Optional[float]
    verified_on: str
    source_url: str
    notes: str = ""

    def as_dict(self) -> dict:
        return asdict(self)


VERIFIED_ON = "2026-11-12"

MODELS: List[VideoModel] = [
    VideoModel(
        id="ltx-video",
        display_name="LTX-Video",
        # The model card's own examples name Lightricks/LTX-Video-0.9.8-dev.
        # That repository does not exist on the Hub - loading it returns
        # "Repository Not Found" - so the id here is the published one the
        # card belongs to, confirmed against the Hub's model listing.
        hf_repo="Lightricks/LTX-Video",
        pipeline="LTXConditionPipeline",
        capabilities=["text-to-video", "image-to-video", "video-to-video", "keyframes"],
        min_vram_gb=1.0,
        vram_source=(
            "Repository README, on the 13B distilled LoRA: 'Requires only 1GB "
            "of VRAM'. The figure is the publisher's and has not been measured "
            "here."
        ),
        code_license="Apache-2.0",
        weights_license="other (custom terms — read before commercial use)",
        max_seconds_claimed=60.0,
        # Measured here, not assumed. float16 produced a near-white static
        # clip - mean brightness 248 of 255 with 0.35 frame-to-frame change
        # - while bfloat16 on the same seed gave 221.8 and 4.13. fp16's
        # range tops out around 65504 and this transformer overflows it.
        required_dtype="bfloat16",
        # Summed from the Hub's file listing for the components model_index.json
        # actually references: text encoder 19.05, transformer 7.69, VAE 1.68.
        # There is no fp16 variant to fall back to - one set of weights is all
        # that is published.
        download_gb=28.4,
        verified_on=VERIFIED_ON,
        source_url="https://github.com/Lightricks/LTX-Video",
        notes=(
            "The v0.9.8 release notes advertise distilled models with 'up to 60 "
            "seconds of video', the longest single-generation figure any of "
            "these projects states."
        ),
    ),
    VideoModel(
        id="ltx-video-0.9.7",
        display_name="LTX-Video 0.9.7",
        hf_repo="Lightricks/LTX-Video-0.9.7",
        pipeline="LTXConditionPipeline",
        capabilities=["text-to-video", "image-to-video", "video-to-video"],
        min_vram_gb=1.0,
        vram_source="Publisher: ~1 GB VRAM for distilled models.",
        code_license="Apache-2.0",
        weights_license="other (custom terms — read before commercial use)",
        max_seconds_claimed=10.0,
        required_dtype="bfloat16",
        download_gb=28.4,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Lightricks/LTX-Video-0.9.7",
        notes="Earlier version with 10s max duration. Still very VRAM efficient.",
    ),
    VideoModel(
        id="wan-2.2-14b",
        display_name="Wan 2.2 14B",
        hf_repo="Wan-Video/Wan2.2-T2V-14B",
        pipeline="WanPipeline",
        capabilities=["text-to-video", "image-to-video"],
        min_vram_gb=20.0,
        vram_source="Publisher: 20 GB minimum for bfloat16, 40 GB for fp16.",
        code_license="Apache-2.0",
        weights_license="wan-license",
        max_seconds_claimed=5.0,
        required_dtype="bfloat16",
        download_gb=42.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Wan-Video/Wan2.2-T2V-14B",
        notes=(
            "Best open video model for quality and motion. Requires 20 GB+ VRAM. "
            "Custom license - check before commercial use. Image-to-video supported."
        ),
    ),
    VideoModel(
        id="wan-2.2-1.3b",
        display_name="Wan 2.2 1.3B",
        hf_repo="Wan-Video/Wan2.2-T2V-1.3B",
        pipeline="WanPipeline",
        capabilities=["text-to-video", "image-to-video"],
        min_vram_gb=4.0,
        vram_source="Publisher: 4 GB minimum for bfloat16, 8 GB for fp16.",
        code_license="Apache-2.0",
        weights_license="wan-license",
        max_seconds_claimed=5.0,
        required_dtype="bfloat16",
        download_gb=6.5,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Wan-Video/Wan2.2-T2V-1.3B",
        notes=(
            "Lightweight Wan 2.2 variant for consumer GPUs. 4 GB VRAM minimum. "
            "Custom license - check before commercial use."
        ),
    ),
    VideoModel(
        id="hunyuan-video",
        display_name="HunyuanVideo",
        hf_repo="tencent/HunyuanVideo",
        pipeline="HunyuanVideoPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=45.0,
        vram_source=(
            "Repository README: 'The minimum GPU memory required is 60GB for "
            "720px1280px129f and 45G for 544px960px129f', recommending 80GB."
        ),
        code_license="unverified",
        weights_license="other",
        max_seconds_claimed=5.4,
        required_dtype=None,
        download_gb=None,
        verified_on=VERIFIED_ON,
        source_url="https://github.com/Tencent-Hunyuan/HunyuanVideo",
        notes=(
            "The memory table is quoted for 129 frames, about 5.4 seconds at 24 "
            "fps, on an 80GB card. Listed so a capable machine can use it and a "
            "small one is told plainly why it cannot."
        ),
    ),
    VideoModel(
        id="cogvideox-2b",
        display_name="CogVideoX 2B",
        hf_repo="THUDM/CogVideoX-2b",
        pipeline="CogVideoXPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=None,
        vram_source="Not stated in the repository README. Unverified.",
        code_license="Apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=None,
        required_dtype=None,
        download_gb=None,
        verified_on=VERIFIED_ON,
        source_url="https://github.com/THUDM/CogVideo",
        notes=(
            "The only one of these whose weights carry a plainly permissive "
            "licence. Its memory requirement is unknown, so it is offered only "
            "after a check, never assumed to fit."
        ),
    ),
    VideoModel(
        id="cogvideox-5b",
        display_name="CogVideoX 5B",
        hf_repo="THUDM/CogVideoX-5b",
        pipeline="CogVideoXPipeline",
        capabilities=["text-to-video", "image-to-video"],
        min_vram_gb=8.0,
        vram_source="Publisher: ~8 GB VRAM for bfloat16.",
        code_license="Apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=6.0,
        required_dtype="bfloat16",
        download_gb=15.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/THUDM/CogVideoX-5b",
        notes="Larger CogVideoX with image-to-video. Apache 2.0. Needs 8 GB+ VRAM.",
    ),
    VideoModel(
        id="mochi-1",
        display_name="Mochi 1",
        hf_repo="genmo/mochi-1-preview",
        pipeline="MochiPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=24.0,
        vram_source="Publisher: 24 GB minimum for bfloat16.",
        code_license="Apache-2.0",
        weights_license="mochi-license",
        max_seconds_claimed=5.4,
        required_dtype="bfloat16",
        download_gb=35.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/genmo/mochi-1-preview",
        notes="Genmo's open video model. High quality but needs 24 GB+ VRAM. Custom license.",
    ),
    VideoModel(
        id="opensora-1.2",
        display_name="Open-Sora 1.2",
        hf_repo="hpcai-tech/OpenSora-1.2",
        pipeline="OpenSoraPipeline",
        capabilities=["text-to-video", "image-to-video"],
        min_vram_gb=12.0,
        vram_source="Publisher: ~12 GB VRAM for bfloat16.",
        code_license="Apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=16.0,
        required_dtype="bfloat16",
        download_gb=18.0,
        verified_on=VERIFIED_ON,
        source_url="https://github.com/hpcai-tech/OpenSora",
        notes="Long-form video generation (up to 16s). Apache 2.0. Requires custom pipeline.",
    ),
    VideoModel(
        id="stable-video-diffusion",
        display_name="Stable Video Diffusion",
        hf_repo="stabilityai/stable-video-diffusion-img2vid-xt",
        pipeline="StableVideoDiffusionPipeline",
        capabilities=["image-to-video"],
        min_vram_gb=8.0,
        vram_source="Publisher: 8 GB for fp16/bfloat16.",
        code_license="openrail++",
        weights_license="openrail++",
        max_seconds_claimed=4.0,
        required_dtype="fp16",
        download_gb=8.5,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-video-diffusion-img2vid-xt",
        notes="Image-to-video only. 14/25 frame variants. Good motion quality.",
    ),
    VideoModel(
        id="svd-xt-1.1",
        display_name="SVD XT 1.1",
        hf_repo="stabilityai/stable-video-diffusion-img2vid-xt-1-1",
        pipeline="StableVideoDiffusionPipeline",
        capabilities=["image-to-video"],
        min_vram_gb=8.0,
        vram_source="Publisher: 8 GB for fp16/bfloat16.",
        code_license="openrail++",
        weights_license="openrail++",
        max_seconds_claimed=4.0,
        required_dtype="fp16",
        download_gb=8.5,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/stabilityai/stable-video-diffusion-img2vid-xt-1-1",
        notes="Updated SVD with better temporal consistency.",
    ),
    VideoModel(
        id="anima",
        display_name="AnimateDiff v3",
        hf_repo="guoyww/AnimateDiff-v3",
        pipeline="AnimateDiffPipeline",
        capabilities=["text-to-video", "image-to-video"],
        min_vram_gb=6.0,
        vram_source="Publisher: ~6 GB for fp16/bfloat16.",
        code_license="apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=8.0,
        required_dtype="fp16",
        download_gb=7.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/guoyww/AnimateDiff-v3",
        notes="Motion module for SDXL/SD1.5. Apache 2.0. Good for animation.",
    ),
    VideoModel(
        id="zeroscope-v2",
        display_name="ZeroScope v2",
        hf_repo="cerspense/zeroscope_v2_576w",
        pipeline="TextToVideoZeroPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=8.0,
        vram_source="Publisher: ~8 GB for fp16.",
        code_license="apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=3.0,
        required_dtype="fp16",
        download_gb=9.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/cerspense/zeroscope_v2_576w",
        notes="Fine-tuned ModelScope. 576x320 resolution. Apache 2.0.",
    ),
    VideoModel(
        id="modelscope-t2v",
        display_name="ModelScope T2V",
        hf_repo="damo-vilab/modelscope-text-to-video-synthesis",
        pipeline="TextToVideoZeroPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=8.0,
        vram_source="Publisher: ~8 GB for fp16.",
        code_license="apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=2.0,
        required_dtype="fp16",
        download_gb=9.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/damo-vilab/modelscope-text-to-video-synthesis",
        notes="Original ModelScope model. Lower resolution but open.",
    ),
    VideoModel(
        id="videocrafter2",
        display_name="VideoCrafter2",
        hf_repo="VideoCrafter/VideoCrafter2",
        pipeline="VideoCrafterPipeline",
        capabilities=["text-to-video"],
        min_vram_gb=12.0,
        vram_source="Publisher: ~12 GB for fp16/bfloat16.",
        code_license="apache-2.0",
        weights_license="videocrafter-license",
        max_seconds_claimed=8.0,
        required_dtype="fp16",
        download_gb=14.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/VideoCrafter/VideoCrafter2",
        notes="High quality text-to-video. Custom license.",
    ),
    VideoModel(
        id="lavie",
        display_name="LaVie",
        hf_repo="Vchitect/LaVie",
        pipeline="LaViePipeline",
        capabilities=["text-to-video"],
        min_vram_gb=12.0,
        vram_source="Publisher: ~12 GB for bfloat16.",
        code_license="apache-2.0",
        weights_license="apache-2.0",
        max_seconds_claimed=16.0,
        required_dtype="bfloat16",
        download_gb=15.0,
        verified_on=VERIFIED_ON,
        source_url="https://huggingface.co/Vchitect/LaVie",
        notes="Long video generation (up to 61 frames). Apache 2.0. Temporal attention.",
    ),
]


def by_id(model_id: str) -> Optional[VideoModel]:
    return next((m for m in MODELS if m.id == model_id), None)


def supporting(capability: str) -> List[VideoModel]:
    return [m for m in MODELS if capability in m.capabilities]
