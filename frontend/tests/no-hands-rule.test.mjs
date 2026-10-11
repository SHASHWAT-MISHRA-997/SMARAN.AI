import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_HANDS_RULE } from '../src/utils/replyRules.js';

test('the phone model is told it cannot act, even when an earlier reply says it did', () => {
  assert.match(NO_HANDS_RULE, /cannot open, close, play, send, change, delete/);
  assert.match(NO_HANDS_RULE, /not even if an earlier reply/);
  const chat = readFileSync(new URL('../src/components/ChatArea.jsx', import.meta.url), 'utf8');
  assert.ok(chat.includes('+ NO_HANDS_RULE'));                                // in the phone's system prompt
  assert.match(chat, /Your computer is not answering right now, so nothing was done on it/);
});
