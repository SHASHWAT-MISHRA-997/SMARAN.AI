import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../src/utils/wavRecorder.js';

test('a clip is written as 16 kHz mono 16-bit PCM WAV', () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]));
  const view = new DataView(wav.buffer);
  const tag = (at) => String.fromCharCode(...wav.subarray(at, at + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(view.getUint16(22, true), 1);        // mono
  assert.equal(view.getUint32(24, true), 16000);    // 16 kHz
  assert.equal(view.getUint16(34, true), 16);       // 16-bit
  assert.equal(view.getUint32(40, true), 8);        // 4 samples x 2 bytes
  assert.equal(view.getInt16(46, true), 0x7fff);    // full scale, clipped safely
  assert.equal(view.getInt16(48, true), -0x8000);
  assert.equal(wav.length, 44 + 8);
});
