import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAGRAM_START, newDiagram, parseBlocks, serializeBlocks } from '../src/utils/pageBlocks.js';

test('a new diagram is a mermaid code block that survives a save', () => {
  const block = newDiagram();
  assert.equal(block.type, 'code');
  assert.equal(block.language, 'mermaid');
  const saved = serializeBlocks([block]);
  assert.equal(saved, '```mermaid\n' + DIAGRAM_START + '\n```');
  const [again] = parseBlocks(saved);
  assert.equal(again.type, 'code');
  assert.equal(again.language, 'mermaid');
  assert.equal(again.text, DIAGRAM_START);
});
