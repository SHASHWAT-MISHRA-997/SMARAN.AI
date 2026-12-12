// A camera question says what it is waiting on, with a clock, instead of a
// silent "Looking closely..." for minutes (owner, 2026-12-12).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const seen = [];
globalThis.window = {
  dispatchEvent: (e) => { seen.push(e.detail); },
  addEventListener() {}, removeEventListener() {},
};
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
const { setVisionStage, visionProgress, visionStageLabel } = await import('../src/utils/visionProgress.js');

test('stages keep the clock of the question, and clearing stops it', () => {
  setVisionStage('loading');
  const started = visionProgress().startedAt;
  assert.ok(started > 0);
  setVisionStage('reading');
  assert.equal(visionProgress().startedAt, started);
  assert.equal(visionProgress().stage, 'reading');
  setVisionStage('');
  assert.equal(visionProgress().stage, '');
  assert.equal(visionProgress().startedAt, 0);
  assert.deepEqual(seen.map((d) => d.stage), ['loading', 'reading', '']);
});

test('the label names the stage and the seconds waited', () => {
  const p = { stage: 'loading', startedAt: 1000 };
  assert.match(visionStageLabel(p, 'en', 35_000), /^Loading the phone model.* · 34s$/);
  assert.equal(visionStageLabel({ stage: 'writing', startedAt: 1000 }, 'en', 1200), 'Answering');
  assert.match(visionStageLabel({ stage: 'reading', startedAt: 1000 }, 'hi', 6000), /तस्वीर .* · 5s$/);
  assert.match(visionStageLabel({ stage: 'sending', startedAt: 1 }, 'ta', 2001), /^Sending the picture/);
  assert.equal(visionStageLabel({ stage: '' }, 'en'), '');
});
