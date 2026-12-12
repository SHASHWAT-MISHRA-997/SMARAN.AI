import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nativeSilenceStep, heardSpeech, SILENCE_PAUSE_MS } from '../src/utils/nativeSilence.js';

const on = { visible: true, canListen: true };

test('a quiet minute keeps the mic listening (the old code paused after 4 ends)', () => {
  let state = heardSpeech();
  let now = 0;
  for (let i = 0; i < 12; i++) {
    const step = nativeSilenceStep(state, now, on);
    assert.equal(step.action, 'restart', `end ${i + 1}`);
    assert.ok(step.delay >= 400 && step.delay <= 2500);
    state = step.state;
    now += 6000; // Android ends a silent session every few seconds
  }
});

test('restarts slow down but never past 2.5 s', () => {
  let state = heardSpeech();
  const delays = [];
  for (let i = 0; i < 6; i++) {
    const step = nativeSilenceStep(state, i * 5000, on);
    delays.push(step.delay);
    state = step.state;
  }
  assert.deepEqual(delays, [400, 800, 1600, 2500, 2500, 2500]);
});

test('only a long silence pauses the mic', () => {
  let state = nativeSilenceStep(heardSpeech(), 0, on).state;
  assert.equal(nativeSilenceStep(state, SILENCE_PAUSE_MS - 1, on).action, 'restart');
  assert.equal(nativeSilenceStep(state, SILENCE_PAUSE_MS, on).action, 'pause');
});

test('speech resets the silence clock', () => {
  let state = nativeSilenceStep(heardSpeech(), 0, on).state;
  state = heardSpeech(); // the person spoke
  const step = nativeSilenceStep(state, SILENCE_PAUSE_MS + 5, on);
  assert.equal(step.action, 'restart');
  assert.equal(step.delay, 400);
});

test('hidden or mid-answer goes idle and does not pause', () => {
  const state = nativeSilenceStep(heardSpeech(), 0, on).state;
  assert.equal(nativeSilenceStep(state, 1000, { visible: false, canListen: true }).action, 'idle');
  assert.equal(nativeSilenceStep(state, 1000, { visible: true, canListen: false }).action, 'idle');
});

test('the voice call uses the helper instead of the four-try limit', () => {
  const src = readFileSync(new URL('../src/components/HackerVoiceAssistant.jsx', import.meta.url), 'utf8');
  assert.match(src, /nativeSilenceStep\(nativeSilenceRef\.current/);
  assert.doesNotMatch(src, /nativeEndRunRef\.current < 4/);
});
