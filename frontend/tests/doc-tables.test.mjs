import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, serializeBlocks, tableCells } from '../src/utils/pageBlocks.js';

test('a Markdown table becomes one table block and back', () => {
  const md = 'Intro\n| A | B |\n|---|---|\n| 1 | x\\|y |\n| 2 |\nAfter';
  const blocks = parseBlocks(md);
  assert.deepEqual(blocks.map((b) => b.type), ['paragraph', 'table', 'paragraph']);
  assert.deepEqual(blocks[1].rows, [['A', 'B'], ['1', 'x|y'], ['2', '']]);
  const again = parseBlocks(serializeBlocks(blocks));
  assert.deepEqual(again[1].rows, [['A', 'B'], ['1', 'x|y'], ['2', '']]);
  assert.equal(again[2].text, 'After');
});

test('a pipe line without a rule under it stays a paragraph', () => {
  assert.equal(parseBlocks('| just text |')[0].type, 'paragraph');
  assert.deepEqual(tableCells('| a | b |'), ['a', 'b']);
});
