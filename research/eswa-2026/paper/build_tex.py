"""Builds the LaTeX submission from the same sources as the Word build:
paper.txt, tables.json, refs/refs.json and figures/vector/*.pdf.

  latex/manuscript.tex     anonymized, elsarticle 5p two-column (ESWA allows
                           double-column only for LaTeX submissions)
  latex/supplementary.tex  the tables and figures listed in SUPP
  latex/references.bib     author-year (elsarticle-harv), alphabetical

Run: python build_tex.py   then compile with tools/tectonic (see render_tex.sh).
"""
import json
import re
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "latex"
SRC = (HERE / "paper.txt").read_text(encoding="utf-8").replace("\r", "")
TABLES = json.loads((HERE / "tables.json").read_text(encoding="utf-8"))
REFS = json.loads((HERE / "refs" / "refs.json").read_text(encoding="utf-8"))
TITLE = ("Safe intent routing for code-mixed English--Hindi desktop assistants: a cost-sensitive "
         "deterministic router versus a local large language model")

# Moved to the supplementary file so that the main paper fits 8 pages.
SUPP = ["t_features", "t_translit", "t_data", "t_boot", "fig4_by_language", "t_subtype", "fig5_noise"]

DEVA = re.compile(r"[\u0900-\u097F][\u0900-\u097F\u200c\u200d]*(?:\s+[\u0900-\u097F][\u0900-\u097F\u200c\u200d]*)*")


def esc(s):
    """Escape plain text for LaTeX (no markup)."""
    rep = {"\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#", "_": r"\_",
           "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}
    s = "".join(rep.get(c, c) for c in s)
    sym = {"≤": r"$\le$", "≥": r"$\ge$", "∈": r"$\in$", "≠": r"$\neq$", "×": r"$\times$", "±": r"$\pm$",
           "λ": r"$\lambda$", "Δ": r"$\Delta$", "✓": r"\cmark{}", "✗": r"\xmark{}", "□": r"$\square$", "−": r"$-$"}
    for k, v in sym.items():
        s = s.replace(k, v)
    s = DEVA.sub(lambda m: r"{\deva " + m.group(0) + "}", s)
    # straight double quotes -> TeX quotes
    s = re.sub(r'"([^"]*)"', r"``\1''", s)
    return s


ORDER = {"fig": {}, "tab": {}}


def number_items():
    main_f = main_t = sup_f = sup_t = 0
    for line in SRC.split("\n"):
        m = re.match(r"^!(FIG|TAB) (\S+)", line)
        if not m:
            continue
        kind, key = m.group(1), m.group(2)
        if kind == "FIG":
            if key in SUPP:
                sup_f += 1
                ORDER["fig"][key] = "S%d" % sup_f
            else:
                main_f += 1
                ORDER["fig"][key] = str(main_f)
        else:
            if key in SUPP:
                sup_t += 1
                ORDER["tab"][key] = "S%d" % sup_t
            else:
                main_t += 1
                ORDER["tab"][key] = str(main_t)


def inline(text):
    """paper.txt inline markup -> LaTeX."""
    out, last = [], 0
    pat = re.compile(r"\*\*[^*]+\*\*|\*[^*]+\*|\[@!?[^\]]+\]|\{[TF]:[a-z0-9_]+\}|[A-Za-zλ]̂?_\{[^}]+\}|[A-Za-zλ]+\^\{[^}]+\}|10\^\{[^}]+\}")
    for m in pat.finditer(text):
        out.append(esc(text[last:m.start()]))
        t = m.group(0)
        if t.startswith("**"):
            out.append(r"\textbf{" + esc(t[2:-2]) + "}")
        elif t.startswith("*"):
            out.append(r"\emph{" + esc(t[1:-1]) + "}")
        elif t.startswith("[@!"):
            out.append(r"\citet{" + t[3:-1] + "}")
        elif t.startswith("[@"):
            out.append(r"\citep{" + t[2:-1] + "}")
        elif t.startswith("{T:"):
            out.append("Table~" + ORDER["tab"][t[3:-1]])
        elif t.startswith("{F:"):
            out.append("Fig.~" + ORDER["fig"][t[3:-1]])
        else:
            out.append("$" + math(t) + "$")
        last = m.end()
    out.append(esc(text[last:]))
    return "".join(out)


WORDS = ["FAR", "MAR", "FA", "MA", "WA", "none", "otherwise", "if", "and", "act", "N"]


def math(s):
    """Small math in paper.txt syntax (x_{sub}, x^{sup}, \\frac) -> LaTeX math."""
    s = s.replace("R̂", r"\hat{R}").replace("λ", r"\lambda ").replace("∈", r"\in ").replace("≠", r"\neq ")
    s = s.replace("−", "-").replace("|{", r"|\{").replace("}|", r"\}|")
    s = re.sub(r"_\{([^}]+)\}", lambda m: "_{" + (r"\mathrm{" + m.group(1) + "}" if len(m.group(1)) > 1 and m.group(1).isalpha() else m.group(1)) + "}", s)
    for w in ("FAR", "MAR", "FA", "MA", "WA", "otherwise", "none"):
        s = re.sub(r"(?<![A-Za-z\\])" + w + r"(?![A-Za-z])", r"\\mathrm{" + w + "}", s)
    s = re.sub(r"(?<![A-Za-z\\{])(if|and)(?![A-Za-z])", r"\\text{ \1 }", s)
    return s


def equation(num, body):
    lines = [math(x.strip()) for x in body.split(" || ")]
    if len(lines) == 1:
        return "\\begin{equation}\n" + lines[0] + "\\tag{" + num.strip("()") + "}\n\\end{equation}\n"
    return "\\begin{equation}\n\\begin{aligned}\n" + " \\\\\n".join("&" + x for x in lines) + "\n\\end{aligned}\\tag{" + num.strip("()") + "}\n\\end{equation}\n"


CAPS = {
    "t_features": ("Subsystems of SMARAN.AI (version 1.1.17) and the route that reaches each of them.", None),
    "t_translit": ("Output of the script normalisation on held-out Devanagari utterances (Set B). The first of the generated spelling variants is shown.",
                   "✓ correct, ✗ incorrect. Failures arise when the romanised verb or noun has a spelling absent from the patterns (minimaaiz, shuroo), or when a Devanagari assistant control is matched by a computer pattern."),
    "t_data": ("Composition of the two benchmarks by language and gold route.", None),
    "t_main": ("Routing results on the held-out set (B). Accuracy with 95% Wilson interval (MuRIL: mean ± SD over five seeds); FA, false actuations (false-actuation rate, %); MA, missed actions (missed-action rate, %); WA, wrong actions; λ*, crossover cost ratio against the full router (Eq. 4), above which the router has the lower expected cost; latency is the median per decision.",
               "Set B has 127 non-action and 113 action items. Qwen-I, Qwen2.5-7B-Instruct. λ* is – when the router has both fewer unwanted and fewer missed actions (it dominates), or, for the keyword baseline and the ablation, when the router does not have fewer unwanted actions (Section 6.2). The trained classifiers ran on the processor and the LLMs on the graphics card; a cascade's latency is at least that of the LLM."),
    "t_boot": ("Paired differences from the full router on Set B, in percentage points, with 95% paired-bootstrap intervals (10,000 resamples), and the exact McNemar p-value for accuracy. For MuRIL the range over five seeds is given.", None),
    "t_external": ("Binary act-or-answer results on external, human-written test data (pre-registered mapping, Section 5.3). Accuracy, false-actuation rate (FAR) and missed-action rate (MAR), in %. LLMs and cascades were run on a stratified sample of 250 act and 250 answer items per corpus; p is the paired-bootstrap p-value for the difference in FAR from the router on that sample. LLMs are zero-shot; the cascades combine the router with Qwen2.5-7B-Instruct.", None),
    "t_subtype": ("Errors on Set B by subtype: missed actions for action subtypes and false actuations for the others. LLMs are zero-shot.", None),
}
HEAD = {
    "t_features": (["Subsystem", "What it does", "Route"], "p{0.17\\textwidth}p{0.6\\textwidth}l"),
    "t_translit": (["Devanagari input", "Romanised (first variant)", "Var.", "Gold", "Router"], "llccc"),
    "t_data": (["Set", "Language", "comp.", "app", "build", "none", "Total"], "llrrrrr"),
    "t_main": (["System", "Accuracy, \\% (95\\% CI)", "Macro-F1", "FA (FAR \\%)", "MA (MAR \\%)", "WA", "$\\lambda^*$", "Latency (ms)"], "lccccccc"),
    "t_boot": (["System minus full router", "$\\Delta$ Accuracy", "$\\Delta$ FAR", "$\\Delta$ MAR", "McNemar $p$"], "lcccc"),
    "t_external": (["System", "Acc.", "FAR", "MAR", "$p$"], "lrrrr"),
    "t_subtype": (["Subtype", "Gold", "n", "Rules", "TF-IDF", "Q-Coder", "Q-Instr.", "Llama"], "llrrrrrr"),
}
WIDE = {"t_features", "t_translit", "t_main", "t_boot"}


def table(key):
    head, spec = HEAD[key]
    rows = TABLES[key]
    ncol = len(head)
    body = []
    for r in rows:
        if len(r) == 1:
            body.append("\\midrule\n\\multicolumn{%d}{l}{\\textit{%s}}\\\\" % (ncol, esc(r[0])))
            continue
        cells = [esc(str(c)) for c in r]
        if key == "t_main" and "ours" in r[0]:
            cells = ["\\textbf{" + c + "}" for c in cells]
        if key == "t_data" and r[1] == "Total":
            cells = ["\\textbf{" + c + "}" if c else c for c in cells]
        body.append(" & ".join(cells) + " \\\\")
    env = "table*" if key in WIDE else "table"
    cap, note = CAPS[key]
    if key == "t_data":
        note = "Subtypes, Set A: %s. Set B: %s." % (TABLES["t_data_subtypes"]["a"], TABLES["t_data_subtypes"]["b"])
    size = "\\footnotesize" if key in WIDE else "\\scriptsize"
    s = "\\begin{%s}[!t]\n\\centering\n\\caption{%s}\\label{tab:%s}\n%s\n\\setlength{\\tabcolsep}{3.5pt}\n\\begin{tabular}{%s}\n\\toprule\n%s \\\\\n\\midrule\n%s\n\\bottomrule\n\\end{tabular}\n" % (
        env, inline(cap), key, size, spec, " & ".join("\\textbf{%s}" % h for h in head), "\n".join(body).replace("\\midrule\n", "", 1) if body and body[0].startswith("\\midrule") else "\n".join(body))
    if note:
        s += "\\par\\smallskip\\parbox{\\linewidth}{\\scriptsize %s}\n" % inline(note)
    return s + "\\end{%s}\n" % env


def figure(key, width, cap):
    wide = width == "full"
    env = "figure*" if wide else "figure"
    return "\\begin{%s}[!t]\n\\centering\n\\includegraphics[width=%s]{figures/%s.pdf}\n\\caption{%s}\\label{fig:%s}\n\\end{%s}\n" % (
        env, "0.78\\textwidth" if wide else "0.92\\columnwidth", key, inline(cap), key, env)


PREAMBLE = r"""\documentclass[5p,twocolumn,authoryear]{elsarticle}
\usepackage{newtxmath}
\usepackage{fontspec}
\setmainfont{texgyretermes}[Extension=.otf,UprightFont=*-regular,BoldFont=*-bold,ItalicFont=*-italic,BoldItalicFont=*-bolditalic]
\newfontfamily\deva[Script=Devanagari,Path=./,Scale=0.95]{Hind-Regular.ttf}
\usepackage{amsmath,booktabs,graphicx,pifont,xcolor}
\usepackage[hidelinks]{hyperref}
\newcommand{\cmark}{\ding{51}}
\newcommand{\xmark}{\ding{55}}
\biboptions{authoryear}
\journal{Expert Systems with Applications}
"""


def build_main():
    parts = [PREAMBLE, "\\begin{document}\n\\begin{frontmatter}\n\\title{%s}\n" % TITLE]
    blocks = [b.strip() for b in re.split(r"\n\s*\n", SRC) if b.strip()]
    supp_items = []
    in_decl = False
    for b in blocks:
        if b.startswith("#ABSTRACT"):
            parts.append("\\begin{abstract}\n" + inline(b.replace("#ABSTRACT", "").strip()) + "\n\\end{abstract}\n")
            continue
        if b.startswith("#KEYWORDS"):
            kws = [k.strip() for k in b.replace("#KEYWORDS", "").strip().split(";")]
            parts.append("\\begin{keyword}\n" + " \\sep ".join(esc(k) for k in kws) + "\n\\end{keyword}\n\\end{frontmatter}\n")
            continue
        if b.startswith("#DECLARATIONS"):
            in_decl = True
            b = b.replace("#DECLARATIONS", "").strip()
            if not b:
                continue
        if b.startswith("# "):
            parts.append("\\section{%s}\n" % esc(re.sub(r"^\d+\.\s*", "", b[2:])))
            continue
        if b.startswith("## "):
            parts.append("\\subsection{%s}\n" % esc(re.sub(r"^\d+\.\d+\s*", "", b[3:])))
            continue
        if b.startswith("!FIG "):
            key, width, cap = [x.strip() for x in b[5:].split("|", 2)]
            if key in SUPP:
                supp_items.append(("fig", key, width, cap))
            else:
                parts.append(figure(key, width, cap))
            continue
        if b.startswith("!TAB "):
            key = b[5:].strip()
            if key in SUPP:
                supp_items.append(("tab", key, None, None))
            else:
                parts.append(table(key))
            continue
        if b.startswith("!EQ "):
            rest = b[4:]
            cut = rest.index("|")
            parts.append(equation(rest[:cut].strip(), rest[cut + 1:].strip()))
            continue
        if all(l.startswith("- ") for l in b.split("\n")):
            parts.append("\\begin{itemize}\n" + "\n".join("\\item " + inline(l[2:]) for l in b.split("\n")) + "\n\\end{itemize}\n")
            continue
        if in_decl:
            m = re.match(r"\*\*(.+?)\*\*\s*(.*)", b, re.S)
            parts.append("\\paragraph{%s.} %s\n\n" % (esc(m.group(1).rstrip(".")), inline(m.group(2))))
            continue
        parts.append(inline(b.replace("\n", " ")) + "\n\n")
    parts.append("\\paragraph{Supplementary material.} Supplementary material associated with this article (%s) is provided in a separate file.\n\n" % ", ".join(
        ("Table~" if k == "tab" else "Fig.~") + ORDER[k if k == "tab" else "fig"][key] for k, key, _, _ in supp_items))
    parts.append("\\bibliographystyle{elsarticle-harv}\n\\bibliography{references}\n\\end{document}\n")
    return "".join(parts), supp_items


def build_supp(items):
    s = [PREAMBLE.replace("[5p,twocolumn,authoryear]", "[preprint,authoryear]"),
         "\\renewcommand{\\thetable}{S\\arabic{table}}\n\\renewcommand{\\thefigure}{S\\arabic{figure}}\n",
         "\\begin{document}\n\\begin{frontmatter}\n\\title{Supplementary material for: %s}\n\\end{frontmatter}\n" % TITLE,
         "This file contains the tables and figures referred to in the main text as %s.\n\n" % ", ".join(
             ("Table~" if k == "tab" else "Fig.~") + ORDER[k if k == "tab" else "fig"][key] for k, key, _, _ in items)]
    for kind, key, width, cap in items:
        if kind == "tab":
            s.append(table(key).replace("table*", "table").replace("[!t]", "[!h]"))
        else:
            fig = figure(key, width, cap).replace("[!t]", "[!h]").replace("figure*", "figure")
            s.append(fig.replace("0.92\\columnwidth", "0.55\\textwidth").replace("0.78\\textwidth", "\\textwidth"))
    s.append("\\end{document}\n")
    return "".join(s)


ACC = {"́": "'", "̀": "`", "̂": "^", "̃": "~", "̈": '"', "̌": "v", "̆": "u",
       "̧": "c", "̊": "r", "̄": "=", "̇": ".", "̨": "k"}
SPECIAL = {"ł": r"{\l}", "Ł": r"{\L}", "ø": r"{\o}", "Ø": r"{\O}", "ß": r"{\ss}", "æ": r"{\ae}", "œ": r"{\oe}", "ı": r"{\i}"}


def texify(s):
    """Non-ASCII letters -> BibTeX-safe accent macros (8-bit BibTeX breaks
    multi-byte letters when it abbreviates first names)."""
    import unicodedata
    out = []
    for ch in s:
        if ord(ch) < 128:
            out.append(ch)
        elif ch in SPECIAL:
            out.append(SPECIAL[ch])
        else:
            d = unicodedata.normalize("NFD", ch)
            if len(d) == 2 and d[1] in ACC:
                out.append("{\\%s{%s}}" % (ACC[d[1]], d[0]) if ACC[d[1]].isalpha() else "{\\%s%s}" % (ACC[d[1]], d[0]))
            else:
                out.append(ch)
    return "".join(out)


def bib():
    return texify(_bib())


def _bib():
    out = []
    for k, r in REFS.items():
        def prot(t):  # keep acronyms and capitals as written
            return re.sub(r"(\b[A-Za-z]*[A-Z][A-Za-z0-9.\-]*[A-Z0-9][A-Za-z0-9\-]*\b|\b[A-Z][a-z]+\b)", r"{\1}", t)
        authors = " and ".join("{%s}, %s" % (f, g) if g else "{%s}" % f for f, g in r["authors"])
        if len(r["authors"]) > 20:
            authors = " and ".join("{%s}, %s" % (f, g) for f, g in r["authors"][:19]) + " and others"
        f = ["author = {%s}" % authors, "title = {%s}" % prot(r["title"].replace("&", "\\&")), "year = {%s}" % r["year"]]
        cont = (r.get("container") or "").replace("&", "\\&")
        pages = r.get("pages")
        if r.get("arxiv"):
            m = re.search(r", pp\. (\S+)$", cont)
            if m:
                pages, cont = m.group(1), cont[: m.start()]
        if r["type"] == "JOUR":
            typ = "article"
            f.append("journal = {%s}" % cont)
            if r.get("volume"):
                f.append("volume = {%s}" % r["volume"])
            if r.get("article"):
                f.append("pages = {%s}" % r["article"])
            elif pages:
                f.append("pages = {%s}" % pages.replace(" to ", "--").replace("-", "--"))
        elif cont:
            typ = "inproceedings"
            f.append("booktitle = {%s}" % cont)
            if pages:
                f.append("pages = {%s}" % pages.replace(" to ", "--").replace("-", "--").replace("----", "--"))
        else:
            typ = "misc"
            f.append("howpublished = {arXiv preprint arXiv:%s}" % r["arxiv"])
        if r.get("doi"):
            f.append("doi = {%s}" % r["doi"])
        out.append("@%s{%s,\n  %s\n}\n" % (typ, k, ",\n  ".join(f)))
    return "\n".join(out)


def main():
    number_items()
    OUT.mkdir(exist_ok=True)
    (OUT / "figures").mkdir(exist_ok=True)
    for p in (HERE / "figures" / "vector").glob("*.pdf"):
        shutil.copy(p, OUT / "figures" / p.name)
    tex, items = build_main()
    (OUT / "manuscript.tex").write_text(tex, encoding="utf-8")
    (OUT / "supplementary.tex").write_text(build_supp(items), encoding="utf-8")
    (OUT / "references.bib").write_text(bib(), encoding="utf-8")
    cited = set(k for g in re.findall(r"\[@!?([^\]]+)\]", SRC) for k in g.split(","))
    assert cited <= set(REFS), cited - set(REFS)
    print("latex written:", len(cited), "cited references;", "supplement:", [k for _, k, _, _ in items], ORDER)


if __name__ == "__main__":
    main()
