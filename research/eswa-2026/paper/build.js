// Builds the anonymized Word manuscript (single column, as ESWA requires for
// Word files), the reference files (RIS, BibTeX) and the reference list from
// paper.txt, refs/refs.json, tables.json and figures/. Citations are APA
// author-year; every table and figure is kept in this one file.
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  HeadingLevel, BorderStyle, TabStopType, ShadingType, Footer, PageNumber, VerticalAlign, LineNumberRestartFormat,
  Math: MathObj, MathRun, MathFraction, MathSubScript, MathSuperScript,
} = require("docx");

const HERE = __dirname;
const src = fs.readFileSync(path.join(HERE, "paper.txt"), "utf8").replace(/\r/g, "");
const refs = JSON.parse(fs.readFileSync(path.join(HERE, "refs", "refs.json"), "utf8"));
const tables = JSON.parse(fs.readFileSync(path.join(HERE, "tables.json"), "utf8"));

// ---------- APA citations ----------
const cited = [];
for (const m of src.matchAll(/\[@!?([^\]]+)\]/g)) {
  for (const k of m[1].split(",")) {
    if (!refs[k]) throw new Error("unknown reference " + k);
    if (!cited.includes(k)) cited.push(k);
  }
}
const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const surname = (k) => refs[k].authors[0][0];
const order = [...cited].sort((a, b) => {
  const ra = refs[a], rb = refs[b];
  // surname, then initials, then the following authors (APA ordering)
  const ka = ra.authors.map((x) => fold(x[0] + " " + (x[1] || ""))).join(" | "), kb = rb.authors.map((x) => fold(x[0] + " " + (x[1] || ""))).join(" | ");
  return fold(surname(a)).localeCompare(fold(surname(b))) || ka.localeCompare(kb) || ra.year - rb.year || ra.title.localeCompare(rb.title);
});
function names(k, amp) {
  const a = refs[k].authors;
  if (a.length === 1) return a[0][0];
  if (a.length === 2) return a[0][0] + (amp ? " & " : " and ") + a[1][0];
  return a[0][0] + " et al.";
}
// Same label and year -> a, b suffixes in reference-list order (as natbib does).
const yearOf = {};
{
  const groups = {};
  for (const k of order) (groups[names(k, true) + "|" + refs[k].year] ||= []).push(k);
  for (const g of Object.values(groups)) g.forEach((k, i) => (yearOf[k] = refs[k].year + (g.length > 1 ? "abcdefgh"[i] : "")));
}
function citeText(keys, narrative) {
  if (narrative) {
    const parts = keys.map((k) => names(k, false) + " (" + yearOf[k] + ")");
    return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
  }
  return "(" + keys.map((k) => names(k, true) + ", " + yearOf[k]).join("; ") + ")";
}

// ---------- layout ----------
const FONT = "Times New Roman";
const PAGE_W = 11906, PAGE_H = 16838, MARGIN = 1440;
const FULL = PAGE_W - 2 * MARGIN;
const PX = (dxa) => Math.round((dxa / 1440) * 96);
const SZ = 24; // 12 pt
const LINE = 360; // 1.5 spacing
const runFont = { ascii: FONT, hAnsi: FONT, cs: "Nirmala UI", eastAsia: FONT };

let figN = 0, tabN = 0;
const figNum = {}, tabNum = {};
for (const line of src.split("\n")) {
  let m;
  if ((m = line.match(/^!FIG (\S+)/))) figNum[m[1]] = ++figN;
  if ((m = line.match(/^!TAB (\S+)/))) tabNum[m[1]] = ++tabN;
}

// Inline markup: **bold**, *italic*, [@cites], [@!narrative], {T:key}, {F:key}, x_{sub}, x^{sup}.
function runs(text, opts = {}) {
  const out = [];
  const size = opts.size || SZ;
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[@!?[^\]]+\]|\{[TF]:[a-z0-9_]+\}|[_^]\{[^}]+\})/g;
  let last = 0;
  const plain = (t, extra = {}) => new TextRun({ text: t, font: runFont, size, bold: opts.bold, italics: opts.italics, ...extra });
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(plain(text.slice(last, m.index)));
    const t = m[0];
    if (t.startsWith("_{") || t.startsWith("^{")) out.push(plain(t.slice(2, -1), { subScript: t[0] === "_", superScript: t[0] === "^" }));
    else if (t.startsWith("**")) out.push(plain(t.slice(2, -2), { bold: true }));
    else if (t.startsWith("[@!")) out.push(plain(citeText(t.slice(3, -1).split(","), true)));
    else if (t.startsWith("[@")) out.push(plain(citeText(t.slice(2, -1).split(","), false)));
    else if (t.startsWith("{T:")) out.push(plain("Table " + tabNum[t.slice(3, -1)]));
    else if (t.startsWith("{F:")) out.push(plain("Fig. " + figNum[t.slice(3, -1)]));
    else out.push(plain(t.slice(1, -1), { italics: true }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(plain(text.slice(last)));
  return out;
}

const body = (text, first = true) => new Paragraph({
  children: runs(text), alignment: AlignmentType.JUSTIFIED,
  spacing: { after: 120, line: LINE }, indent: first ? { firstLine: 400 } : undefined,
});

const caption = (label, text) => new Paragraph({
  children: [new TextRun({ text: label + " ", bold: true, font: runFont, size: 20 }), ...runs(text, { size: 20 })],
  alignment: AlignmentType.JUSTIFIED, spacing: { before: 80, after: 240, line: 276 },
});

function pngSize(file) {
  const b = fs.readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

function figure(name, wide, text) {
  const file = path.join(HERE, "figures", name + ".png");
  const [w, h] = pngSize(file);
  const width = PX(wide ? FULL : Math.round(FULL * 0.62));
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 200, after: 0 }, keepNext: true,
      // Vector SVG (sharp at any zoom); the 300-dpi PNG is the fallback.
      children: [new ImageRun({ type: "svg", data: fs.readFileSync(path.join(HERE, "figures", "vector", name + ".svg")),
        fallback: { type: "png", data: fs.readFileSync(file) }, transformation: { width, height: Math.round((width * h) / w) },
        altText: { title: name, description: text, name } })],
    }),
    caption("Fig. " + figNum[name] + ".", text),
  ];
}

const thin = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
function grid(header, rows, widths0, opts = {}) {
  const t0 = widths0.reduce((a, b) => a + b, 0);
  const widths = widths0.map((w) => Math.floor((w * FULL) / t0));
  const total = widths.reduce((a, b) => a + b, 0);
  const mk = (cells, isHead, isLast, span) => new TableRow({
    cantSplit: true, tableHeader: isHead,
    children: cells.map((c, j) => new TableCell({
      width: { size: span ? total : widths[j], type: WidthType.DXA }, columnSpan: span ? widths.length : undefined,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 30, bottom: 30, left: 60, right: 60 },
      borders: { top: isHead ? thin : none, bottom: isHead || isLast ? thin : none, left: none, right: none },
      shading: span ? { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } : undefined,
      children: [new Paragraph({
        keepNext: true,
        alignment: j === 0 || span || (opts.leftCols || []).includes(j) ? AlignmentType.LEFT : AlignmentType.CENTER,
        children: [new TextRun({ text: String(c).replace(/(^|[\s[(])-(?=\d)/g, "$1−"), font: runFont, size: opts.size || 18,
          bold: isHead || (opts.boldRow && opts.boldRow(cells)), italics: !!span })],
      })],
    })),
  });
  const trs = [mk(header, true, false)];
  rows.forEach((r, i) => trs.push(mk(r, false, i === rows.length - 1, r.length === 1)));
  return new Table({ width: { size: total, type: WidthType.DXA }, columnWidths: widths, rows: trs });
}
const tcap = (key, text) => new Paragraph({
  keepNext: true, spacing: { before: 240, after: 80, line: 276 }, alignment: AlignmentType.JUSTIFIED,
  children: [new TextRun({ text: "Table " + tabNum[key] + ". ", bold: true, font: runFont, size: 20 }), ...runs(text, { size: 20 })],
});
const tnote = (text) => new Paragraph({ keepLines: true, spacing: { before: 60, after: 240, line: 260 }, children: runs(text, { size: 18 }), alignment: AlignmentType.JUSTIFIED });

const TABLES = {
  t_features: () => [
    tcap("t_features", "Subsystems of SMARAN.AI (version 1.1.17) and the route that reaches each of them."),
    grid(["Subsystem", "What it does", "Route"], tables.t_features, [1900, 6300, 1438], { leftCols: [1] }),
  ],
  t_translit: () => [
    tcap("t_translit", "Output of the script normalisation on held-out Devanagari utterances (Set B). The first of the generated spelling variants is shown."),
    grid(["Devanagari input", "Romanised (first variant)", "Variants", "Gold route", "Router"], tables.t_translit, [3000, 3300, 900, 1200, 1238]),
    tnote("✓ correct, ✗ incorrect. Failures arise when the romanised verb or noun has a spelling absent from the patterns (minimaaiz, shuroo), or when a Devanagari assistant control is matched by a computer pattern."),
  ],
  t_data: () => [
    tcap("t_data", "Composition of the two benchmarks by language and gold route."),
    grid(["Set", "Language", "comp.", "app", "build", "none", "Total"], tables.t_data, [520, 1330, 560, 500, 520, 560, 650], { boldRow: (r) => r[1] === "Total" }),
    tnote("Subtypes, Set A: " + tables.t_data_subtypes.a + ". Set B: " + tables.t_data_subtypes.b + "."),
  ],
  t_main: () => [
    tcap("t_main", "Routing results on the held-out set (B). Accuracy with 95% Wilson interval (MuRIL: mean ± SD over five seeds); FA, false actuations (false-actuation rate, %); MA, missed actions (missed-action rate, %); WA, wrong actions; λ*, crossover cost ratio against the full router (Eq. 4), above which the router has the lower expected cost; latency is the median per decision."),
    grid(["System", "Accuracy, % (95% CI)", "Macro-F1", "FA (FAR %)", "MA (MAR %)", "WA", "λ*", "Latency (ms)"], tables.t_main, [2900, 1600, 750, 1050, 1050, 550, 1000, 838],
      { size: 16, boldRow: (r) => /ours/.test(r[0]) }),
    tnote("Set B has 127 non-action and 113 action items. Qwen-I, Qwen2.5-7B-Instruct. λ* is – when the router has both fewer unwanted and fewer missed actions (it dominates), or, for the keyword baseline and the ablation, when the router does not have fewer unwanted actions (Section 6.2). The trained classifiers ran on the processor and the LLMs on the graphics card; a cascade's latency is at least that of the LLM."),
  ],
  t_boot: () => [
    tcap("t_boot", "Paired differences from the full router on Set B, in percentage points, with 95% paired-bootstrap intervals (10,000 resamples), and the exact McNemar p-value for accuracy. For MuRIL the range over five seeds is given."),
    grid(["System minus full router", "Δ Accuracy", "Δ FAR", "Δ MAR", "McNemar p"], tables.t_boot, [2900, 1800, 1800, 1900, 1238]),
  ],
  t_external: () => [
    tcap("t_external", "Binary act-or-answer results on external, human-written test data (pre-registered mapping, Section 5.3). Accuracy, false-actuation rate (FAR) and missed-action rate (MAR), in %. LLMs and cascades were run on a stratified sample of 250 act and 250 answer items per corpus; p is the paired-bootstrap p-value for the difference in FAR from the router on that sample. LLMs are zero-shot; the cascades combine the router with Qwen2.5-7B-Instruct."),
    grid(["System", "Accuracy", "FAR", "MAR", "p (FAR vs router)"], tables.t_external, [3600, 1300, 1300, 1300, 1800]),
  ],
  t_subtype: () => [
    tcap("t_subtype", "Errors on Set B by subtype: missed actions for action subtypes and false actuations for the others. LLMs are zero-shot."),
    grid(["Subtype", "Gold", "n", "Rules", "TF-IDF", "Q-Coder", "Q-Instr.", "Llama"], tables.t_subtype, [2400, 900, 500, 700, 750, 800, 800, 700]),
  ],
};

// Word equations (OMML) from a small syntax: \frac{a}{b}, x_{i}, x^{*}.
function mathParts(s) {
  const out = [];
  let i = 0, buf = "";
  const group = (k) => {
    let depth = 0, j = k;
    for (; j < s.length; j++) { if (s[j] === "{") depth++; else if (s[j] === "}" && --depth === 0) break; }
    return [s.slice(k + 1, j), j + 1];
  };
  const flushBuf = () => { if (buf) { out.push(new MathRun(buf)); buf = ""; } };
  while (i < s.length) {
    if (s.startsWith("\\frac{", i)) {
      flushBuf();
      const [num, a] = group(i + 5);
      const [den, b] = group(a);
      out.push(new MathFraction({ numerator: mathParts(num), denominator: mathParts(den) }));
      i = b;
    } else if ((s[i] === "_" || s[i] === "^") && s[i + 1] === "{") {
      let base;
      if (buf) { base = [new MathRun(buf.slice(-1))]; buf = buf.slice(0, -1); flushBuf(); }
      else base = [out.pop()];
      const [sub, j] = group(i + 1);
      out.push(s[i] === "_" ? new MathSubScript({ children: base, subScript: mathParts(sub) })
        : new MathSuperScript({ children: base, superScript: mathParts(sub) }));
      i = j;
    } else { buf += s[i]; i++; }
  }
  flushBuf();
  return out;
}
function equation(numText, text) {
  const lines = text.split(" || ");
  return lines.map((line, k) => new Paragraph({
    tabStops: [{ type: TabStopType.CENTER, position: Math.round(FULL / 2) }, { type: TabStopType.RIGHT, position: FULL - 20 }],
    spacing: { before: k === 0 ? 120 : 40, after: k === lines.length - 1 ? 120 : 40 }, keepNext: k < lines.length - 1,
    children: [new TextRun({ text: "\t", font: runFont, size: SZ }),
      new MathObj({ children: mathParts(line.replace(/\s{2,}/g, "  ")) }),
      new TextRun({ text: "\t" + (k === lines.length - 1 ? numText : ""), font: runFont, size: SZ })],
  }));
}

// ---------- assemble ----------
const children = [];
const title = "Safe intent routing for code-mixed English–Hindi desktop assistants: a cost-sensitive deterministic router versus a local large language model";
children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360, line: 360 }, children: [new TextRun({ text: title, bold: true, font: runFont, size: 32 })] }));

const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 360, after: 120 }, children: [new TextRun({ text: t, bold: true, font: runFont, size: 26, color: "000000" })] });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 240, after: 100 }, children: [new TextRun({ text: t, italics: true, font: runFont, size: SZ, color: "000000" })] });
const blocks = src.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
let decl = false;
for (let bi = 0; bi < blocks.length; bi++) {
  let b = blocks[bi];
  if (b.startsWith("#ABSTRACT")) {
    children.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: "Abstract", bold: true, font: runFont, size: 26 })] }));
    children.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 200, line: LINE }, children: runs(b.replace("#ABSTRACT", "").trim()) }));
    continue;
  }
  if (b.startsWith("#KEYWORDS")) {
    children.push(new Paragraph({ spacing: { after: 240, line: LINE }, children: [new TextRun({ text: "Keywords: ", bold: true, font: runFont, size: SZ }), ...runs(b.replace("#KEYWORDS", "").trim())] }));
    continue;
  }
  if (b.startsWith("#DECLARATIONS")) {
    decl = true;
    b = b.replace("#DECLARATIONS", "").trim();
    if (!b) continue;
  }
  if (b.startsWith("# ")) { children.push(H1(b.slice(2))); continue; }
  if (b.startsWith("## ")) { children.push(H2(b.slice(3))); continue; }
  if (b.startsWith("!FIG ")) {
    const [name, width, ...cap] = b.slice(5).split("|").map((s) => s.trim());
    children.push(...figure(name, width === "full", cap.join("|")));
    continue;
  }
  if (b.startsWith("!TAB ")) { children.push(...TABLES[b.slice(5).trim()]()); continue; }
  if (b.startsWith("!EQ ")) {
    const rest = b.slice(4);
    const cut = rest.indexOf("|"); // only the first bar separates the number
    children.push(...equation(rest.slice(0, cut).trim(), rest.slice(cut + 1).trim()));
    continue;
  }
  if (b.split("\n").every((l) => l.startsWith("- "))) {
    for (const l of b.split("\n")) children.push(new Paragraph({ children: runs(l.slice(2)), alignment: AlignmentType.JUSTIFIED, spacing: { after: 80, line: LINE }, indent: { left: 400, hanging: 260 }, bullet: { level: 0 } }));
    continue;
  }
  if (decl) {
    const m = b.match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/);
    children.push(H2(m[1].replace(/\.$/, "")));
    children.push(body(m[2], false));
    continue;
  }
  const afterHeading = bi === 0 || /^#/.test(blocks[bi - 1]) || /^!/.test(blocks[bi - 1]);
  children.push(body(b.replace(/\n/g, " "), !afterHeading));
}

// ---------- APA reference list ----------
function initials(given) {
  return given.split(/\s+/).filter(Boolean).map((g) => g.split("-").map((p) => p[0] + ".").join("-")).join(" ");
}
function apaAuthors(a) {
  const n = a.map(([fam, giv]) => fam + (giv ? ", " + initials(giv) : ""));
  if (n.length === 1) return n[0];
  if (n.length <= 20) return n.slice(0, -1).join(", ") + ", & " + n[n.length - 1];
  return n.slice(0, 19).join(", ") + ", . . . " + n[n.length - 1];
}
const dash = (p) => (p || "").includes(" to ") ? p.replace(" to ", "–") : (p || "").replace(/-/g, "–");
function apaRef(k) {
  // Returns [text, italic?] segments.
  const r = refs[k];
  const seg = [[apaAuthors(r.authors) + " (" + yearOf[k] + "). " + r.title.replace(/\.$/, "") + ". ", false]];
  let cont = r.container || "", pages = r.pages;
  const m = cont.match(/, pp\. (\S+)$/);
  if (m) { pages = m[1]; cont = cont.slice(0, m.index); }
  if (r.type === "JOUR") {
    seg.push([cont + ", " + (r.volume || ""), true]);
    seg.push([(r.article ? ", Article " + r.article : pages ? ", " + dash(pages) : "") + ".", false]);
  } else if (cont) {
    seg.push(["In ", false], [cont, true], [(pages ? " (pp. " + dash(pages) + ")" : "") + (r.type === "CHAP" && r.publisher ? ". " + r.publisher : "") + ".", false]);
    if (r.arxiv) seg.push([" arXiv preprint arXiv:" + r.arxiv + ".", false]);
  } else {
    seg.push(["arXiv preprint arXiv:" + r.arxiv + ".", false]);
  }
  if (r.doi) seg.push([" https://doi.org/" + r.doi, false]);
  return seg;
}
children.push(H1("References"));
for (const k of order) {
  children.push(new Paragraph({
    alignment: AlignmentType.LEFT, spacing: { after: 100, line: 300 }, indent: { left: 567, hanging: 567 },
    children: apaRef(k).map(([t, it]) => new TextRun({ text: t, italics: it, font: runFont, size: 22 })),
  }));
}

const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: runFont, size: 20 })] })] });
const doc = new Document({
  creator: "", title, description: "Anonymized manuscript for Expert Systems with Applications",
  styles: { default: { document: { run: { font: FONT, size: SZ } } } },
  sections: [{
    properties: {
      page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, footer: 600 } },
      lineNumbers: { countBy: 1, restart: LineNumberRestartFormat.CONTINUOUS },
    },
    footers: { default: footer },
    children,
  }],
});
Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(path.join(HERE, "SMARAN_ESWA_manuscript.docx"), buf);
  console.log("docx written;", order.length, "references,", figN, "figures,", tabN, "tables");
});

// ---------- RIS and BibTeX (alphabetical), for Mendeley ----------
const ris = [], bib = [];
order.forEach((k) => {
  const r = refs[k];
  const ty = r.type === "JOUR" ? "JOUR" : r.type === "CHAP" ? "CHAP" : r.arxiv && !r.container ? "UNPB" : "CPAPER";
  ris.push("TY  - " + ty);
  r.authors.forEach(([f, g]) => ris.push("AU  - " + f + (g ? ", " + g : "")));
  ris.push("TI  - " + r.title, "PY  - " + r.year);
  if (r.container) ris.push((ty === "JOUR" ? "JO  - " : "T2  - ") + r.container.replace(/, pp\. .*/, ""));
  if (r.volume) ris.push("VL  - " + r.volume);
  if (r.issue) ris.push("IS  - " + r.issue);
  const pages = r.article || r.pages || (r.container && (r.container.match(/pp\. (\S+)/) || [])[1]);
  if (pages) { const [sp, ep] = pages.split("-"); ris.push("SP  - " + sp); if (ep) ris.push("EP  - " + ep); }
  if (r.doi) ris.push("DO  - " + r.doi, "UR  - https://doi.org/" + r.doi);
  if (r.arxiv) ris.push("N1  - arXiv:" + r.arxiv);
  ris.push("ER  - ", "");
  const bt = ty === "JOUR" ? "article" : ty === "UNPB" ? "misc" : ty === "CHAP" ? "incollection" : "inproceedings";
  const f = ["  author = {" + r.authors.map(([fa, g]) => fa + (g ? ", " + g : "")).join(" and ") + "}", "  title = {{" + r.title + "}}", "  year = {" + r.year + "}"];
  if (r.container) f.push((bt === "article" ? "  journal" : "  booktitle") + " = {" + r.container.replace(/, pp\. .*/, "") + "}");
  if (r.volume) f.push("  volume = {" + r.volume + "}");
  if (r.issue) f.push("  number = {" + r.issue + "}");
  if (pages) f.push("  pages = {" + pages.replace("-", "--") + "}");
  if (r.doi) f.push("  doi = {" + r.doi + "}");
  if (r.arxiv) f.push("  eprint = {" + r.arxiv + "}", "  archivePrefix = {arXiv}");
  bib.push("@" + bt + "{" + k + ",\n" + f.join(",\n") + "\n}\n");
});
fs.writeFileSync(path.join(HERE, "refs", "references_for_mendeley.ris"), ris.join("\r\n"));
fs.writeFileSync(path.join(HERE, "refs", "references_for_mendeley.bib"), bib.join("\n"));
fs.writeFileSync(path.join(HERE, "refs", "reference_list.txt"), order.map((k) => apaRef(k).map((s) => s[0]).join("")).join("\n") + "\n");
