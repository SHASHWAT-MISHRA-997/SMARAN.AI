/**
 * A dashboard for the table at the top of a sheet.
 *
 * Asked for an Excel dashboard, a sheet gave rows and nothing else
 * (2026-11-10). This finds the table that starts at A1 - a header row, a
 * label column, columns of numbers - and adds, beside it:
 *
 *   * a summary block: for each column of numbers its total, average,
 *     highest and lowest, as real formulas (=SUM(B2:B13)...), so it follows
 *     the data when the data changes, here and in Excel;
 *   * charts: the numbers by label as bars, a line when there are enough
 *     rows to show a trend, and a pie of the first column's shares when
 *     there are few enough labels to read.
 *
 * Charts read "first row names the series, first column the categories",
 * as SheetChart and the Excel export do. Pure: cells in, cells and charts out.
 */
import { cellId, colName } from './sheetFormula.js';

const isNumber = (raw) => raw !== undefined && raw !== '' && !Number.isNaN(Number(String(raw).replace(/[,₹$€£%\s]/g, '')));

/** The table at A1: { cols, lastRow, numeric: [column indexes] }, or null. */
export function findTable(cells) {
  let cols = 0;
  while (cells[cellId(0, cols)] !== undefined && cells[cellId(0, cols)] !== '') cols += 1;
  let lastRow = 0;
  while (cells[cellId(lastRow + 1, 0)] !== undefined && cells[cellId(lastRow + 1, 0)] !== '') lastRow += 1;
  if (cols < 2 || lastRow < 1) return null;
  const numeric = [];
  for (let c = 1; c < cols; c += 1) {
    let numbers = 0;
    for (let r = 1; r <= lastRow; r += 1) if (isNumber(cells[cellId(r, c)])) numbers += 1;
    if (numbers >= Math.max(1, Math.ceil(lastRow * 0.6))) numeric.push(c);
  }
  return numeric.length ? { cols, lastRow, numeric } : null;
}

export function buildDashboard(cells, charts = []) {
  const table = findTable(cells);
  if (!table) return null;
  const { cols, lastRow, numeric } = table;
  const next = { ...cells };
  const left = cols + 1;                  // one empty column between
  next[cellId(0, left)] = 'Summary';
  ['Total', 'Average', 'Highest', 'Lowest'].forEach((name, i) => { next[cellId(0, left + 1 + i)] = name; });
  numeric.slice(0, 8).forEach((c, i) => {
    const range = `${colName(c)}2:${colName(c)}${lastRow + 1}`;
    next[cellId(i + 1, left)] = String(cells[cellId(0, c)]);
    ['SUM', 'AVERAGE', 'MAX', 'MIN'].forEach((fn, k) => {
      next[cellId(i + 1, left + 1 + k)] = fn === 'AVERAGE' ? `=ROUND(AVERAGE(${range}), 2)` : `=${fn}(${range})`;
    });
  });

  // Charts need the label column next to the numbers: the run of number
  // columns that starts at B.
  let run = 1;
  while (numeric.includes(run + 1)) run += 1;
  const made = [];
  if (numeric[0] === 1) {
    const all = `A1:${colName(run)}${lastRow + 1}`;
    const name = String(cells[cellId(0, 1)]);
    made.push({ type: 'bar', range: all, title: run > 1 ? 'By ' + String(cells.A1).toLowerCase() : `${name} by ${String(cells.A1).toLowerCase()}` });
    if (lastRow >= 5) made.push({ type: 'line', range: all, title: 'Trend' });
    if (lastRow <= 12) made.push({ type: 'pie', range: `A1:B${lastRow + 1}`, title: `Share of ${name.toLowerCase()}` });
  }
  const have = new Set(charts.map((ch) => `${ch.type}:${ch.range}`));
  return {
    cells: next,
    charts: [...charts, ...made.filter((ch) => !have.has(`${ch.type}:${ch.range}`))],
    summary: { columns: numeric.length, rows: lastRow, charts: made.length },
  };
}
