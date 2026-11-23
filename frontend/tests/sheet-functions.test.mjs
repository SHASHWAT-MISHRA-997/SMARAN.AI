import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSheet } from '../src/utils/sheetFormula.js';

const sheet = {
  A1: 'Item', B1: 'Site', C1: 'Qty', D1: 'Price',
  A2: 'Gripper', B2: 'Halol', C2: '4', D2: '1500',
  A3: 'Sensor', B3: 'Savli', C3: '10', D3: '250',
  A4: 'PLC', B4: 'Halol', C4: '2', D4: '9000',
  A5: 'Sensor', B5: 'Halol', C5: '6', D5: '250',
};
const v = (formulas) => evaluateSheet({ ...sheet, ...formulas });

test('conditional totals', () => {
  const r = v({ F1: '=SUMIF(B2:B5,"Halol",C2:C5)', F2: '=COUNTIF(A2:A5,"Sensor")', F3: '=SUMIFS(C2:C5,B2:B5,"Halol",A2:A5,"Sensor")', F4: '=AVERAGEIF(C2:C5,">3")', F5: '=COUNTIFS(B2:B5,"Halol",C2:C5,">=4")', F6: '=COUNTIF(A2:A5,"S*")' });
  assert.deepEqual([r.F1, r.F2, r.F3, r.F4, r.F5, r.F6], [12, 2, 6, 20 / 3, 2, 2]);
});

test('lookups', () => {
  const r = v({ F1: '=VLOOKUP("PLC",A2:D5,4,FALSE)', F2: '=XLOOKUP("Gripper",A2:A5,D2:D5)', F3: '=INDEX(A2:D5,3,2)', F4: '=MATCH("PLC",A2:A5,0)', F5: '=IFERROR(VLOOKUP("Motor",A2:D5,2,FALSE),"not found")', F6: '=XLOOKUP("Motor",A2:A5,D2:D5,"none")' });
  assert.deepEqual([r.F1, r.F2, r.F3, r.F4, r.F5, r.F6], [9000, 1500, 'Halol', 3, 'not found', 'none']);
  assert.equal(v({ F1: '=VLOOKUP("Motor",A2:D5,2,FALSE)' }).F1, '#N/A');
});

test('text and numbers', () => {
  const r = v({ F1: '=LEFT(A2,4)', F2: '=PROPER("ravi patel")', F3: '=SUBSTITUTE("a-b-c","-","/")', F4: '=TEXTJOIN(", ",TRUE,A2:A4)', F5: '=ROUNDUP(2.341,1)', F6: '=MEDIAN(C2:C5)', F7: '=LARGE(D2:D5,2)', F8: '=TEXT(1234.5,"#,##0.00")' });
  assert.deepEqual([r.F1, r.F2, r.F3, r.F4, r.F5, r.F6, r.F7, r.F8], ['Grip', 'Ravi Patel', 'a/b/c', 'Gripper, Sensor, PLC', 2.4, 5, 1500, '1,234.50']);
});

test('dates', () => {
  const r = v({ F1: '=DATE(2026,11,12)', F2: '=YEAR("2026-11-12")', F3: '=DAYS("2026-11-30","2026-11-01")', F4: '=MONTH(F1)', F5: '=TEXT(F1,"dd/mm/yyyy")', F6: '=NETWORKDAYS("2026-11-02","2026-11-08")' });
  assert.deepEqual([r.F2, r.F3, r.F4, r.F5, r.F6], [2026, 29, 11, '12/11/2026', 5]);
  assert.equal(r.F1, 46338);
});
