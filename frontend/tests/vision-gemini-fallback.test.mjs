import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.localStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = String(v); }, removeItem(k) { delete this.s[k]; } };

const sse = (text) => new Response(
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`,
  { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
);
const refusal = (status, message) => new Response(
  JSON.stringify({ error: { code: status, message } }),
  { status, headers: { 'Content-Type': 'application/json' } },
);

test('phone Vision with only a Gemini key moves past a retired model', async () => {
  const { saveKey, setProvider, setModel, streamVisionReply } = await import('../src/utils/standalone.js');
  saveKey('gemini', 'test-key');
  setProvider('gemini');
  setModel('gemini-2.5-flash');
  const asked = [];
  globalThis.fetch = async (url) => {
    const model = String(url).match(/models\/([^:]+):/)[1];
    asked.push(model);
    if (model === 'gemini-2.5-flash') {
      return refusal(404, 'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.8-flash.');
    }
    if (model === 'gemini-3.8-flash') return refusal(503, 'This model is currently experiencing high demand.');
    return sse('I see COFFEE 42.');
  };
  const res = await streamVisionReply({ imageBase64: 'aGVsbG8=', prompt: 'What text?', systemPrompt: 'You see.' });
  assert.equal(res.text, 'I see COFFEE 42.');
  assert.equal(res.provider, 'gemini');
  assert.deepEqual(asked.slice(0, 3), ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-flash-lite-latest']);
  assert.equal(res.model, 'gemini-flash-lite-latest');
});

test('a bad Gemini key is reported, not retried on every model', async () => {
  const { saveKey, setProvider, setModel, streamVisionReply } = await import('../src/utils/standalone.js');
  saveKey('gemini', 'bad-key');
  setProvider('gemini');
  setModel('');
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return refusal(400, 'API key not valid. Please pass a valid API key.'); };
  await assert.rejects(streamVisionReply({ imageBase64: 'aGVsbG8=', prompt: 'x', systemPrompt: 'y' }), /key/i);
  assert.equal(calls, 1);
});
