// Vision on the phone uses the model already loaded for chat and voice.
//
// It took the first downloaded vision model instead: with Gemma 4 E2B chosen,
// opening Vision loaded Gemma 4 E4B - 2 min 16 s on a OnePlus before the first
// answer, and the same again on the way back to Voice (2026-12-12).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
const { pickPhoneVisionModel } = await import('../src/utils/standalone.js');

const downloaded = [
  { id: 'gemma-4-e4b', vision: true },
  { id: 'gemma-4-e2b', vision: true },
  { id: 'qwen-3.5-4b', vision: false },
];

test('the chosen model is used when it can see', () => {
  assert.equal(pickPhoneVisionModel(downloaded, 'gemma-4-e2b'), 'gemma-4-e2b');
  assert.equal(pickPhoneVisionModel(downloaded, 'Gemma-4-E2B'), 'gemma-4-e2b');
});

test('a chosen model that cannot see falls back to one that can', () => {
  assert.equal(pickPhoneVisionModel(downloaded, 'qwen-3.5-4b'), 'gemma-4-e4b');
  assert.equal(pickPhoneVisionModel(downloaded, ''), 'gemma-4-e4b');
});

test('no vision model downloaded gives nothing, so cloud is tried', () => {
  assert.equal(pickPhoneVisionModel([{ id: 'qwen-3.5-4b', vision: false }], 'qwen-3.5-4b'), '');
  assert.equal(pickPhoneVisionModel(undefined, 'x'), '');
});
