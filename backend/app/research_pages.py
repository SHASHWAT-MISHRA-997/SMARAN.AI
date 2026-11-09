"""A research page: one question, researched on the web, written up with
numbered sources - as a single HTML file you can send to anyone.

It is a file, not a link. SMARAN used to serve "public links" from the PC,
which only worked while the PC was on and reachable (see the note in
ShareConversation.jsx); a self-contained page works anywhere, offline, and
opens in any browser. It has no scripts: styles inline, sources at the end,
every [n] a jump to its source.

The writing follows the answer engine's own rules (app/answer_engine.py):
every fact cited, only the sources given, disagreements said, gaps admitted.
Citations that point at a source that does not exist are removed before the
page is made.
"""
from __future__ import annotations

import asyncio
import html
import re
import time
from typing import Callable, Dict, List

Emit = Callable[[str], None]
MODES = ("quick", "deep")


class PageError(RuntimeError):
    """A message written to be shown to the person."""


STYLE = """
:root{--ink:#18181b;--muted:#52525b;--line:#e4e4e7;--accent:#4f46e5;--bg:#fff}
@media (prefers-color-scheme:dark){:root{--ink:#f4f4f5;--muted:#a1a1aa;--line:#27272a;--accent:#a5b4fc;--bg:#0b0b0f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);
font:16px/1.65 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:40px 20px 64px}
h1{font-size:2rem;line-height:1.2;margin:0 0 8px}h2{margin-top:2rem}h3{margin-top:1.5rem}
.meta{color:var(--muted);font-size:.875rem;margin-bottom:28px}
a{color:var(--accent)}sup a{text-decoration:none;font-size:.75em;padding:0 1px}
blockquote{margin:1rem 0;padding:.25rem 1rem;border-left:3px solid var(--accent);color:var(--muted)}
pre{overflow:auto;background:rgba(127,127,127,.1);padding:12px;border-radius:8px}
.sources{margin-top:40px;border-top:1px solid var(--line);padding-top:16px;font-size:.9rem}
.sources li{margin:6px 0;word-break:break-word}.sources .d{color:var(--muted)}
footer{margin-top:40px;color:var(--muted);font-size:.8rem}
"""


def _safe_links(body: str) -> str:
    """Only web links survive; a model could write a javascript: link."""
    return re.sub(r'href="(?!https?://|#)[^"]*"', 'href="#"', body)


def render(title: str, markdown: str, sources: List[Dict], when: float = 0.0) -> str:
    from app import pages
    known = {int(s["n"]) for s in sources}
    markdown = re.sub(r"\[(\d+)\]", lambda m: m.group(0) if int(m.group(1)) in known else "", markdown)
    body = _safe_links(pages._body_html(pages.blocks(markdown)))
    body = re.sub(r"\[(\d+)\]", lambda m: '<sup><a href="#src-%s">[%s]</a></sup>' % (m.group(1), m.group(1)), body)
    items = "".join(
        '<li id="src-%d">[%d] <a href="%s">%s</a> <span class="d">%s%s</span></li>'
        % (int(s["n"]), int(s["n"]), html.escape(s.get("url", ""), quote=True)
           if str(s.get("url", "")).startswith(("http://", "https://")) else "#",
           html.escape(s.get("title") or s.get("url", "")), html.escape(s.get("domain", "")),
           (", " + html.escape(s["date"])) if s.get("date") else "")
        for s in sources)
    stamp = time.strftime("%d %B %Y", time.localtime(when or time.time()))
    return ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            "<title>%s</title><style>%s</style></head><body><main><h1>%s</h1>"
            "<div class=\"meta\">Researched %s from %d sources</div>%s"
            "<section class=\"sources\"><h2>Sources</h2><ol style=\"list-style:none;padding:0\">%s</ol></section>"
            "<footer>Made with SMARAN.AI. Facts are cited to the sources above; check them before relying on them."
            "</footer></main></body></html>"
            % (html.escape(title), STYLE, html.escape(title), stamp, len(sources), body, items))


async def write(question: str, sources: List[Dict]) -> str:
    from app import answer_engine, llm_text
    system = answer_engine.instructions(time.strftime("%d %B %Y")) + (
        "\nWrite a well-organised research page in Markdown: a 2-3 sentence summary first, then sections with "
        "## headings, bullets where they help. Do not add a title line or a sources list.")
    prompt = "Question: %s\n\nSources:\n%s" % (question, llm_text.data(answer_engine.evidence_block(sources)))
    reply = (await llm_text.ask(system, prompt)).strip()
    if len(reply) < 200:
        raise PageError("The model did not write a usable page. Try again, or another model.")
    return answer_engine.clean_citations(answer_engine.normalise_citations(reply), sources)


async def make(question: str, mode: str = "quick", emit: Emit = lambda _t: None) -> Dict:
    from app import answer_engine, drive
    question = " ".join(str(question or "").split())[:500]
    if len(question) < 5:
        raise PageError("Ask a question or name a topic.")
    emit("Researching on the web")
    found = await asyncio.to_thread(answer_engine.research_retrying, question, mode="deep" if mode == "deep" else "quick",
                                    emit=lambda e: emit(e.get("text", "")) if isinstance(e, dict) and e.get("text") else None)
    sources = found.get("sources") or []
    if not sources:
        raise PageError("Nothing useful was found on the web for that. Try other words.")
    emit("Writing the page from %d sources" % len(sources))
    markdown = await write(question, sources)
    page = render(question, markdown, sources)
    public = [{"n": s["n"], "title": s.get("title", ""), "url": s.get("url", "")} for s in sources]
    return drive.add(page.encode("utf-8"), name="Research - %s.html" % question[:70], kind="page",
                     source=question, meta={"question": question, "sources": public, "mode": mode,
                                            "markdown": markdown[:20000]})
