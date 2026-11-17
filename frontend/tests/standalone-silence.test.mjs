import assert from 'node:assert/strict';
import { test } from 'node:test';

import { streamReply } from '../src/utils/standalone.js';

/* A provider that never answers used to leave the phone's chat spinning and
   Speak on "Waiting for model response" for ever. */

const realFetch = globalThis.fetch;

function stalledFetch() {
  return (_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });
}

function sseFetch(events, thenStall = false) {
  return (_url, { signal }) => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        events.forEach((e) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`)));
        if (!thenStall) controller.close();
        signal.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { status: 200 }));
  };
}

const chunk = (text) => ({ choices: [{ delta: { content: text } }] });

test('a provider that never answers ends with the reason', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = stalledFetch();
  await assert.rejects(
    streamReply({ provider: 'groq', model: 'm', key: 'k', messages: [], silenceMs: 50 }),
    /did not answer for \d+ seconds/,
  );
});

test('a reply that stalls half way keeps what arrived', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = sseFetch([chunk('Hello '), chunk('there')], true);
  const got = await streamReply({ provider: 'groq', model: 'm', key: 'k', messages: [], silenceMs: 80 });
  assert.equal(got, 'Hello there');
});

test('a normal reply is untouched', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = sseFetch([chunk('Hi'), chunk('!')]);
  const tokens = [];
  const got = await streamReply({ provider: 'groq', model: 'm', key: 'k', messages: [], onToken: (x) => tokens.push(x) });
  assert.equal(got, 'Hi!');
  assert.deepEqual(tokens, ['Hi', '!']);
});

test('Stop still stops, as a stop and not as a time-out', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = stalledFetch();
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(
    streamReply({ provider: 'groq', model: 'm', key: 'k', messages: [], signal: controller.signal, silenceMs: 5000 }),
    (error) => error.name === 'AbortError',
  );
});

test('a stalled request is asked once more before giving up', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  let calls = 0;
  const stall = stalledFetch();
  const answer = sseFetch([chunk('Second time lucky')]);
  globalThis.fetch = (url, init) => { calls += 1; return calls === 1 ? stall(url, init) : answer(url, init); };
  const got = await streamReply({ provider: 'groq', model: 'm', key: 'k', messages: [], silenceMs: 50 });
  assert.equal(got, 'Second time lucky');
  assert.equal(calls, 2);
});

test('Gemini 503 high demand retries and falls back across GEMINI_OVERLOAD_FALLBACKS', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  const triedUrls = [];
  globalThis.fetch = (url) => {
    triedUrls.push(String(url));
    if (triedUrls.length <= 2) {
      return Promise.resolve(new Response(JSON.stringify({
        error: { code: 503, message: 'This model is currently experiencing high demand.' },
      }), { status: 503 }));
    }
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Fallback ok' }] } }] })}\n\n`));
        controller.close();
      },
    });
    return Promise.resolve(new Response(body, { status: 200 }));
  };
  const tokens = [];
  const got = await streamReply({
    provider: 'gemini',
    model: 'gemini-3.7-flash',
    key: 'test-key',
    messages: [{ role: 'user', content: 'hi' }],
    onToken: (x) => tokens.push(x),
  });
  assert.equal(got, 'Fallback ok');
  assert.deepEqual(tokens, ['Fallback ok']);
  assert.equal(triedUrls.length, 3);
  assert.match(triedUrls[0], /models\/gemini-3\.7-flash:streamGenerateContent/);
  assert.match(triedUrls[1], /models\/gemini-3\.7-flash:streamGenerateContent/);
  assert.match(triedUrls[2], /models\/gemini-flash-latest:streamGenerateContent/);
});
