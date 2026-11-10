import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const standalone = await import('../src/utils/standalone.js');

test('the free AI needs no key and is ready out of the box when chosen', async () => {
  assert.ok(standalone.isKeyless('pollinations'));
  assert.ok(!standalone.isKeyless('gemini'));
  standalone.setProvider('pollinations');
  assert.ok(standalone.isReady());
  assert.equal(await standalone.pickDefaultModel('pollinations', ''), 'openai-fast');
});

test('no Authorization header is sent without a key, and the reply streams', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push([url, init]);
    const body = 'data: {"choices":[{"delta":{"content":"Namaste"}}]}\n\ndata: [DONE]\n\n';
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  let got = '';
  await standalone.streamReply({ provider: 'pollinations', model: 'openai-fast', key: '', messages: [{ role: 'user', content: 'hi' }], onToken: (t) => { got += t; } });
  assert.equal(got, 'Namaste');
  assert.equal(seen[0][0], 'https://text.pollinations.ai/openai/chat/completions');
  assert.ok(!('Authorization' in seen[0][1].headers));
});
