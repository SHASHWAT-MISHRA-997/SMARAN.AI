// Display Language for the whole app, not just the few labels that call t().
//
// Settings -> Display Language used to change about forty words: the rest of
// the app's ~6,000 pieces of text were written straight into the screens in
// English and stayed English. Every piece of that text is now translated ahead
// of time (scripts/i18n-extract.mjs + scripts/i18n-translate.py ->
// src/i18n-data/<code>.json, bundled, so it works offline and on the phone),
// and this swaps it in on screen: text, placeholders, tooltips and accessible
// names, as each screen appears and whenever React changes it.
//
// What is never touched: anything inside translate="no" or .notranslate (chat
// messages, which are the person's and the model's own words), code, editors,
// and what someone is typing. Only text that matches the app's own English
// exactly is replaced, so names, files and replies stay as they are.
import { getDisplayLanguage, langCode } from './i18n';

const TABLES = import.meta.glob('../i18n-data/*.json', { import: 'default' });
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIP = '[translate="no"],.notranslate,code,pre,kbd,samp,textarea,script,style,noscript,[contenteditable=""],[contenteditable="true"],.cm-editor,.monaco-editor,.xterm';

let table = null; // English -> translation, for the language on screen
let patterns = []; // [{re, parts}] for text with values in it: "Found {0} files"
let observer = null;
let queued = new Set();
let frame = 0;
const textOriginal = new WeakMap(); // Text node -> {orig, shown}
const attrOriginal = new WeakMap(); // Element -> {attr: {orig, shown}}
let titleOriginal = null;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildPatterns(t) {
  const out = [];
  for (const [en, tr] of Object.entries(t)) {
    if (!/\{\d+\}/.test(en)) continue;
    const order = [...en.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
    const literal = en.split(/\{\d+\}/);
    if (literal.join('').replace(/[^A-Za-z]/g, '').length < 4) continue;
    const re = new RegExp(`^${literal.map(escapeRe).join('(.+?)')}$`);
    const longest = literal.reduce((a, b) => (b.length > a.length ? b : a), '');
    out.push({ re, order, tr, longest });
  }
  return out;
}

function lookup(text) {
  const core = text.replace(/\s+/g, ' ').trim();
  if (!core || core.length > 600 || !/[A-Za-z]/.test(core)) return null;
  if (/@|:\/\//.test(core)) return null; // emails and links stay as written
  let hit = table[core];
  if (!hit) {
    for (const p of patterns) {
      if (!core.includes(p.longest)) continue;
      const m = p.re.exec(core);
      if (!m) continue;
      const values = {};
      p.order.forEach((n, i) => { values[n] = m[i + 1]; });
      hit = p.tr.replace(/\{(\d+)\}/g, (_, n) => values[n] ?? '');
      break;
    }
  }
  if (!hit) return null;
  // Keep the spaces around the text, which JSX relies on between elements.
  const lead = text.match(/^\s*/)[0];
  const trail = text.match(/\s*$/)[0];
  return lead + hit + trail;
}

function skipped(el) {
  return !el || (el.closest && el.closest(SKIP));
}

// gen changes with every language switch, so text already swapped for the
// previous language is redone from its English rather than left as it was.
let gen = 0;

// The English behind what is on screen now: ours if we swapped it and React
// has not written over it since, otherwise whatever is there.
function englishOf(known, now) {
  return known && now === known.shown ? known.orig : now;
}

function doText(node) {
  const known = textOriginal.get(node);
  const now = node.nodeValue;
  if (known && now === known.shown && known.gen === gen) return; // done for this language
  const orig = englishOf(known, now);
  const tr = table && lookup(orig);
  if (tr && tr !== orig) {
    textOriginal.set(node, { orig, shown: tr, gen });
    if (now !== tr) node.nodeValue = tr;
  } else {
    textOriginal.delete(node);
    if (now !== orig) node.nodeValue = orig;
  }
}

function doAttrs(el) {
  let saved = attrOriginal.get(el);
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const now = el.getAttribute(a);
    const known = saved && saved[a];
    if (known && now === known.shown && known.gen === gen) continue;
    const orig = englishOf(known, now);
    const tr = table && lookup(orig);
    if (tr && tr !== orig) {
      saved = saved || {};
      saved[a] = { orig, shown: tr, gen };
      attrOriginal.set(el, saved);
      if (now !== tr) el.setAttribute(a, tr);
    } else {
      if (known) delete saved[a];
      if (now !== orig) el.setAttribute(a, orig);
    }
  }
}

function doTree(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skipped(root.parentElement)) doText(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || skipped(root)) return;
  doAttrs(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        return n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n = walker.nextNode();
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) doText(n);
    else doAttrs(n);
    n = walker.nextNode();
  }
}

function flush() {
  frame = 0;
  const work = queued;
  queued = new Set();
  for (const n of work) if (n.isConnected) doTree(n);
  doTitle();
}

function queue(n) {
  queued.add(n);
  if (!frame) frame = requestAnimationFrame(flush);
}

function doTitle() {
  const now = document.title;
  if (titleOriginal && now === titleOriginal.shown && titleOriginal.gen === gen) return;
  const orig = englishOf(titleOriginal, now);
  const tr = table && lookup(orig);
  if (tr && tr !== orig) {
    titleOriginal = { orig, shown: tr, gen };
    if (now !== tr) document.title = tr;
  } else {
    titleOriginal = null;
    if (now !== orig) document.title = orig;
  }
}

function watch() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(queue);
      else if (r.type === 'characterData') queue(r.target);
      else if (r.type === 'attributes') queue(r.target);
    }
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS,
  });
}

async function apply(language) {
  const code = langCode(language);
  document.documentElement.lang = code;
  const load = code && code !== 'en' && TABLES[`../i18n-data/${code}.json`];
  if (!load) {
    gen += 1;
    table = null;
    patterns = [];
    if (observer) {
      doTree(document.body); // put the English back
      doTitle();
      observer.disconnect();
      observer = null;
    }
    return;
  }
  try {
    const t = await load();
    if (langCode(getDisplayLanguage()) !== code) return; // changed again meanwhile
    gen += 1;
    table = t;
    patterns = buildPatterns(t);
  } catch {
    return; // the text stays English rather than half-changed
  }
  watch();
  doTree(document.body);
  doTitle();
}

export function installDomTranslate() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.addEventListener('smaran:language-change', (e) => apply(e?.detail?.language || getDisplayLanguage()));
  window.addEventListener('storage', (e) => {
    if (e.key === 'sm_display_language') apply(getDisplayLanguage());
  });
  const start = () => apply(getDisplayLanguage());
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

// For tests.
export const __test = { lookup: (t, text) => { table = t; patterns = buildPatterns(t); return lookup(text); } };
