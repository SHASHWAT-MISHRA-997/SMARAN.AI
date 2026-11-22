import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFormat, clearFormat, parseRich, plainText, splitAlign } from '../src/utils/richText.js';
import { parseBlocks, serializeBlocks } from '../src/utils/pageBlocks.js';

test('formats stack on the same words without splitting each other', () => {
  let r = applyFormat('keeps fast work', 6, 10, 'bold');
  r = applyFormat(r.text, r.start, r.end, { color: '#dc2626' });
  r = applyFormat(r.text, r.start, r.end, { size: 24 });
  r = applyFormat(r.text, r.start, r.end, 'italic');
  assert.equal(r.text, 'keeps <i><span style="color:#dc2626;font-size:24px"><b>fast</b></span></i> work');
  assert.equal(r.text.slice(r.start, r.end), 'fast');
});

test('pressing a format again removes only that format', () => {
  const on = applyFormat('a word here', 2, 6, 'underline');
  const off = applyFormat(on.text, on.start, on.end, 'underline');
  assert.equal(off.text, 'a word here');
});

test('only the allowed tags and style properties count as formatting', () => {
  const nodes = parseRich('x <span style="position:fixed">y</span> <script>z</script> <b>open');
  assert.ok(nodes.every((n) => !n.children), 'nothing here is formatting');
  assert.equal(plainText('Hi <u>u</u> <span style="color:#000000">c</span>'), 'Hi u c');
});

test('clear formatting leaves plain words', () => {
  const text = 'keeps <i><span style="color:#dc2626"><b>fast</b></span></i> work';
  const at = text.indexOf('fast');
  assert.equal(clearFormat(text, at, at + 4).text, 'keeps fast work');
});

test('alignment and formatting survive saving and loading', () => {
  const md = '## Title<!--align:center-->\nHello <u>world</u><!--align:right-->\n- item';
  const blocks = parseBlocks(md);
  assert.deepEqual(blocks.map((b) => [b.type, b.align || '']), [['h2', 'center'], ['paragraph', 'right'], ['bullet', '']]);
  assert.equal(serializeBlocks(blocks), md);
  assert.deepEqual(splitAlign('x<!--align:justify-->'), { text: 'x', align: 'justify' });
});
