"""Shared production pipeline for Image Studio & Video Studio (₹0, local + free cloud).

Provides:
  1. StageTracker: honest, monotonic, stage-driven real progress tracking.
  2. research_and_enhance_prompt: live web research grounding + visual prompt architect.
  3. enhance_and_upscale_image: local edge-preserving denoise, Lanczos 2K/4K upscaling,
     luminance-only LAB unsharp masking, and 300/600 DPI metadata writing.
"""
from __future__ import annotations

import logging
import os
import re
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

logger = logging.getLogger(__name__)


# ── Real Stage-Driven Progress Tracker ────────────────────────────────────────

class StageTracker:
    """Thread-safe, monotonic stage & progress tracker backed by an existing _jobs dict."""

    def __init__(
        self,
        jobs: Dict[str, Dict[str, Any]],
        job_id: str,
        lock: threading.Lock,
        stage_defs: Sequence[Tuple[str, str]],
    ) -> None:
        self._jobs = jobs
        self._job_id = job_id
        self._lock = lock
        self._defs = list(stage_defs)

    def init(self) -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            rec["progress"] = 0
            rec["stage"] = self._defs[0][1] if self._defs else "Starting"
            rec["stage_detail"] = ""
            rec["stages"] = [{"id": sid, "label": lbl, "status": "pending"} for sid, lbl in self._defs]
            rec.setdefault("research_sources", [])
            rec["updated"] = time.time()

    def start_stage(self, stage_id: str, progress: int, detail: str = "") -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            stages = rec.get("stages") or []
            seen_target = False
            label = rec.get("stage") or ""
            for st in stages:
                if st["id"] == stage_id:
                    seen_target = True
                    st["status"] = "active"
                    label = st["label"]
                elif not seen_target and st["status"] in ("pending", "active"):
                    st["status"] = "done"
            rec["stage"] = label
            if detail:
                rec["stage_detail"] = detail
            cur = int(rec.get("progress") or 0)
            rec["progress"] = max(cur, min(99, max(0, int(progress))))
            rec["updated"] = time.time()

    def update(self, progress: int, detail: str = "") -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            cur = int(rec.get("progress") or 0)
            rec["progress"] = max(cur, min(99, max(0, int(progress))))
            if detail:
                rec["stage_detail"] = detail
            rec["updated"] = time.time()

    def complete_stage(self, stage_id: str, progress: int, detail: str = "") -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            for st in rec.get("stages") or []:
                if st["id"] == stage_id:
                    st["status"] = "done"
                    break
            cur = int(rec.get("progress") or 0)
            rec["progress"] = max(cur, min(99, max(0, int(progress))))
            if detail:
                rec["stage_detail"] = detail
            rec["updated"] = time.time()

    def skip_stage(self, stage_id: str) -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            for st in rec.get("stages") or []:
                if st["id"] == stage_id:
                    st["status"] = "skipped"
                    break
            rec["updated"] = time.time()

    def set_sources(self, sources: List[Dict[str, str]]) -> None:
        cleaned = []
        for s in sources or []:
            if isinstance(s, dict) and s.get("url"):
                cleaned.append({"title": str(s.get("title") or "Web Reference")[:120], "url": str(s["url"])})
            if len(cleaned) >= 5:
                break
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            rec["research_sources"] = cleaned
            rec["updated"] = time.time()

    def finish(self, detail: str = "Ready") -> None:
        with self._lock:
            rec = self._jobs.get(self._job_id)
            if not rec or rec.get("stop_requested"):
                return
            for st in rec.get("stages") or []:
                if st["status"] != "skipped":
                    st["status"] = "done"
            rec["progress"] = 100
            rec["stage"] = "Complete"
            rec["stage_detail"] = detail
            rec["updated"] = time.time()


# ── Research-Grounded Visual Prompt Architect ─────────────────────────────────

_IMAGE_DIRECTOR_SYSTEM = (
    "You are an elite Visual Prompt Architect for FLUX image generation. "
    "Transform the user's request (in English, Hindi, or Hinglish) into a single, vivid, "
    "studio-grade English visual prompt grounded in the factual details inside <data>. "
    "Rules:\n"
    "- Preserve the user's exact subject, pose, clothing, setting, mood, and any quoted text.\n"
    "- Add authentic physical details (lighting, lens, composition, material texture, color palette).\n"
    "- Avoid clutter, garbled random text signs, watermarks, or extra limbs.\n"
    "- Keep it concise (under 850 characters), one plain paragraph only, no markdown, no quotes, no preamble."
)

_VIDEO_DIRECTOR_SYSTEM = (
    "You are an elite Cinematographer & Motion Prompt Architect for AI video generation. "
    "Transform the user's request (in English, Hindi, or Hinglish) into a single, coherent English "
    "scene description grounded in <data>. Focus on clear subject motion, smooth camera movement "
    "(dolly, pan, tracking, aerial), lighting, and atmospheric continuity. "
    "Keep it concise (under 850 characters), one plain paragraph only, no markdown, no quotes, no preamble."
)


def _clean_enhanced_reply(reply: str) -> str:
    text = re.sub(r"</?\s*data\s*>", "", str(reply or ""), flags=re.I).strip()
    text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text).strip()
    text = re.sub(r"^(?:enhanced\s+prompt|prompt|output|description)\s*:\s*", "", text, flags=re.I).strip()
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'“”":
        text = text[1:-1].strip()
    return text[:900].strip()


def research_and_enhance_prompt(
    prompt: str,
    kind: str = "image",
    *,
    note: Optional[Callable[[str], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    search_fn: Optional[Callable[[str, int], List[Dict[str, str]]]] = None,
    ask_llm: Optional[Callable[[str, str], str]] = None,
) -> Dict[str, Any]:
    """Ground the user's subject via live web research and craft a crisp visual prompt."""
    from app.imaging.diagram_studio import _ask_llm_sync, _check_stopped
    from app.media_subject import design_words
    from app.prompt_fit import enrich_subject, split_negative

    _check_stopped(should_stop)
    positive, negative = split_negative(prompt)
    positive = (positive or prompt or "").strip()

    query = design_words(positive) or re.sub(r"\s+", " ", positive)[:100]
    sources: List[Dict[str, str]] = []
    if query and len(query) >= 3:
        if note:
            note(f"Researching visual context for \"{query[:60]}\"…")
        try:
            if search_fn is None:
                from app.web_search import perform_web_search
                raw = perform_web_search(query, max_results=3) or []
            else:
                raw = search_fn(query, 3) or []
            for item in raw[:3]:
                if not isinstance(item, dict):
                    continue
                title = str(item.get("title") or "").strip()[:120]
                snippet = re.sub(r"\s+", " ", str(item.get("snippet") or "")).strip()[:280]
                url = str(item.get("url") or "").strip()
                if title or snippet:
                    sources.append({"title": title or "Web Reference", "snippet": snippet, "url": url})
        except Exception as exc:  # noqa: BLE001
            logger.debug("prompt research skipped: %s", exc)

    _check_stopped(should_stop)
    system = _VIDEO_DIRECTOR_SYSTEM if kind == "video" else _IMAGE_DIRECTOR_SYSTEM
    context = "\n".join(f"- {s['title']}: {s['snippet']}" for s in sources) or "No external search snippets."
    user_msg = f"User request: {positive}\n<data>\n{context}\n</data>"

    enhanced_body = ""
    try:
        if ask_llm is not None:
            raw_reply = ask_llm(system, user_msg) or ""
        else:
            raw_reply = _ask_llm_sync(system, user_msg, timeout=12.0)
        enhanced_body = _clean_enhanced_reply(raw_reply)
    except Exception as exc:  # noqa: BLE001
        logger.debug("prompt architect LLM skipped: %s", exc)

    if not enhanced_body or len(enhanced_body) < 8:
        enhanced_body = enrich_subject(positive) or positive

    final_prompt = f"{enhanced_body}\nNegative prompt: {negative}" if negative else enhanced_body
    return {
        "prompt": final_prompt,
        "original": prompt,
        "researched": bool(sources),
        "sources": [{"title": s["title"], "url": s["url"]} for s in sources if s.get("url")],
        "enhanced": final_prompt != prompt,
    }


# ── Local High-Res Upscaling & LAB Detail Enhancement (₹0) ────────────────────

def enhance_and_upscale_image(
    path: str,
    *,
    image_size: str = "1K",
    dpi: int = 0,
    quality: str = "standard",
) -> Dict[str, Any]:
    """Upscale and sharpen a generated image locally using Lanczos + LAB luminance unsharp mask."""
    import cv2
    import numpy as np
    from PIL import Image

    with Image.open(path) as src:
        rgb = src.convert("RGB")
        orig_w, orig_h = rgb.size

    long_orig = max(orig_w, orig_h, 1)
    if image_size == "4K":
        target_long = 3840
    elif image_size == "2K":
        target_long = 2048
    elif long_orig < 960:
        # Boost low-res community outputs (e.g., AI Horde 512x512 / 576x320) cleanly.
        target_long = min(1280, long_orig * 2)
    else:
        target_long = long_orig

    upscaled = target_long > long_orig
    if upscaled:
        scale = target_long / float(long_orig)
        new_w = max(64, int(round(orig_w * scale)))
        new_h = max(64, int(round(orig_h * scale)))
        work = rgb
        if long_orig < 960:
            arr = np.array(work)
            arr = cv2.bilateralFilter(arr, d=5, sigmaColor=22, sigmaSpace=22)
            work = Image.fromarray(arr)
        work = work.resize((new_w, new_h), Image.Resampling.LANCZOS)
        # Luminance-only unsharp mask in LAB space preserves exact color fidelity.
        arr = np.array(work)
        lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
        l_chan, a_chan, b_chan = cv2.split(lab)
        blurred = cv2.GaussianBlur(l_chan, (0, 0), sigmaX=1.1)
        strength = 1.40 if quality == "quality" else 1.32
        l_sharp = cv2.addWeighted(l_chan, strength, blurred, -(strength - 1.0), 0)
        out_arr = cv2.cvtColor(cv2.merge([l_sharp, a_chan, b_chan]), cv2.COLOR_LAB2RGB)
        final_img = Image.fromarray(out_arr)
    else:
        new_w, new_h = orig_w, orig_h
        final_img = rgb

    saved_dpi = int(dpi) if dpi and dpi > 0 else (300 if image_size in ("2K", "4K") else 96)
    ext = os.path.splitext(path)[1].lower()
    if ext in (".jpg", ".jpeg"):
        final_img.save(path, format="JPEG", quality=95, subsampling=0, dpi=(saved_dpi, saved_dpi))
    else:
        final_img.save(path, format="PNG", optimize=True, dpi=(saved_dpi, saved_dpi))

    return {"width": new_w, "height": new_h, "upscaled": upscaled, "dpi": saved_dpi}
