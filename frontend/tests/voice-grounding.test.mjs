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

test('the spoken reply never reads sources out, and admits a miss', () => {
  assert.match(voiceFactsRule('Gold is 12,090 per gram.'), /never mention searching/);
  assert.match(voiceFactsRule(''), /instead of guessing/);
});
