// Pages: the text read as blocks and written back, the same way the backend
// reads it (backend/app/pages.py blocks()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, serializeBlocks, shortcutFor, inlineTokens, pageLink } from '../src/utils/pageBlocks.js';

const SAMPLE = '# Plan\nSome text\n- one\n1. first\n2. second\n- [x] done\n- [ ] todo\n> quoted\n---\n```py\nprint(1)\n\nx = 2\n```\nend';

const shape = (blocks) => blocks.map(({ type, text, checked, language }) => ({ type, text, checked, language }));

test('blocks are read the way the backend reads them', () => {
  assert.deepEqual(parseBlocks(SAMPLE).map((b) => b.type),
    ['h1', 'paragraph', 'bullet', 'numbered', 'numbered', 'todo', 'todo', 'quote', 'divider', 'code', 'paragraph']);
  const code = parseBlocks(SAMPLE).find((b) => b.type === 'code');
  assert.equal(code.language, 'py');
  assert.equal(code.text, 'print(1)\n\nx = 2');
});

test('reading and writing back changes nothing', () => {
  assert.equal(serializeBlocks(parseBlocks(SAMPLE)), SAMPLE);
  assert.deepEqual(shape(parseBlocks(serializeBlocks(parseBlocks(SAMPLE)))), shape(parseBlocks(SAMPLE)));
});

test('numbered items are renumbered from 1 after any other block', () => {
  const text = serializeBlocks(parseBlocks('5. a\n9. b\npara\n3. c'));
  assert.equal(text, '1. a\n2. b\npara\n1. c');
});

test('a paragraph that looks like markup stays a paragraph', () => {
  const blocks = parseBlocks('x');
  blocks[0].text = '# not a heading';
  assert.equal(parseBlocks(serializeBlocks(blocks))[0].type, 'paragraph');
});

test('a newline inside a text block does not split it on reload', () => {
  const blocks = parseBlocks('x');
  blocks[0].text = 'one\ntwo';
  assert.equal(parseBlocks(serializeBlocks(blocks)).length, 1);
});

test('markdown prefixes turn into blocks', () => {
  assert.deepEqual(shortcutFor('# Title'), { type: 'h1', text: 'Title', checked: false });
  assert.equal(shortcutFor('- item').type, 'bullet');
  assert.equal(shortcutFor('[] task').type, 'todo');
  assert.equal(shortcutFor('1. item').type, 'numbered');
  assert.equal(shortcutFor('---').type, 'divider');
  assert.equal(shortcutFor('plain words'), null);
});

test('inline pieces, and only web links become links', () => {
  const kinds = inlineTokens('a **b** *c* ~~d~~ `e` [f](https://x.example) [g](javascript:alert(1)) ' + pageLink('abcdefgh12', 'Child'))
    .map((t) => t.kind);
  assert.deepEqual(kinds, ['text', 'bold', 'text', 'italic', 'text', 'strike', 'text', 'code', 'text', 'link', 'text', 'page']);
});

test('page links keep their title readable', () => {
  assert.equal(pageLink('abcdefgh12', 'A | B]'), '[[page:abcdefgh12|A   B ]]');
});

test('a page splits into slides the way the backend splits it', async () => {
  const { splitSlides } = await import('../src/utils/pageBlocks.js');
  const deck = splitSlides('Demo', parseBlocks('Intro\n# Why\n- a\n\n1. one\n# Code\n```py\nx\n```'));
  assert.deepEqual(deck.map((s) => [s.title, s.cover, s.blocks.length]), [['Demo', true, 1], ['Why', false, 2], ['Code', false, 1]]);
});

test('"* " bullets from a model are bullets, and are saved as "- "', () => {
  const blocks = parseBlocks('* Summary point\n* [ ] Priya: send report\n*not a bullet*');
  assert.deepEqual(blocks.map((b) => b.type), ['bullet', 'todo', 'paragraph']);
  assert.equal(serializeBlocks(blocks), '- Summary point\n- [ ] Priya: send report\n*not a bullet*');
});
