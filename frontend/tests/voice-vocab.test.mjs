import assert from 'node:assert/strict';
import { test } from 'node:test';
import { correctNames, vocabulary } from '../src/utils/voiceVocab.js';

test('the owner\'s real mis-hearings come back spelt right', () => {
  assert.equal(correctNames('Who is the developer of Ismaran.ai and tell me about Sarswar Mishra?'),
    'Who is the developer of SMARAN.AI and tell me about Shashwat Mishra?');
  assert.equal(correctNames('Who is the developer of ISAMRAN.AI and tell me about Shashwat Mishra?'),
    'Who is the developer of SMARAN.AI and tell me about Shashwat Mishra?');
  assert.equal(correctNames('Who is the developer of SMARAN.AI and tell me about Sashwat Mishra?'),
    'Who is the developer of SMARAN.AI and tell me about Shashwat Mishra?');
});

test('ordinary words are never turned into names', () => {
  const s = 'Make a summary of the smart warehouse report and send it to Ramesh.';
  assert.equal(correctNames(s), s);
  assert.equal(correctNames('I like mangoes and samosas.'), 'I like mangoes and samosas.');
});

test('names the person told SMARAN are expected too', () => {
  const words = vocabulary([{ content: "The person's name is Kiran Mehta." }, { content: 'The person works at Siemens Healthineers.' }]);
  assert.ok(words.includes('Kiran Mehta') && words.includes('Siemens Healthineers'));
  assert.equal(correctNames('please call Kiron Mehta', words), 'please call Kiran Mehta');
});
