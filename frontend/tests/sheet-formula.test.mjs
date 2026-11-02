// Sheets: the formula engine - the only place formulas are worked out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colName, colIndex, parseCellId, evaluateSheet, displayValue } from '../src/utils/sheetFormula.js';

const calc = (cells) => evaluateSheet(cells);

test('column names both ways', () => {
  assert.deepEqual([0, 25, 26, 51].map(colName), ['A', 'Z', 'AA', 'AZ']);
  assert.equal(colIndex('AZ'), 51);
  assert.deepEqual(parseCellId('$B$3'), { row: 2, col: 1 });
  assert.equal(parseCellId('ZZ1'), null);           // past the last column
});

test('arithmetic, precedence and percent', () => {
  const v = calc({ A1: '2', A2: '3', A3: '=A1+A2*4', A4: '=(A1+A2)*4', A5: '=2^3^1', A6: '=-A1+10', A7: '=50%' });
  assert.deepEqual([v.A3, v.A4, v.A6, v.A7], [14, 20, 8, 0.5]);
});

test('functions over ranges skip text and blanks', () => {
  const v = calc({ A1: '10', A2: '20', A3: 'note', A4: '', A5: '=SUM(A1:A4)', A6: '=AVERAGE(A1:A3)', A7: '=COUNT(A1:A4)', A8: '=COUNTA(A1:A4)', A9: '=MAX(A1:A2)-MIN(A1:A2)' });
  assert.deepEqual([v.A5, v.A6, v.A7, v.A8, v.A9], [30, 15, 2, 3, 10]);
});

test('IF, comparisons, text joining', () => {
  const v = calc({ B1: '150', B2: '=IF(B1>100,"high","low")', B3: '="Total: "&B1', B4: '=AND(B1>1,B1<200)', B5: '=UPPER("ab")&LEN("hello")' });
  assert.deepEqual([v.B2, v.B3, v.B4, v.B5], ['high', 'Total: 150', true, 'AB5']);
});

test('errors are values, and IFERROR catches them', () => {
  const v = calc({ A1: '=1/0', A2: '=A1+1', A3: '=IFERROR(A1,"none")', A4: '=FOO(1)', A5: '="a"*2', A6: '=SUM(', A7: '=ZZ9' });
  assert.deepEqual([v.A1, v.A2, v.A3, v.A4, v.A5, v.A6, v.A7], ['#DIV/0!', '#DIV/0!', 'none', '#NAME?', '#VALUE!', '#ERROR!', '#REF!']);
});

test('a loop between cells is reported, not followed forever', () => {
  const v = calc({ A1: '=B1+1', B1: '=A1+1', C1: '=5' });
  assert.equal(v.A1, '#CYCLE!');
  assert.equal(v.B1, '#CYCLE!');
  assert.equal(v.C1, 5);
});

test('formulas cannot run code', () => {
  const v = calc({ A1: '=constructor.constructor("return 1")()', A2: '=alert(1)', A3: '=__proto__' });
  assert.ok(['#NAME?', '#ERROR!'].includes(v.A1));
  assert.equal(v.A2, '#NAME?');
  assert.ok(['#NAME?', '#ERROR!'].includes(v.A3));
});

test('numbers display without float noise', () => {
  assert.equal(displayValue(calc({ A1: '=0.1+0.2' }).A1), '0.3');
  assert.equal(displayValue(calc({ A1: '1,250' }).A1), '1250');
});

test('pasted tables: tabs from Excel, commas from CSV, quotes kept right', async () => {
  const { parseTable, toTsv } = await import('../src/utils/sheetFormula.js');
  assert.deepEqual(parseTable('a\tb\n1\t2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseTable('Name,Note\n"Shah, R","said ""hi"""'), [['Name', 'Note'], ['Shah, R', 'said "hi"']]);
  assert.deepEqual(parseTable('"line\nbreak",x'), [['line\nbreak', 'x']]);
  assert.deepEqual(parseTable(toTsv([['a\tb', 'c']])), [['a\tb', 'c']]);
});
