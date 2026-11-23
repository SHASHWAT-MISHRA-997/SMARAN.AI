import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.localStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = String(v); }, removeItem(k) { delete this.s[k]; } };

test('token counts are read as each provider reports them', async () => {
  const { usageFrom } = await import('../src/utils/standalone.js');
  assert.deepEqual(usageFrom({ usage: { prompt_tokens: 12, completion_tokens: 30 } }), { promptTokens: 12, outputTokens: 30 });
  assert.deepEqual(usageFrom({ x_groq: { usage: { prompt_tokens: 5, completion_tokens: 9, completion_time: 0.03 } } }), { promptTokens: 5, outputTokens: 9, writeSeconds: 0.03 });
  assert.deepEqual(usageFrom({ usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 21 } }), { promptTokens: 7, outputTokens: 21 });
  const a = usageFrom({ type: 'message_start', message: { usage: { input_tokens: 4 } } });
  assert.deepEqual(usageFrom({ type: 'message_delta', usage: { output_tokens: 8 } }, a), { promptTokens: 4, outputTokens: 8 });
  assert.deepEqual(usageFrom({ choices: [{ delta: { content: 'hi' } }] }), {});
});
