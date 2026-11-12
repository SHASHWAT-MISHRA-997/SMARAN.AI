import test from 'node:test';
import assert from 'node:assert/strict';
import { imageUrl, loadImage, makeImages, makeVideo } from '../src/utils/phoneMedia.js';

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
  await assert.rejects(makeImages('mountain', {count:4,signal:controller.signal,
    load: async () => {calls++; controller.abort(); return 'late';},
    onMade: async () => {saved++;} }), error => error.name === 'AbortError');
  assert.equal(calls,1); assert.equal(saved,0);
});

test('each finished image is saved before the next batch item starts', async () => {
  const events=[];
  await makeImages('mountain',{count:2,load:async()=>{events.push('generated');return 'image';},onMade:async()=>events.push('saved')});
  assert.deepEqual(events,['generated','saved','generated','saved']);
});

test('a picture URL carries the description, size and seed', () => {
  const url = new URL(imageUrl('a red fox', '9:16', 7));
  assert.equal(url.hostname, 'image.pollinations.ai');
  assert.equal(decodeURIComponent(url.pathname), '/prompt/a red fox');
  assert.equal(url.searchParams.get('width'), '768');
  assert.equal(url.searchParams.get('height'), '1344');
  assert.equal(url.searchParams.get('seed'), '7');
});

test('several pictures, waiting the time the service asks when it refuses', async () => {
  let calls = 0;
  const pauses = [];
  const made = await makeImages('cat', {
    count: 3,
    load: async (url) => {
      calls += 1;
      if (calls === 2) { const e = new Error('limit'); e.retryAfter = 31; throw e; }
      return url;
    },
    pause: async (ms) => { pauses.push(ms); },
  });
  assert.equal(made.length, 3);
  assert.deepEqual(pauses, [31000]);
});

test('the limit is read from the reply, not shown as a picture', async () => {
  const fetchImpl = async () => ({ status: 402, ok: false, headers: new Headers({ 'Retry-After': '32' }) });
  await assert.rejects(loadImage('https://x', { fetchImpl }), (e) => e.retryAfter === 32);
});

test('no picture at all is an error, not an empty result', async () => {
  await assert.rejects(makeImages('cat', { count: 2, load: async () => { throw new Error('down'); }, pause: async () => {} }), /down/);
});

test('a video comes from the Gradio event stream', async () => {
  const stream = 'event: generating\ndata: null\n\nevent: complete\ndata: [{"video": {"url": "https://x.hf.space/file=v.mp4"}}]\n\n';
  const fetchImpl = async (url, init) => (init?.method === 'POST'
    ? { ok: true, json: async () => ({ event_id: 'e1' }) }
    : { ok: true, body: new Response(stream).body });
  assert.equal(await makeVideo('waves', { fetchImpl }), 'https://x.hf.space/file=v.mp4');
});

test('a refused video says why', async () => {
  const stream = 'event: error\ndata: null\n\n';
  const fetchImpl = async (url, init) => (init?.method === 'POST'
    ? { ok: true, json: async () => ({ event_id: 'e1' }) } : { ok: true, body: new Response(stream).body });
  await assert.rejects(makeVideo('waves', { fetchImpl }), /free GPU time/);
});
