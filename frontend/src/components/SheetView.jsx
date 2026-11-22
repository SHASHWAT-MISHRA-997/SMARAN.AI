import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, LayoutDashboard, Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { buildDashboard } from '../utils/sheetDashboard';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { exportPage, pagesApi, usePageSave } from '../utils/pagesApi';
import {
  MAX_COLS, MAX_ROWS, cellId, colName, displayValue, evaluateSheet, isErrorValue, parseCellId, parseTable, toTsv,
} from '../utils/sheetFormula';
import PageExportMenu from './PageExportMenu';
import { NUMBER_FORMATS, RULES, cleanFormat, formatCss, formatValue, ruleStyles } from '../utils/sheetFormats';

/**
 * Sheets: a grid kept in a page (backend: app/sheets.py). Formulas are worked
 * out here (utils/sheetFormula.js) and saved beside what was typed, so the
 * backend can export and search without ever running one.
 *
 * Click or drag to select, type to fill a cell, Enter/Tab to move on, F2 or a
 * double click to edit, Delete to clear, Ctrl+C/X/V to and from Excel, Ctrl+Z to undo.
 */

const ROW_H = 28;
const COL_W = 112;
const HEAD_W = 48;
const EXPORTS = [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV'], ['pdf', 'PDF table']];
const PALETTE = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#06b6d4', '#a855f7', '#84cc16'];

const box = (sel) => ({
  top: Math.min(sel.r, sel.r2), bottom: Math.max(sel.r, sel.r2),
  left: Math.min(sel.c, sel.c2), right: Math.max(sel.c, sel.c2),
});
const rangeName = (sel) => {
  const b = box(sel);
  return b.top === b.bottom && b.left === b.right ? cellId(b.top, b.left) : `${cellId(b.top, b.left)}:${cellId(b.bottom, b.right)}`;
};

function readSheet(content) {
  try {
    const data = JSON.parse(content || '{}');
    return { cells: data.cells || {}, rows: data.rows || 50, cols: data.cols || 12, charts: data.charts || [],
      formats: data.formats && typeof data.formats === 'object' ? data.formats : {}, freeze: data.freeze === true, rules: Array.isArray(data.rules) ? data.rules : [] };
  } catch {
    return { cells: {}, rows: 50, cols: 12, charts: [], formats: {}, freeze: false, rules: [] };
  }
}

/** A chart of a range: first row names the series, first column the categories. */
function SheetChart({ chart, values, onChange, onRemove }) {
  const [first, last] = chart.range.split(':').map(parseCellId);
  const data = [];
  const series = [];
  if (first && last) {
    const top = Math.min(first.row, last.row); const bottom = Math.max(first.row, last.row);
    const left = Math.min(first.col, last.col); const right = Math.max(first.col, last.col);
    for (let c = left + 1; c <= right; c += 1) series.push(String(displayValue(values[cellId(top, c)]) || colName(c)));
    for (let r = top + 1; r <= bottom; r += 1) {
      const row = { name: String(displayValue(values[cellId(r, left)]) || r + 1) };
      series.forEach((s, i) => { const v = values[cellId(r, left + 1 + i)]; row[s] = typeof v === 'number' ? v : Number(v) || 0; });
      data.push(row);
    }
  }
  const common = { data, margin: { top: 8, right: 16, left: 0, bottom: 0 } };
  return (
    <div className="rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="mb-2 flex items-center gap-2 text-xs">
        <input value={chart.title} placeholder="Chart title" aria-label="Chart title" onChange={(e) => onChange({ title: e.target.value })}
               className="min-w-0 flex-1 bg-transparent text-sm font-bold outline-none" />
        <span className="text-zinc-600 dark:text-zinc-400">{chart.range}</span>
        <select value={chart.type} aria-label="Chart type" onChange={(e) => onChange({ type: e.target.value })} className="rounded bg-transparent font-semibold outline-none">
          <option value="bar">Bar</option><option value="line">Line</option><option value="pie">Pie</option>
        </select>
        <button type="button" aria-label="Remove chart" onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      {data.length === 0 || series.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-600 dark:text-zinc-400">Select at least two columns and two rows: names in the first row and column, numbers in the rest.</p>
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            {chart.type === 'pie' ? (
              <PieChart>
                <Tooltip /><Legend />
                <Pie data={data} dataKey={series[0]} nameKey="name" outerRadius="80%" label>
                  {data.map((d, i) => <Cell key={d.name} fill={PALETTE[i % PALETTE.length]} />)}
                </Pie>
              </PieChart>
            ) : chart.type === 'line' ? (
              <LineChart {...common}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="name" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend />
                {series.map((s, i) => <Line key={s} type="monotone" dataKey={s} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} />)}
              </LineChart>
            ) : (
              <BarChart {...common}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="name" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend />
                {series.map((s, i) => <Bar key={s} dataKey={s} fill={PALETTE[i % PALETTE.length]} />)}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/** Excel-style Home / Data / View ribbon for the selected cells. */
function SheetRibbon({ format, onFormat, onClear, onSort, freeze, onFreeze, onUndo, onRedo, onRule }) {
  const [tab, setTab] = useState('home');
  const btn = (on) => `rounded-md px-2 py-1 text-xs font-bold ${on ? 'bg-indigo-600 text-white' : 'text-zinc-800 hover:bg-zinc-200 dark:text-zinc-100 dark:hover:bg-zinc-800'}`;
  const toggle = (k) => onFormat({ [k]: !format[k] });
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800" role="toolbar" aria-label="Sheet ribbon"
         onMouseDown={(e) => { if (e.target.closest('button')) e.preventDefault(); }}>
      <div className="flex gap-1 border-b border-zinc-200 px-2 pt-1 text-xs dark:border-zinc-800">
        {[['home', 'Home'], ['data', 'Data'], ['view', 'View']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)}
                  className={`rounded-t-md px-3 py-1 font-semibold ${tab === id ? 'border-b-2 border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1 p-1.5">
        {tab === 'home' && (
          <>
            <button type="button" className={btn(false)} onClick={onUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
            <button type="button" className={btn(false)} onClick={onRedo} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
            <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
            <button type="button" aria-pressed={!!format.b} className={`${btn(format.b)} font-black`} onClick={() => toggle('b')} title="Bold (Ctrl+B)">B</button>
            <button type="button" aria-pressed={!!format.i} className={`${btn(format.i)} italic`} onClick={() => toggle('i')} title="Italic (Ctrl+I)">I</button>
            <button type="button" aria-pressed={!!format.u} className={`${btn(format.u)} underline`} onClick={() => toggle('u')} title="Underline (Ctrl+U)">U</button>
            <button type="button" aria-pressed={!!format.s} className={`${btn(format.s)} line-through`} onClick={() => toggle('s')} title="Strikethrough">S</button>
            <label className="flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400" title="Text colour">A
              <input type="color" aria-label="Text colour" value={format.color || '#18181b'} onChange={(e) => onFormat({ color: e.target.value })} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent" />
            </label>
            <label className="flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400" title="Fill colour">Fill
              <input type="color" aria-label="Fill colour" value={format.fill || '#ffffff'} onChange={(e) => onFormat({ fill: e.target.value })} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent" />
            </label>
            <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
            {[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(([a, label]) => (
              <button key={a} type="button" aria-pressed={format.align === a} className={btn(format.align === a)} onClick={() => onFormat({ align: format.align === a ? undefined : a })}>{label}</button>
            ))}
            <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
            <select aria-label="Number format" value={format.num || 'general'} onChange={(e) => onFormat({ num: e.target.value })}
                    className="rounded-md border border-zinc-300 bg-white px-1 py-1 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              {NUMBER_FORMATS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <button type="button" className={btn(false)} title="Fewer decimals" onClick={() => onFormat({ dec: Math.max(0, (format.dec ?? 2) - 1) })}>.0←</button>
            <button type="button" className={btn(false)} title="More decimals" onClick={() => onFormat({ dec: Math.min(4, (format.dec ?? 2) + 1) })}>.00→</button>
            <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
            <button type="button" className={btn(false)} onClick={onClear} title="Clear formatting">Clear format</button>
            <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
            <select aria-label="Conditional formatting" value="" onChange={(e) => { if (e.target.value) onRule(e.target.value); }}
                    className="rounded-md border border-zinc-300 bg-white px-1 py-1 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              <option value="">Conditional formatting…</option>
              {RULES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              <option value="clear">Clear rules here</option>
            </select>
          </>
        )}
        {tab === 'data' && (
          <>
            <button type="button" className={btn(false)} onClick={() => onSort(1)}>Sort A → Z</button>
            <button type="button" className={btn(false)} onClick={() => onSort(-1)}>Sort Z → A</button>
            <span className="text-[11px] text-zinc-600 dark:text-zinc-400">Sorts the table below the header (or the selected rows) by the active cell's column.</span>
          </>
        )}
        {tab === 'view' && (
          <button type="button" aria-pressed={freeze} className={btn(freeze)} onClick={onFreeze}>{freeze ? 'Unfreeze top row' : 'Freeze top row'}</button>
        )}
      </div>
    </div>
  );
}

export default function SheetView({ page, onSaved, onTitle }) {
  const start = useMemo(() => readSheet(page.content), [page.content]);
  const [cells, setCells] = useState(start.cells);
  const [size, setSize] = useState({ rows: start.rows, cols: start.cols });
  const [charts, setCharts] = useState(start.charts);
  const [formats, setFormats] = useState(start.formats);
  const [freeze, setFreeze] = useState(start.freeze);
  const [rules, setRules] = useState(start.rules);
  const look = useRef({ formats: start.formats, freeze: start.freeze, rules: start.rules });
  look.current = { formats, freeze, rules };
  const [title, setTitle] = useState(page.title === 'Untitled' ? '' : page.title);
  const [sel, setSel] = useState({ r: 0, c: 0, r2: 0, c2: 0 });
  const [edit, setEdit] = useState(null);            // { r, c, text }
  const [view, setView] = useState({ top: 0, height: 600 });
  const [ai, setAi] = useState(null);
  const [exporting, setExporting] = useState('');
  const { status, setStatus, conflict, save, queue } = usePageSave(page, onSaved);
  const values = useMemo(() => evaluateSheet(cells), [cells]);
  // The cells as they are now, for a step that runs after a paste lands.
  const latest = useRef(cells);
  latest.current = cells;
  const grid = useRef(null);
  const typer = useRef(null);       // the one input that sits on the selected cell
  const scroller = useRef(null);
  const history = useRef([]);
  const future = useRef([]);
  const remember = (entry) => { history.current.push(entry); future.current = []; };
  const dragging = useRef(false);

  const persist = useCallback((next) => {
    const extra = { formats: next.formats ?? look.current.formats, freeze: next.freeze ?? look.current.freeze, rules: next.rules ?? look.current.rules };
    const sheet = { cells: next.cells, values: evaluateSheet(next.cells), rows: next.rows, cols: next.cols, charts: next.charts, ...extra };
    queue({ content: JSON.stringify(sheet) });
  }, [queue]);

  const changeCells = useCallback((update) => {
    setCells((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      if (next === prev) return prev;
      remember(prev);
      if (history.current.length > 100) history.current.shift();
      persist({ cells: next, ...size, charts });
      return next;
    });
  }, [persist, size, charts]);

  const setCell = (r, c, text) => changeCells((prev) => {
    const id = cellId(r, c);
    if ((prev[id] ?? '') === text) return prev;
    const next = { ...prev };
    if (text === '') delete next[id]; else next[id] = text;
    return next;
  });

  const grow = (rows, cols) => {
    const next = { rows: Math.min(MAX_ROWS, Math.max(size.rows, rows)), cols: Math.min(MAX_COLS, Math.max(size.cols, cols)) };
    setSize(next);
    persist({ cells, ...next, charts });
  };

  const updateCharts = (next) => { setCharts(next); persist({ cells, ...size, charts: next }); };

  // Formatting the selected cells; undo brings back the cells and their look.
  const changeFormats = (update) => {
    const next = update(formats);
    remember({ snapshot: true, cells, formats });
    setFormats(next);
    persist({ cells, ...size, charts, formats: next });
  };
  const formatRange = (patch) => changeFormats((prev) => {
    const bx = box(sel);
    const next = { ...prev };
    for (let r = bx.top; r <= bx.bottom; r += 1) for (let c = bx.left; c <= bx.right; c += 1) {
      const id = cellId(r, c);
      const f = cleanFormat({ ...(next[id] || {}), ...patch });
      if (Object.keys(f).length) next[id] = f; else delete next[id];
    }
    return next;
  });
  const clearFormats = () => changeFormats((prev) => {
    const bx = box(sel);
    const next = { ...prev };
    for (let r = bx.top; r <= bx.bottom; r += 1) for (let c = bx.left; c <= bx.right; c += 1) delete next[cellId(r, c)];
    return next;
  });
  /** A conditional rule on the selection (a single cell means its whole column of data). */
  const addRule = (kind) => {
    const bx = box(sel);
    const single = bx.top === bx.bottom && bx.left === bx.right;
    const range = single ? `${cellId(headerRow ? 1 : 0, bx.left)}:${cellId(Math.max(usedRows - 1, 1), bx.left)}` : rangeName(sel);
    const next = kind === 'clear' ? rules.filter((r) => r.range !== range && !(r.range.split(':')[0] === range.split(':')[0])) : [...rules, { range, kind }];
    setRules(next);
    persist({ cells, ...size, charts, rules: next });
    setStatus(kind === 'clear' ? `Rules cleared on ${range}` : `${RULES.find(([k]) => k === kind)[1]} on ${range}`);
  };
  const toggleFreeze = () => { setFreeze(!freeze); persist({ cells, ...size, charts, freeze: !freeze }); };

  /** Sort rows by the active cell's column; rows holding formulas are left alone. */
  const sortRows = (dir) => {
    const bx = box(sel);
    const single = bx.top === bx.bottom;
    const top = single ? (freeze || headerRow ? 1 : 0) : bx.top;
    const bottom = single ? usedRows - 1 : bx.bottom;
    const left = single || bx.left === bx.right ? 0 : bx.left;
    const right = single || bx.left === bx.right ? Math.max(0, usedCols - 1) : bx.right;
    if (bottom <= top) { setStatus('Select at least two rows to sort'); return; }
    for (let r = top; r <= bottom; r += 1) for (let c = left; c <= right; c += 1) {
      if (String(cells[cellId(r, c)] ?? '').startsWith('=')) { setStatus('These rows hold formulas - sorting them would change what they add up. Copy the values first.'); return; }
    }
    const rows = [];
    for (let r = top; r <= bottom; r += 1) {
      const row = { key: values[cellId(r, sel.c)], cells: [], formats: [] };
      for (let c = left; c <= right; c += 1) { row.cells.push(cells[cellId(r, c)]); row.formats.push(formats[cellId(r, c)]); }
      rows.push(row);
    }
    const rank = (v) => (v === undefined || v === '' ? 2 : typeof v === 'number' ? 0 : 1);
    rows.sort((x, y) => (rank(x.key) - rank(y.key)) || (rank(x.key) === 2 ? 0
      : dir * (typeof x.key === 'number' ? x.key - y.key : String(x.key).localeCompare(String(y.key), undefined, { numeric: true }))));
    const nextCells = { ...cells }; const nextFormats = { ...formats };
    rows.forEach((row, i) => row.cells.forEach((v, j) => {
      const id = cellId(top + i, left + j);
      if (v === undefined) delete nextCells[id]; else nextCells[id] = v;
      if (row.formats[j]) nextFormats[id] = row.formats[j]; else delete nextFormats[id];
    }));
    remember({ snapshot: true, cells, formats });
    setCells(nextCells); setFormats(nextFormats);
    persist({ cells: nextCells, ...size, charts, formats: nextFormats });
    setStatus(`Sorted ${bottom - top + 1} rows by column ${colName(sel.c)}`);
  };

  /** A summary block and charts beside the table at A1 (utils/sheetDashboard.js). */
  const makeDashboard = (from = cells) => {
    const made = buildDashboard(from, charts);
    if (!made) {
      setStatus('For a dashboard, start the table at A1: names in row 1, labels in column A, numbers beside them');
      return;
    }
    const usedCols = Math.max(...Object.keys(made.cells).map((id) => parseCellId(id)?.col ?? 0)) + 1;
    const nextSize = { rows: size.rows, cols: Math.min(MAX_COLS, Math.max(size.cols, usedCols + 1)) };
    remember(from);
    setCells(made.cells);
    setCharts(made.charts);
    setSize(nextSize);
    persist({ cells: made.cells, ...nextSize, charts: made.charts });
    setStatus(`Dashboard added: totals, averages, highs and lows for ${made.summary.columns} column${made.summary.columns === 1 ? '' : 's'}, and ${made.summary.charts} chart${made.summary.charts === 1 ? '' : 's'} - in the Excel file too`);
  };

  const move = (dr, dc, extend = false) => {
    setSel((s) => {
      const base = extend ? { r: s.r2, c: s.c2 } : { r: s.r, c: s.c };
      const r = Math.min(MAX_ROWS - 1, Math.max(0, base.r + dr));
      const c = Math.min(MAX_COLS - 1, Math.max(0, base.c + dc));
      if (r >= size.rows || c >= size.cols) grow(r + 1, c + 1);
      return extend ? { ...s, r2: r, c2: c } : { r, c, r2: r, c2: c };
    });
  };

  // Keep the selected cell in view.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const top = sel.r2 * ROW_H; const left = HEAD_W + sel.c2 * COL_W;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H * 2 > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H * 2 - el.clientHeight;
    if (left - HEAD_W < el.scrollLeft) el.scrollLeft = left - HEAD_W;
    else if (left + COL_W > el.scrollLeft + el.clientWidth) el.scrollLeft = left + COL_W - el.clientWidth;
  }, [sel.r2, sel.c2]);

  const commit = (dr = 0, dc = 0) => {
    if (!edit) return;
    setCell(edit.r, edit.c, edit.text);
    setEdit(null);
    if (dr || dc) move(dr, dc);
    typer.current?.focus();
  };

  const clearRange = () => {
    const b = box(sel);
    changeCells((prev) => {
      const next = { ...prev };
      let changed = false;
      for (let r = b.top; r <= b.bottom; r += 1) for (let c = b.left; c <= b.right; c += 1) {
        if (cellId(r, c) in next) { delete next[cellId(r, c)]; changed = true; }
      }
      return changed ? next : prev;
    });
  };

  const pasteRows = (rows, r0 = Math.min(sel.r, sel.r2), c0 = Math.min(sel.c, sel.c2)) => {
    if (!rows.length) return;
    const width = Math.max(...rows.map((row) => row.length));
    grow(r0 + rows.length, c0 + width);
    changeCells((prev) => {
      const next = { ...prev };
      rows.forEach((row, i) => row.forEach((v, j) => {
        const r = r0 + i; const c = c0 + j;
        if (r >= MAX_ROWS || c >= MAX_COLS) return;
        const id = cellId(r, c);
        if (v === '') delete next[id]; else next[id] = v;
      }));
      return next;
    });
    setSel({ r: r0, c: c0, r2: Math.min(MAX_ROWS - 1, r0 + rows.length - 1), c2: Math.min(MAX_COLS - 1, c0 + width - 1) });
  };

  const selectedRows = (raw) => {
    const b = box(sel);
    const out = [];
    for (let r = b.top; r <= b.bottom; r += 1) {
      const row = [];
      for (let c = b.left; c <= b.right; c += 1) row.push(raw ? (cells[cellId(r, c)] ?? '') : displayValue(values[cellId(r, c)]));
      out.push(row);
    }
    return out;
  };

  const restore = (prev) => {
    if (prev.snapshot) {
      setCells(prev.cells); setFormats(prev.formats); persist({ cells: prev.cells, ...size, charts, formats: prev.formats });
    } else { setCells(prev); persist({ cells: prev, ...size, charts }); }
  };
  const undo = (prev = history.current.pop()) => {
    if (!prev) return;
    future.current.push({ snapshot: true, cells, formats });
    restore(prev);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    history.current.push({ snapshot: true, cells, formats });
    restore(next);
  };

  const onKeyDown = (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.nativeEvent.isComposing) return;          // an input method (Hindi) is still composing
    if (edit) {
      if (e.key === 'Enter') { e.preventDefault(); commit(e.shiftKey ? -1 : 1, 0); }
      else if (e.key === 'Tab') { e.preventDefault(); commit(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); setEdit(null); }
      else if (edit.typed && /^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
        // Typed straight into the cell: an arrow finishes it and moves on, as
        // in Excel. Opened with Enter, F2 or a double click it moves the caret.
        e.preventDefault();
        const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        commit(...step);
      }
      return;
    }
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[e.key]) { e.preventDefault(); move(...arrows[e.key], e.shiftKey); return; }
    if (e.key === 'Tab') { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Enter') { e.preventDefault(); move(e.shiftKey ? -1 : 1, 0); return; }
    if (e.key === 'F2') { e.preventDefault(); setEdit({ r: sel.r, c: sel.c, text: cells[cellId(sel.r, sel.c)] ?? '' }); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearRange(); return; }
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (ctrl && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      const prev = history.current.pop();
      undo(prev);
      return;
    }
    if (ctrl && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      const k = e.key.toLowerCase();
      formatRange({ [k]: !(formats[activeId] || {})[k] });
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel({ r: 0, c: 0, r2: size.rows - 1, c2: size.cols - 1 }); }
  };

  // Anything typed into the input on the selected cell starts filling it.
  const onType = (e) => {
    if (edit) setEdit({ ...edit, text: e.target.value });
    else {
      setSel((cur) => ({ ...cur, r2: cur.r, c2: cur.c }));
      setEdit({ r: sel.r, c: sel.c, text: e.target.value, typed: true });
    }
  };

  useEffect(() => { typer.current?.focus(); }, []);
  // Shortcuts work after clicking the ribbon too, not only while the grid has focus.
  const keysRef = useRef({});
  keysRef.current = { undo, redo, save, formatRange, formats, activeId: cellId(sel.r, sel.c) };
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && e.target !== typer.current) return;
      const k = e.key.toLowerCase(); const x = keysRef.current;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); x.undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); x.redo(); }
      else if (k === 's') { e.preventDefault(); x.save(); }
      else if (['b', 'i', 'u'].includes(k)) { e.preventDefault(); x.formatRange({ [k]: !(x.formats[x.activeId] || {})[k] }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A sheet opened for the first time after an import has no values for its
  // formulas (a file not saved by Excel carries none), and CSV, PDF and
  // search use the saved values. Worked out here, saved once if they differ.
  useEffect(() => {
    let saved = {};
    try { saved = JSON.parse(page.content || '{}').values || {}; } catch { /* nothing saved yet */ }
    const now = evaluateSheet(start.cells);
    if (Object.keys(now).some((id) => now[id] !== saved[id])) persist({ cells: start.cells, rows: start.rows, cols: start.cols, charts: start.charts });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onCopy = (e) => {
    if (edit) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', toTsv(selectedRows(false)));
  };
  const onCut = (e) => { onCopy(e); if (!edit) clearRange(); };
  const onPaste = (e) => {
    if (edit) return;
    e.preventDefault();
    pasteRows(parseTable(e.clipboardData.getData('text/plain')));
  };

  const addChart = () => {
    const b = box(sel);
    if (b.bottom === b.top || b.right === b.left) { setStatus('Select a table first: a row of names and a column of labels, with numbers'); return; }
    updateCharts([...charts, { type: 'bar', range: rangeName(sel), title: '' }]);
  };

  const runAi = async () => {
    await save();
    setAi((a) => ({ ...a, busy: true, error: '', result: '' }));
    try {
      const selection = box(sel).bottom > box(sel).top || box(sel).right > box(sel).left ? toTsv(selectedRows(false)) : '';
      const res = await pagesApi(`/${page.id}/ask`, { method: 'POST', body: JSON.stringify({ instruction: ai.instruction, selection, at: cellId(sel.r, sel.c) }) });
      setAi((a) => ({ ...a, busy: false, result: res.text, model: res.model }));
    } catch (err) {
      setAi((a) => ({ ...a, busy: false, error: err.message }));
    }
  };

  const exportAs = async (format) => {
    setExporting(format);
    try { if (await save() === false) throw new Error('Save your current edits successfully before exporting. They remain open in the editor.'); setStatus(await exportPage(page.id, format)); } catch (err) { setStatus(`Export failed: ${err.message}`); } finally { setExporting(''); }
  };

  const b = box(sel);
  const activeId = cellId(sel.r, sel.c);
  const firstRow = Math.max(0, Math.floor(view.top / ROW_H) - 5);
  const lastRow = Math.min(size.rows - 1, firstRow + Math.ceil(view.height / ROW_H) + 10);
  const shownRows = [];
  for (let r = firstRow; r <= lastRow; r += 1) shownRows.push(r);
  const cols = Array.from({ length: size.cols }, (_, c) => c);

  // The look of a real spreadsheet, worked out from the data rather than
  // stored: a first row of words over a row with values is a table header
  // (bold, tinted), data rows are lightly striped, and large numbers get
  // thousands separators. Years and small numbers stay as typed.
  let usedRows = 0;
  let usedCols = 0;
  for (const id of Object.keys(cells)) {
    if (cells[id] === '' || cells[id] == null) continue;
    const m = /^([A-Z]+)(\d+)$/.exec(id);
    if (!m) continue;
    usedRows = Math.max(usedRows, Number(m[2]));
    let col = 0;
    for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
    usedCols = Math.max(usedCols, col);
  }
  const headerRow = usedRows >= 2 && cols.slice(0, usedCols).some((c) => String(values[cellId(0, c)] ?? '').trim())
    && cols.slice(0, usedCols).every((c) => typeof values[cellId(0, c)] !== 'number')
    && cols.slice(0, usedCols).some((c) => values[cellId(1, c)] !== undefined && values[cellId(1, c)] !== '');
  const pretty = (v) => (typeof v === 'number' && Math.abs(v) >= 10000
    ? v.toLocaleString(undefined, { maximumFractionDigits: 10 }) : displayValue(v));

  const conditional = ruleStyles(rules, values);
  const rowCells = (r) => (
    <>
              <div style={{ width: HEAD_W }} className={`sticky left-0 z-10 flex shrink-0 items-center justify-center border-b border-r border-zinc-200 text-xs dark:border-zinc-800 ${r >= b.top && r <= b.bottom ? 'bg-indigo-500/20 font-semibold text-indigo-700 dark:text-indigo-300' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'}`}>{r + 1}</div>
              {cols.map((c) => {
                const id = cellId(r, c);
                const value = values[id];
                const inRange = r >= b.top && r <= b.bottom && c >= b.left && c <= b.right;
                const active = r === sel.r && c === sel.c;
                return (
                  <div key={c} role="gridcell" aria-selected={inRange} title={cells[id]?.startsWith?.('=') ? cells[id] : undefined}
                       onMouseDown={(e) => {
                         if (e.button !== 0) return;
                         e.preventDefault();
                         if (edit) commit();
                         dragging.current = true;
                         setSel(e.shiftKey ? { ...sel, r2: r, c2: c } : { r, c, r2: r, c2: c });
                         typer.current?.focus();
                       }}
                       onMouseEnter={() => { if (dragging.current) setSel((s) => ({ ...s, r2: r, c2: c })); }}
                       onDoubleClick={() => { setEdit({ r, c, text: cells[id] ?? '' }); typer.current?.focus(); }}
                       style={{ width: COL_W, ...formatCss(formats[id]), ...conditional[id] }}
                       className={`shrink-0 truncate border-b border-r border-zinc-200 px-1.5 leading-[27px] dark:border-zinc-800 ${typeof value === 'number' ? 'text-right tabular-nums' : ''} ${isErrorValue(value) ? 'text-rose-500' : ''} ${inRange ? 'bg-indigo-500/10' : headerRow && r === 0 && c < usedCols ? 'bg-indigo-600/10 font-bold text-indigo-900 dark:bg-indigo-400/15 dark:text-indigo-100' : r > 0 && r < usedRows && c < usedCols && r % 2 === 0 ? 'bg-zinc-50 dark:bg-white/[0.025]' : ''} ${active ? 'outline outline-2 -outline-offset-2 outline-indigo-500' : ''}`}>
                    {formatValue(value, formats[id]) ?? pretty(value)}
                  </div>
                );
              })}
            
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 px-4 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
          <input value={title} placeholder="Untitled sheet" aria-label="Sheet title"
                 onChange={(e) => { setTitle(e.target.value); onTitle(e.target.value); queue({ title: e.target.value }); }}
                 className="min-w-0 flex-1 bg-transparent text-2xl font-extrabold text-zinc-900 outline-none placeholder:text-zinc-300 dark:text-zinc-100 dark:placeholder:text-zinc-500" />
          <div className="flex items-center gap-1">
            <span aria-live="polite" className="mr-2">{status}</span>
            <button type="button" onClick={() => setAi({ instruction: '', busy: false })} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> Ask AI
            </button>
            <button type="button" onClick={addChart} title="Chart the selected cells" className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
              <BarChart3 className="h-3.5 w-3.5 text-indigo-500" /> Chart
            </button>
            <button type="button" onClick={() => makeDashboard()} title="Totals, averages and charts for the table at A1" className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
              <LayoutDashboard className="h-3.5 w-3.5 text-indigo-500" /> Dashboard
            </button>
            <PageExportMenu choices={EXPORTS} busy={Boolean(exporting)} onPick={exportAs} />
          </div>
        </div>
        {conflict && (
          <div className="flex items-center justify-between rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
            This sheet was changed in another window. Your last edits here were not saved.
            <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-white">Reload</button>
          </div>
        )}
        <SheetRibbon format={formats[activeId] || {}} onFormat={formatRange} onClear={clearFormats} onSort={sortRows}
                     freeze={freeze} onFreeze={toggleFreeze} onUndo={() => undo()} onRedo={redo} onRule={addRule} />
        <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2 py-1 text-sm dark:border-zinc-800">
          <span className="w-20 shrink-0 font-mono text-xs font-bold text-zinc-600 dark:text-zinc-400">{rangeName(sel)}</span>
          <span className="text-zinc-600 dark:text-zinc-400">fx</span>
          <input aria-label="Cell contents" value={edit ? edit.text : (cells[activeId] ?? '')}
                 onFocus={() => { if (!edit) setEdit({ r: sel.r, c: sel.c, text: cells[activeId] ?? '' }); }}
                 onChange={(e) => setEdit({ r: sel.r, c: sel.c, text: e.target.value })}
                 onKeyDown={(e) => {
                   if (e.key === 'Enter') { e.preventDefault(); commit(1, 0); }
                   else if (e.key === 'Escape') { setEdit(null); typer.current?.focus(); }
                 }}
                 className="min-w-0 flex-1 bg-transparent font-mono outline-none" />
        </div>
      </div>

      <div ref={scroller} className="relative mx-4 mt-2 min-h-0 flex-1 overflow-auto rounded-lg border border-zinc-200 sm:mx-6 dark:border-zinc-800"
           onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}>
        <div ref={grid} role="grid" aria-label="Sheet" aria-rowcount={size.rows} aria-colcount={size.cols}
             onMouseUp={() => { dragging.current = false; }}
             style={{ width: HEAD_W + size.cols * COL_W, height: (size.rows + 1) * ROW_H }} className="relative select-none text-[13px] text-zinc-900 outline-none dark:text-zinc-100">
          <div className="sticky top-0 z-20 flex" style={{ height: ROW_H }}>
            <div className="sticky left-0 z-30 border-b border-r border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900" style={{ width: HEAD_W }} />
            {cols.map((c) => (
              <div key={c} style={{ width: COL_W }} className={`flex shrink-0 items-center justify-center border-b border-r border-zinc-200 text-xs font-semibold dark:border-zinc-800 ${c >= b.left && c <= b.right ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'}`}>{colName(c)}</div>
            ))}
          </div>
          <input ref={typer} aria-label={edit ? `Editing ${cellId(edit.r, edit.c)}` : `Selected cell ${activeId}`}
                 value={edit ? edit.text : ''} onChange={onType} onKeyDown={onKeyDown}
                 onCopy={onCopy} onCut={onCut} onPaste={onPaste}
                 onBlur={(e) => { if (edit && e.relatedTarget?.getAttribute('aria-label') !== 'Cell contents') commit(); }}
                 autoComplete="off" spellCheck={false}
                 style={{ top: ((edit ? edit.r : sel.r) + 1) * ROW_H, left: HEAD_W + (edit ? edit.c : sel.c) * COL_W, width: COL_W, height: ROW_H }}
                 className={`absolute z-[15] px-1.5 font-mono outline-none ${edit ? 'border-2 border-indigo-500 bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100' : 'pointer-events-none bg-transparent text-transparent caret-transparent'}`} />
          {freeze && (
            <div className="sticky z-[16] flex shadow-[0_2px_0_0_rgb(99_102_241/0.5)]" style={{ top: ROW_H, height: ROW_H }}>{rowCells(0)}</div>
          )}
          {shownRows.filter((r) => !(freeze && r === 0)).map((r) => (
            <div key={r} className="absolute left-0 flex" style={{ top: (r + 1) * ROW_H, height: ROW_H }}>{rowCells(r)}</div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs sm:px-6">
        <button type="button" disabled={size.rows >= MAX_ROWS} onClick={() => grow(size.rows + 20, size.cols)} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 disabled:opacity-40 dark:hover:bg-zinc-800"><Plus className="h-3.5 w-3.5" /> 20 rows</button>
        <button type="button" disabled={size.cols >= MAX_COLS} onClick={() => grow(size.rows, size.cols + 1)} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 disabled:opacity-40 dark:hover:bg-zinc-800"><Plus className="h-3.5 w-3.5" /> Column</button>
        <span className="text-zinc-600 dark:text-zinc-400">{size.rows} rows × {size.cols} columns · formulas: =SUM(A1:A9) =AVERAGE =IF =ROUND and more</span>
      </div>

      {charts.length > 0 && (
        <div className="grid max-h-[45%] gap-3 overflow-y-auto px-4 pb-4 sm:grid-cols-2 sm:px-6">
          {charts.map((chart, i) => (
            <SheetChart key={`${chart.range}-${i}`} chart={chart} values={values}
                        onChange={(patch) => updateCharts(charts.map((c, j) => (j === i ? { ...c, ...patch } : c)))}
                        onRemove={() => updateCharts(charts.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}

      {ai && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto w-[min(640px,calc(100%-2rem))] rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-600 dark:text-zinc-400">
            <span className="flex items-center gap-1"><Sparkles className="h-3.5 w-3.5 text-indigo-500" /> Fills from {activeId}{b.bottom > b.top || b.right > b.left ? ` · about ${rangeName(sel)}` : ''}</span>
            <button type="button" aria-label="Close" onClick={() => setAi(null)}><X className="h-4 w-4" /></button>
          </div>
          {!ai.result && (
            <form onSubmit={(e) => { e.preventDefault(); if (ai.instruction.trim()) runAi(); }} className="flex gap-2">
              <input autoFocus value={ai.instruction} disabled={ai.busy} onChange={(e) => setAi({ ...ai, instruction: e.target.value })}
                     placeholder="Make a monthly budget table, add a total row, add 18% GST in column D…"
                     className="flex-1 rounded-xl border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700" />
              <button type="submit" disabled={ai.busy || !ai.instruction.trim()} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
                {ai.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Ask'}
              </button>
            </form>
          )}
          {ai.error && <p className="mt-2 text-sm text-rose-500">{ai.error}</p>}
          {ai.result && (
            <>
              <div className="max-h-64 overflow-auto rounded-xl bg-zinc-100 p-2 dark:bg-zinc-800">
                <table className="text-xs">
                  <tbody>
                    {parseTable(ai.result).slice(0, 50).map((row, i) => (
                      <tr key={i}>{row.map((v, j) => <td key={j} className="border border-zinc-300 px-1.5 py-0.5 font-mono dark:border-zinc-700">{v}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-zinc-600 dark:text-zinc-400">{ai.model}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setAi({ ...ai, result: '' })} className="rounded-lg px-2 py-1 text-xs font-bold">Try again</button>
                  <button type="button" onClick={() => {
                    pasteRows(parseTable(ai.result), sel.r, sel.c);
                    // Asked for a dashboard: the summary and charts follow the data.
                    if (/dashboard|डैशबोर्ड/i.test(ai.instruction)) setTimeout(() => makeDashboard(latest.current), 0);
                    setAi(null);
                  }}
                          className="rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white">Put in from {activeId}</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
