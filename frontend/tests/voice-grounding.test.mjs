import test from 'node:test';
import assert from 'node:assert/strict';
import { needsWeb, voiceFactsRule } from '../src/utils/voiceGrounding.js';

test('fact questions are looked up, in English and Hinglish', () => {
  for (const q of ['Who won the 2024 T20 World Cup final?', 'aaj Delhi ka mausam kaisa hai',
    'gold ka rate kitna hai', 'ye phone kitne ka hai', 'what is the latest news']) {
    assert.equal(needsWeb(q), true, q);
  }
});

test('small talk and making things are not looked up', () => {
  for (const q of ['hello', 'thank you', 'kaise ho', 'ek kavita likho baarish par', 'write a poem about rain', 'ok']) {
    assert.equal(needsWeb(q), false, q);
  }
});

test('questions a model already knows are answered at once, not looked up', () => {
  for (const q of ['photosynthesis kya hai', 'how do I boil an egg', 'tum kya kar sakti ho',
    'explain gravity simply', 'what is the capital of France', 'mujhe neend kyun nahi aati']) {
    assert.equal(needsWeb(q), false, q);
  }
});

test('things that change are still looked up', () => {
  for (const q of ['India ka prime minister kaun hai', 'bitcoin ka price batao', 'kal ka match kisne jeeta',
    'iPhone 17 kab launch hua', 'petrol ka rate kya hai', 'what happened in 2026 elections']) {
    assert.equal(needsWeb(q), true, q);
  }
});

test('the look-up never holds the answer back past its budget', async () => {
  const { phoneWebFacts } = await import('../src/utils/voiceGrounding.js');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (_url, opts = {}) => new Promise((_resolve, reject) => {
    opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  try {
    const started = Date.now();
    const facts = await phoneWebFacts('bitcoin ka price batao', { budgetMs: 300 });
    assert.equal(facts, '');
    assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('the spoken reply never reads sources out, and admits a miss', () => {
  assert.match(voiceFactsRule('Gold is 12,090 per gram.'), /never mention searching/);
  assert.match(voiceFactsRule(''), /instead of guessing/);
});
