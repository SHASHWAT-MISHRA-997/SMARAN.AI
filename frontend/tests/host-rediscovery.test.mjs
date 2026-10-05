import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { rediscoverHost } = await import('../src/utils/hostLink.js');

const link = { url: 'http://192.168.1.2:3003', token: 'tok_secret_123', deviceId: 'dev1' };

test('finds the computer at its new address only when it proves the token', async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, body });
    if (url.startsWith('http://192.168.1.7:')) {       // an impostor that answers
      return { ok: true, json: async () => ({ app: 'SMARAN.AI', proof: 'f'.repeat(64) }) };
    }
    if (url.startsWith('http://192.168.1.10:')) {      // the real computer
      const proof = createHmac('sha256', 'tok_secret_123').update(`smaran-prove:${body.nonce}`).digest('hex');
      return { ok: true, json: async () => ({ app: 'SMARAN.AI', proof }) };
    }
    throw new Error('no answer');
  };
  const found = await rediscoverHost(link);
  assert.equal(found, 'http://192.168.1.10:3003');
  assert.equal(JSON.parse(store.get('sm_host_link')).url, 'http://192.168.1.10:3003');
  assert.ok(sent.every((r) => !JSON.stringify(r.body).includes('tok_secret_123')), 'the token is never sent');
  assert.ok(!sent.some((r) => r.url.startsWith('http://192.168.1.2:')), 'the old address is not retried');
});

test('nothing proves it: no new address is saved', async () => {
  store.clear();
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ app: 'SMARAN.AI', proof: 'nope' }) });
  assert.equal(await rediscoverHost(link), '');
  assert.equal(store.get('sm_host_link'), undefined);
});
