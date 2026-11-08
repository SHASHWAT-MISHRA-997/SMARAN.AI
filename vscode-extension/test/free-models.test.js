/* What free models through OpenRouter and NVIDIA did to a real run, and what
   the extension now does about it. Against a stand-in for an OpenAI-style
   host, through the extension's real request code (LM Studio's route, which
   is the same shape with a local address). */
const http = require('http');
const assert = require('assert');
const { test } = require('node:test');

function serve(handler) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => handler(req, body ? JSON.parse(body) : {}, (status, o) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(o));
    }));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const models = require('../out/agent/models.js');
const providers = require('../out/providers.js');
const msgs = [{ role: 'user', content: 'build it' }];
const at = (server) => ({ provider: 'lmstudio', model: 'some/thinking-model', apiKey: '', ollamaUrl: '',
  lmStudioUrl: `http://127.0.0.1:${server.address().port}/v1` });

test('a reply that ran out of room with nothing written is asked again with more room', async () => {
  const asked = [];
  const server = await serve((req, body, send) => {
    asked.push(body.max_tokens);
    // A thinking model: the first budget goes on hidden reasoning.
    if (asked.length === 1) return send(200, { choices: [{ finish_reason: 'length', message: { content: '', reasoning: 'hmm...' } }] });
    return send(200, { choices: [{ finish_reason: 'stop', message: { content: 'Here is the plan.' } }] });
  });
  try {
    assert.equal(await models.complete(msgs, at(server)), 'Here is the plan.');
    assert.deepEqual(asked, [4096, 8192]);
  } finally { server.close(); }
});

test('it stops doubling at 32K and says so', async () => {
  const asked = [];
  const server = await serve((req, body, send) => {
    asked.push(body.max_tokens);
    send(200, { choices: [{ finish_reason: 'length', message: { content: '' } }] });
  });
  try {
    await assert.rejects(models.complete(msgs, { ...at(server), maxTokens: 16384 }), /ran out of room/);
    assert.deepEqual(asked, [16384, 32768]);
  } finally { server.close(); }
});

test('OpenRouter\'s "Provider returned error" shows what the host really said', async () => {
  const server = await serve((req, body, send) => send(400, {
    error: { message: 'Provider returned error', code: 400,
      metadata: { provider_name: 'Venice', raw: 'nvidia/nemotron is temporarily rate-limited upstream' } },
  }));
  try {
    await assert.rejects(models.complete(msgs, at(server)), (e) => /Venice: nvidia\/nemotron is temporarily rate-limited upstream/.test(e.message)
      && !/Provider returned error/.test(e.message));
  } finally { server.close(); }
});

test('a model list leaves out what cannot hold a conversation', async () => {
  const server = await serve((req, body, send) => send(200, { data: [
    { id: 'nvidia/nemotron-3-ultra-550b-a55b' }, { id: 'nvidia/nemotron-3.5-embed-8b' },
    { id: 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3' }, { id: 'nvidia/nemotron-parse-2.0' },
    { id: 'nvidia/nemotron-4-340b-reward' }, { id: 'qwen/qwen3-coder-480b' },
  ] }));
  try {
    const listed = (await providers.listModels('lmstudio', '', '', at(server).lmStudioUrl)).map((m) => m.id).sort();
    assert.deepEqual(listed, ['nvidia/nemotron-3-ultra-550b-a55b', 'qwen/qwen3-coder-480b']);
  } finally { server.close(); }
});
