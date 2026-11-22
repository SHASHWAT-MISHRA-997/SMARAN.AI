"""Word-style formatting in a page's text, read exactly as the editor reads it.

The rules are frontend/src/utils/richText.js: a checked subset of HTML,
nested freely - <b> <i> <s> <u> <mark> <sup> <sub>, and <span style="..."> with
only color, background-color, font-size (px) and font-family (from FONTS).
Tags that do not close properly, other tags and other properties stay plain
text. Markdown inside still works. A paragraph's alignment is
"<!--align:center-->" at the end of its line.
"""
from __future__ import annotations

import re
from typing import Dict, Iterator, List, Optional, Tuple

FONTS = ("Inter", "Arial", "Calibri", "Cambria", "Georgia", "Times New Roman", "Garamond", "Verdana",
         "Trebuchet MS", "Segoe UI", "Tahoma", "Courier New", "Consolas", "Comic Sans MS", "Noto Sans Devanagari")
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
_TAG = re.compile(r'<(b|i|s|u|mark|sup|sub)>|<span style="([^"<>]{1,240})">|</(b|i|s|u|mark|sup|sub|span)>')
_ALIGN = re.compile(r"<!--align:(left|center|right|justify)-->\s*$")
_FLAG = {"b": "bold", "i": "italic", "s": "strike", "u": "underline", "mark": "highlight", "sup": "sup", "sub": "sub"}


def read_style(css: str) -> Optional[Dict]:
    out: Dict = {}
    for part in (css or "").split(";"):
        key, _, value = part.partition(":")
        key, value = key.strip().lower(), value.strip()
        if key == "color" and _HEX.match(value):
            out["color"] = value
        elif key == "background-color" and _HEX.match(value):
            out["background"] = value
        elif key == "font-size":
            m = re.match(r"^(\d{1,3}(?:\.\d)?)px$", value)
            if m and 6 <= float(m.group(1)) <= 144:
                out["size"] = float(m.group(1))
        elif key == "font-family":
            name = value.replace('"', "").replace("'", "").split(",")[0].strip()
            if name in FONTS:
                out["font"] = name
    return out or None


def parse(text: str) -> List[Dict]:
    """A line as a tree: [{"text"} | {"tag", "style", "children"}]."""
    text = text or ""
    root: Dict = {"children": []}
    stack = [root]
    last = 0

    def push_text(value: str) -> None:
        if value:
            stack[-1]["children"].append({"text": value})

    for m in _TAG.finditer(text):
        push_text(text[last:m.start()])
        last = m.end()
        if m.group(1) or m.group(2) is not None:
            style = read_style(m.group(2)) if m.group(2) is not None else None
            if m.group(2) is not None and not style:
                push_text(m.group(0))
                continue
            node = {"tag": m.group(1) or "span", "style": style, "children": [], "raw": m.group(0)}
            stack[-1]["children"].append(node)
            stack.append(node)
        else:
            if len(stack) > 1 and stack[-1]["tag"] == m.group(3):
                stack.pop()
            else:
                push_text(m.group(0))
    push_text(text[last:])
    while len(stack) > 1:                 # never closed: its tag was just text
        node = stack.pop()
        parent = stack[-1]["children"]
        at = parent.index(node)
        parent[at:at + 1] = [{"text": node["raw"]}] + node["children"]
    return root["children"]


def pieces(text: str) -> Iterator[Tuple[str, Dict]]:
    """(markdown text, accumulated style) for each run of a line, in order."""
    def walk(nodes, style):
        for node in nodes:
            if "children" not in node:
                yield node["text"], style
                continue
            inner = dict(style)
            if node["tag"] == "span":
                inner.update(node["style"] or {})
            else:
                inner[_FLAG[node["tag"]]] = True
            yield from walk(node["children"], inner)
    yield from walk(parse(text), {})


def split_align(line: str) -> Tuple[str, str]:
    m = _ALIGN.search(line or "")
    return (line[:m.start()], m.group(1)) if m else (line, "")


def plain(text: str) -> str:
    """Formatting markup removed."""
    return "".join(piece for piece, _ in pieces(_ALIGN.sub("", text or "")))


def css(style: Dict) -> str:
    """A run's style as CSS for HTML/PDF export (values already checked)."""
    parts = []
    if style.get("color"):
        parts.append("color:%s" % style["color"])
    if style.get("background"):
        parts.append("background-color:%s" % style["background"])
    elif style.get("highlight"):
        parts.append("background-color:#fde047")
    if style.get("size"):
        parts.append("font-size:%gpx" % style["size"])
    if style.get("font"):
        parts.append("font-family:'%s'" % style["font"])
    if style.get("bold"):
        parts.append("font-weight:bold")
    if style.get("italic"):
        parts.append("font-style:italic")
    decorations = [d for d, on in (("underline", style.get("underline")), ("line-through", style.get("strike"))) if on]
    if decorations:
        parts.append("text-decoration:%s" % " ".join(decorations))
    return ";".join(parts)
