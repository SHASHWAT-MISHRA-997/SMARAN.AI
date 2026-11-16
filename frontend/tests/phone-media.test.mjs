import test from 'node:test';
import assert from 'node:assert/strict';
import { loadImage, makeImages, makeVideo } from '../src/utils/phoneMedia.js';

const NL = String.fromCharCode(10);
// FLUX on Hugging Face answering with a picture; every other service down.
const fluxOk = async (url, init) => (String(url).includes('flux')
  ? (init?.method === 'POST'
    ? { ok: true, status: 200, json: async () => ({ event_id: 'f1' }) }
    : { ok: true, status: 200, body: new Response('event: complete' + NL + 'data: [{"url": "https://x.hf.space/file=p.png"}]' + NL + NL).body })
  : { ok: false, status: 503, json: async () => ({}) });

test('Stop aborts the image HTTP request rather than waiting for its timeout', async () => {
  const controller = new AbortController();
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const request = loadImage('https://example.invalid/image', { signal: controller.signal,
    fetchImpl: async (_url, {signal}) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {once:true});
      entered();
    }) });
  await started; controller.abort();
  await assert.rejects(request, error => error.name === 'AbortError');
});

test('a late image is not saved after cancellation and the batch ends', async () => {
  const controller = new AbortController();
  let calls = 0, saved = 0;
  await assert.rejects(makeImages('mountain', {count:4,signal:controller.signal,fetchImpl:fluxOk,
    load: async () => {calls++; controller.abort(); return 'late';},
    onMade: async () => {saved++;} }), error => error.name === 'AbortError');
  assert.ok(calls >= 1); assert.equal(saved,0);
});

test('every finished image is saved, once each', async () => {
  // Pictures are made side by side now, so the order between them is not
  // fixed - what must hold is that none is made without being saved.
  const events=[];
  const made = await makeImages('mountain',{count:2,fetchImpl:fluxOk,pause:async()=>{},load:async()=>{events.push('generated');return 'image';},onMade:async()=>events.push('saved')});
  assert.equal(made.length, 2);
  assert.deepEqual(events.slice().sort(),['generated','generated','saved','saved']);
  assert.equal(events[0], 'generated');
});

test('the limit is read from the reply, not shown as a picture', async () => {
  const fetchImpl = async () => ({ status: 402, ok: false, headers: new Headers({ 'Retry-After': '32' }) });
  await assert.rejects(loadImage('https://x', { fetchImpl }), (e) => e.retryAfter === 32);
});

test('no picture at all is an error, not an empty result', async () => {
  await assert.rejects(makeImages('cat', { count: 2, fetchImpl: fluxOk, load: async () => { throw new Error('down'); }, pause: async () => {} }));
});

test('a video comes from the Gradio event stream', async () => {
  const stream = 'event: generating\ndata: null\n\nevent: complete\ndata: [{"video": {"url": "https://x.hf.space/file=v.mp4"}}]\n\n';
  const fetchImpl = async (url, init) => (init?.method === 'POST'
    ? { ok: true, json: async () => ({ event_id: 'e1' }) }
    : { ok: true, body: new Response(stream).body });
  assert.equal(await makeVideo('waves', { fetchImpl }), 'https://x.hf.space/file=v.mp4');
});

test('when FLUX and AI Horde are both down it says so - no other service is tried', async () => {
  const asked = [];
  await assert.rejects(makeImages('cat', {
    count: 2,
    fetchImpl: async (url) => { asked.push(String(url)); return { ok: false, status: 503, json: async () => ({}) }; },
    load: async (url) => { asked.push(String(url)); return url; },
    pause: async () => {},
  }));
  assert.ok(asked.length > 0 && asked.every((u) => !/pollinations/i.test(u)));
});
