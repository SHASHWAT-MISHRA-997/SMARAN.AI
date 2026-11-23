/**
 * Excel's structural edits for the sheet editor (components/SheetView.jsx):
 * insert / delete rows and columns with every formula's references moved
 * the way Excel moves them (a reference to a deleted cell becomes #REF!),
 * remove duplicate rows, and find & replace.
 */
import { cellId, colIndex, colName, parseCellId } from './sheetFormula.js';

const ONE = /(\$?)([A-Z]{1,2})(\$?)(\d{1,5})/;
const REF_OR_RANGE = /(\$?[A-Z]{1,2}\$?\d{1,5})(?::(\$?[A-Z]{1,2}\$?\d{1,5}))?(?![A-Za-z(\d])/g;

function readRef(text) {
  const m = ONE.exec(text);
  return { d1: m[1], c: colIndex(m[2]), d2: m[3], r: Number(m[4]) - 1 };
}
const writeRef = ({ d1, c, d2, r }) => `${d1}${colName(c)}${d2}${r + 1}`;

/**
 * A formula with its references moved: axis 'row' | 'col', from index `at`,
 * by `delta` (negative deletes). As Excel: a range that loses some of its
 * rows shrinks; a reference whose cell is deleted becomes #REF!.
 */
export function shiftRefs(formula, axis, at, delta) {
  if (typeof formula !== 'string' || !formula.startsWith('=')) return formula;
  const key = axis === 'row' ? 'r' : 'c';
  const gone = (i) => delta < 0 && i >= at && i < at - delta;
  const moved = (i) => (i >= at ? i + delta : i);
  return formula.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(REF_OR_RANGE, (m, a, b) => {
    const p = readRef(a);
    if (!b) {
      if (gone(p[key])) return '#REF!';
      p[key] = moved(p[key]);
      return writeRef(p);
    }
    const q = readRef(b);
    let lo = Math.min(p[key], q[key]); let hi = Math.max(p[key], q[key]);
    if (delta < 0) {
      const delEnd = at - delta - 1;
      if (lo >= at && hi <= delEnd) return '#REF!';
      // Shrink: deleted rows inside the range come out of it.
      if (lo >= at && lo <= delEnd) lo = at; else if (lo > delEnd) lo += delta;
      if (hi > delEnd) hi += delta; else if (hi >= at) hi = at - 1;
      if (hi < lo) return '#REF!';
    } else {
      lo = moved(lo); hi = moved(hi);
    }
    const first = p[key] <= q[key] ? p : q;
    const last = first === p ? q : p;
    first[key] = lo; last[key] = hi;
    return `${writeRef(p)}:${writeRef(q)}`;
  }))).join('');
}

function moveAll(map, axis, at, delta, keepFormula) {
  const out = {};
  for (const [id, v] of Object.entries(map || {})) {
    const p = parseCellId(id);
    if (!p) continue;
    const idx = axis === 'row' ? p.row : p.col;
    if (delta < 0 && idx >= at && idx < at - delta) continue;        // deleted
    const moved = idx >= at ? (axis === 'row' ? cellId(p.row + delta, p.col) : cellId(p.row, p.col + delta)) : id;
    out[moved] = keepFormula ? shiftRefs(v, axis, at, delta) : v;
  }
  return out;
}

/** Insert `count` rows (or columns) before index `at`; negative count deletes. */
export function shiftSheet({ cells, formats }, axis, at, count) {
  return { cells: moveAll(cells, axis, at, count, true), formats: moveAll(formats, axis, at, count, false) };
}

/**
 * Duplicate rows of top..bottom (comparing columns left..right) removed as
 * Excel does: the rows are deleted, so everything below moves up and every
 * formula's references move with it. The first copy stays.
 * Returns { cells, formats, removed }.
 */
export function removeDuplicates(cells, { top, bottom, left, right }, formats = {}) {
  const seen = new Set();
  const drop = [];
  for (let r = top; r <= bottom; r += 1) {
    const row = [];
    for (let c = left; c <= right; c += 1) row.push(String(cells[cellId(r, c)] ?? '').trim().toLowerCase());
    if (row.every((v) => v === '')) continue;
    const key = row.join(String.fromCharCode(1));
    if (seen.has(key)) drop.push(r); else seen.add(key);
  }
  let sheet = { cells, formats };
  for (const r of drop.reverse()) sheet = shiftSheet(sheet, 'row', r, -1);
  return { ...sheet, removed: drop.length };
}

/** Find & replace in typed contents (formulas too). Returns { cells, count }. */
export function findReplace(cells, find, replace, { matchCase = false, wholeCell = false } = {}) {
  if (!find) return { cells, count: 0 };
  const flags = matchCase ? 'g' : 'gi';
  const esc = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(wholeCell ? `^${esc}$` : esc, flags);
  let count = 0;
  const next = {};
  for (const [id, v] of Object.entries(cells)) {
    const s = String(v);
    const hits = s.match(re);
    if (hits) { count += hits.length; next[id] = s.replace(re, replace); } else next[id] = v;
  }
  return { cells: next, count };
}

/** Rows (from `top`) whose column `col` value is one of `allowed` - for a filter. */
export function filteredRows(values, { col, allowed, top, bottom }) {
  const hidden = new Set();
  for (let r = top; r <= bottom; r += 1) {
    const v = values[cellId(r, col)];
    if (!allowed.has(v === undefined || v === '' ? '(Blanks)' : String(v))) hidden.add(r);
  }
  return hidden;
}
