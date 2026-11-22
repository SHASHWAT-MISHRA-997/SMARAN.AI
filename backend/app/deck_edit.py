"""Editing a slide deck from words: change, delete, move - and add only when asked.

The deck command used to be able to do two things: change the look, or
append slides at the end. Asked to "delete the duplicate slides", "update the
AMR slide" or "replace slide 3", the model's only move was to write more
slides, so the old ones stayed and new ones piled up under them (owner,
2026-11-22). Here the model sees every slide, numbered, with its content, and
answers with operations on them. Duplicates are removed without a model.

A deck is Markdown: whatever comes before the first "# " heading is the cover,
and each "# Title" starts a slide (frontend utils/pageBlocks.js splitSlides).
"""
from __future__ import annotations

import re
from typing import Dict, List, Tuple

#: Words that ask for slides that are not there yet.
WANTS_NEW = re.compile(r"\b(add|adds|adding|create|make|write|insert|more|another|extra|new|generate|build)\b", re.I)
#: "remove the duplicate/copied/repeated slides".
WANTS_DEDUPE = re.compile(r"\b(duplicates?|duplicated|copies|copied|repeated|repeats?|same)\b", re.I)
WANTS_REMOVE = re.compile(r"\b(delete|remove|drop|clean|get rid|hata|hatao|mita|mitao)\b", re.I)


def split_deck(text: str) -> Tuple[str, List[str]]:
    """(cover, [slide markdown...]); each slide starts with its '# Title' line."""
    cover: List[str] = []
    slides: List[List[str]] = []
    fenced = False
    for line in (text or "").replace("\r\n", "\n").split("\n"):
        if line.startswith("```"):
            fenced = not fenced
        if not fenced and line.startswith("# "):
            slides.append([line])
        elif slides:
            slides[-1].append(line)
        else:
            cover.append(line)
    return "\n".join(cover).strip("\n"), ["\n".join(s).strip("\n") for s in slides]


def join_deck(cover: str, slides: List[str]) -> str:
    parts = [cover.strip("\n")] if cover.strip() else []
    parts += [s.strip("\n") for s in slides if s.strip()]
    return "\n\n".join(parts) + "\n"


def _fingerprint(slide: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", slide.lower()).strip()


def _title(slide: str) -> str:
    return slide.split("\n", 1)[0][2:].strip().lower()


def remove_duplicates(slides: List[str]) -> Tuple[List[str], int]:
    """Later copies of a slide go: the same content, or the same title with a
    body that adds nothing new. The first of each stays where it was."""
    kept: List[str] = []
    seen_body: Dict[str, int] = {}
    seen_title: Dict[str, int] = {}
    removed = 0
    for slide in slides:
        body = _fingerprint(slide)
        title = _title(slide)
        if body in seen_body:
            removed += 1
            continue
        if title and title in seen_title:
            earlier = _fingerprint(kept[seen_title[title]])
            words = set(body.split()) - set(earlier.split())
            if len(words) <= 3:
                removed += 1
                continue
        seen_body[body] = len(kept)
        seen_title.setdefault(title, len(kept))
        kept.append(slide)
    return kept, removed


def numbered(slides: List[str], limit_each: int = 700, total: int = 9000) -> str:
    """The deck as the model sees it: '[3] # Title / content' per slide."""
    out, used = [], 0
    for i, slide in enumerate(slides, 1):
        body = slide if len(slide) <= limit_each else slide[:limit_each] + "\n…"
        if used + len(body) > total:
            out.append("[%d] %s (content not shown)" % (i, slide.split("\n", 1)[0]))
            continue
        out.append("[%d] %s" % (i, body))
        used += len(body)
    return "\n\n".join(out)


def _slide_md(markdown: str) -> List[str]:
    _cover, slides = split_deck(markdown)
    return [s for s in slides if s.strip()]


def apply_ops(slides: List[str], ops: List[Dict], allow_new: bool) -> Tuple[List[str], List[str]]:
    """The model's operations on the numbered slides. Numbers always mean the
    slide as shown to the model, whatever ran before. Returns (slides, notes)."""
    count = len(slides)
    content = {i: s for i, s in enumerate(slides, 1)}   # original number -> markdown
    order = list(range(1, count + 1))                     # original numbers, in order
    after: Dict[int, List[str]] = {}                       # original number (0 = top) -> new slides
    notes: List[str] = []
    valid = lambda n: isinstance(n, int) and 1 <= n <= count  # noqa: E731

    for op in ops if isinstance(ops, list) else []:
        if not isinstance(op, dict):
            continue
        kind = str(op.get("op") or "").lower()
        if kind in ("replace", "edit", "update", "rewrite"):
            n = op.get("slide")
            new = _slide_md(str(op.get("markdown") or ""))
            if valid(n) and new:
                content[n] = new[0]
                # A replacement that is really several slides keeps the rest right after it.
                if len(new) > 1 and allow_new:
                    after.setdefault(n, []).extend(new[1:])
                notes.append("updated slide %d" % n)
        elif kind in ("delete", "remove"):
            targets = op.get("slides") if isinstance(op.get("slides"), list) else [op.get("slide")]
            for n in targets:
                if valid(n) and n in order:
                    order.remove(n)
                    notes.append("deleted slide %d" % n)
        elif kind == "move":
            n, to = op.get("slide"), op.get("to")
            if valid(n) and n in order and isinstance(to, int):
                order.remove(n)
                order.insert(max(0, min(len(order), to - 1)), n)
                notes.append("moved slide %d to %d" % (n, to))
        elif (kind in ("insert", "add", "append", "create", "new") or kind.startswith(("insert", "add"))
              or (not kind and op.get("markdown"))) and allow_new:
            where = op.get("after", count)
            where = where if isinstance(where, int) and 0 <= where <= count else count
            new = _slide_md(str(op.get("markdown") or ""))
            if new:
                after.setdefault(where, []).extend(new)
                notes.append("added %d slide%s" % (len(new), "" if len(new) == 1 else "s"))

    result = list(after.get(0, []))
    for n in order:
        result.append(content[n])
        result.extend(after.get(n, []))
    # Slides inserted after a slide that was then deleted still belong in the deck.
    for n, new in after.items():
        if n and n not in order:
            result.extend(new)
    return result, notes


def slides_from_reply(plan: Dict, reply: str) -> List[str]:
    """Slides a model wrote outside "ops" - {"slides": [...]}, {"deck": "..."}
    or plain Markdown. Asked to make a deck on an empty page, a local model
    answered that way and the deck stayed empty: "Nothing to change"
    (2026-11-22)."""
    found: List[str] = []
    listed = plan.get("slides") if isinstance(plan, dict) else None
    if isinstance(listed, list):
        for item in listed:
            text = item.get("markdown") or item.get("content") or "" if isinstance(item, dict) else str(item or "")
            if isinstance(item, dict) and item.get("title") and not str(text).lstrip().startswith("# "):
                text = "# %s\n%s" % (item["title"], text)
            found += _slide_md(str(text))
    for key in ("deck", "markdown", "content"):
        if not found and isinstance(plan, dict) and isinstance(plan.get(key), str):
            found = _slide_md(plan[key])
    if not found and not plan:
        found = _slide_md(re.sub(r"^```\w*\n|\n```\s*$", "", (reply or "").strip()))
    return found


def deck_prompt(title: str, slides: List[str], command: str, themes, transitions, animations, backgrounds) -> str:
    return (
        "A slide deck titled %s. Its slides, numbered:\n\n%s\n\n"
        "The person asked: %s\n\n"
        "Answer with JSON only: {\"look\": {\"theme\": one of %s, \"transition\": one of %s, \"animation\": one of %s, "
        "\"background\": one of %s - each only if asked}, \"ops\": [operations], \"say\": one short sentence}.\n"
        "Operations, using the slide numbers above:\n"
        "  {\"op\": \"replace\", \"slide\": n, \"markdown\": \"# Title\\n- point\\n![photo: what it shows]()\"} - change, update, "
        "fix, rewrite, improve or translate an existing slide\n"
        "  {\"op\": \"delete\", \"slides\": [n, ...]} - remove slides\n"
        "  {\"op\": \"move\", \"slide\": n, \"to\": m} - reorder\n"
        "  {\"op\": \"insert\", \"after\": n, \"markdown\": \"# Title\\n...\"} - ONLY when the person asks for new or "
        "additional slides (0 = before the first)\n"
        "Rules: change slides in place - never add a slide to stand in for one that should be changed or removed. "
        "Each slide has a '# Title', at most 5 bullets of under 15 words, and may have one picture line "
        "'![photo: a specific, concrete description of what the picture shows]()' (or ![video: ...]() / ![gif: ...]() "
        "when motion helps). A process, workflow, comparison flow or hierarchy is drawn as a diagram instead: a "
        "```mermaid block (flowchart LR or TD, short quoted labels; a block diagram as subgraph boxes; 'timeline' "
        "for dates; 'pie' for shares) under the title. A new deck of 4 or more slides has at least one diagram "
        "and pictures on most other slides. When a slide covers two or three things (AGV and AMR), each thing's "
        "points are followed by ITS OWN picture line describing that thing - one picture per thing. Differences, "
        "comparisons and specifications are a Markdown table (| Feature | A | B | and a | --- | row) with a line "
        "'Table: what it compares' above it, never bullets. A picture's description is written as its caption. "
        "No links. Keep the person's language."
        % (title, numbered(slides), command, list(themes), list(transitions), list(animations), list(backgrounds)))
