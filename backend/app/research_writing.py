"""Research first, then write: resumes and academic papers in the Office Suite.

People build resumes and papers in Microsoft 365 online, where formats shift,
because the offline app is paid; journals each want their own layout (one or
two columns, their citation style) and every company's ATS reads resumes its
own way (owner, 2026-11-23). So before writing either, the background web
crawler (answer_engine) reads what that company / role / journal actually
asks for, and the writing follows it:

  * a resume: ATS rules (one column, standard headings, keywords from the role,
    no tables or pictures), the company's and role's expectations;
  * a paper: the journal's author guidelines (structure, columns, citation
    style, length) and real published works on the topic from Crossref, added
    to the person's References library and cited as [@key] - never invented.
"""
from __future__ import annotations

import concurrent.futures
import logging
import re
from typing import Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

RESUME = re.compile(r"\b(resume|résumé|cv|curriculum vitae|biodata)\b", re.I)
PAPER = re.compile(r"\b(research paper|review paper|review article|survey paper|journal (paper|article)|conference paper|"
                   r"manuscript|thesis|dissertation|literature review|systematic review|term paper|academic paper|"
                   r"paper (for|on|about)|research article)\b", re.I)


def kind_of(instruction: str) -> str:
    if RESUME.search(instruction or ""):
        return "resume"
    if PAPER.search(instruction or ""):
        return "paper"
    return ""


def _target(instruction: str, words: str) -> str:
    """"for Google", "at Infosys", "in IEEE Access" - the name after the word."""
    m = re.search(r"\b(?:%s)\s+((?:[A-Z][\w&.+-]*|IEEE|ACM)(?:\s+(?:[A-Z][\w&.+-]*|of|for|and|&|on)){0,6})" % words, instruction or "")
    return re.sub(r"\s+(?:of|for|and|&|on)$", "", m.group(1)).strip() if m else ""


def _role(instruction: str) -> str:
    m = re.search(r"\b(?:as an?|for an?|for the|role of|position of)\s+([A-Za-z][\w /+.-]{2,50}?)(?:\s+(?:at|in|role|position|job)\b|[,.]|$)", instruction or "", re.I)
    return m.group(1).strip() if m else ""


def _topic(instruction: str) -> str:
    m = re.search(r"\b(?:on|about|regarding|titled|topic)\s+(.{6,140}?)(?:\s+(?:for|in|to be submitted|with)\b|[.;]|$)", instruction or "", re.I)
    return (m.group(1) if m else instruction or "").strip(" \"'")


def _gather(questions: List[str], emit: Callable[[str], None]) -> List[Dict]:
    from app import answer_engine
    sources: List[Dict] = []
    seen = set()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for found in pool.map(lambda q: answer_engine.research_retrying(q, mode="quick").get("sources", []), questions):
            for src in found:
                if src.get("url") in seen:
                    continue
                seen.add(src.get("url"))
                sources.append(src)
    for n, src in enumerate(sources, 1):
        src["n"] = n
    emit("Read %d sources" % len(sources))
    return sources[:10]


def style_from(text: str, journal: str) -> Dict:
    """The layout a journal's guidelines ask for, as the ribbon's settings."""
    low = (text or "").lower() + " " + (journal or "").lower()
    cite = "apa"
    for style, pattern in (("ieee", r"\bieee\b"), ("vancouver", r"vancouver|icmje|nlm style"), ("harvard", r"\bharvard\b"),
                           ("chicago", r"\bchicago\b"), ("mla", r"\bmla\b"), ("apa", r"\bapa\b")):
        if re.search(pattern, low):
            cite = style
            break
    two = bool(re.search(r"two[- ]column|double[- ]column|2[- ]column", low)) and not re.search(r"single[- ]column (manuscript|format|layout)", low)
    return {"citation_style": cite, "columns": 2 if two else 1, "font": "Times New Roman", "font_size": 10 if two else 12,
            "line_spacing": 1 if two else 1.5, "margins": "normal", "heading_numbers": True, "page_numbers": "bottom-center"}


RESUME_STYLE = {"font": "Calibri", "font_size": 11, "line_spacing": 1.15, "para_spacing": 4, "margins": "normal",
                "columns": 1, "heading_numbers": False, "page_numbers": "none", "orientation": "portrait"}


def prepare(instruction: str, user_id, emit: Callable[[str], None] = lambda _t: None) -> Optional[Dict]:
    """The research for a resume or a paper: {"kind", "prompt" (rules and
    evidence for the writer), "doc_style", "sources" [{title, domain}]}, or
    None when the request is neither."""
    kind = kind_of(instruction)
    if not kind:
        return None
    from app import answer_engine
    if kind == "resume":
        company = _target(instruction, r"at|for|in|with")
        role = _role(instruction) or "the role"
        emit("Researching %s resume expectations%s" % (role, " at " + company if company else ""))
        questions = ["ATS friendly resume format rules headings keywords %s" % role,
                     "%s resume skills keywords%s" % (role, " " + company if company else "")]
        if company:
            questions.append("%s %s hiring what recruiters look for resume" % (company, role))
        sources = _gather(questions, emit)
        prompt = (
            "Write an ATS-friendly resume in Markdown, using the research below about what applicant tracking "
            "systems, the company and the role expect. Rules: one column; the person's name as '# Name' then one "
            "contact line; standard headings as '## Summary', '## Skills', '## Experience', '## Projects', "
            "'## Education', '## Certifications' (leave out any the person has nothing for); no tables, pictures, "
            "icons, text boxes or columns; each experience as '### Role - Company (Month Year - Month Year)' with "
            "3-5 bullets that start with an action verb and give a measurable result; put the role's keywords from "
            "the research into the skills and bullets where they are true for the person. Use only facts the person "
            "gave in the request or the page; where a fact is missing write a short [placeholder] instead of "
            "inventing it. No links in square brackets, no notes to the reader.\n\nResearch:\n%s"
            % answer_engine.evidence_block(sources))
        return {"kind": kind, "prompt": prompt, "doc_style": dict(RESUME_STYLE),
                "sources": [{"title": s["title"], "domain": s["domain"]} for s in sources]}

    journal = _target(instruction, r"for|in|to|submitted to|journal")
    topic = _topic(instruction)
    emit("Researching %s author guidelines" % (journal or "journal"))
    questions = ["%s author guidelines manuscript format reference style" % (journal or "journal research paper"),
                 "%s paper structure sections word limit" % (journal or "academic research paper")]
    sources = _gather(questions, emit)
    guidelines = answer_engine.evidence_block(sources)
    style = style_from(guidelines, journal)
    # Real works on the topic, from Crossref, into the person's library.
    emit("Finding published works on %s" % topic[:60])
    refs: List[Dict] = []
    try:
        from app import citations
        found = citations.lookup(topic)[:6] + citations.lookup(topic + " review")[:4]
        library = citations.load(user_id) if user_id is not None else []
        taken = {r.get("key") for r in library}
        dois = {(r.get("doi") or "").lower(): r for r in library if r.get("doi")}
        for ref in found:
            if not ref.get("title") or not ref.get("authors"):
                continue
            existing = dois.get((ref.get("doi") or "").lower())
            if existing:
                refs.append(existing)
                continue
            ref["key"] = citations.make_key(ref, taken)
            taken.add(ref["key"])
            library.append(ref)
            refs.append(ref)
            dois[(ref.get("doi") or "").lower()] = ref
        if user_id is not None:
            citations.save(user_id, library)
    except Exception as exc:  # noqa: BLE001 - the paper can still be written without
        logger.info("crossref lookup failed: %s", exc)
    listed = "\n".join("@%s: %s (%s). %s. %s" % (r["key"], "; ".join(a.get("family", "") for a in r.get("authors", [])[:3]),
                                              r.get("year", "n.d."), r.get("title", ""), r.get("container", "")) for r in refs)
    emit("Found %d published works" % len(refs))
    prompt = (
        "Write the paper in Markdown, following the journal's author guidelines in the research below (structure, "
        "section names, length, tone). If the guidelines say nothing, use the usual structure: Abstract, Keywords, "
        "1 Introduction, 2 Related Work, 3 Methodology, 4 Results and Discussion, 5 Conclusion. Sections are '#' "
        "headings, subsections '##', without numbers (the editor numbers them). Cite ONLY the published works listed "
        "below, as [@key] right after the sentence they support - never invent a work, an author or a number; "
        "write nothing as a finding of a source unless its title supports it. Put comparisons in a Markdown table "
        "with a 'Table: ...' line above it, and a process as a ```mermaid flowchart. End with a line "
        "'[[bibliography]]' and nothing after it.\n\nPublished works you may cite:\n%s\n\nJournal guidelines "
        "research:\n%s" % (listed or "(none found - write without citations)", guidelines))
    return {"kind": kind, "prompt": prompt, "doc_style": style, "keys": [r["key"] for r in refs], "listed": listed,
            "sources": [{"title": s["title"], "domain": s["domain"]} for s in sources]
            + [{"title": "%s (%s)" % (r.get("title", ""), r.get("year", "")), "domain": "Crossref"} for r in refs]}
