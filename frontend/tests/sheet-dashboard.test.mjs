import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard, findTable } from '../src/utils/sheetDashboard.js';
import { evaluateSheet } from '../src/utils/sheetFormula.js';

const sales = {
  A1: 'Month', B1: 'Sales', C1: 'Cost',
  A2: 'Jan', B2: '100', C2: '60', A3: 'Feb', B3: '150', C3: '70', A4: 'Mar', B4: '120', C4: '65',
  A5: 'Apr', B5: '180', C5: '90', A6: 'May', B6: '200', C6: '95', A7: 'Jun', B7: '170', C7: '80',
};

test('finds the table and its number columns', () => {
  assert.deepEqual(findTable(sales), { cols: 3, lastRow: 6, numeric: [1, 2] });
  assert.equal(findTable({ A1: 'just text' }), null);
});

test('the summary is formulas that work out the right numbers', () => {
  const made = buildDashboard(sales);
  const values = evaluateSheet(made.cells);
  assert.equal(made.cells.E1, 'Summary');
  assert.equal(made.cells.E2, 'Sales');
  assert.equal(made.cells.F2, '=SUM(B2:B7)');
  assert.equal(values.F2, 920);
  assert.equal(values.G2, 153.33);
  assert.equal(values.H2, 200);
  assert.equal(values.I3, 60);
});

test('bars, a trend line and a pie, without repeating charts already there', () => {
  const made = buildDashboard(sales);
  assert.deepEqual(made.charts.map((c) => c.type), ['bar', 'line', 'pie']);
  assert.equal(made.charts[0].range, 'A1:C7');
  const again = buildDashboard(made.cells, made.charts);
  assert.equal(again.charts.length, 3);
});
