import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPos, readMedia, writeMedia } from '../src/utils/mediaAttrs.js';

test('wrap and free position survive a save', () => {
  const label = writeMedia('robot arm', { w: 45, wrap: 'right', pos: [10, 20, 40, 50] });
  assert.equal(label, 'robot arm|w=45|wrap=right|pos=10,20,40,50');
  assert.deepEqual(readMedia(label).attrs, { w: 45, wrap: 'right', pos: [10, 20, 40, 50] });
});

test('bad positions are ignored', () => {
  assert.equal(readMedia('x|pos=10,20,2,50').attrs.pos, undefined);     // too small
  assert.equal(readMedia('x|pos=10,20,40').attrs.pos, undefined);       // missing height
  assert.equal(readMedia('x|wrap=middle').attrs.wrap, undefined);
});

test('a dragged picture stays on the slide', () => {
  assert.deepEqual(clampPos([90, -10, 40, 50]), [60, 0, 40, 50]);
  assert.deepEqual(clampPos([0, 0, 2, 200]), [0, 0, 5, 100]);
});
