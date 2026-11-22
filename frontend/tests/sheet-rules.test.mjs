import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRules, ruleStyles } from '../src/utils/sheetFormats.js';

const values = { B2: -5, B3: 10, B4: 40, B5: 'text' };

test('bad rules are dropped', () => {
  assert.deepEqual(cleanRules([{ range: 'B2:B5', kind: 'bars' }, { range: 'B2', kind: 'bars' }, { range: 'B2:B5', kind: 'evil' }]),
    [{ range: 'B2:B5', kind: 'bars' }]);
});

test('negatives go red, text cells are left alone', () => {
  const css = ruleStyles([{ range: 'B2:B5', kind: 'negative' }], values);
  assert.equal(css.B2.color, '#dc2626');
  assert.equal(css.B3.color, undefined);
  assert.equal(css.B5, undefined);
});

test('above average and colour scale pick the right cells', () => {
  const above = ruleStyles([{ range: 'B2:B5', kind: 'above' }], values);
  assert.ok(above.B4.backgroundColor && !above.B3.backgroundColor);   // average is 15
  const scale = ruleStyles([{ range: 'B2:B5', kind: 'scale' }], values);
  assert.match(scale.B4.backgroundColor, /^hsla\(120,/);
  assert.match(scale.B2.backgroundColor, /^hsla\(0,/);
});

test('data bars grow with the value', () => {
  const bars = ruleStyles([{ range: 'B2:B5', kind: 'bars' }], values);
  assert.match(bars.B4.backgroundImage, / 100%/);
  assert.match(bars.B3.backgroundImage, / 25%/);
});
