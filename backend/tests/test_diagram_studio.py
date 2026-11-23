"""Tests for the vector academic diagram & figure engine (diagram_studio.py)."""
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi import HTTPException
from PIL import Image

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.imaging import diagram_studio, routes  # noqa: E402


@pytest.mark.parametrize("prompt", [
    "Create a 300 DPI research figure of Transformer architecture",
    "Block diagram of hybrid CNN-Transformer for lung cancer detection",
    "Flowchart of user authentication and token refresh",
    "Bar chart comparing ResNet50: 82%, ViT: 88%, Hybrid: 94%",
    "System architecture diagram for a microservices gateway",
    "IEEE figure 1 methodology pipeline",
])
def test_is_diagram_prompt_recognises_academic_and_diagram_requests(prompt):
    assert diagram_studio.is_diagram_prompt(prompt) is True


@pytest.mark.parametrize("prompt", [
    "a kite",
    "a futuristic cyber-temple in Varanasi at sunset in 4K",
    "portrait of a snow leopard on a rocky ledge",
    "watercolour of a Varanasi ghat at dawn",
    "cinematic photo of a chart on a blackboard",
])
def test_is_diagram_prompt_ignores_photographic_scenes(prompt):
    assert diagram_studio.is_diagram_prompt(prompt) is False


@pytest.mark.parametrize("layout,extra", [
    ("architecture", {
        "nodes": [
            {"id": "n1", "label": "CT Scan <Input>", "sublabel": "512x512 & DICOM", "group": "Input", "kind": "input"},
            {"id": "n2", "label": "CNN + Transformer", "sublabel": "Feature \"fusion\" block", "group": "Backbone", "kind": "model"},
            {"id": "n3", "label": "Prediction", "sublabel": "Malignancy score", "group": "Output", "kind": "output"},
        ],
        "edges": [{"from": "n1", "to": "n2", "label": "Tensors"}, {"from": "n2", "to": "n3", "label": ""}],
    }),
    ("flowchart", {
        "nodes": [
            {"id": "f1", "label": "Start", "sublabel": "Query arrives", "group": "Start", "kind": "input"},
            {"id": "f2", "label": "Valid Token?", "sublabel": "Auth check", "group": "Gate", "kind": "decision"},
            {"id": "f3", "label": "Serve Response", "sublabel": "200 OK", "group": "End", "kind": "output"},
        ],
        "edges": [{"from": "f1", "to": "f2", "label": ""}, {"from": "f2", "to": "f3", "label": "Yes"}, {"from": "f2", "to": "f1", "label": "No"}],
    }),
    ("comparison", {
        "columns": [
            {"title": "AGV", "badge": "Fixed", "items": [{"key": "Guidance", "value": "Magnetic tape & tracks"}]},
            {"title": "AMR", "badge": "Dynamic", "items": [{"key": "Guidance", "value": "LiDAR SLAM & onboard AI"}]},
        ],
    }),
    ("chart", {
        "series": [
            {"label": "ResNet50", "value": 82.4, "unit": "%"},
            {"label": "ViT-B/16", "value": 88.1, "unit": "%"},
            {"label": "HybridNet", "value": 94.6, "unit": "%"},
        ],
    }),
    ("cycle", {
        "nodes": [
            {"id": "c1", "label": "Plan", "sublabel": "Define metrics", "group": "Cycle", "kind": "input"},
            {"id": "c2", "label": "Build", "sublabel": "Implement", "group": "Cycle", "kind": "process"},
            {"id": "c3", "label": "Verify", "sublabel": "Test & audit", "group": "Cycle", "kind": "decision"},
            {"id": "c4", "label": "Refine", "sublabel": "Improve", "group": "Cycle", "kind": "output"},
        ],
        "edges": [
            {"from": "c1", "to": "c2", "label": ""},
            {"from": "c2", "to": "c3", "label": ""},
            {"from": "c3", "to": "c4", "label": ""},
            {"from": "c4", "to": "c1", "label": ""},
        ],
    }),
])
def test_all_five_layouts_render_valid_xml_svg_with_escaped_text(layout, extra):
    spec = {
        "layout": layout,
        "title": "Research & Validation <Figure 1>",
        "subtitle": "Zero-typo \"vector\" synthesis",
        "theme": "ieee",
        "legend": ["Stage A", "Stage B"],
        "footer": "SMARAN.AI Test",
        **extra,
    }
    svg = diagram_studio.render_svg(spec, aspect="16:9")
    root = ET.fromstring(svg)
    assert root.tag.endswith("svg")
    full_text = "".join(root.itertext())
    assert "Research & Validation <Figure 1>" in full_text
    if layout in ("architecture", "flowchart", "cycle"):
        assert "<polygon" in svg


def test_generate_diagram_outputs_300_and_600_dpi_png_and_companion_svg(tmp_path):
    stages = []
    notes = []
    sources = [{"title": "Attention Is All You Need", "snippet": "Encoder-decoder self-attention", "url": "https://arxiv.org/abs/1706.03762"}]
    llm_json = (
        '{"layout": "architecture", "title": "Transformer Architecture", '
        '"subtitle": "Multi-head self-attention encoder and decoder", "theme": "ieee", '
        '"nodes": ['
        '{"id": "n1", "label": "Input Embeddings", "sublabel": "Positional Encoding", "group": "Input", "kind": "input"},'
        '{"id": "n2", "label": "Multi-Head Attention", "sublabel": "Scaled Dot-Product", "group": "Encoder", "kind": "model"},'
        '{"id": "n3", "label": "Feed Forward", "sublabel": "LayerNorm & Residual", "group": "Decoder", "kind": "process"},'
        '{"id": "n4", "label": "Linear & Softmax", "sublabel": "Output Probabilities", "group": "Output", "kind": "output"}'
        '], "edges": [{"from": "n1", "to": "n2"}, {"from": "n2", "to": "n3"}, {"from": "n3", "to": "n4"}], '
        '"legend": ["Input", "Encoder", "Decoder", "Output"], "footer": "Vaswani et al."}'
    )

    out_300 = str(tmp_path / "fig300.png")
    res_300 = diagram_studio.generate_diagram(
        "Create a 300 DPI research figure of Transformer architecture",
        "16:9", out_300, notes.append, dpi=300,
        on_stage=lambda sid, pct, detail: stages.append((sid, pct)),
        search_fn=lambda q, n: sources,
        ask_llm=lambda sys, usr: llm_json,
    )
    assert Path(out_300).is_file()
    assert Path(res_300["svg_path"]).is_file()
    assert res_300["dpi"] == 300 and res_300["width"] >= 3840
    assert [s[0] for s in stages] == ["research", "plan", "generate", "enhance"]
    assert res_300["research_sources"] == [{"title": "Attention Is All You Need", "url": "https://arxiv.org/abs/1706.03762"}]
    with Image.open(out_300) as img300:
        assert round(img300.info["dpi"][0]) == 300

    out_600 = str(tmp_path / "fig600.png")
    res_600 = diagram_studio.generate_diagram(
        "Transformer architecture", "16:9", out_600, notes.append, dpi=600,
        search_fn=lambda q, n: sources, ask_llm=lambda sys, usr: llm_json,
    )
    assert res_600["dpi"] == 600 and res_600["width"] >= 5000
    with Image.open(out_600) as img600:
        assert round(img600.info["dpi"][0]) == 600


@pytest.mark.parametrize("prompt,expected_layout", [
    ("Architecture diagram: Input -> Tokenizer -> Transformer -> Classifier", "architecture"),
    ("Comparison diagram of AGV vs AMR in warehouse automation", "comparison"),
    ("Bar chart of accuracy ResNet50: 82%, ViT: 88%, Hybrid: 94%", "chart"),
    ("Flowchart of login -> validate? -> dashboard", "flowchart"),
    ("Software development lifecycle: plan -> build -> test -> release", "cycle"),
])
def test_fallback_planner_works_without_llm_or_network(prompt, expected_layout):
    spec = diagram_studio.plan_diagram(
        prompt, [], aspect="16:9",
        ask_llm=lambda *_: "",
    )
    assert spec["layout"] == expected_layout
    svg = diagram_studio.render_svg(spec, aspect="16:9")
    root = ET.fromstring(svg)
    assert root.tag.endswith("svg")


def _run_coro_sync(coro):
    try:
        coro.send(None)
    except StopIteration as done:
        return done.value
    raise AssertionError("Expected synchronous coroutine completion")


def test_svg_route_serves_companion_svg_and_blocks_traversal(tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "DATA_DIR", str(tmp_path))
    img_dir = tmp_path / "images"
    img_dir.mkdir()
    svg_payload = b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
    (img_dir / "abcdef123456.svg").write_bytes(svg_payload)
    (tmp_path / "secret.svg").write_bytes(b"<svg>secret</svg>")

    assert any(r.path == "/api/image/svg/{job_id}" for r in routes.router.routes)

    resp = _run_coro_sync(routes.svg_file("abcdef123456"))
    assert resp.media_type == "image/svg+xml"
    assert Path(resp.path).read_bytes() == svg_payload

    with pytest.raises(HTTPException) as missing:
        _run_coro_sync(routes.svg_file("0123456789ab"))
    assert missing.value.status_code == 404

    for bad in ("../secret", "..%2fsecret", "ABCDEF123456", "not-a-job-id"):
        with pytest.raises(HTTPException) as rejected:
            _run_coro_sync(routes.svg_file(bad))
        assert rejected.value.status_code == 404


def test_fallback_parsing_strips_prefixes_fixes_chart_axes_and_compares_cleanly():
    chart_spec = diagram_studio.plan_diagram(
        "Bar chart of model accuracy ResNet50: 82.4%, ViT-B: 88.1%, Swin: 91.3%, Hybrid CNN-Transformer: 94.6%",
        [], ask_llm=lambda *_: "",
    )
    assert chart_spec["layout"] == "chart"
    assert chart_spec["series"][0]["label"] == "ResNet50"
    assert chart_spec["series"][-1]["label"] == "Hybrid CNN-Transformer"
    assert not chart_spec["title"].lower().startswith("bar of")
    chart_svg = diagram_studio.render_svg(chart_spec, aspect="16:9")
    assert ">100%</text>" in chart_svg
    assert ">109<" not in chart_svg

    arch_spec = diagram_studio.plan_diagram(
        "Architecture diagram: Input CT Scan -> Preprocessing -> Hybrid CNN-Transformer Backbone -> Attention Fusion -> Cancer Classification",
        [], ask_llm=lambda *_: "",
    )
    assert arch_spec["nodes"][0]["label"] == "Input CT Scan"
    assert "->" not in arch_spec["title"]

    comp_spec = diagram_studio.plan_diagram(
        "Comparison diagram of AGV vs AMR in warehouse automation",
        [], ask_llm=lambda *_: "",
    )
    assert [c["title"] for c in comp_spec["columns"]] == ["AGV", "AMR"]

    # Ensure legend truncation never chops words mid-token when long
    comp_spec["legend"] = ["AGV Fixed Guide Path", "AMR in warehouse automation"]
    comp_svg = diagram_studio.render_svg(comp_spec, aspect="16:9")
    assert "warehouse automat<" not in comp_svg


def test_no_named_parts_is_said_so_not_filled_with_invented_boxes():
    with pytest.raises(diagram_studio.DiagramNeedsParts):
        diagram_studio.plan_diagram("Research figure of deep learning", [], ask_llm=lambda *_: "")


def test_the_person_s_own_blocks_are_drawn_and_no_search_snippets():
    prompt = ("Block diagram of an AMR navigation system: LiDAR, camera and IMU feed sensor fusion, "
              "then SLAM, then path planner, then motor controller")
    research = [{"title": "Paper", "snippet": "[Web Page: 2005.07431] A Deep Learning-based Radar"}]
    spec = diagram_studio.plan_diagram(prompt, research, ask_llm=lambda *_: "")
    labels = [n["label"] for n in spec["nodes"]]
    assert labels == ["Inputs", "Sensor fusion", "SLAM", "Path planner", "Motor controller"]
    assert "LiDAR" in spec["nodes"][0]["sublabel"] and "IMU" in spec["nodes"][0]["sublabel"]
    assert not any("Web Page" in (n.get("sublabel") or "") for n in spec["nodes"])


def test_a_comparison_without_the_model_invents_no_strengths():
    spec = diagram_studio.plan_diagram("Comparison diagram of AGV vs AMR", [], ask_llm=lambda *_: "")
    text = str(spec)
    assert "Established & predictable" not in text and "Flexible & context-aware" not in text
