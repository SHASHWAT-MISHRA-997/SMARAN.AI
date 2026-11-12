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
:root{--ink:#18181b;--muted:#52525b;--line:#e4e4e7;--accent:#6366f1;--bg:#fafafa;--card:#ffffff}
@media (prefers-color-scheme:dark){:root{--ink:#f4f4f5;--muted:#a1a1aa;--line:#27272a;--accent:#818cf8;--bg:#09090d;--card:#12121a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);
font:16px/1.7 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:44px 24px 72px}
.spark-badge{display:inline-flex;align-items:center;gap:8px;font-size:.72rem;font-weight:700;letter-spacing:.12em;
text-transform:uppercase;color:var(--accent);background:rgba(99,102,241,.12);border:1px solid rgba(99,102,241,.3);
padding:4px 12px;border-radius:999px;margin-bottom:14px}
h1{font-size:2.15rem;line-height:1.2;margin:0 0 10px;letter-spacing:-.02em}
h2{margin-top:2.2rem;padding-bottom:6px;border-bottom:1px solid var(--line);font-size:1.35rem}
h3{margin-top:1.5rem;font-size:1.1rem}
.meta{color:var(--muted);font-size:.875rem;margin-bottom:20px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.domain-row{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:26px}
.domain-pill{font-size:.75rem;padding:3px 10px;border-radius:999px;background:var(--card);border:1px solid var(--line);color:var(--muted)}
a{color:var(--accent)}sup a{text-decoration:none;font-size:.75em;padding:1px 4px;border-radius:4px;background:rgba(99,102,241,.14);font-weight:600}
blockquote{margin:1rem 0;padding:.5rem 1rem;border-left:3px solid var(--accent);background:var(--card);border-radius:0 8px 8px 0;color:var(--muted)}
pre{overflow:auto;background:var(--card);border:1px solid var(--line);padding:14px;border-radius:10px}
table{width:100%;border-collapse:collapse;margin:1.2rem 0;font-size:.92rem}
th,td{border:1px solid var(--line);padding:8px 12px;text-align:left}th{background:var(--card)}
.sources{margin-top:44px;border-top:1px solid var(--line);padding-top:20px;font-size:.9rem}
.sources-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;list-style:none;padding:0}
.sources-grid li{padding:10px 12px;border-radius:10px;background:var(--card);border:1px solid var(--line);word-break:break-word;font-size:.84rem}
.sources .d{color:var(--muted);display:block;font-size:.75rem;margin-top:3px}
footer{margin-top:44px;color:var(--muted);font-size:.8rem;border-top:1px solid var(--line);padding-top:16px}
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
        '<li id="src-%d"><strong>[%d]</strong> <a href="%s" target="_blank" rel="noopener">%s</a> <span class="d">%s%s</span></li>'
        % (int(s["n"]), int(s["n"]), html.escape(s.get("url", ""), quote=True)
           if str(s.get("url", "")).startswith(("http://", "https://")) else "#",
           html.escape(s.get("title") or s.get("url", "")), html.escape(s.get("domain", "")),
           (", " + html.escape(s["date"])) if s.get("date") else "")
        for s in sources)
    domains = sorted({str(s.get("domain") or "").strip() for s in sources if s.get("domain")})[:10]
    domain_pills = "".join('<span class="domain-pill">%s</span>' % html.escape(d) for d in domains)
    stamp = time.strftime("%d %B %Y", time.localtime(when or time.time()))
    return ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            "<title>%s</title><style>%s</style></head><body><main>"
            "<div class=\"spark-badge\">⚡ SMARAN Sparkpage · Multi-Source Verified Synthesis</div>"
            "<h1>%s</h1>"
            "<div class=\"meta\"><span>Researched %s</span> · <span>%d verified sources</span></div>"
            "<div class=\"domain-row\">%s</div>%s"
            "<section class=\"sources\"><h2>Verified Sources (%d)</h2><ol class=\"sources-grid\">%s</ol></section>"
            "<footer>Made with SMARAN.AI Sparkpage Engine. Facts are cited to the sources above; check them before relying on them."
            "</footer></main></body></html>"
            % (html.escape(title), STYLE, html.escape(title), stamp, len(sources), domain_pills, body, len(sources), items))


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
