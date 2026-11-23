import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shiftRefs, shiftSheet, removeDuplicates, findReplace, filteredRows } from '../src/utils/sheetEdit.js';
import { evaluateSheet } from '../src/utils/sheetFormula.js';

test('formula references move like Excel on insert and delete', () => {
  assert.equal(shiftRefs('=SUM(A2:A5)+B3', 'row', 2, 1), '=SUM(A2:A6)+B4');
  assert.equal(shiftRefs('=A1*$C$4', 'col', 1, 2), '=A1*$E$4');
  assert.equal(shiftRefs('=B2+C3', 'row', 1, -1), '=#REF!+C2');
  assert.equal(shiftRefs('=COUNTIF(A1:A9,"A3")', 'row', 0, 1), '=COUNTIF(A2:A10,"A3")');
});

test('inserting a row keeps totals correct', () => {
  const sheet = { cells: { A1: '10', A2: '20', A3: '=SUM(A1:A2)' }, formats: { A3: { b: true } } };
  const next = shiftSheet(sheet, 'row', 1, 1);
  assert.deepEqual(next.cells, { A1: '10', A3: '20', A4: '=SUM(A1:A3)' });
  assert.deepEqual(next.formats, { A4: { b: true } });
  next.cells.A2 = '5';
  assert.equal(evaluateSheet(next.cells).A4, 35);
});

test('duplicates go, the first copy stays', () => {
  const cells = { A1: 'Ravi', B1: 'Halol', A2: 'ravi ', B2: 'Halol', A3: 'Neha', B3: 'Savli', A4: 'Neha', B4: 'Savli' };
  const out = removeDuplicates(cells, { top: 0, bottom: 3, left: 0, right: 1 });
  assert.deepEqual(out.cells, { A1: 'Ravi', B1: 'Halol', A2: 'Neha', B2: 'Savli' });
  assert.equal(out.removed, 2);
  // A total under the table keeps adding up the right rows.
  const withTotal = removeDuplicates({ A1: '5', A2: '7', A3: '5', A4: '=SUM(A1:A3)' }, { top: 0, bottom: 2, left: 0, right: 0 });
  assert.equal(withTotal.cells.A3, '=SUM(A1:A2)');
  assert.equal(evaluateSheet(withTotal.cells).A3, 12);
});

test('find and replace, and a filter', () => {
  const r = findReplace({ A1: 'Halol site', A2: 'HALOL', A3: 'Savli' }, 'halol', 'Vadodara');
  assert.deepEqual([r.cells.A1, r.cells.A2, r.count], ['Vadodara site', 'Vadodara', 2]);
  const hidden = filteredRows({ B2: 'Pending', B3: 'Done', B4: 'Pending' }, { col: 1, allowed: new Set(['Pending']), top: 1, bottom: 4 });
  assert.deepEqual([...hidden], [2, 4]);
});
