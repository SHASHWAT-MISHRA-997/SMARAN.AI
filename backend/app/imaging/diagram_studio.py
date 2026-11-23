"""Publication-grade vector diagram & academic figure studio (₹0, zero-typo SVG + 300/600 DPI PNG).

Diffusion models consistently garble labels, equations, and schematic arrows.
When a prompt asks for a research figure, architecture diagram, flowchart,
comparison matrix, cycle, or data chart, this module:
  1. Grounds domain terms via live web search (ArXiv / Wikipedia / DDG).
  2. Plans a structured JSON diagram specification (via LLM or deterministic parser).
  3. Renders clean, XML-escaped, collision-free publication SVG.
  4. Rasterizes the SVG via PyMuPDF into crisp 150/300/600 DPI PNG with exact DPI metadata,
     while keeping the companion .svg file alongside it.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
import textwrap
import threading
from typing import Any, Callable, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape as _xml_escape

logger = logging.getLogger(__name__)

# ── Intent Detection ──────────────────────────────────────────────────────────

_EXPLICIT_DIAGRAM_RE = re.compile(
    r"\b("
    r"architecture\s+diagram|system\s+architecture|block\s+diagram|model\s+architecture|"
    r"flow\s*chart|pipeline\s+diagram|workflow\s+diagram|sequence\s+diagram|"
    r"research\s+figure|academic\s+figure|scientific\s+figure|journal\s+figure|"
    r"paper\s+figure|publication\s+figure|ieee\s+figure|figure\s+\d+|"
    r"bar\s+chart|line\s+chart|comparison\s+(?:chart|table|diagram|matrix)|"
    r"infographic|schematic|timeline\s+diagram|lifecycle\s+diagram|"
    r"methodology\s+diagram|neural\s+network\s+diagram|transformer\s+architecture|"
    r"mind\s*map|system\s+design\s+diagram|(?:300|600)\s*dpi"
    r")\b",
    re.IGNORECASE,
)

_GENERAL_DIAGRAM_RE = re.compile(
    r"\b(diagram|flowchart|flow\s*chart|chart|schematic|mind\s*map|roadmap|methodology|pipeline)\b",
    re.IGNORECASE,
)

_PHOTO_OVERRIDE_RE = re.compile(
    r"\b(photorealistic|hyperrealistic|ultrarealistic|photograph|photo\s+of|cinematic\s+shot|"
    r"oil\s+painting|watercolour|watercolor|anime|sunset\s+photo|portrait\s+of|street\s+photography|"
    r"dslr|bokeh|8k\s+photo)\b",
    re.IGNORECASE,
)

_ACADEMIC_HINT_RE = re.compile(
    r"\b(academic|research|journal|paper|ieee|springer|nature|elsevier|publication|thesis|300\s*dpi|600\s*dpi)\b",
    re.IGNORECASE,
)


def is_diagram_prompt(prompt: str) -> bool:
    """Return True when the prompt asks for a technical/academic diagram or chart."""
    text = (prompt or "").strip()
    if not text:
        return False
    if _EXPLICIT_DIAGRAM_RE.search(text):
        return True
    if _GENERAL_DIAGRAM_RE.search(text) and not _PHOTO_OVERRIDE_RE.search(text):
        return True
    return False


# ── Canvas & Colorblind-Safe Publication Palettes ─────────────────────────────

CANVAS_SIZES: Dict[str, Tuple[int, int]] = {
    "16:9": (1600, 900),
    "4:3": (1400, 1050),
    "1:1": (1200, 1200),
    "9:16": (900, 1600),
}

THEMES: Dict[str, Dict[str, Any]] = {
    "ieee": {
        "bg": "#ffffff",
        "surface": "#f8fafc",
        "header_bg": "#0f172a",
        "header_fg": "#ffffff",
        "header_sub": "#cbd5e1",
        "text": "#0f172a",
        "muted": "#475569",
        "border": "#cbd5e1",
        "arrow": "#334155",
        "lane_bg": "#f1f5f9",
        "lane_border": "#cbd5e1",
        "grid": "#e2e8f0",
        "accents": ["#1d4ed8", "#0f766e", "#7c3aed", "#b45309", "#be123c", "#0369a1"],
        "fills": ["#eff6ff", "#f0fdfa", "#f5f3ff", "#fffbeb", "#fff1f2", "#f0f9ff"],
    },
    "nature": {
        "bg": "#ffffff",
        "surface": "#fafaf9",
        "header_bg": "#14532d",
        "header_fg": "#ffffff",
        "header_sub": "#bbf7d0",
        "text": "#1c1917",
        "muted": "#57534e",
        "border": "#d6d3d1",
        "arrow": "#3f6212",
        "lane_bg": "#f5f5f4",
        "lane_border": "#d6d3d1",
        "grid": "#e7e5e4",
        "accents": ["#15803d", "#0284c7", "#d97706", "#9333ea", "#e11d48", "#0d9488"],
        "fills": ["#f0fdf4", "#f0f9ff", "#fffbeb", "#faf5ff", "#fff1f2", "#f0fdfa"],
    },
    "slate": {
        "bg": "#f8fafc",
        "surface": "#ffffff",
        "header_bg": "#1e293b",
        "header_fg": "#f8fafc",
        "header_sub": "#94a3b8",
        "text": "#0f172a",
        "muted": "#475569",
        "border": "#cbd5e1",
        "arrow": "#475569",
        "lane_bg": "#f1f5f9",
        "lane_border": "#cbd5e1",
        "grid": "#e2e8f0",
        "accents": ["#4f46e5", "#0891b2", "#059669", "#d97706", "#db2777", "#2563eb"],
        "fills": ["#eef2ff", "#ecfeff", "#ecfdf5", "#fffbeb", "#fdf2f8", "#eff6ff"],
    },
    "dark": {
        "bg": "#0b1120",
        "surface": "#111827",
        "header_bg": "#1e293b",
        "header_fg": "#f8fafc",
        "header_sub": "#94a3b8",
        "text": "#f1f5f9",
        "muted": "#94a3b8",
        "border": "#334155",
        "arrow": "#93c5fd",
        "lane_bg": "#162032",
        "lane_border": "#334155",
        "grid": "#1e293b",
        "accents": ["#60a5fa", "#34d399", "#a78bfa", "#fbbf24", "#f472b6", "#38bdf8"],
        "fills": ["#172554", "#064e3b", "#2e1065", "#451a03", "#500724", "#0c4a6e"],
    },
}


# ── Helpers: Stop, Bounded LLM Call, Web Research ─────────────────────────────

def _check_stopped(should_stop: Optional[Callable[[], bool]]) -> None:
    if should_stop and should_stop():
        from app.cloud_media import CloudMediaError
        raise CloudMediaError("Stopped.", retryable=False)


def _ask_llm_sync(system: str, prompt: str, timeout: float = 15.0) -> str:
    """Invoke app.llm_text.ask inside a bounded daemon thread so callers never hang."""
    result: Dict[str, str] = {"text": ""}

    def _worker() -> None:
        loop = asyncio.new_event_loop()
        try:
            asyncio.set_event_loop(loop)
            from app import llm_text
            reply = loop.run_until_complete(asyncio.wait_for(llm_text.ask(system, prompt, task="writing"), timeout=max(2.0, timeout - 1.0)))
            result["text"] = str(reply or "")
        except Exception as exc:  # noqa: BLE001
            logger.debug("diagram LLM call skipped: %s", exc)
        finally:
            try:
                loop.close()
            except Exception:  # noqa: BLE001
                pass

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()
    thread.join(timeout=timeout)
    return result["text"]


_BOILERPLATE_RE = re.compile(
    r"\b(create|generate|make|draw|design|build|produce|render|please|can\s+you|"
    r"high[\s-]+resolution|publication[\s-]+grade|academic|research|journal|paper|"
    r"scientific|ieee|figure|diagram|flowchart|flow\s*chart|chart|infographic|"
    r"schematic|300\s*dpi|600\s*dpi|4k|2k|1k|ultra[\s-]+hd|with\s+labels|clean|clear)\b",
    re.IGNORECASE,
)


def _clean_research_query(prompt: str) -> str:
    stripped = _BOILERPLATE_RE.sub(" ", prompt or "")
    stripped = re.sub(r"[^\w\s\-+/]", " ", stripped)
    tokens = [t for t in stripped.split() if len(t) > 1 and t.lower() not in {"of", "for", "the", "and", "with", "in", "on", "to", "a", "an"}]
    if not tokens:
        from app.media_subject import design_words
        return design_words(prompt) or (prompt or "")[:120]
    return " ".join(tokens[:10])


def _research_topic(
    prompt: str,
    should_stop: Optional[Callable[[], bool]] = None,
    search_fn: Optional[Callable[[str, int], List[Dict[str, str]]]] = None,
) -> List[Dict[str, str]]:
    """Run live web search to ground technical terminology and avoid hallucinated labels."""
    _check_stopped(should_stop)
    query = _clean_research_query(prompt)
    if not query or len(query) < 3:
        return []
    try:
        if search_fn is None:
            from app.web_search import perform_web_search
            raw = perform_web_search(query, max_results=3) or []
        else:
            raw = search_fn(query, 3) or []
    except Exception as exc:  # noqa: BLE001
        logger.debug("diagram web search skipped: %s", exc)
        return []

    sources: List[Dict[str, str]] = []
    for item in raw[:4]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()[:140]
        snippet = re.sub(r"\s+", " ", str(item.get("snippet") or "")).strip()[:320]
        url = str(item.get("url") or "").strip()
        if title or snippet:
            sources.append({"title": title or "Web Reference", "snippet": snippet, "url": url})
    return sources


# ── Diagram Spec Planning & Sanitization ──────────────────────────────────────

_DIAGRAM_SYSTEM_PROMPT = (
    "You are an expert scientific illustrator and technical diagram architect. "
    "Convert the user's request and verified research context into a clean, concise, publication-ready JSON specification. "
    "Return ONLY valid JSON matching this schema:\n"
    "{\n"
    '  "layout": "architecture|flowchart|comparison|chart|cycle",\n'
    '  "title": "Concise title (max 70 chars)",\n'
    '  "subtitle": "Concise figure subtitle (max 110 chars)",\n'
    '  "theme": "ieee|nature|slate|dark",\n'
    '  "nodes": [{"id": "n1", "label": "Short title", "sublabel": "Concise detail", "group": "Stage/Layer", "kind": "input|process|model|decision|output"}],\n'
    '  "edges": [{"from": "n1", "to": "n2", "label": ""}],\n'
    '  "columns": [{"title": "Option A", "badge": "Tag", "items": [{"key": "Metric", "value": "Value"}]}],\n'
    '  "series": [{"label": "Item", "value": 85.0, "unit": "%"}],\n'
    '  "legend": ["Key takeaway"],\n'
    '  "footer": "Source or caption note"\n'
    "}\n"
    "Rules:\n"
    "- Spell every technical term accurately using the provided <data> research.\n"
    "- Keep node labels concise (2-5 words) and sublabels under 55 chars.\n"
    "- Use 4 to 8 nodes for architecture/flowchart, 2 to 4 columns for comparison, 4 to 6 nodes for cycle.\n"
    "- Use 'chart' ONLY when exact numbers exist in the prompt or research; NEVER fabricate numbers.\n"
    "- Output raw JSON only, no markdown commentary."
)


def _extract_json(text: str) -> Optional[Dict[str, Any]]:
    raw = (text or "").strip()
    if not raw:
        return None
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
    candidate = fenced.group(1) if fenced else raw
    start, end = candidate.find("{"), candidate.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(candidate[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        return None


def _detect_theme(prompt: str) -> str:
    low = (prompt or "").lower()
    if re.search(r"\b(dark\s+mode|dark\s+theme|night|cyber|neon)\b", low):
        return "dark"
    if re.search(r"\b(bio|biology|medical|clinical|cancer|cell|protein|gene|nature|ecology|plant)\b", low):
        return "nature"
    if re.search(r"\b(slate|modern|saas|product|business|startup)\b", low):
        return "slate"
    return "ieee"


_TITLE_PREFIX_RE = re.compile(
    r"^(?:"
    r"(?:please|can\s+you)\b\s*|"
    r"(?:create|generate|make|draw|design|build|produce|render)\b\s*|"
    r"(?:a|an|the)\b\s+|"
    r"\d+\s*dpi\b\s*|"
    r"(?:high[\s-]+resolution|publication[\s-]+grade|academic|research|scientific|journal|paper|ieee)\b\s*|"
    r"(?:architecture|system\s+architecture|block|pipeline|workflow|comparison|bar|line|pie|cycle|lifecycle)\b\s*|"
    r"(?:diagram|figure|chart|graph|plot|flowchart|flow\s*chart|infographic|schematic|table|matrix)\b\s*|"
    r"(?:of|for|on|about|comparing)\b\s+|"
    r"[:\-–—]+\s*"
    r")+",
    re.IGNORECASE,
)

_CHART_PREAMBLE_RE = re.compile(
    r"^(?:.*?\b(?:bar\s+chart|line\s+chart|pie\s+chart|chart|graph|plot|benchmark|"
    r"accuracy|scores?|metrics?|performance|comparing|comparison|results?)\b"
    r"(?:\s+(?:of|for|on|showing|in))?\s*)+",
    re.IGNORECASE,
)


def _truncate_words(text: str, max_len: int) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(s) <= max_len:
        return s
    cut = s[: max(1, max_len - 1)]
    if " " in cut and cut.rfind(" ") >= max_len // 2:
        cut = cut[: cut.rfind(" ")]
    return cut.rstrip(" ,;:-") + "…"


def _strip_prefix(text: str) -> str:
    s = re.sub(r"\s+", " ", (text or "").strip())
    for _ in range(3):
        nxt = _TITLE_PREFIX_RE.sub("", s).strip(" .,:;-")
        if nxt == s or not nxt:
            break
        s = nxt
    return s


def _extract_title(prompt: str) -> str:
    raw = re.sub(r"\s+", " ", (prompt or "").strip())
    # "Block diagram of an AMR navigation system: LiDAR, camera ..." - the
    # title is what comes before the colon; the parts after it are the boxes.
    if ":" in raw:
        head = _strip_prefix(raw.split(":", 1)[0])
        head = re.sub(r"^(?:an?|the)\s+", "", head, flags=re.I).strip(" .,-")
        meaningful = re.sub(r"\s+", " ", _BOILERPLATE_RE.sub(" ", re.sub(r"\b(architecture|block|system|process|overview)\b", " ", head, flags=re.I))).strip(" .,:;-")
        meaningful = re.sub(r"^(?:of|for|an?|the)\s+|\s+(?:of|for)$", "", meaningful, flags=re.I).strip()
        if len(meaningful) >= 4:
            head = _truncate_words(head, 68)
            return head[:1].upper() + head[1:]
    if any(sep in raw for sep in ("->", "→", "=>")):
        parts = [_strip_prefix(p) for p in re.split(r"->|→|=>", raw) if _strip_prefix(p)]
        if len(parts) >= 2:
            candidate = f"{parts[0]} → {parts[-1]} Architecture"
            if len(candidate) <= 68:
                return candidate[:1].upper() + candidate[1:]
            return _truncate_words(f"{parts[0]} → {parts[-1]}", 68)
    cleaned = _strip_prefix(raw)
    if len(cleaned) < 4:
        cleaned = _BOILERPLATE_RE.sub(" ", raw)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" .,:;-")
    if len(cleaned) < 4:
        cleaned = raw or "Technical Figure"
    cleaned = _truncate_words(cleaned, 68)
    return cleaned[:1].upper() + cleaned[1:] if cleaned else "Technical Figure"


def _extract_numeric_series(prompt: str) -> List[Dict[str, Any]]:
    """Extract explicit label-number pairs only when genuinely provided by the user."""
    series: List[Dict[str, Any]] = []
    pair_re = re.compile(
        r"([A-Za-z][A-Za-z0-9\s\-\+/\.]{0,60}?)\s*[:=\(]\s*(-?\d+(?:\.\d+)?)\s*(%|ms|s|x|GB|MB|dB)?\)?\s*$",
        re.I,
    )
    segments = [seg.strip() for seg in re.split(r"[,;\n]+", prompt or "") if seg.strip()]
    for idx, seg in enumerate(segments):
        m = pair_re.search(seg)
        if not m:
            continue
        raw_label = m.group(1).strip(" ,;-")
        if ":" in raw_label:
            raw_label = raw_label.rsplit(":", 1)[-1].strip()
        if idx == 0:
            stripped = _CHART_PREAMBLE_RE.sub("", raw_label).strip(" ,;:-")
            if stripped:
                raw_label = stripped
        raw_label = _strip_prefix(raw_label) or raw_label
        if re.fullmatch(r"(?:dpi|k|p|figure|fig|step)", raw_label, re.I):
            continue
        try:
            val = float(m.group(2))
        except ValueError:
            continue
        unit = (m.group(3) or "").strip()
        if raw_label and len(series) < 8:
            series.append({"label": _truncate_words(raw_label, 34), "value": val, "unit": unit})
    return series


class DiagramNeedsParts(ValueError):
    """The request names no parts to draw: said so, never filled with invented boxes."""


_LIST_SPLIT = re.compile(r"\s*(?:,|\band\b|&|/)\s*", re.I)
_CHAIN_SPLIT = re.compile(r"\s*(?:->|→|=>|⇒|;|\bthen\b|\bafter that\b|\bnext\b|\bfollowed by\b|,\s*then)\s*", re.I)
_FEED_SPLIT = re.compile(r"\s+(?:feeds?|feed into|go(?:es)? (?:into|to)|flows? (?:into|to)|passes? to|sends? (?:data )?to|are fed (?:into|to)|is fed (?:into|to)|enters?|into)\s+", re.I)


def _tidy_part(text: str) -> str:
    t = re.sub(r"^\s*(?:the|a|an|then|and|finally|first|next)\s+", "", text.strip(" .:-"), flags=re.I)
    t = re.sub(r"\s+", " ", t).strip(" .:-")
    return t[:1].upper() + t[1:] if t else ""


def user_parts(prompt: str) -> List[List[str]]:
    """The stages the person named, in order; a stage may hold several parts
    ("LiDAR, camera and IMU feed sensor fusion, then SLAM" ->
    [["LiDAR", "Camera", "IMU"], ["Sensor fusion"], ["SLAM"]]). [] when the
    request names no parts."""
    text = re.sub(r"\s+", " ", prompt or "").strip()
    if ":" in text:                                   # "Block diagram of X: A, B -> C"
        head, tail = text.split(":", 1)
        if len(tail.split()) >= 2:
            text = tail
    stages: List[List[str]] = []
    for chunk in _CHAIN_SPLIT.split(text):
        if not chunk.strip():
            continue
        for piece in _FEED_SPLIT.split(chunk):
            names = [_tidy_part(p) for p in _LIST_SPLIT.split(piece) if _tidy_part(p)]
            names = [n for n in names if 1 <= len(n.split()) <= 6]
            if names:
                stages.append(names[:5])
    return stages if sum(len(s) for s in stages) >= 3 and len(stages) >= 2 else []


def _fallback_plan(prompt: str, research: List[Dict[str, str]]) -> Dict[str, Any]:
    """Deterministic zero-LLM structured diagram planner."""
    text = re.sub(r"\s+", " ", (prompt or "").strip())
    low = text.lower()
    theme = _detect_theme(text)
    title = _extract_title(text)
    source_note = ""
    if research:
        titles = [r["title"].split("—")[0].strip()[:36] for r in research if r.get("title")]
        if titles:
            source_note = "Grounded via: " + " · ".join(titles[:2])

    # 1. Explicit numeric chart
    series = _extract_numeric_series(text)
    if len(series) >= 2 and re.search(r"\b(chart|graph|plot|benchmark|score|accuracy|metric|performance|comparison|compare)\b", low):
        first_pair = re.search(r"[A-Za-z0-9\-\+/]+\s*[:=\(]\s*-?\d+(?:\.\d+)?", text)
        prefix_text = text[: first_pair.start()].strip() if first_pair else ""
        # Keep descriptive subject before the first bar label
        first_lbl = series[0]["label"]
        if first_lbl and prefix_text.lower().endswith(first_lbl.lower()):
            prefix_text = prefix_text[: -len(first_lbl)].strip()
        chart_topic = _strip_prefix(prefix_text)
        if chart_topic:
            chart_topic = " ".join(w if any(c.isupper() for c in w) else w.capitalize() for w in chart_topic.split())
        chart_title = (
            f"{chart_topic} Comparison"
            if chart_topic and "compar" not in chart_topic.lower()
            else chart_topic or "Quantitative Comparison"
        )
        return {
            "layout": "chart",
            "title": _truncate_words(chart_title, 68),
            "subtitle": "Quantitative comparison from supplied metrics",
            "theme": theme,
            "series": series,
            "legend": [s["label"] for s in series[:4]],
            "footer": source_note or "Generated at vector precision · SMARAN.AI",
        }

    # 2. Comparison ("X vs Y")
    vs_match = re.search(r"\b([A-Za-z0-9][A-Za-z0-9\-\s]{1,48}?)\s+(?:vs\.?|versus)\s+([A-Za-z0-9][A-Za-z0-9\-\s]{1,48})", text, re.I)
    if vs_match or re.search(r"\b(comparison|compare|differences\s+between)\b", low):
        if vs_match:
            left_raw = _strip_prefix(vs_match.group(1))
            right_raw = re.sub(r"\s+(?:in|for|on|using|with|under|during|within)\s+.*$", "", vs_match.group(2), flags=re.I).strip()
            left = _truncate_words(left_raw or vs_match.group(1), 30)
            right = _truncate_words(_strip_prefix(right_raw) or right_raw, 30)
        else:
            left, right = "Approach A", "Approach B"
        # Only the two names: strengths or mechanisms are not invented here
        # (the planner model writes them when it answers).
        return {
            "layout": "comparison",
            "title": title,
            "subtitle": f"Side-by-side structural comparison: {left} vs {right}",
            "theme": theme,
            "columns": [
                {
                    "title": left,
                    "badge": "Option 1",
                    "items": [{"key": "Option", "value": left}],
                },
                {
                    "title": right,
                    "badge": "Option 2",
                    "items": [{"key": "Option", "value": right}],
                },
            ],
            "legend": [left, right],
            "footer": source_note or "Structured comparison figure · SMARAN.AI",
        }

    # 3. Cycle / Lifecycle
    if re.search(r"\b(cycle|lifecycle|life\s+cycle|loop|circular|iterative)\b", low):
        raw_parts = [p.strip() for p in re.split(r"->|→|=>|;|,", _clean_research_query(text)) if len(p.strip()) > 2]
        if len(raw_parts) < 3:
            raw_parts = [" · ".join(stage) for stage in user_parts(text)]
        if len(raw_parts) < 3:
            raise DiagramNeedsParts("Name the stages of the cycle, e.g. \"Plan -> Build -> Test -> Learn\".")
        nodes = []
        kinds = ["input", "process", "model", "decision", "output"]
        for i, part in enumerate(raw_parts[:6]):
            nodes.append({
                "id": f"c{i + 1}",
                "label": part[:30].title(),
                "sublabel": f"Phase {i + 1}",
                "group": "Cycle",
                "kind": kinds[i % len(kinds)],
            })
        edges = [{"from": nodes[i]["id"], "to": nodes[(i + 1) % len(nodes)]["id"], "label": ""} for i in range(len(nodes))]
        return {
            "layout": "cycle",
            "title": title,
            "subtitle": "Iterative continuous process cycle",
            "theme": theme,
            "nodes": nodes,
            "edges": edges,
            "legend": [n["label"] for n in nodes],
            "footer": source_note or "Vector cycle diagram · SMARAN.AI",
        }

    # 4. Flowchart
    if re.search(r"\b(flowchart|flow\s*chart|decision|workflow|algorithm)\b", low):
        steps = [s.strip(" .") for s in re.split(r"->|→|=>|;|\bthen\b", text, flags=re.I) if len(s.strip()) > 2]
        if len(steps) < 3:
            named = user_parts(text)
            steps = [" · ".join(stage) for stage in named]
        if len(steps) < 3:
            raise DiagramNeedsParts("Name the steps of the flowchart, e.g. \"Order arrives -> Check stock? -> Pick -> Pack -> Ship\".")
        nodes = []
        for idx, step in enumerate(steps[:6]):
            is_first = idx == 0
            is_last = idx == len(steps[:6]) - 1
            is_dec = ("?" in step) or (not is_first and not is_last and idx == len(steps[:6]) // 2)
            kind = "input" if is_first else "output" if is_last else "decision" if is_dec else "process"
            nodes.append({
                "id": f"f{idx + 1}",
                "label": step[:34],
                "sublabel": "Start" if is_first else "End" if is_last else ("Validate condition" if is_dec else f"Step {idx + 1}"),
                "group": "Workflow",
                "kind": kind,
            })
        edges = []
        for i in range(len(nodes) - 1):
            lbl = "Yes" if nodes[i]["kind"] == "decision" else ""
            edges.append({"from": nodes[i]["id"], "to": nodes[i + 1]["id"], "label": lbl})
        dec_idx = next((i for i, n in enumerate(nodes) if n["kind"] == "decision"), None)
        if dec_idx is not None and dec_idx > 0:
            edges.append({"from": nodes[dec_idx]["id"], "to": nodes[dec_idx - 1]["id"], "label": "No / Retry"})
        return {
            "layout": "flowchart",
            "title": title,
            "subtitle": "Decision and execution flow",
            "theme": theme,
            "nodes": nodes,
            "edges": edges,
            "legend": ["Start / Input", "Process", "Decision", "Output"],
            "footer": source_note or "Vector flowchart · SMARAN.AI",
        }

    # 5. Architecture / Methodology Pipeline (default)
    named = user_parts(text)
    if not named:
        raise DiagramNeedsParts("Name the blocks to draw, e.g. \"Sensors -> Sensor fusion -> SLAM -> Path planner -> Motor controller\".")
    nodes = []
    for i, stage in enumerate(named[:7]):
        first, last = i == 0, i == len(named[:7]) - 1
        if len(stage) > 1:
            # Several parts feeding the next block: one block that lists them.
            label, sub = ("Inputs" if first else "Stage %d" % (i + 1)), " · ".join(stage)
        else:
            label, sub = stage[0], ""
        nodes.append({
            "id": f"n{i + 1}",
            "label": label[:36],
            "sublabel": sub[:60],
            "group": "Input" if first else "Output" if last else "Processing",
            "kind": "input" if first else "output" if last else "process",
        })
    edges = [{"from": nodes[i]["id"], "to": nodes[i + 1]["id"], "label": ""} for i in range(len(nodes) - 1)]
    return {
        "layout": "architecture",
        "title": title,
        "subtitle": "Structured system & methodology architecture",
        "theme": theme,
        "nodes": nodes,
        "edges": edges,
        "legend": ["Input", "Processing", "Core Model", "Output"],
        "footer": source_note or "Vector architecture figure · SMARAN.AI",
    }


def _sanitize_spec(raw: Optional[Dict[str, Any]], prompt: str, research: List[Dict[str, str]]) -> Dict[str, Any]:
    has_plan = isinstance(raw, dict) and any(raw.get(k) for k in ("nodes", "columns", "series"))
    try:
        fallback = _fallback_plan(prompt, research)
    except DiagramNeedsParts:
        # The request names no parts, but the planner model drew up a figure:
        # its plan is used, with plain defaults around it.
        if not has_plan:
            raise
        fallback = {"layout": "architecture", "theme": _detect_theme(prompt), "title": _extract_title(prompt),
                    "subtitle": "", "footer": "Vector figure · SMARAN.AI", "legend": [], "nodes": [], "edges": []}
    if not isinstance(raw, dict):
        return fallback

    layout = str(raw.get("layout") or fallback["layout"]).strip().lower()
    if layout not in ("architecture", "flowchart", "comparison", "chart", "cycle"):
        layout = fallback["layout"]

    theme = str(raw.get("theme") or fallback["theme"]).strip().lower()
    if theme not in THEMES:
        theme = fallback["theme"]

    title = str(raw.get("title") or fallback["title"]).strip()[:80]
    subtitle = str(raw.get("subtitle") or fallback["subtitle"]).strip()[:120]
    footer = str(raw.get("footer") or fallback["footer"]).strip()[:120]
    legend = [str(x).strip()[:36] for x in (raw.get("legend") or fallback.get("legend") or []) if str(x).strip()][:6]

    spec: Dict[str, Any] = {
        "layout": layout,
        "title": title,
        "subtitle": subtitle,
        "theme": theme,
        "legend": legend,
        "footer": footer,
    }

    if layout == "chart":
        cleaned_series: List[Dict[str, Any]] = []
        for item in raw.get("series") or []:
            if not isinstance(item, dict):
                continue
            try:
                val = float(item.get("value"))
            except (TypeError, ValueError):
                continue
            lbl = str(item.get("label") or "").strip()[:30]
            if lbl:
                cleaned_series.append({"label": lbl, "value": val, "unit": str(item.get("unit") or "")[:8]})
        if len(cleaned_series) < 2:
            # Never invent numeric data when the LLM returned empty/bad series
            return fallback
        spec["series"] = cleaned_series[:10]
        return spec

    if layout == "comparison":
        cleaned_cols: List[Dict[str, Any]] = []
        for col in (raw.get("columns") or [])[:4]:
            if not isinstance(col, dict):
                continue
            ctitle = str(col.get("title") or "").strip()[:36]
            cbadge = str(col.get("badge") or "").strip()[:20]
            items = []
            for row in (col.get("items") or [])[:6]:
                if isinstance(row, dict):
                    k = str(row.get("key") or "").strip()[:28]
                    v = str(row.get("value") or "").strip()[:80]
                    if k or v:
                        items.append({"key": k or "Detail", "value": v or "-"})
            if ctitle and items:
                cleaned_cols.append({"title": ctitle, "badge": cbadge, "items": items})
        if len(cleaned_cols) < 2:
            return fallback
        spec["columns"] = cleaned_cols
        return spec

    # architecture, flowchart, cycle -> nodes + edges
    cleaned_nodes: List[Dict[str, str]] = []
    seen_ids = set()
    for idx, node in enumerate((raw.get("nodes") or [])[:10]):
        if not isinstance(node, dict):
            continue
        nid = re.sub(r"[^a-zA-Z0-9_-]", "", str(node.get("id") or f"n{idx + 1}")) or f"n{idx + 1}"
        if nid in seen_ids:
            nid = f"{nid}_{idx + 1}"
        seen_ids.add(nid)
        label = str(node.get("label") or "").strip()[:48]
        if not label:
            continue
        kind = str(node.get("kind") or "process").strip().lower()
        if kind not in ("input", "process", "model", "decision", "output"):
            kind = "process"
        cleaned_nodes.append({
            "id": nid,
            "label": label,
            "sublabel": str(node.get("sublabel") or "").strip()[:76],
            "group": str(node.get("group") or "").strip()[:28],
            "kind": kind,
        })
    if len(cleaned_nodes) < 2:
        return fallback

    valid_ids = {n["id"] for n in cleaned_nodes}
    cleaned_edges: List[Dict[str, str]] = []
    for edge in (raw.get("edges") or [])[:16]:
        if not isinstance(edge, dict):
            continue
        src = str(edge.get("from") or "").strip()
        dst = str(edge.get("to") or "").strip()
        if src in valid_ids and dst in valid_ids and src != dst:
            cleaned_edges.append({"from": src, "to": dst, "label": str(edge.get("label") or "").strip()[:24]})
    if not cleaned_edges:
        cleaned_edges = [
            {"from": cleaned_nodes[i]["id"], "to": cleaned_nodes[i + 1]["id"], "label": ""}
            for i in range(len(cleaned_nodes) - 1)
        ]
        if layout == "cycle" and len(cleaned_nodes) > 2:
            cleaned_edges.append({"from": cleaned_nodes[-1]["id"], "to": cleaned_nodes[0]["id"], "label": ""})

    spec["nodes"] = cleaned_nodes
    spec["edges"] = cleaned_edges
    return spec


def plan_diagram(
    prompt: str,
    research: List[Dict[str, str]],
    aspect: str = "16:9",
    should_stop: Optional[Callable[[], bool]] = None,
    ask_llm: Optional[Callable[[str, str], str]] = None,
) -> Dict[str, Any]:
    """Produce a validated structured diagram spec via LLM with deterministic fallback."""
    _check_stopped(should_stop)
    research_block = "\n".join(
        f"- {r.get('title', '')}: {r.get('snippet', '')}" for r in (research or [])[:3]
    )
    user_payload = (
        f"Aspect ratio: {aspect}\n"
        f"User request: {prompt.strip()}\n"
        f"<data>\n{research_block or 'No external search snippets available.'}\n</data>"
    )
    reply = ""
    try:
        if ask_llm is not None:
            reply = ask_llm(_DIAGRAM_SYSTEM_PROMPT, user_payload) or ""
        else:
            reply = _ask_llm_sync(_DIAGRAM_SYSTEM_PROMPT, user_payload, timeout=90.0)
    except Exception as exc:  # noqa: BLE001
        logger.debug("diagram planning fallback used: %s", exc)
    parsed = _extract_json(reply)
    return _sanitize_spec(parsed, prompt, research)


# ── Deterministic Publication SVG Renderer ────────────────────────────────────

def _esc(value: Any) -> str:
    return _xml_escape(str(value or ""), {'"': "&quot;", "'": "&apos;"})


def _wrap(text: str, width_chars: int, max_lines: int = 3) -> List[str]:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip()
    if not cleaned:
        return []
    lines = textwrap.wrap(cleaned, width=max(8, width_chars), break_long_words=True, break_on_hyphens=True)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        if len(lines[-1]) > 3:
            lines[-1] = lines[-1][:-3].rstrip() + "..."
    return lines


def _render_text_block(
    lines: List[str],
    x: float,
    y_center: float,
    line_height: float,
    font_size: int,
    fill: str,
    *,
    weight: str = "600",
    anchor: str = "middle",
) -> str:
    if not lines:
        return ""
    total_h = (len(lines) - 1) * line_height
    start_y = y_center - total_h / 2 + font_size * 0.34
    parts = []
    for idx, line in enumerate(lines):
        ly = start_y + idx * line_height
        parts.append(
            f'<text x="{x:.1f}" y="{ly:.1f}" text-anchor="{anchor}" '
            f'font-family="Segoe UI, Inter, Arial, Helvetica, sans-serif" '
            f'font-size="{font_size}" font-weight="{weight}" fill="{fill}">{_esc(line)}</text>'
        )
    return "\n".join(parts)


def _draw_arrow(
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    color: str,
    *,
    label: str = "",
    dashed: bool = False,
    bg: str = "#ffffff",
    text_color: str = "#0f172a",
    head_len: float = 11.0,
    head_half_w: float = 5.5,
) -> str:
    """Draw a line + explicit <polygon> arrowhead (renders reliably in PyMuPDF & browsers)."""
    dx, dy = x2 - x1, y2 - y1
    dist = math.hypot(dx, dy)
    if dist < 2.0:
        return ""
    ux, uy = dx / dist, dy / dist
    px, py = -uy, ux
    end_x = x2 - ux * head_len
    end_y = y2 - uy * head_len
    base_x = x2 - ux * (head_len + 1.0)
    base_y = y2 - uy * (head_len + 1.0)
    p1 = (x2, y2)
    p2 = (base_x + px * head_half_w, base_y + py * head_half_w)
    p3 = (base_x - px * head_half_w, base_y - py * head_half_w)
    dash_attr = ' stroke-dasharray="7,5"' if dashed else ""
    parts = [
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{end_x:.1f}" y2="{end_y:.1f}" '
        f'stroke="{color}" stroke-width="2.4" stroke-linecap="round"{dash_attr}/>',
        f'<polygon points="{p1[0]:.1f},{p1[1]:.1f} {p2[0]:.1f},{p2[1]:.1f} {p3[0]:.1f},{p3[1]:.1f}" fill="{color}"/>',
    ]
    if label:
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        pw = max(44, min(140, len(label) * 7.2 + 16))
        parts.append(
            f'<rect x="{mx - pw / 2:.1f}" y="{my - 12:.1f}" width="{pw:.1f}" height="24" '
            f'rx="6" fill="{bg}" stroke="{color}" stroke-width="1.2"/>'
        )
        parts.append(
            f'<text x="{mx:.1f}" y="{my + 4:.1f}" text-anchor="middle" '
            f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="12" font-weight="600" '
            f'fill="{text_color}">{_esc(label[:20])}</text>'
        )
    return "\n".join(parts)


def _node_style(kind: str, idx: int, theme: Dict[str, Any]) -> Tuple[str, str]:
    kind_map = {"input": 0, "process": 1, "model": 2, "decision": 3, "output": 4}
    ci = kind_map.get(kind, idx) % len(theme["accents"])
    return theme["fills"][ci], theme["accents"][ci]


def _render_card(
    x: float,
    y: float,
    w: float,
    h: float,
    node: Dict[str, str],
    idx: int,
    theme: Dict[str, Any],
) -> str:
    fill, accent = _node_style(node.get("kind", "process"), idx, theme)
    kind = node.get("kind", "process")
    parts: List[str] = []

    if kind == "decision":
        cx, cy = x + w / 2, y + h / 2
        pts = f"{cx:.1f},{y:.1f} {x + w:.1f},{cy:.1f} {cx:.1f},{y + h:.1f} {x:.1f},{cy:.1f}"
        parts.append(f'<polygon points="{pts}" fill="{fill}" stroke="{accent}" stroke-width="2.5"/>')
        lbl_lines = _wrap(node.get("label", ""), max(10, int(w / 11)), 2)
        parts.append(_render_text_block(lbl_lines, cx, cy - 6, 20, 16, theme["text"], weight="700"))
        if node.get("sublabel"):
            parts.append(_render_text_block([node["sublabel"][:24]], cx, cy + 20, 16, 12, theme["muted"], weight="500"))
        return "\n".join(parts)

    rx = min(h / 2, 26) if kind in ("input", "output") else 12
    parts.append(
        f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx:.1f}" '
        f'fill="{theme["surface"]}" stroke="{accent}" stroke-width="2.2"/>'
    )
    parts.append(
        f'<rect x="{x + 12:.1f}" y="{y:.1f}" width="{max(20, w - 24):.1f}" height="5" rx="2.5" fill="{accent}"/>'
    )
    if node.get("group"):
        badge_w = min(w - 24, max(64, len(node["group"]) * 7.0 + 18))
        parts.append(
            f'<rect x="{x + (w - badge_w) / 2:.1f}" y="{y + 12:.1f}" width="{badge_w:.1f}" height="20" '
            f'rx="10" fill="{fill}" stroke="{accent}" stroke-width="1"/>'
        )
        parts.append(
            f'<text x="{x + w / 2:.1f}" y="{y + 26:.1f}" text-anchor="middle" '
            f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="11" font-weight="700" '
            f'fill="{accent}">{_esc(node["group"].upper()[:22])}</text>'
        )
    max_chars = max(12, int((w - 28) / 9.2))
    lbl_lines = _wrap(node.get("label", ""), max_chars, 2)
    sub_lines = _wrap(node.get("sublabel", ""), max(14, int((w - 28) / 7.5)), 2)
    title_y = y + (h * 0.48 if sub_lines else h * 0.56) + (6 if node.get("group") else 0)
    parts.append(_render_text_block(lbl_lines, x + w / 2, title_y, 21, 17, theme["text"], weight="700"))
    if sub_lines:
        sub_y = y + h * 0.77 + (4 if node.get("group") else 0)
        parts.append(_render_text_block(sub_lines, x + w / 2, sub_y, 17, 13, theme["muted"], weight="500"))
    return "\n".join(parts)


def _render_architecture(spec: Dict[str, Any], W: int, H: int, top: float, bottom: float, theme: Dict[str, Any]) -> str:
    nodes = spec.get("nodes") or []
    edges = spec.get("edges") or []
    n = len(nodes)
    pad_x = 64.0
    avail_w = W - 2 * pad_x
    avail_h = bottom - top

    # Use vertical grid on 9:16 or wrap cleanly into 2 rows when n > 4 on landscape
    if W < H:
        cols = 1 if n <= 4 else 2
    else:
        cols = n if n <= 4 else math.ceil(n / 2)
    rows = math.ceil(n / cols)
    gap_x = 46.0 if cols > 1 else 0.0
    gap_y = 66.0 if rows > 1 else 0.0
    card_w = min(320.0, (avail_w - gap_x * (cols - 1)) / max(1, cols))
    card_h = min(195.0, (avail_h - gap_y * (rows - 1) - 36) / max(1, rows))

    total_w = cols * card_w + (cols - 1) * gap_x
    total_h = rows * card_h + (rows - 1) * gap_y
    start_x = (W - total_w) / 2
    start_y = top + (avail_h - total_h) / 2

    parts: List[str] = []
    # Subtle stage background container
    parts.append(
        f'<rect x="{start_x - 24:.1f}" y="{start_y - 20:.1f}" '
        f'width="{total_w + 48:.1f}" height="{total_h + 40:.1f}" rx="18" '
        f'fill="{theme["lane_bg"]}" stroke="{theme["lane_border"]}" stroke-width="1.5"/>'
    )

    coords: Dict[str, Tuple[float, float, float, float]] = {}
    for idx, node in enumerate(nodes):
        row = idx // cols
        col = idx % cols
        # Snake second row right-to-left on multi-row landscape for natural visual flow
        if rows > 1 and W >= H and row % 2 == 1:
            col = cols - 1 - col
        x = start_x + col * (card_w + gap_x)
        y = start_y + row * (card_h + gap_y)
        coords[node["id"]] = (x, y, card_w, card_h)

    # Render edges underneath or cleanly between card edges
    for edge in edges:
        src = coords.get(edge["from"])
        dst = coords.get(edge["to"])
        if not src or not dst:
            continue
        sx, sy, sw, sh = src
        dx, dy, dw, dh = dst
        scx, scy = sx + sw / 2, sy + sh / 2
        dcx, dcy = dx + dw / 2, dy + dh / 2
        if abs(scy - dcy) < sh * 0.5:
            x1 = sx + sw if dcx > scx else sx
            x2 = dx if dcx > scx else dx + dw
            parts.append(_draw_arrow(x1, scy, x2, dcy, theme["arrow"], label=edge.get("label", ""), bg=theme["bg"], text_color=theme["text"]))
        elif abs(scx - dcx) < sw * 0.5:
            y1 = sy + sh if dcy > scy else sy
            y2 = dy if dcy > scy else dy + dh
            parts.append(_draw_arrow(scx, y1, dcx, y2, theme["arrow"], label=edge.get("label", ""), bg=theme["bg"], text_color=theme["text"]))
        else:
            # Diagonal or wrap-around connection
            x1 = sx + sw if dcx > scx else sx
            y1 = sy + sh if dcy > scy else sy
            x2 = dx if dcx > scx else dx + dw
            y2 = dy if dcy > scy else dy + dh
            parts.append(_draw_arrow(x1, (scy + y1) / 2, x2, (dcy + y2) / 2, theme["arrow"], label=edge.get("label", ""), dashed=True, bg=theme["bg"], text_color=theme["text"]))

    for idx, node in enumerate(nodes):
        x, y, w, h = coords[node["id"]]
        parts.append(_render_card(x, y, w, h, node, idx, theme))

    return "\n".join(parts)


def _render_flowchart(spec: Dict[str, Any], W: int, H: int, top: float, bottom: float, theme: Dict[str, Any]) -> str:
    nodes = spec.get("nodes") or []
    edges = spec.get("edges") or []
    n = len(nodes)
    avail_w = W - 140.0
    avail_h = bottom - top
    vertical = W <= H or n > 5

    coords: Dict[str, Tuple[float, float, float, float]] = {}
    parts: List[str] = []

    if vertical:
        cols = 1 if n <= 5 else 2
        rows = math.ceil(n / cols)
        gap_y = 44.0
        gap_x = 90.0
        card_w = min(380.0, (avail_w - gap_x * (cols - 1)) / cols)
        card_h = min(132.0, (avail_h - gap_y * (rows - 1) - 24) / max(1, rows))
        total_w = cols * card_w + (cols - 1) * gap_x
        total_h = rows * card_h + (rows - 1) * gap_y
        sx0 = (W - total_w) / 2
        sy0 = top + (avail_h - total_h) / 2
        for i, node in enumerate(nodes):
            r, c = (i, 0) if cols == 1 else (i // 2, i % 2)
            coords[node["id"]] = (sx0 + c * (card_w + gap_x), sy0 + r * (card_h + gap_y), card_w, card_h)
    else:
        gap_x = 54.0
        card_w = min(250.0, (avail_w - gap_x * (n - 1)) / max(1, n))
        card_h = min(170.0, avail_h * 0.45)
        total_w = n * card_w + (n - 1) * gap_x
        sx0 = (W - total_w) / 2
        sy0 = top + (avail_h - card_h) / 2
        for i, node in enumerate(nodes):
            coords[node["id"]] = (sx0 + i * (card_w + gap_x), sy0, card_w, card_h)

    order = {node["id"]: idx for idx, node in enumerate(nodes)}
    for edge in edges:
        src = coords.get(edge["from"])
        dst = coords.get(edge["to"])
        if not src or not dst:
            continue
        sx, sy, sw, sh = src
        dx, dy, dw, dh = dst
        scx, scy = sx + sw / 2, sy + sh / 2
        dcx, dcy = dx + dw / 2, dy + dh / 2
        is_back = order.get(edge["to"], 0) < order.get(edge["from"], 0)
        if is_back:
            # Draw neat orthogonal return arc around outside
            offset = -min(110.0, sx - 45) if vertical else min(85.0, bottom - (sy + sh) - 20)
            if vertical:
                lx = min(sx, dx) - 48
                parts.append(
                    f'<path d="M {sx:.1f} {scy:.1f} L {lx:.1f} {scy:.1f} L {lx:.1f} {dcy:.1f}" '
                    f'fill="none" stroke="{theme["accents"][3]}" stroke-width="2.2" stroke-dasharray="6,4"/>'
                )
                parts.append(_draw_arrow(lx, dcy, dx, dcy, theme["accents"][3], label=edge.get("label", "Retry"), dashed=True, bg=theme["bg"], text_color=theme["text"]))
            else:
                ly = max(sy + sh, dy + dh) + max(42.0, offset * 0.6)
                parts.append(
                    f'<path d="M {scx:.1f} {sy + sh:.1f} L {scx:.1f} {ly:.1f} L {dcx:.1f} {ly:.1f}" '
                    f'fill="none" stroke="{theme["accents"][3]}" stroke-width="2.2" stroke-dasharray="6,4"/>'
                )
                parts.append(_draw_arrow(dcx, ly, dcx, dy + dh, theme["accents"][3], label=edge.get("label", "Retry"), dashed=True, bg=theme["bg"], text_color=theme["text"]))
        elif abs(scx - dcx) < 10:
            parts.append(_draw_arrow(scx, sy + sh, dcx, dy, theme["arrow"], label=edge.get("label", ""), bg=theme["bg"], text_color=theme["text"]))
        elif abs(scy - dcy) < 10:
            x1 = sx + sw if dcx > scx else sx
            x2 = dx if dcx > scx else dx + dw
            parts.append(_draw_arrow(x1, scy, x2, dcy, theme["arrow"], label=edge.get("label", ""), bg=theme["bg"], text_color=theme["text"]))
        else:
            parts.append(_draw_arrow(scx, sy + sh, dcx, dy, theme["arrow"], label=edge.get("label", ""), bg=theme["bg"], text_color=theme["text"]))

    for idx, node in enumerate(nodes):
        x, y, w, h = coords[node["id"]]
        parts.append(_render_card(x, y, w, h, node, idx, theme))

    return "\n".join(parts)


def _render_comparison(spec: Dict[str, Any], W: int, H: int, top: float, bottom: float, theme: Dict[str, Any]) -> str:
    cols = spec.get("columns") or []
    n = max(1, len(cols))
    pad_x = 64.0
    gap = 28.0
    avail_w = W - 2 * pad_x
    avail_h = bottom - top

    if W < H and n > 2:
        grid_cols = 1
        card_w = min(640.0, avail_w)
        card_h = (avail_h - gap * (n - 1)) / n
    else:
        grid_cols = n
        card_w = (avail_w - gap * (grid_cols - 1)) / grid_cols
        card_h = min(560.0, avail_h - 16)

    start_x = (W - (grid_cols * card_w + (grid_cols - 1) * gap)) / 2
    start_y = top + (avail_h - (card_h if grid_cols == n else (n * card_h + (n - 1) * gap))) / 2

    parts: List[str] = []
    for idx, col in enumerate(cols):
        cx = start_x + (idx % grid_cols) * (card_w + gap)
        cy = start_y + (idx // grid_cols) * (card_h + gap)
        accent = theme["accents"][idx % len(theme["accents"])]
        fill = theme["fills"][idx % len(theme["fills"])]

        parts.append(
            f'<rect x="{cx:.1f}" y="{cy:.1f}" width="{card_w:.1f}" height="{card_h:.1f}" rx="16" '
            f'fill="{theme["surface"]}" stroke="{theme["border"]}" stroke-width="2"/>'
        )
        hdr_h = 68.0
        parts.append(
            f'<rect x="{cx:.1f}" y="{cy:.1f}" width="{card_w:.1f}" height="{hdr_h}" rx="16" fill="{fill}"/>'
        )
        parts.append(
            f'<rect x="{cx:.1f}" y="{cy + hdr_h - 16:.1f}" width="{card_w:.1f}" height="16" fill="{fill}"/>'
        )
        parts.append(
            f'<line x1="{cx:.1f}" y1="{cy + hdr_h:.1f}" x2="{cx + card_w:.1f}" y2="{cy + hdr_h:.1f}" stroke="{accent}" stroke-width="2.5"/>'
        )
        parts.append(
            f'<text x="{cx + 22:.1f}" y="{cy + 42:.1f}" text-anchor="start" '
            f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="20" font-weight="700" '
            f'fill="{theme["text"]}">{_esc(col.get("title", "")[:32])}</text>'
        )
        if col.get("badge"):
            bw = min(130, len(col["badge"]) * 7.5 + 20)
            parts.append(
                f'<rect x="{cx + card_w - bw - 18:.1f}" y="{cy + 21:.1f}" width="{bw:.1f}" height="26" rx="13" fill="{accent}"/>'
            )
            parts.append(
                f'<text x="{cx + card_w - bw / 2 - 18:.1f}" y="{cy + 38:.1f}" text-anchor="middle" '
                f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="12" font-weight="700" '
                f'fill="#ffffff">{_esc(col["badge"][:16])}</text>'
            )

        items = col.get("items") or []
        row_area = card_h - hdr_h - 18
        row_h = row_area / max(1, len(items))
        for r_idx, item in enumerate(items):
            ry = cy + hdr_h + 10 + r_idx * row_h
            if r_idx % 2 == 1:
                parts.append(
                    f'<rect x="{cx + 12:.1f}" y="{ry:.1f}" width="{card_w - 24:.1f}" height="{row_h - 4:.1f}" rx="8" fill="{theme["lane_bg"]}"/>'
                )
            parts.append(
                f'<text x="{cx + 24:.1f}" y="{ry + 24:.1f}" text-anchor="start" '
                f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="13" font-weight="700" '
                f'fill="{accent}">{_esc(item.get("key", "")[:28])}</text>'
            )
            val_lines = _wrap(item.get("value", ""), max(18, int((card_w - 48) / 8.2)), 2)
            parts.append(_render_text_block(val_lines, cx + 24, ry + min(row_h * 0.64, 52), 18, 14, theme["text"], weight="500", anchor="start"))

    return "\n".join(parts)


def _render_chart(spec: Dict[str, Any], W: int, H: int, top: float, bottom: float, theme: Dict[str, Any]) -> str:
    series = spec.get("series") or []
    if not series:
        return ""
    pad_left = 110.0
    pad_right = 70.0
    plot_x = pad_left
    plot_y = top + 34.0
    plot_w = W - pad_left - pad_right
    plot_h = (bottom - 58.0) - plot_y

    values = [max(0.0, float(s.get("value") or 0.0)) for s in series]
    max_val = max(values) if any(v > 0 for v in values) else 100.0
    has_pct = any(s.get("unit") == "%" for s in series)
    if has_pct and max_val <= 100.0:
        ceil_val = 100.0
    else:
        raw_ceil = max_val * 1.12
        mag = 10 ** math.floor(math.log10(max(raw_ceil, 1e-3)))
        step = next((m * mag for m in (1, 2, 5, 10) if m * mag * 5 >= raw_ceil), raw_ceil / 5.0)
        ceil_val = step * 5.0

    parts: List[str] = [
        f'<rect x="{plot_x - 36:.1f}" y="{plot_y - 18:.1f}" width="{plot_w + 64:.1f}" height="{plot_h + 72:.1f}" '
        f'rx="16" fill="{theme["surface"]}" stroke="{theme["border"]}" stroke-width="1.5"/>'
    ]

    # Gridlines & Y-axis ticks
    ticks = 5
    for t in range(ticks + 1):
        frac = t / ticks
        gy = plot_y + plot_h - frac * plot_h
        tick_val = ceil_val * frac
        parts.append(
            f'<line x1="{plot_x:.1f}" y1="{gy:.1f}" x2="{plot_x + plot_w:.1f}" y2="{gy:.1f}" '
            f'stroke="{theme["grid"]}" stroke-width="1.4" stroke-dasharray="5,4"/>'
        )
        lbl = f"{tick_val:.0f}" if tick_val >= 10 or tick_val == 0 or tick_val.is_integer() else f"{tick_val:.1f}"
        if has_pct:
            lbl += "%"
        parts.append(
            f'<text x="{plot_x - 12:.1f}" y="{gy + 5:.1f}" text-anchor="end" '
            f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="13" font-weight="600" '
            f'fill="{theme["muted"]}">{_esc(lbl)}</text>'
        )

    # Axes
    parts.append(f'<line x1="{plot_x:.1f}" y1="{plot_y:.1f}" x2="{plot_x:.1f}" y2="{plot_y + plot_h:.1f}" stroke="{theme["arrow"]}" stroke-width="2"/>')
    parts.append(f'<line x1="{plot_x:.1f}" y1="{plot_y + plot_h:.1f}" x2="{plot_x + plot_w:.1f}" y2="{plot_y + plot_h:.1f}" stroke="{theme["arrow"]}" stroke-width="2"/>')

    # Bars
    count = len(series)
    slot_w = plot_w / max(1, count)
    bar_w = min(110.0, slot_w * 0.56)
    for idx, item in enumerate(series):
        val = max(0.0, float(item.get("value") or 0.0))
        unit = item.get("unit") or ""
        bh = (val / ceil_val) * plot_h if ceil_val > 0 else 0.0
        bx = plot_x + idx * slot_w + (slot_w - bar_w) / 2
        by = plot_y + plot_h - bh
        color = theme["accents"][idx % len(theme["accents"])]
        parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bar_w:.1f}" height="{max(3.0, bh):.1f}" rx="8" fill="{color}"/>')
        val_txt = f"{val:g}{unit}"
        parts.append(
            f'<text x="{bx + bar_w / 2:.1f}" y="{by - 10:.1f}" text-anchor="middle" '
            f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="15" font-weight="700" '
            f'fill="{theme["text"]}">{_esc(val_txt)}</text>'
        )
        lbl_lines = _wrap(item.get("label", ""), max(10, int(slot_w / 8.5)), 2)
        parts.append(_render_text_block(lbl_lines, bx + bar_w / 2, plot_y + plot_h + 26, 17, 13, theme["text"], weight="600"))

    return "\n".join(parts)


def _render_cycle(spec: Dict[str, Any], W: int, H: int, top: float, bottom: float, theme: Dict[str, Any]) -> str:
    nodes = spec.get("nodes") or []
    n = max(1, len(nodes))
    cx, cy = W / 2, (top + bottom) / 2
    avail_h = bottom - top
    rx_orbit = min(W * 0.34, avail_h * 0.44)
    ry_orbit = min(avail_h * 0.34, W * 0.30)
    card_w = min(240.0, max(165.0, W * 0.17))
    card_h = 104.0

    parts: List[str] = [
        f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{rx_orbit:.1f}" ry="{ry_orbit:.1f}" '
        f'fill="none" stroke="{theme["lane_border"]}" stroke-width="2" stroke-dasharray="8,6"/>',
        f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="76" fill="{theme["fills"][0]}" stroke="{theme["accents"][0]}" stroke-width="2.4"/>',
    ]
    hub_lines = _wrap(spec.get("title", "Cycle"), 16, 3)
    parts.append(_render_text_block(hub_lines, cx, cy, 18, 14, theme["text"], weight="700"))

    centers: List[Tuple[float, float]] = []
    for i in range(n):
        angle = -math.pi / 2 + (2 * math.pi * i) / n
        centers.append((cx + rx_orbit * math.cos(angle), cy + ry_orbit * math.sin(angle)))

    for i in range(n):
        x1, y1 = centers[i]
        x2, y2 = centers[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        dist = math.hypot(dx, dy) or 1.0
        ux, uy = dx / dist, dy / dist
        pad_start = min(dist * 0.35, card_w * 0.48)
        pad_end = min(dist * 0.35, card_w * 0.48)
        parts.append(_draw_arrow(
            x1 + ux * pad_start, y1 + uy * pad_start,
            x2 - ux * pad_end, y2 - uy * pad_end,
            theme["arrow"], bg=theme["bg"], text_color=theme["text"],
        ))

    for idx, node in enumerate(nodes):
        nx, ny = centers[idx]
        parts.append(_render_card(nx - card_w / 2, ny - card_h / 2, card_w, card_h, node, idx, theme))

    return "\n".join(parts)


def render_svg(spec: Dict[str, Any], aspect: str = "16:9") -> str:
    """Render a structured diagram spec into standalone, collision-free XML SVG."""
    W, H = CANVAS_SIZES.get(aspect, CANVAS_SIZES["16:9"])
    theme = THEMES.get(spec.get("theme", "ieee"), THEMES["ieee"])
    header_h = 104.0
    footer_h = 56.0
    top = header_h + 18.0
    bottom = H - footer_h - 14.0

    layout = spec.get("layout", "architecture")
    if layout == "comparison":
        body = _render_comparison(spec, W, H, top, bottom, theme)
    elif layout == "chart":
        body = _render_chart(spec, W, H, top, bottom, theme)
    elif layout == "cycle":
        body = _render_cycle(spec, W, H, top, bottom, theme)
    elif layout == "flowchart":
        body = _render_flowchart(spec, W, H, top, bottom, theme)
    else:
        body = _render_architecture(spec, W, H, top, bottom, theme)

    title = _esc(spec.get("title") or "Figure")
    subtitle = _esc(spec.get("subtitle") or "")
    footer = _esc(spec.get("footer") or "SMARAN.AI · Vector Publication Engine")

    # Optional compact legend chips on bottom left
    legend_svg = ""
    legend = [str(item) for item in (spec.get("legend") or []) if str(item).strip()][:5]
    if legend:
        lx = 48.0
        ly = H - 34.0
        chips = []
        for idx, item in enumerate(legend):
            label_text = _truncate_words(item, 24)
            c = theme["accents"][idx % len(theme["accents"])]
            chips.append(f'<circle cx="{lx + 6:.1f}" cy="{ly - 4:.1f}" r="5" fill="{c}"/>')
            chips.append(
                f'<text x="{lx + 18:.1f}" y="{ly:.1f}" text-anchor="start" '
                f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="12" font-weight="600" '
                f'fill="{theme["muted"]}">{_esc(label_text)}</text>'
            )
            lx += min(220.0, len(label_text) * 7.2 + 38.0)
            if lx > W * 0.65:
                break
        legend_svg = "\n".join(chips)

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f'  <rect width="{W}" height="{H}" fill="{theme["bg"]}"/>\n'
        f'  <rect x="0" y="0" width="{W}" height="{header_h}" fill="{theme["header_bg"]}"/>\n'
        f'  <rect x="0" y="{header_h - 4}" width="{W}" height="4" fill="{theme["accents"][0]}"/>\n'
        f'  <text x="48" y="48" font-family="Segoe UI, Inter, Arial, Helvetica, sans-serif" '
        f'font-size="28" font-weight="700" fill="{theme["header_fg"]}">{title}</text>\n'
        f'  <text x="48" y="78" font-family="Segoe UI, Inter, Arial, Helvetica, sans-serif" '
        f'font-size="15" font-weight="500" fill="{theme["header_sub"]}">{subtitle}</text>\n'
        f'{body}\n'
        f'  <line x1="40" y1="{H - footer_h}" x2="{W - 40}" y2="{H - footer_h}" stroke="{theme["border"]}" stroke-width="1"/>\n'
        f'{legend_svg}\n'
        f'  <text x="{W - 48}" y="{H - 22}" text-anchor="end" '
        f'font-family="Segoe UI, Inter, Arial, sans-serif" font-size="12" font-weight="500" '
        f'fill="{theme["muted"]}">{footer}</text>\n'
        f'</svg>\n'
    )


# ── High-DPI Rasterization & Public Entrypoint ────────────────────────────────

def resolve_dpi(dpi: int, image_size: str, prompt: str) -> int:
    """Resolve effective output DPI (150, 300, 600) cleanly from request and prompt hints."""
    if dpi and dpi > 0:
        return max(72, min(600, int(dpi)))
    if image_size == "4K":
        return 600
    if image_size == "2K":
        return 300
    if _ACADEMIC_HINT_RE.search(prompt or ""):
        return 300
    return 150


def generate_diagram(
    prompt: str,
    aspect: str,
    out_path: str,
    note: Callable[[str], None],
    *,
    dpi: int = 0,
    image_size: str = "2K",
    should_stop: Optional[Callable[[], bool]] = None,
    on_stage: Optional[Callable[[str, int, str], None]] = None,
    search_fn: Optional[Callable[[str, int], List[Dict[str, str]]]] = None,
    ask_llm: Optional[Callable[[str, str], str]] = None,
) -> Dict[str, Any]:
    """Generate a publication-grade vector SVG + high-DPI PNG figure."""
    import pymupdf
    from PIL import Image

    def _stage(stage_id: str, pct: int, detail: str) -> None:
        if on_stage:
            on_stage(stage_id, pct, detail)
        if detail:
            note(detail)

    effective_dpi = resolve_dpi(dpi, image_size, prompt)
    chosen_aspect = aspect if aspect in CANVAS_SIZES else "16:9"

    _check_stopped(should_stop)
    _stage("research", 15, "Researching verified terminology and structure on the web…")
    sources = _research_topic(prompt, should_stop=should_stop, search_fn=search_fn)

    _check_stopped(should_stop)
    _stage("plan", 40, "Designing collision-free layout and exact typography…")
    spec = plan_diagram(prompt, sources, aspect=chosen_aspect, should_stop=should_stop, ask_llm=ask_llm)

    _check_stopped(should_stop)
    _stage("generate", 68, f"Synthesizing vector {spec['layout']} figure (SVG)…")
    svg_text = render_svg(spec, aspect=chosen_aspect)
    svg_path = os.path.splitext(out_path)[0] + ".svg"
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(svg_path, "w", encoding="utf-8") as handle:
        handle.write(svg_text)

    _check_stopped(should_stop)
    _stage("enhance", 88, f"Rendering {effective_dpi} DPI publication PNG…")
    doc = pymupdf.open(stream=svg_text.encode("utf-8"), filetype="svg")
    try:
        page = doc[0]
        rect = page.rect
        long_side = max(rect.width, rect.height, 1.0)
        target_long = 6000 if effective_dpi >= 600 else 3840 if effective_dpi >= 300 else 1920
        scale = min(6400.0 / long_side, max(1.0, target_long / long_side))
        pm = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        img = Image.frombytes("RGB", [pm.width, pm.height], pm.samples)
        img.save(out_path, format="PNG", dpi=(effective_dpi, effective_dpi), optimize=True)
    finally:
        doc.close()

    return {
        "path": out_path,
        "svg_path": svg_path,
        "width": pm.width,
        "height": pm.height,
        "dpi": effective_dpi,
        "layout": spec["layout"],
        "title": spec["title"],
        "research_sources": [{"title": s["title"], "url": s["url"]} for s in sources if s.get("url")],
        "used": ("diagram", f"vector-{spec['layout']}"),
    }
