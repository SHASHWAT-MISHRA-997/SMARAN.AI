import test from 'node:test';
import assert from 'node:assert/strict';
import { findCloud, shapeCloud, cloudModelInfo } from '../src/utils/cloudModelInfo.js';

const dir = {
  groq: { id: 'groq', name: 'Groq', doc: 'https://groq.com', models: {
    'openai/gpt-oss-120b': { name: 'GPT OSS 120B', reasoning: true, tool_call: true,
      limit: { context: 131072, output: 32768 }, cost: { input: 0.15, output: 0.75 },
      modalities: { input: ['text'], output: ['text'] } } } },
  google: { id: 'google', name: 'Google', models: { 'gemini-2.5-pro': { name: 'Gemini 2.5 Pro', attachment: true } } },
};

test('finds a model on its own provider, and under a prefix elsewhere', () => {
  assert.equal(findCloud(dir, 'groq', 'openai/gpt-oss-120b').name, 'GPT OSS 120B');
  assert.equal(findCloud(dir, 'gemini', 'models/gemini-2.5-pro').name, 'Gemini 2.5 Pro');
  assert.equal(findCloud(dir, 'openrouter', 'google/gemini-2.5-pro').name, 'Gemini 2.5 Pro');
  assert.equal(findCloud(dir, 'groq', 'nope'), null);
});

test('shapes the facts the panel shows', () => {
  const info = shapeCloud(findCloud(dir, 'groq', 'openai/gpt-oss-120b'), 'groq', 'openai/gpt-oss-120b');
  assert.deepEqual(info.capabilities, ['Tool Use', 'Reasoning']);
  assert.equal(info.context_length, 131072);
  assert.equal(info.price_output_per_mtok, 0.75);
  assert.equal(info.listed_by.name, 'Groq');
});

test('says plainly when the directory has nothing for the model', async () => {
  const fake = async () => ({ ok: true, json: async () => dir });
  await assert.rejects(cloudModelInfo('groq', 'missing-model', fake), /No published details for missing-model/);
});
