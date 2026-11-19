import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as chat from '../src/utils/localChat.js';

beforeEach(() => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
});

test('a bare resume recovers the saved task and skips previous missing-context replies', () => {
  const task = [{ role: 'user', content: 'Plan Orion launch.' }, { role: 'assistant', content: 'Next is the pricing review.' }];
  chat.saveMessages('same', [...task, { role: 'user', content: 'Continue from where you left' },
    { role: 'assistant', content: 'I do not have the context of a previous conversation.' }]);
  chat.saveMessages('code', [{ role: 'user', content: 'Private code task', created_at: '2026-11-20' }]);
  chat.saveSessions([{ id: 'same', section: 'chat' }, { id: 'code', section: 'code' }]);
  assert.deepEqual(chat.continuationHistory(chat.loadMessages('same'), 'same', 'chat'), task);
  assert.deepEqual(chat.continuationHistory([], 'new', 'chat'), task);
});

test('an explicit fact is kept across chats and selected for a relevant question', () => {
  assert.equal(chat.rememberRequest('Remember when we discussed Orion?'), '');
  const fact = chat.rememberRequest('Yaad rakhna ki Orion ships on Monday.');
  chat.addFact(fact);
  chat.addFact(fact);
  for (let i = 0; i < 25; i++) chat.addFact(`Later unrelated detail number ${i}`);
  assert.equal(chat.loadFacts().filter(row => row.content === fact).length, 1);
  assert.equal(chat.factsFor('When does Orion ship?')[0], 'Orion ships on Monday.');
});
