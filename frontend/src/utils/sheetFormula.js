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

/* ── Excel's everyday functions ─────────────────────────────────────────────
   Lookups, conditional totals, dates, text and statistics, as Excel computes
   them. A range keeps its shape (.rows, .cols) so VLOOKUP and INDEX can read
   it as a table. Dates are Excel serial numbers (days since 1899-12-30) or
   ISO text ("2026-11-12"); both are read. */

const EPOCH = Date.UTC(1899, 11, 30);
const serialOf = (v) => {
  if (typeof v === 'number') return v;
  const s = toText(v).trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s) || /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (!m) return toNumber(v);
  const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
  return Math.round((Date.UTC(+y, +mo - 1, +d) - EPOCH) / 86400000);
};
const dateOf = (v) => new Date(EPOCH + serialOf(v) * 86400000);
const shape = (a) => (Array.isArray(a) ? { rows: a.rows || a.length, cols: a.cols || 1 } : { rows: 1, cols: 1 });
const at = (a, r, c) => (Array.isArray(a) ? a[r * shape(a).cols + c] : a);
const flat = (a) => (Array.isArray(a) ? a.flat() : [a]);

/** Excel criteria: ">5", "<=3", "<>x", "=x", "x", wildcards * and ?. */
function matcher(criterion) {
  const raw = toText(criterion);
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(raw);
  const op = m[1] || '=';
  const rhs = m[2];
  const num = rhs.trim() !== '' && !Number.isNaN(Number(rhs)) ? Number(rhs) : null;
  const wild = /[*?]/.test(rhs) ? new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
  return (v) => {
    if (num !== null && (typeof v === 'number' || (toText(v).trim() !== '' && !Number.isNaN(Number(v))))) {
      const x = Number(v);
      return { '=': x === num, '<>': x !== num, '<': x < num, '>': x > num, '<=': x <= num, '>=': x >= num }[op];
    }
    const x = toText(v).toLowerCase(); const y = rhs.toLowerCase();
    if (op === '=') return wild ? wild.test(toText(v)) : x === y;
    if (op === '<>') return wild ? !wild.test(toText(v)) : x !== y;
    return { '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[op];
  };
}
const pickIfs = (pairs) => {
  const sets = [];
  for (let i = 0; i < pairs.length; i += 2) sets.push([flat(pairs[i]), matcher(pairs[i + 1])]);
  const n = sets[0]?.[0].length || 0;
  return Array.from({ length: n }, (_, k) => sets.every(([vals, ok]) => ok(vals[k])));
};
const nums = (list) => list.filter((v) => typeof v === 'number');
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

function lookupIndex(key, list, exact) {
  const k = typeof key === 'number' ? key : toText(key).toLowerCase();
  if (exact) {
    const wild = typeof key === 'string' && /[*?]/.test(key) ? matcher(key) : null;
    const i = list.findIndex((v) => (wild ? wild(v) : typeof k === 'number' ? Number(v) === k : toText(v).toLowerCase() === k));
    return i;
  }
  let best = -1;                                   // sorted: the last value <= key
  for (let i = 0; i < list.length; i += 1) {
    const v = typeof k === 'number' ? Number(list[i]) : toText(list[i]).toLowerCase();
    if (v <= k) best = i; else break;
  }
  return best;
}

const MORE = {
  // conditional totals
  SUMIF: ([range, crit, sumRange]) => { const ok = matcher(crit); const v = flat(range); const s = sumRange ? flat(sumRange) : v; return v.reduce((t, x, i) => (ok(x) && typeof s[i] === 'number' ? t + s[i] : t), 0); },
  COUNTIF: ([range, crit]) => { const ok = matcher(crit); return flat(range).filter((x) => ok(x)).length; },
  AVERAGEIF: ([range, crit, avgRange]) => { const ok = matcher(crit); const v = flat(range); const s = avgRange ? flat(avgRange) : v; const l = nums(v.map((x, i) => (ok(x) ? s[i] : null))); if (!l.length) fail('#DIV/0!'); return mean(l); },
  SUMIFS: ([sumRange, ...pairs]) => { const keep = pickIfs(pairs); return flat(sumRange).reduce((t, x, i) => (keep[i] && typeof x === 'number' ? t + x : t), 0); },
  COUNTIFS: (pairs) => pickIfs(pairs).filter(Boolean).length,
  AVERAGEIFS: ([avgRange, ...pairs]) => { const keep = pickIfs(pairs); const l = nums(flat(avgRange).filter((_, i) => keep[i])); if (!l.length) fail('#DIV/0!'); return mean(l); },
  MAXIFS: ([r, ...pairs]) => { const keep = pickIfs(pairs); const l = nums(flat(r).filter((_, i) => keep[i])); return l.length ? Math.max(...l) : 0; },
  MINIFS: ([r, ...pairs]) => { const keep = pickIfs(pairs); const l = nums(flat(r).filter((_, i) => keep[i])); return l.length ? Math.min(...l) : 0; },
  IFS: (args) => { for (let i = 0; i < args.length; i += 2) if (toBool(args[i])) return args[i + 1]; return fail('#N/A'); },
  SWITCH: ([value, ...rest]) => { for (let i = 0; i + 1 < rest.length; i += 2) if (toText(rest[i]).toLowerCase() === toText(value).toLowerCase()) return rest[i + 1]; return rest.length % 2 ? rest[rest.length - 1] : fail('#N/A'); },
  // lookups
  VLOOKUP: ([key, table, col, approx = true]) => {
    const { rows, cols } = shape(table); const c = toNumber(col) - 1;
    if (c < 0 || c >= cols) fail('#REF!');
    const i = lookupIndex(key, Array.from({ length: rows }, (_, r) => at(table, r, 0)), !toBool(approx));
    if (i < 0) fail('#N/A');
    return at(table, i, c);
  },
  HLOOKUP: ([key, table, row, approx = true]) => {
    const { rows, cols } = shape(table); const r = toNumber(row) - 1;
    if (r < 0 || r >= rows) fail('#REF!');
    const i = lookupIndex(key, Array.from({ length: cols }, (_, c) => at(table, 0, c)), !toBool(approx));
    if (i < 0) fail('#N/A');
    return at(table, r, i);
  },
  XLOOKUP: ([key, lookIn, returnFrom, notFound]) => {
    const i = lookupIndex(key, flat(lookIn), true);
    if (i < 0) { if (notFound !== undefined) return notFound; fail('#N/A'); }
    return flat(returnFrom)[i];
  },
  INDEX: ([arr, row, col]) => {
    const { rows, cols } = shape(arr);
    let r = toNumber(row) - 1; let c = col === undefined ? 0 : toNumber(col) - 1;
    if (cols > 1 && rows === 1 && col === undefined) { c = r; r = 0; }
    if (r < 0 || r >= rows || c < 0 || c >= cols) fail('#REF!');
    return at(arr, r, c);
  },
  MATCH: ([key, arr, type = 1]) => {
    const t = toNumber(type);
    const i = t === 0 ? lookupIndex(key, flat(arr), true) : lookupIndex(key, flat(arr), false);
    if (i < 0) fail('#N/A');
    return i + 1;
  },
  // dates
  TODAY: () => Math.floor((Date.now() - EPOCH) / 86400000 + (-new Date().getTimezoneOffset() / 1440)),
  NOW: () => (Date.now() - EPOCH) / 86400000 - new Date().getTimezoneOffset() / 1440,
  DATE: ([y, m, d]) => Math.round((Date.UTC(toNumber(y), toNumber(m) - 1, toNumber(d)) - EPOCH) / 86400000),
  YEAR: ([d]) => dateOf(d).getUTCFullYear(),
  MONTH: ([d]) => dateOf(d).getUTCMonth() + 1,
  DAY: ([d]) => dateOf(d).getUTCDate(),
  WEEKDAY: ([d, type = 1]) => { const w = dateOf(d).getUTCDay(); return toNumber(type) === 2 ? ((w + 6) % 7) + 1 : w + 1; },
  DAYS: ([end, startDay]) => serialOf(end) - serialOf(startDay),
  EDATE: ([d, months]) => { const x = dateOf(d); x.setUTCMonth(x.getUTCMonth() + toNumber(months)); return Math.round((x.getTime() - EPOCH) / 86400000); },
  NETWORKDAYS: ([a, b]) => { let n = 0; const s = serialOf(a); const e = serialOf(b); for (let k = Math.min(s, e); k <= Math.max(s, e); k += 1) { const w = dateOf(k).getUTCDay(); if (w !== 0 && w !== 6) n += 1; } return n; },
  // text
  LEFT: ([t, n = 1]) => toText(t).slice(0, toNumber(n)),
  RIGHT: ([t, n = 1]) => { const s = toText(t); const k = toNumber(n); return k ? s.slice(-k) : ''; },
  MID: ([t, start, n]) => toText(t).substr(toNumber(start) - 1, toNumber(n)),
  FIND: ([what, t, from = 1]) => { const i = toText(t).indexOf(toText(what), toNumber(from) - 1); if (i < 0) fail('#VALUE!'); return i + 1; },
  SEARCH: ([what, t, from = 1]) => { const i = toText(t).toLowerCase().indexOf(toText(what).toLowerCase(), toNumber(from) - 1); if (i < 0) fail('#VALUE!'); return i + 1; },
  SUBSTITUTE: ([t, from, to]) => toText(t).split(toText(from)).join(toText(to)),
  REPLACE: ([t, start, n, by]) => { const s = toText(t); const i = toNumber(start) - 1; return s.slice(0, i) + toText(by) + s.slice(i + toNumber(n)); },
  PROPER: ([t]) => toText(t).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, a, b) => a + b.toUpperCase()),
  REPT: ([t, n]) => toText(t).repeat(Math.max(0, toNumber(n))),
  TEXTJOIN: ([sep, skipEmpty, ...parts]) => parts.flatMap(flat).filter((v) => !(toBool(skipEmpty) && isBlank(v))).map(toText).join(toText(sep)),
  VALUE: ([t]) => toNumber(t),
  TEXT: ([v, fmt]) => {
    const f = toText(fmt); const n = typeof v === 'number' ? v : Number(v);
    if (/[dmy]/i.test(f) && !/0/.test(f)) {
      const d = dateOf(v); const pad = (x) => String(x).padStart(2, '0');
      return f.replace(/yyyy/i, d.getUTCFullYear()).replace(/yy/i, String(d.getUTCFullYear()).slice(-2)).replace(/mm/i, pad(d.getUTCMonth() + 1)).replace(/dd/i, pad(d.getUTCDate()));
    }
    const dec = (f.split('.')[1] || '').replace(/[^0#]/g, '').length;
    const pct = f.includes('%');
    const val = pct ? n * 100 : n;
    const out = f.includes(',') ? val.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : val.toFixed(dec);
    return out + (pct ? '%' : '');
  },
  EXACT: ([a, b]) => toText(a) === toText(b),
  // numbers and statistics
  ROUNDUP: ([a, d = 0]) => { const f = 10 ** toNumber(d); const x = toNumber(a) * f; return (x < 0 ? Math.floor(x) : Math.ceil(x)) / f; },
  ROUNDDOWN: ([a, d = 0]) => { const f = 10 ** toNumber(d); return Math.trunc(toNumber(a) * f) / f; },
  INT: ([a]) => Math.floor(toNumber(a)),
  CEILING: ([a, s = 1]) => Math.ceil(toNumber(a) / toNumber(s)) * toNumber(s),
  FLOOR: ([a, s = 1]) => Math.floor(toNumber(a) / toNumber(s)) * toNumber(s),
  PRODUCT: (args) => numbersIn(args).reduce((a, b) => a * b, 1),
  MEDIAN: (args) => { const l = numbersIn(args).sort((a, b) => a - b); if (!l.length) fail('#NUM!'); const m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; },
  MODE: (args) => { const c = new Map(); for (const v of numbersIn(args)) c.set(v, (c.get(v) || 0) + 1); let best = null; let k = 1; for (const [v, n] of c) if (n > k) { best = v; k = n; } if (best === null) fail('#N/A'); return best; },
  STDEV: (args) => { const l = numbersIn(args); if (l.length < 2) fail('#DIV/0!'); const m = mean(l); return Math.sqrt(l.reduce((t, x) => t + (x - m) ** 2, 0) / (l.length - 1)); },
  VAR: (args) => { const l = numbersIn(args); if (l.length < 2) fail('#DIV/0!'); const m = mean(l); return l.reduce((t, x) => t + (x - m) ** 2, 0) / (l.length - 1); },
  LARGE: ([arr, k]) => { const l = numbersIn([arr]).sort((a, b) => b - a); const i = toNumber(k) - 1; if (i < 0 || i >= l.length) fail('#NUM!'); return l[i]; },
  SMALL: ([arr, k]) => { const l = numbersIn([arr]).sort((a, b) => a - b); const i = toNumber(k) - 1; if (i < 0 || i >= l.length) fail('#NUM!'); return l[i]; },
  RANK: ([v, arr, order = 0]) => { const l = numbersIn([arr]); const x = toNumber(v); if (!l.includes(x)) fail('#N/A'); return 1 + l.filter((y) => (toNumber(order) ? y < x : y > x)).length; },
  COUNTBLANK: ([arr]) => flat(arr).filter(isBlank).length,
  ISBLANK: ([v]) => isBlank(v),
  ISNUMBER: ([v]) => typeof v === 'number',
  ISTEXT: ([v]) => typeof v === 'string' && v !== '',
  PI: () => Math.PI,
  PMT: ([rate, n, pv, fv = 0, type = 0]) => { const r = toNumber(rate); const N = toNumber(n); const P = toNumber(pv); const F = toNumber(fv); if (!r) return -(P + F) / N; const q = (1 + r) ** N; return -(r * (P * q + F)) / ((q - 1) * (1 + r * toNumber(type))); },
};
MORE['STDEV.S'] = MORE.STDEV;
MORE['VAR.S'] = MORE.VAR;
MORE['MODE.SNGL'] = MORE.MODE;
Object.assign(FUNCTIONS, MORE);

/** Every function name, for the function library and autocomplete. */
export const FUNCTION_NAMES = Object.keys(FUNCTIONS).concat(['IF', 'IFERROR']).sort();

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
        if (typeof v === 'string' && /^#(DIV\/0!|REF!|NAME\?|VALUE!|CYCLE!|ERROR!|N\/A|NUM!)$/.test(v)) fail(v);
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
        // The range's shape, for VLOOKUP / INDEX / HLOOKUP.
        out.rows = Math.abs(node.a.row - node.b.row) + 1;
        out.cols = Math.abs(node.a.col - node.b.col) + 1;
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

export const isErrorValue = (v) => typeof v === 'string' && /^#(DIV\/0!|REF!|NAME\?|VALUE!|CYCLE!|ERROR!|N\/A|NUM!)$/.test(v);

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
