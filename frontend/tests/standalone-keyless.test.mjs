import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const standalone = await import('../src/utils/standalone.js');

test('Pollinations is no longer offered on the phone', () => {
  assert.ok(!standalone.PROVIDERS.some((p) => p.id === 'pollinations' || /pollinations/i.test(p.label)));
  assert.equal(standalone.isKeyless, undefined);
});

test('a phone that had chosen it is asked to choose again, and nothing is sent', async () => {
  localStorage.setItem('sm_direct_provider', 'pollinations');
  standalone.setProvider('pollinations');
  assert.equal(standalone.getProvider(), '');
  assert.ok(!standalone.isReady());
  assert.equal(await standalone.pickDefaultModel('pollinations', ''), '');
});

test('without a key no provider is ready', () => {
  standalone.setProvider('gemini');
  assert.ok(!standalone.isReady());
});
