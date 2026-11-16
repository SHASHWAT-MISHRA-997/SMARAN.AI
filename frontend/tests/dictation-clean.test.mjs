import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDictation as clean } from '../src/utils/dictationClean.js';

test('fillers and stutters go, capital and full stop are added', () => {
  assert.equal(clean('um so the the meeting is uh tomorrow'), 'So the meeting is tomorrow.');
  assert.equal(clean('hmm I I think yes'), 'I think yes.');
});

test('self-corrections keep what was meant', () => {
  assert.equal(clean('kal 5 baje milte hain, nahi 6 baje'), 'Kal 6 baje milte hain.');
  assert.equal(clean('send it to Rahul no wait to Amit'), 'Send it to Amit.');
  assert.equal(clean('the price is 200 sorry 250 rupees'), 'The price is 250 rupees.');
  assert.equal(clean('book the hall. scratch that. book the garden'), 'Book the garden.');
});

test('ordinary "nahi" and "actually" are not corrections', () => {
  assert.equal(clean('main kal nahi aaunga'), 'Main kal nahi aaunga.');
  assert.equal(clean('I actually liked it'), 'I actually liked it.');
});

test('noise is not written', () => {
  assert.equal(clean('Thank you for watching!'), '');
  assert.equal(clean('[Music]'), '');
  assert.equal(clean('♪ ♪'), '');
  assert.equal(clean('Thank you for the help'), 'Thank you for the help.');
});

test('Hindi script stays as spoken, and as-spoken keeps every word', () => {
  assert.equal(clean('धीरे धीरे चलो'), 'धीरे धीरे चलो');
  assert.equal(clean('um hello', { asSpoken: true }), 'um hello');
});
