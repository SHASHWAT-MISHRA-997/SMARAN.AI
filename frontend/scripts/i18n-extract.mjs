// Pull every piece of on-screen English text out of src/ so it can be
// translated ahead of time (see scripts/i18n-translate.py).
//
//   node scripts/i18n-extract.mjs   ->  scripts/i18n/strings.json
//
// What counts as screen text: JSX text, the title / placeholder / aria-label /
// alt / label attributes, and string or template literals that read like
// words (not class names, keys, paths or code). Taking a little too much is
// harmless: the runtime only swaps text that actually shows up on screen.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'rolldown/parseAst';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const OUT = join(HERE, 'i18n', 'strings.json');

const TEXT_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'aria-description', 'tooltip', 'description', 'hint', 'subtitle', 'heading']);

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(jsx|js)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();

// Does a bare string literal read like words a person would see?
export function looksLikeText(s) {
  if (!s || s.length < 2 || s.length > 400) return false;
  if (!/[A-Za-z]/.test(s)) return false;
  // Instructions written for the model, never shown on screen.
  if (/\b(You are|Reply with|Return only|Respond with|Output only|Answer only|Do not include|Only output)\b/.test(s)) return false;
  if (/^(https?:|mailto:|data:|blob:|file:|ws:|wss:|\/|\.\/|\.\.\/|#|@|--|\$|\.)/.test(s)) return false;
  if (/[{}<>`\\]|=>|\(\)|;\s*$|^\w+\(|\w\.\w+\(/.test(s)) return false;
  if (/\.(js|jsx|css|png|svg|jpg|webp|json|py|ts|mp3|wav|html|md)$/i.test(s)) return false;
  if (/^[a-z0-9_.:\-/[\]#%]+$/.test(s)) return false; // keys, ids, single css class
  if (/^[A-Z0-9_]+$/.test(s) && s.length > 4) return false; // CONSTANTS
  if (/^[a-z]+[A-Z]\w*$/.test(s)) return false; // camelCase identifiers
  if (/^(rgba?|hsla?|var|calc|linear-gradient|radial-gradient|conic-gradient|translate|rotate|scale|cubic-bezier)\(/i.test(s)) return false;
  if (/^\d/.test(s) && /^(\d+(\.\d+)?(px|em|rem|%|ms|s|vh|vw|deg|fr)?\s*)+$/.test(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  // Tailwind / class lists: every word lower-case-ish, at least one with a dash or colon.
  if (words.length > 1 && words.every((w) => /^[a-z0-9:\-/[\].#%!]+$/.test(w)) && words.some((w) => /[-:]/.test(w))) return false;
  // Single lower-case words are almost always keys or values, not labels.
  if (words.length === 1 && /^[a-z]/.test(s)) return false;
  return true;
}

const found = new Map(); // text -> first file it came from

function add(text, file, loose) {
  const t = clean(text);
  if (!t) return;
  if (loose ? !looksLikeText(t) : !/[A-Za-z]{2}/.test(t)) return;
  if (!loose && /^[{}()[\];,.:]+$/.test(t)) return;
  if (!found.has(t)) found.set(t, file);
}

function walk(node, file, parent) {
  if (!node || typeof node.type !== 'string') return;
  switch (node.type) {
    case 'JSXText':
      add(node.value, file, false);
      break;
    case 'JSXAttribute': {
      const name = node.name && (node.name.name || node.name.namespace?.name);
      const v = node.value;
      if (v && (v.type === 'Literal' || v.type === 'StringLiteral') && typeof v.value === 'string') {
        if (TEXT_ATTRS.has(String(name))) add(v.value, file, false);
        else if (name !== 'className' && name !== 'style' && name !== 'id' && name !== 'href' && name !== 'src' && name !== 'type' && name !== 'name' && name !== 'value' && name !== 'role' && name !== 'key' && !String(name).startsWith('data-')) add(v.value, file, true);
      }
      break;
    }
    case 'Literal':
      if (typeof node.value === 'string' && parent?.type !== 'ImportDeclaration' && parent?.type !== 'ExportNamedDeclaration' && parent?.type !== 'ExportAllDeclaration' && parent?.type !== 'ImportExpression') {
        if (!(parent?.type === 'Property' && parent.key === node)) add(node.value, file, true);
      }
      break;
    case 'TemplateLiteral':
      if (parent?.type !== 'TaggedTemplateExpression') {
        if (node.expressions.length === 0) add(node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(''), file, true);
        else {
          // "Found ${n} files" -> "Found {0} files": matched at runtime as a pattern.
          let s = '';
          node.quasis.forEach((q, i) => {
            s += q.value.cooked ?? q.value.raw;
            if (i < node.expressions.length) s += `{${i}}`;
          });
          const words = s.replace(/\{\d+\}/g, ' ').trim();
          if (/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(words) && looksLikeText(words)) add(s, file, false);
        }
      }
      break;
    default:
  }
  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'start' || key === 'end' || key === 'range' || key === 'loc') continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c === 'object' && walk(c, file, node));
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, file, node);
  }
}

let parsed = 0;
const failed = [];
for (const f of files(SRC)) {
  if (/[\\/]utils[\\/]i18n\.js$/.test(f)) continue;
  const code = readFileSync(f, 'utf8');
  try {
    const ast = parseAst(code, { lang: 'jsx' }, f);
    walk(ast, f.slice(SRC.length + 1), null);
    parsed += 1;
  } catch (e) {
    failed.push(`${f}: ${String(e.message || e).split('\n')[0]}`);
  }
}

const strings = [...found.keys()].sort();
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(strings, null, 0).replace(/","/g, '",\n"') + '\n');
console.log(`files parsed: ${parsed}, failed: ${failed.length}, strings: ${strings.length}, chars: ${strings.join('').length}`);
failed.slice(0, 5).forEach((x) => console.log('  fail', x));
