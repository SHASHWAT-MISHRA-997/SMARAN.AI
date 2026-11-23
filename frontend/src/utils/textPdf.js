/**
 * A PDF of an answer, made on the device - for the phone with no computer
 * linked, where the PDF button used to call the computer and fail.
 *
 * Plain PDF 1.4 with the built-in Helvetica / Courier fonts: headings, lists,
 * numbered lists, code blocks and tables (as aligned rows), wrapped to A4,
 * page numbers at the foot. The built-in fonts only have Latin letters, so
 * `canMakePdf` says no for text that is mostly another script (Hindi...):
 * that goes out as a Word file instead, which shows every script.
 */

// Helvetica advance widths for ASCII 32-126 (per 1000 em), from its AFM.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556,
  333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

// Characters the fonts have outside ASCII (WinAnsi codes).
const WIN = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '…': 0x85, '€': 0x80, '™': 0x99, '×': 0xd7, '°': 0xb0, '±': 0xb1, '©': 0xa9, '®': 0xae, '·': 0xb7, '½': 0xbd, '¼': 0xbc, '¾': 0xbe, '£': 0xa3, '¥': 0xa5, '§': 0xa7, '¶': 0xb6, 'µ': 0xb5, '÷': 0xf7 };
const FALLBACK = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '✓': 'v', '✔': 'v', '✗': 'x', '₹': 'Rs ', '−': '-', ' ': ' ' };

/** True unless much of the text is in a script the PDF fonts do not have. */
export function canMakePdf(text) {
  const letters = String(text || '').replace(/\s/g, '');
  if (!letters) return true;
  const foreign = [...letters].filter((c) => c.charCodeAt(0) > 0xff && !(c in WIN) && !(c in FALLBACK)).length;
  return foreign / letters.length < 0.03;
}

function encode(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.charCodeAt(0);
    if (ch in FALLBACK) out += FALLBACK[ch];
    else if (ch in WIN) out += String.fromCharCode(WIN[ch]);
    else if (code >= 32 && code <= 0xff) out += ch;
    else if (code > 0xff) out += '?';
  }
  return out;
}

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function width(s, size, font) {
  if (font === 'F3') return s.length * 0.6 * size;
  let w = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? HELV[c - 32] : 556; }
  return (w / 1000) * size * (font === 'F2' ? 1.06 : 1);
}

function wrap(text, size, font, max) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const next = line + word;
      if (width(next, size, font) <= max || !line.trim()) {
        // A single word longer than the line is cut where it no longer fits.
        if (width(next, size, font) > max && !line.trim()) {
          let part = '';
          for (const ch of next) { if (width(part + ch, size, font) > max) { lines.push(part); part = ''; } part += ch; }
          line = part;
        } else line = next;
      } else { lines.push(line.trimEnd()); line = word.trimStart(); }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

const inline = (s) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/(^|\W)\*([^*\n]+)\*(?=\W|$)/g, '$1$2')
  .replace(/`([^`]+)`/g, '$1').replace(/!\[([^\]]*)\]\([^)]*\)/g, '[$1]').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');

/** Markdown as blocks: {font, size, text, indent, gap}. */
function blocks(markdown) {
  const out = [];
  const lines = String(markdown || '').replace(/\r/g, '').split('\n');
  let code = null;
  for (const raw of lines) {
    if (/^\s*```/.test(raw)) {
      if (code) { out.push({ font: 'F3', size: 8.5, text: code.join('\n'), indent: 10, gap: 6, box: true }); code = null; } else code = [];
      continue;
    }
    if (code) { code.push(raw); continue; }
    const line = raw.trimEnd();
    if (!line.trim()) { out.push({ space: 5 }); continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      const size = [17, 14, 12.5, 11.5, 11, 11][m[1].length - 1];
      out.push({ font: 'F2', size, text: inline(m[2]), indent: 0, gap: m[1].length === 1 ? 10 : 7 });
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      out.push({ font: 'F1', size: 9.5, text: cells.join('   |   '), indent: 0, gap: 2, row: true });
    } else if ((m = /^(\s*)[-*+]\s+(.*)$/.exec(line))) {
      out.push({ font: 'F1', size: 10.5, text: `•  ${inline(m[2])}`, indent: 12 + Math.min(m[1].length, 8) * 4, hang: 10, gap: 2 });
    } else if ((m = /^(\s*)(\d+[.)])\s+(.*)$/.exec(line))) {
      out.push({ font: 'F1', size: 10.5, text: `${m[2]}  ${inline(m[3])}`, indent: 12 + Math.min(m[1].length, 8) * 4, hang: 14, gap: 2 });
    } else if (/^>\s?/.test(line)) {
      out.push({ font: 'F1', size: 10.5, text: inline(line.replace(/^>\s?/, '')), indent: 14, gap: 3, quote: true });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push({ rule: true });
    } else {
      out.push({ font: 'F1', size: 10.5, text: inline(line), indent: 0, gap: 3 });
    }
  }
  if (code) out.push({ font: 'F3', size: 8.5, text: code.join('\n'), indent: 10, gap: 6, box: true });
  return out;
}

/** The PDF bytes (a Blob) of `markdown`, titled `title`. */
export function markdownPdf(markdown, title = 'SMARAN.AI') {
  const W = 595.28; const H = 841.89; const M = 54; const usable = W - 2 * M;
  const pages = [];
  let ops = []; let y = H - M;
  const newPage = () => { pages.push(ops); ops = []; y = H - M; };
  const text = (font, size, x, yy, s) => ops.push(`BT /${font} ${size} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td (${esc(encode(s))}) Tj ET`);

  // Title
  for (const l of wrap(encode(title), 18, 'F2', usable)) { text('F2', 18, M, y - 18, l); y -= 23; }
  ops.push(`0.80 0.80 0.86 RG 0.8 w ${M} ${(y - 4).toFixed(2)} m ${W - M} ${(y - 4).toFixed(2)} l S`);
  y -= 16;

  // The title is the answer's first line: not printed twice.
  const all = blocks(markdown);
  const firstText = all.findIndex((b) => b.text);
  if (firstText >= 0 && encode(all[firstText].text).trim().replace(/[.?!:]+$/, '') === encode(title).trim().replace(/[.?!:]+$/, '')) all.splice(firstText, 1);
  for (const b of all) {
    if (b.space) { y -= b.space; continue; }
    if (b.rule) { if (y < M + 20) newPage(); ops.push(`0.85 0.85 0.88 RG 0.5 w ${M} ${y.toFixed(2)} m ${W - M} ${y.toFixed(2)} l S`); y -= 10; continue; }
    const lead = b.size * 1.38;
    const x = M + b.indent;
    const lines = wrap(encode(b.text), b.size, b.font, usable - b.indent - (b.hang || 0));
    y -= b.gap;
    lines.forEach((l, i) => {
      if (y - lead < M + 14) newPage();
      if (b.box) ops.push(`0.95 0.95 0.97 rg ${(M).toFixed(2)} ${(y - lead - 1).toFixed(2)} ${usable.toFixed(2)} ${(lead + 1).toFixed(2)} re f 0 0 0 rg`);
      if (b.quote) ops.push(`0.55 0.55 0.85 RG 2 w ${(M + 4).toFixed(2)} ${(y - lead + 2).toFixed(2)} m ${(M + 4).toFixed(2)} ${(y + 1).toFixed(2)} l S`);
      text(b.font, b.size, x + (i ? b.hang || 0 : 0), y - b.size, l);
      y -= lead;
    });
    if (b.row) ops.push(`0.88 0.88 0.9 RG 0.4 w ${M} ${(y + 2).toFixed(2)} m ${W - M} ${(y + 2).toFixed(2)} l S`);
  }
  pages.push(ops);

  // Objects: 1 catalog, 2 pages, 3-5 fonts, then each page and its content.
  const objs = [];
  const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  pages.forEach((p, i) => {
    const foot = `BT /F1 8 Tf ${(W / 2 - 20).toFixed(2)} 30 Td (${esc(`Page ${i + 1} of ${pages.length}`)}) Tj ET`;
    const stream = [...p, '0.5 0.5 0.55 rg', foot].join('\n');
    objs[6 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`;
    objs[7 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  for (let n = 1; n < objs.length; n++) { offsets[n] = pdf.length; pdf += `${n} 0 obj\n${objs[n]}\nendobj\n`; }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info << /Title (${esc(encode(title))}) /Producer (SMARAN.AI) >> >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type: 'application/pdf' });
}

/** A Word file of `markdown` (any script) - for text the PDF fonts cannot show. */
export async function markdownDocx(markdown, title) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
  const children = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  let code = false;
  for (const raw of String(markdown || '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    const m = /^(#{1,3})\s+(.*)$/.exec(raw);
    if (!code && m) children.push(new Paragraph({ text: inline(m[2]), heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][m[1].length - 1] }));
    else if (!code && /^\s*[-*+]\s+/.test(raw)) children.push(new Paragraph({ text: inline(raw.replace(/^\s*[-*+]\s+/, '')), bullet: { level: 0 } }));
    else children.push(new Paragraph({ children: [new TextRun({ text: code ? raw : inline(raw), font: code ? 'Courier New' : undefined })] }));
  }
  return Packer.toBlob(new Document({ sections: [{ children }] }));
}
