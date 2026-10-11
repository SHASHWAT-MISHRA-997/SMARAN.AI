import test from 'node:test';
import assert from 'node:assert/strict';
import { computerTaskMessage, computerTaskSpoken, readComputerRun } from '../src/utils/computerTask.js';

const stream = (lines) => ({ body: null, text: async () => lines.map((l) => JSON.stringify(l)).join('\n') });

test('a finished run shows its steps and the summary', async () => {
  const seen = [];
  const out = await readComputerRun(stream([
    { type: 'session', token: 't' },
    { type: 'status', message: 'Checking whether this can be done directly…' },
    { type: 'step', n: 1, label: 'Opened WhatsApp', ok: true, result: 'A WhatsApp window is open.' },
    { type: 'done', summary: 'Opened WhatsApp.' },
  ]), (steps) => seen.push(steps.length));
  assert.equal(out.summary, 'Opened WhatsApp.');
  assert.equal(out.steps.length, 1);
  const text = computerTaskMessage('whatsapp kholo', out.steps, '', out);
  assert.match(text, /Opened WhatsApp — A WhatsApp window is open\./);
  assert.match(text, /\*\*Done:\*\* Opened WhatsApp\./);
  assert.equal(computerTaskSpoken(out), 'Opened WhatsApp.');
});

test('a question, an error and a stop each say what happened', async () => {
  const asked = await readComputerRun(stream([{ type: 'question', question: 'Which account should I use?' }]));
  assert.match(computerTaskMessage('g', [], '', asked), /I need you:\*\* Which account/);
  assert.equal(computerTaskSpoken(asked), 'Which account should I use?');
  const failed = await readComputerRun(stream([{ type: 'error', message: 'Computer use is switched off.' }]));
  assert.match(computerTaskMessage('g', [], '', failed), /Could not do it:\*\* Computer use is switched off/);
  const stopped = await readComputerRun(stream([{ type: 'stopped' }]));
  assert.equal(computerTaskSpoken(stopped), 'Stopped.');
});

test('a failed step is marked as failed, and junk lines are ignored', async () => {
  const out = await readComputerRun({ body: null, text: async () => 'not json\n{"type":"step","label":"Clicked Send","ok":false}' });
  assert.equal(out.steps[0], '✗ Clicked Send');
});
