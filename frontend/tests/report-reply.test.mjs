import test from 'node:test';
import assert from 'node:assert/strict';
import { reportBody, sendReport, REPORT_ENDPOINT } from '../src/utils/reportReply.js';

test('a report is posted to the existing feedback form', () => {
  const body = new URLSearchParams(reportBody({ reason: 'offensive', note: ' rude ', reply: 'bad words', model: 'm1' }));
  assert.equal(body.get('form-name'), 'feedback');
  assert.equal(body.get('name'), 'In-app report');
  const message = body.get('message');
  assert.match(message, /^\[AI reply report\] Offensive or hateful/);
  assert.match(message, /Note: rude/);
  assert.match(message, /Model: m1/);
  assert.match(message, /Reply:\nbad words$/);
});

test('an empty note and model leave no blank labels', () => {
  const message = new URLSearchParams(reportBody({ reason: 'wrong', reply: 'x' })).get('message');
  assert.doesNotMatch(message, /Note:|Model:/);
});

test('a very long reply is cut, not refused', () => {
  const message = new URLSearchParams(reportBody({ reason: 'other', reply: 'a'.repeat(9000) })).get('message');
  assert.ok(message.length < 4200);
});

test('sending posts the form and lets a network failure through', async () => {
  const calls = [];
  await sendReport({ reason: 'harmful', reply: 'r' }, { fetchImpl: async (url, init) => { calls.push([url, init]); } });
  assert.equal(calls[0][0], REPORT_ENDPOINT);
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].mode, 'no-cors');
  await assert.rejects(sendReport({ reason: 'other', reply: 'r' }, { fetchImpl: async () => { throw new TypeError('offline'); } }));
});
