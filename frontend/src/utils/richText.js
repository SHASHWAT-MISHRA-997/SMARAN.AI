/**
 * Word-style formatting kept inside a page's text, in a small, checked subset
 * of HTML that Markdown itself allows, nested freely:
 *
 *   <b>bold</b> <i>italic</i> <s>strike</s> <u>underline</u> <mark>highlight</mark> <sup>2</sup> <sub>2</sub>
 *   <span style="color:#dc2626;background-color:#fef08a;font-size:18px;font-family:Georgia">text</span>
 *
 * Only these tags and these properties are read; anything else - another tag,
 * an attribute, a style property - stays plain text, so a page can never
 * inject its own HTML. Markdown (**bold**, *italic*, links) still works inside.
 * A paragraph's alignment is an invisible marker at the end of its line:
 *   Some centred words<!--align:center-->
 * The same rules are in backend/app/rich_text.py for Word, PDF and HTML export.
 */

export const FONTS = ['Inter', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Garamond', 'Verdana',
  'Trebuchet MS', 'Segoe UI', 'Tahoma', 'Courier New', 'Consolas', 'Comic Sans MS', 'Noto Sans Devanagari'];
export const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
export const ALIGNS = ['left', 'center', 'right', 'justify'];

const HEX = /^#[0-9a-fA-F]{6}$/;
const SIMPLE_TAGS = ['b', 'i', 's', 'u', 'mark', 'sup', 'sub'];
const TAG = /<(b|i|s|u|mark|sup|sub)>|<span style="([^"<>]{1,240})">|<\/(b|i|s|u|mark|sup|sub|span)>/g;

/** The allowed properties of a style="..." attribute, or null if none is valid. */
export function readStyle(css) {
  const out = {};
  for (const part of String(css || '').split(';')) {
    const [rawKey, ...rest] = part.split(':');
    const key = (rawKey || '').trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'color' && HEX.test(value)) out.color = value;
    else if (key === 'background-color' && HEX.test(value)) out.background = value;
    else if (key === 'font-size') {
      const px = Number(/^(\d{1,3}(?:\.\d)?)px$/.exec(value)?.[1]);
      if (px >= 6 && px <= 144) out.size = px;
    } else if (key === 'font-family') {
      const name = value.replace(/["']/g, '').split(',')[0].trim();
      if (FONTS.includes(name)) out.font = name;
    }
  }
  return Object.keys(out).length ? out : null;
}

export function writeStyle(style) {
  const parts = [];
  if (style.color) parts.push(`color:${style.color}`);
  if (style.background) parts.push(`background-color:${style.background}`);
  if (style.size) parts.push(`font-size:${style.size}px`);
  if (style.font) parts.push(`font-family:${style.font}`);
  return parts.join(';');
}

/**
 * A line as a tree: [{text} | {tag, style?, children}]. Tags that do not close
 * properly, and spans with no valid style, are kept as their literal text.
 */
export function parseRich(text) {
  const source = String(text ?? '');
  const root = { children: [] };
  const stack = [root];
  let last = 0;
  const pushText = (t) => { if (t) stack[stack.length - 1].children.push({ text: t }); };
  for (const m of source.matchAll(TAG)) {
    pushText(source.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] || m[2] !== undefined) {                       // opening
      const style = m[2] !== undefined ? readStyle(m[2]) : null;
      if (m[2] !== undefined && !style) { pushText(m[0]); continue; }
      const node = { tag: m[1] || 'span', style, children: [], raw: m[0] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    } else {                                                // closing
      const tag = m[3];
      const open = stack.length > 1 ? stack[stack.length - 1] : null;
      if (open && open.tag === tag) stack.pop();
      else pushText(m[0]);
    }
  }
  pushText(source.slice(last));
  // Still open at the end of the line: not formatting, its tag was just text.
  while (stack.length > 1) {
    const node = stack.pop();
    const parent = stack[stack.length - 1];
    const at = parent.children.indexOf(node);
    parent.children.splice(at, 1, { text: node.raw }, ...node.children);
  }
  return root.children;
}

/** Text with all formatting markup removed (word counts, search, titles). */
export function plainText(text) {
  const flat = (nodes) => nodes.map((n) => (n.children ? flat(n.children) : n.text)).join('');
  return flat(parseRich(String(text ?? '').replace(/<!--align:[a-z]+-->\s*$/, '')));
}

/** A line's alignment marker, split off: {text, align}. */
export function splitAlign(line) {
  const m = /<!--align:(left|center|right|justify)-->\s*$/.exec(line || '');
  return m ? { text: line.slice(0, m.index), align: m[1] } : { text: line, align: '' };
}
export const withAlign = (line, align) => (align && align !== 'left' ? `${line}<!--align:${align}-->` : line);

const OPEN_SPAN = /<span style="([^"<>]{1,240})">$/;

/**
 * Format the selected part of `text` (start..end). `kind` is bold, italic,
 * strike, underline, highlight, sup, sub, code, or a style object ({color},
 * {size}, {font}, {background}; a null value removes that property). Applying
 * a toggle to text it already wraps exactly removes it, as Word does.
 * Returns {text, start, end} with the selection still on the same words.
 */
export function applyFormat(text, start, end, kind) {
  if (start === end) return { text, start, end };
  // Grow the selection over formatting that wraps exactly these words, so a
  // second format goes outside the first rather than splitting it.
  let s = start; let e = end;
  const wrappers = [];
  for (let grew = true; grew;) {
    grew = false;
    const before = text.slice(0, s); const after = text.slice(e);
    const simple = /<(b|i|s|u|mark|sup|sub)>$/.exec(before);
    if (simple && after.startsWith(`</${simple[1]}>`)) {
      wrappers.push({ tag: simple[1], s: s - simple[0].length, e: e + simple[1].length + 3 });
      s -= simple[0].length; e += simple[1].length + 3; grew = true; continue;
    }
    const span = OPEN_SPAN.exec(before);
    if (span && after.startsWith('</span>')) {
      wrappers.push({ tag: 'span', style: readStyle(span[1]) || {}, s: s - span[0].length, e: e + 7 });
      s -= span[0].length; e += 7; grew = true;
    }
  }
  const TAGS = { bold: 'b', italic: 'i', strike: 's', underline: 'u', highlight: 'mark', sup: 'sup', sub: 'sub' };
  if (kind === 'code') {
    const inner = text.slice(start, end);
    if (text.slice(0, start).endsWith('`') && text.slice(end).startsWith('`')) {
      return { text: text.slice(0, start - 1) + inner + text.slice(end + 1), start: start - 1, end: end - 1 };
    }
    return { text: `${text.slice(0, start)}\`${inner}\`${text.slice(end)}`, start: start + 1, end: end + 1 };
  }
  if (typeof kind === 'string' && TAGS[kind]) {
    const tag = TAGS[kind];
    const existing = wrappers.find((w) => w.tag === tag);
    if (existing) {                                            // toggle off
      const open = `<${tag}>`; const close = `</${tag}>`;
      const next = text.slice(0, existing.s) + text.slice(existing.s + open.length, existing.e - close.length) + text.slice(existing.e);
      return { text: next, start: start - open.length, end: end - open.length };
    }
    const open = `<${tag}>`;
    return { text: `${text.slice(0, s)}${open}${text.slice(s, e)}</${tag}>${text.slice(e)}`, start: start + open.length, end: end + open.length };
  }
  // A style: merged into the span already around these words, or a new span.
  const span = wrappers.find((w) => w.tag === 'span');
  if (span) {
    const merged = { ...span.style, ...kind };
    for (const key of Object.keys(merged)) if (merged[key] == null || merged[key] === '') delete merged[key];
    const oldOpen = text.slice(span.s).match(/^<span style="[^"<>]{1,240}">/)[0];
    const css = writeStyle(merged);
    const inner = text.slice(span.s + oldOpen.length, span.e - 7);
    const replaced = css ? `<span style="${css}">${inner}</span>` : inner;
    const shift = (css ? `<span style="${css}">`.length : 0) - oldOpen.length;
    return { text: text.slice(0, span.s) + replaced + text.slice(span.e), start: start + shift, end: end + shift };
  }
  const css = writeStyle(Object.fromEntries(Object.entries(kind).filter(([, v]) => v != null && v !== '')));
  if (!css) return { text, start, end };
  const open = `<span style="${css}">`;
  return { text: `${text.slice(0, s)}${open}${text.slice(s, e)}</span>${text.slice(e)}`, start: start + open.length, end: end + open.length };
}

/** Remove every format from the selection (Clear formatting). */
export function clearFormat(text, start, end) {
  // Take in the formatting that wraps exactly the selection, then flatten.
  let s = start; let e = end;
  for (let grew = true; grew;) {
    grew = false;
    const before = text.slice(0, s); const after = text.slice(e);
    const simple = /<(b|i|s|u|mark|sup|sub)>$/.exec(before);
    if (simple && after.startsWith(`</${simple[1]}>`)) { s -= simple[0].length; e += simple[1].length + 3; grew = true; continue; }
    const span = OPEN_SPAN.exec(before);
    if (span && after.startsWith('</span>')) { s -= span[0].length; e += 7; grew = true; }
  }
  const clean = plainText(text.slice(s, e)).replace(/\*\*|~~|`/g, '').replace(/(^|[^*])\*([^*]+)\*/g, '$1$2');
  return { text: text.slice(0, s) + clean + text.slice(e), start: s, end: s + clean.length };
}

export const isSimpleTag = (tag) => SIMPLE_TAGS.includes(tag);
