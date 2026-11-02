/**
 * Sheets: cell names and the formula engine.
 *
 * The only place formulas are worked out. The backend never runs them: the
 * sheet is saved with each cell's value next to its formula, and exports and
 * search use those values (backend/app/pages.py). A formula is parsed into a
 * small tree and evaluated here - nothing is handed to eval or Function, so a
 * formula in an imported file can only ever compute a number or some text.
 *
 *   =A1+B2*3   =SUM(A1:A10)   =IF(B2>100,"high","low")   ="Total: "&C5
 *
 * Functions: SUM AVERAGE MIN MAX COUNT COUNTA IF IFERROR AND OR NOT ROUND
 * ABS SQRT POWER MOD CONCAT LEN UPPER LOWER TRIM.
 * Errors show as #DIV/0!, #REF!, #NAME?, #VALUE!, #CYCLE!, #ERROR!.
 */

export const MAX_COLS = 52;
export const MAX_ROWS = 2000;

export function colName(index) {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function colIndex(name) {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export const cellId = (row, col) => `${colName(col)}${row + 1}`;

export function parseCellId(id) {
  const m = /^\$?([A-Za-z]{1,2})\$?(\d{1,5})$/.exec(String(id));
  if (!m) return null;
  const col = colIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { row, col };
}

class SheetError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = (code) => { throw new SheetError(code); };

// --- tokens ------------------------------------------------------------------

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|("(?:[^"]|"")*")|(\$?[A-Za-z]{1,2}\$?\d{1,5}(?::\$?[A-Za-z]{1,2}\$?\d{1,5})?)|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|<>|[-+*/^&=<>(),%:]))/y;

function tokenize(src) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    if (/^\s*$/.test(src.slice(TOKEN.lastIndex))) break;
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(src);
    if (!m || m.index !== at) fail('#ERROR!');
    if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: 'str', v: m[2].slice(1, -1).replace(/""/g, '"') });
    else if (m[3] !== undefined) out.push({ t: 'ref', v: m[3].toUpperCase().replace(/\$/g, '') });
    else if (m[4] !== undefined) out.push({ t: 'name', v: m[4].toUpperCase() });
    else out.push({ t: 'op', v: m[5] });
  }
  return out;
}

// --- parser: precedence climbing ----------------------------------------------

function parse(src) {
  const tokens = tokenize(src);
  let i = 0;
  const peek = () => tokens[i];
  const take = (v) => (tokens[i] && tokens[i].t === 'op' && tokens[i].v === v ? tokens[i++] : null);
  const LEVELS = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/'], ['^']];

  function binary(level) {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const tok = peek();
      if (!tok || tok.t !== 'op' || !LEVELS[level].includes(tok.v)) return left;
      i += 1;
      left = { k: 'bin', op: tok.v, a: left, b: binary(level + 1) };
    }
  }
  function unary() {
    if (take('-')) return { k: 'neg', a: unary() };
    if (take('+')) return unary();
    let node = primary();
    while (take('%')) node = { k: 'bin', op: '/', a: node, b: { k: 'num', v: 100 } };
    return node;
  }
  function primary() {
    const tok = tokens[i++];
    if (!tok) fail('#ERROR!');
    if (tok.t === 'num') return { k: 'num', v: tok.v };
    if (tok.t === 'str') return { k: 'str', v: tok.v };
    if (tok.t === 'ref') {
      if (tok.v.includes(':')) {
        const [a, b] = tok.v.split(':').map(parseCellId);
        if (!a || !b) fail('#REF!');
        return { k: 'range', a, b };
      }
      const at = parseCellId(tok.v);
      if (!at) fail('#REF!');
      return { k: 'ref', at };
    }
    if (tok.t === 'name') {
      if (tok.v === 'TRUE' || tok.v === 'FALSE') return { k: 'bool', v: tok.v === 'TRUE' };
      if (!take('(')) fail('#NAME?');
      const args = [];
      if (!take(')')) {
        do { args.push(binary(0)); } while (take(','));
        if (!take(')')) fail('#ERROR!');
      }
      return { k: 'call', name: tok.v, args };
    }
    if (tok.t === 'op' && tok.v === '(') {
      const inner = binary(0);
      if (!take(')')) fail('#ERROR!');
      return inner;
    }
    return fail('#ERROR!');
  }

  const tree = binary(0);
  if (i !== tokens.length) fail('#ERROR!');
  return tree;
}

// --- values -------------------------------------------------------------------

const isBlank = (v) => v === '' || v === null || v === undefined;

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isBlank(v)) return 0;
  const n = Number(String(v).replace(/,/g, ''));
  if (Number.isNaN(n)) fail('#VALUE!');
  return n;
}
const toText = (v) => (isBlank(v) ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
const toBool = (v) => (typeof v === 'string' ? v.toUpperCase() === 'TRUE' || (v !== '' && v !== '0' && Number(v) !== 0 && v.toUpperCase() !== 'FALSE') : Boolean(toNumber(v)));
const numbersIn = (list) => list.flat().filter((v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v.replace(/,/g, ''))))).map(toNumber);

const FUNCTIONS = {
  SUM: (args) => numbersIn(args).reduce((a, b) => a + b, 0),
  AVERAGE: (args) => { const n = numbersIn(args); if (!n.length) fail('#DIV/0!'); return n.reduce((a, b) => a + b, 0) / n.length; },
  MIN: (args) => { const n = numbersIn(args); return n.length ? Math.min(...n) : 0; },
  MAX: (args) => { const n = numbersIn(args); return n.length ? Math.max(...n) : 0; },
  COUNT: (args) => numbersIn(args).length,
  COUNTA: (args) => args.flat().filter((v) => !isBlank(v)).length,
  AND: (args) => args.flat().every(toBool),
  OR: (args) => args.flat().some(toBool),
  NOT: ([a]) => !toBool(a),
  ROUND: ([a, d = 0]) => { const f = 10 ** toNumber(d); return Math.round(toNumber(a) * f) / f; },
  ABS: ([a]) => Math.abs(toNumber(a)),
  SQRT: ([a]) => { const n = toNumber(a); if (n < 0) fail('#VALUE!'); return Math.sqrt(n); },
  POWER: ([a, b]) => toNumber(a) ** toNumber(b),
  MOD: ([a, b]) => { const d = toNumber(b); if (d === 0) fail('#DIV/0!'); return toNumber(a) % d; },
  CONCAT: (args) => args.flat().map(toText).join(''),
  LEN: ([a]) => toText(a).length,
  UPPER: ([a]) => toText(a).toUpperCase(),
  LOWER: ([a]) => toText(a).toLowerCase(),
  TRIM: ([a]) => toText(a).trim().replace(/\s+/g, ' '),
};
// Worked out lazily: only the branch taken is evaluated.
const LAZY = new Set(['IF', 'IFERROR']);

/**
 * Every cell's value. `cells` maps "A1" to what was typed. Formulas start
 * with "=". Returns { A1: value } with numbers as numbers and errors as
 * their codes (#DIV/0! and so on).
 */
export function evaluateSheet(cells) {
  const values = {};
  const state = {};                     // id -> 'busy' | 'done'
  const trees = {};

  function valueOf(row, col) {
    const id = cellId(row, col);
    if (state[id] === 'done') return values[id];
    if (state[id] === 'busy') fail('#CYCLE!');
    const raw = cells[id];
    if (isBlank(raw)) return '';
    if (typeof raw !== 'string' || !raw.startsWith('=')) {
      const text = String(raw);
      const n = Number(text.replace(/,/g, ''));
      values[id] = text.trim() !== '' && !Number.isNaN(n) && /^[-+]?[\d,]*\.?\d+(?:[eE][+-]?\d+)?$/.test(text.trim()) ? n : text;
      state[id] = 'done';
      return values[id];
    }
    state[id] = 'busy';
    try {
      trees[id] = trees[id] || parse(raw.slice(1));
      values[id] = run(trees[id]);
    } catch (err) {
      if (err instanceof SheetError && err.code === '#CYCLE!') { state[id] = 'done'; values[id] = '#CYCLE!'; throw err; }
      values[id] = err instanceof SheetError ? err.code : '#ERROR!';
    }
    state[id] = 'done';
    if (typeof values[id] === 'number' && !Number.isFinite(values[id])) values[id] = '#DIV/0!';
    return values[id];
  }

  function run(node) {
    switch (node.k) {
      case 'num': case 'str': case 'bool': return node.v;
      case 'ref': {
        const v = valueOf(node.at.row, node.at.col);
        if (typeof v === 'string' && v.startsWith('#') && v.endsWith('!')) fail(v);
        return v;
      }
      case 'range': {
        const out = [];
        for (let r = Math.min(node.a.row, node.b.row); r <= Math.max(node.a.row, node.b.row); r += 1) {
          for (let c = Math.min(node.a.col, node.b.col); c <= Math.max(node.a.col, node.b.col); c += 1) {
            const v = valueOf(r, c);
            if (typeof v === 'string' && /^#[A-Z/0!?]+$/.test(v)) fail(v);
            out.push(v);
          }
        }
        return out;
      }
      case 'neg': return -toNumber(run(node.a));
      case 'bin': {
        const a = run(node.a);
        const b = run(node.b);
        if (Array.isArray(a) || Array.isArray(b)) fail('#VALUE!');
        switch (node.op) {
          case '+': return toNumber(a) + toNumber(b);
          case '-': return toNumber(a) - toNumber(b);
          case '*': return toNumber(a) * toNumber(b);
          case '/': { const d = toNumber(b); if (d === 0) fail('#DIV/0!'); return toNumber(a) / d; }
          case '^': return toNumber(a) ** toNumber(b);
          case '&': return toText(a) + toText(b);
          default: {
            const [x, y] = typeof a === 'number' && typeof b === 'number' ? [a, b] : [toText(a).toLowerCase(), toText(b).toLowerCase()];
            return { '=': x === y, '<>': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[node.op];
          }
        }
      }
      case 'call': {
        if (node.name === 'IF') {
          const [test, yes = { k: 'bool', v: true }, no = { k: 'bool', v: false }] = node.args;
          return run(toBool(run(test)) ? yes : no);
        }
        if (node.name === 'IFERROR') {
          try { return run(node.args[0]); } catch (err) {
            if (err instanceof SheetError && err.code !== '#CYCLE!') return node.args[1] ? run(node.args[1]) : '';
            throw err;
          }
        }
        const fn = FUNCTIONS[node.name];
        if (!fn || LAZY.has(node.name)) fail('#NAME?');
        return fn(node.args.map(run));
      }
      default: return fail('#ERROR!');
    }
  }

  for (const id of Object.keys(cells)) {
    const at = parseCellId(id);
    if (!at) continue;
    try { valueOf(at.row, at.col); } catch { values[id] = '#CYCLE!'; state[id] = 'done'; }
  }
  return values;
}

/** A value as the grid shows it: numbers without float noise. */
export function displayValue(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(12)));
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return v ?? '';
}

export const isErrorValue = (v) => typeof v === 'string' && /^#(DIV\/0!|REF!|NAME\?|VALUE!|CYCLE!|ERROR!)$/.test(v);

/**
 * Rows of cells from pasted or AI text: tab-separated (what Excel and Google
 * Sheets copy) or comma-separated (CSV), with "quoted, fields" and "" for a
 * quote inside one.
 */
export function parseTable(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!src) return [];
  const sep = src.split('\n')[0].includes('\t') ? '\t' : ',';
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { rows[rows.length - 1].push(field); field = ''; }
    else if (ch === '\n') { rows[rows.length - 1].push(field); rows.push([]); field = ''; }
    else field += ch;
  }
  rows[rows.length - 1].push(field);
  return rows.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLS));
}

/** Cells as tab-separated text, for copying to other spreadsheets. */
export const toTsv = (rows) => rows.map((row) => row.map((v) => (/[\t\n"]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join('\t')).join('\n');
