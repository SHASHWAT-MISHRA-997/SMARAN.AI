import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickRunStats } from '../src/utils/runStats.js';

test('keeps the measured numbers from a done event', () => {
  const out = pickRunStats({ type: 'done', model: 'x', tokens_per_sec: 31.4, first_token_ms: 820, token_count: 60, total_tokens: 360, execution_time_sec: 9.5 });
  assert.deepEqual(out, { tokens_per_sec: 31.4, first_token_ms: 820, token_count: 60, total_tokens: 360, execution_time_sec: 9.5 });
});

test('drops what was not measured, so the card shows a dash', () => {
  assert.equal(pickRunStats({ type: 'done', model: 'x' }), null);
  assert.equal(pickRunStats(null), null);
  const out = pickRunStats({ tokens_per_sec: 0, token_count: 'abc', first_token_ms: -1, execution_time_sec: 3 });
  assert.deepEqual(out, { execution_time_sec: 3 });
});

test('an estimate is marked as one', () => {
  assert.equal(pickRunStats({ token_count: 40, tokens_estimated: true }).tokens_estimated, true);
});

test('Code mode replies carry the run stats', () => {
  const src = readFileSync(new URL('../src/components/ChatArea.jsx', import.meta.url), 'utf8');
  assert.match(src, /runStats = pickRunStats\(event\)/);
  assert.match(src, /\.\.\.runStats,/);
});
