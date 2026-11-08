import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSpeechGate, levelDb } from '../src/utils/voiceStatus.js';

// Levels measured on the laptop microphone this was reported on (dB RMS,
// one reading every 100 ms): the room, then a sentence from the speakers.
const ROOM = [-46, -43, -44, -45, -44, -45, -45, -45, -45, -46, -41, -45, -41, -37, -44, -33, -46, -43];
const SENTENCE = [-28, -32, -26, -25, -24, -22, -11, -28, -25, -28, -26, -28];

function run(gate, levels, start, step = 16) {
  let t = start;
  let heard = false;
  for (const db of levels) {
    for (let i = 0; i < 6; i += 1) {   // about six animation frames per 100 ms reading
      if (gate.feed(db, t)) heard = true;
      t += step;
    }
  }
  return { heard, t };
}

test('the room is not speech, a sentence is', () => {
  const gate = createSpeechGate();
  let { heard, t } = run(gate, ROOM.concat(ROOM), 0);
  assert.equal(heard, false, 'room noise, including its bumps to -33 dB, is not someone talking');
  assert.ok(gate.floor > -47 && gate.floor < -40);
  ({ heard, t } = run(gate, SENTENCE, t));
  assert.equal(heard, true);
});

test('the turn can end: after the sentence the room reads as quiet again', () => {
  const gate = createSpeechGate();
  let { t } = run(gate, ROOM, 0);
  ({ t } = run(gate, SENTENCE, t));
  const after = run(gate, ROOM, t);
  assert.equal(after.heard, false, 'otherwise Speak sits on "Speech detected" and never sends');
});

test('a click is too short to count', () => {
  const gate = createSpeechGate();
  const { t } = run(gate, ROOM, 0);
  assert.equal(gate.feed(-10, t), false);
  assert.equal(gate.feed(-45, t + 16), false);
});

test('a noise that never stops becomes the room', () => {
  const gate = createSpeechGate();
  let { t } = run(gate, ROOM, 0);
  const fan = Array(130).fill(-30);          // 13 s of a fan switched on
  let lastHeard = false;
  for (const db of fan) { lastHeard = gate.feed(db, t); t += 100; }
  assert.equal(lastHeard, false);
  assert.ok(gate.floor > -40, 'the bar moved up to the fan');
});

test('levelDb is RMS in decibels', () => {
  assert.ok(Math.abs(levelDb(new Float32Array(100).fill(0.1)) - -20) < 0.01);
  assert.ok(levelDb(new Float32Array(100)) < -100);
});
