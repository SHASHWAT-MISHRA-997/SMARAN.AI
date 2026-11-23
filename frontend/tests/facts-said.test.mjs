import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.localStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = String(v); }, removeItem(k) { delete this.s[k]; } };
const chat = await import('../src/utils/localChat.js');

test('personal facts said in passing are found, questions are not', () => {
  assert.deepEqual(chat.factsSaid('My name is Shashwat Mishra and I work at Greymatter Robotics').filter((f) => f.kind === 'name').map((f) => f.content), ["The person's name is Shashwat Mishra."]);
  assert.deepEqual(chat.factsSaid('Hello, my name is shashwat mishra').map((f) => f.content), ["The person's name is Shashwat Mishra."]);
  assert.deepEqual(chat.factsSaid('mera naam Shashwat Mishra hai').map((f) => f.content), ["The person's name is Shashwat Mishra."]);
  assert.match(chat.factsSaid('I work at Greymatter Robotics as an AI engineer.').map((f) => f.content).join(' '), /works at Greymatter Robotics/);
  assert.match(chat.factsSaid('I live in Vadodara.').map((f) => f.content).join(' '), /Vadodara/);
  assert.deepEqual(chat.factsSaid('what is my name?'), []);
});

test('a newer fact of the same kind replaces the older', () => {
  chat.rememberFactsSaid('my name is Ravi');
  chat.rememberFactsSaid('my name is Shashwat Mishra');
  const names = chat.loadFacts().filter((f) => f.kind === 'name');
  assert.equal(names.length, 1);
  assert.match(names[0].content, /Shashwat Mishra/);
});
