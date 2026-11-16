import test from 'node:test';
import assert from 'node:assert/strict';
import { loadImage, makeImages, makeVideo } from '../src/utils/phoneMedia.js';

// FLUX on Hugging Face and AI Horde both refusing: the last free service is then tried.
const down = async () => ({ ok: false, status: 503, json: async () => ({}) });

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
  await assert.rejects(makeImages('mountain', {count:4,signal:controller.signal,fetchImpl:down,
    load: async () => {calls++; controller.abort(); return 'late';},
    onMade: async () => {saved++;} }), error => error.name === 'AbortError');
  assert.equal(calls,1); assert.equal(saved,0);
});

test('every finished image is saved, once each', async () => {
  // Pictures are made side by side now, so the order between them is not
  // fixed - what must hold is that none is made without being saved.
  const events=[];
  const made = await makeImages('mountain',{count:2,fetchImpl:down,pause:async()=>{},load:async()=>{events.push('generated');return 'image';},onMade:async()=>events.push('saved')});
  assert.equal(made.length, 2);
  assert.deepEqual(events.slice().sort(),['generated','generated','saved','saved']);
  assert.equal(events[0], 'generated');
});

test('the limit is read from the reply, not shown as a picture', async () => {
  const fetchImpl = async () => ({ status: 402, ok: false, headers: new Headers({ 'Retry-After': '32' }) });
  await assert.rejects(loadImage('https://x', { fetchImpl }), (e) => e.retryAfter === 32);
});

test('no picture at all is an error, not an empty result', async () => {
  await assert.rejects(makeImages('cat', { count: 2, fetchImpl: down, load: async () => { throw new Error('down'); }, pause: async () => {} }), /down/);
});

test('a video comes from the Gradio event stream', async () => {
  const stream = 'event: generating\ndata: null\n\nevent: complete\ndata: [{"video": {"url": "https://x.hf.space/file=v.mp4"}}]\n\n';
  const fetchImpl = async (url, init) => (init?.method === 'POST'
    ? { ok: true, json: async () => ({ event_id: 'e1' }) }
    : { ok: true, body: new Response(stream).body });
  assert.equal(await makeVideo('waves', { fetchImpl }), 'https://x.hf.space/file=v.mp4');
});

test('when FLUX and AI Horde are both down the pictures still come, and it is said', async () => {
  const notes = [];
  const pauses = [];
  const made = await makeImages('cat', {
    count: 3,
    fetchImpl: down,
    load: async (url) => url,
    pause: async (ms) => { pauses.push(ms); },
    onNote: (text) => notes.push(text),
  });
  assert.equal(made.length, 3);
  assert.ok(made.every((url) => new URL(url).hostname === 'image.pollinations.ai'));
  assert.ok(notes.includes('Switching to fast free AI Horde…') && notes.includes('Generating via fast free backup…'));
  // the second and third wait their turn rather than all asking at once
  assert.deepEqual(pauses.sort((a, b) => a - b), [4000, 8000]);
});

test('a refused video moves on to a still frame, and Stop ends it there', async () => {
  const controller = new AbortController();
  const notes = [];
  const stream = 'event: error\ndata: null\n\n';
  const fetchImpl = async (url, init) => (init?.method === 'POST'
    ? { ok: true, json: async () => ({ event_id: 'e1' }) } : { ok: true, body: new Response(stream).body });
  await assert.rejects(makeVideo('waves', { fetchImpl, signal: controller.signal,
    onNote: (text) => { notes.push(text); if (text === 'Generating cinematic keyframe…') controller.abort(); } }),
    (error) => error.name === 'AbortError');
  assert.deepEqual(notes.slice(0, 3), ['Generating real AI video (LTX-Video)…', 'Rendering cinematic video…', 'Generating cinematic keyframe…']);
});

test('when no video model will make it, it says so - no stitched pictures are passed off as a video', async () => {
  // LTX refuses; the keyframe is made; Wan refuses too.
  const refused = 'event: error\ndata: null\n\n';
  const fetchImpl = async (url, init) => {
    if (String(url).includes('flux')) {
      return init?.method === 'POST'
        ? { ok: true, json: async () => ({ event_id: 'f1' }) }
        : { ok: true, body: new Response('event: complete\ndata: [{"url": "https://x.hf.space/file=k.png"}]\n\n').body };
    }
    return init?.method === 'POST'
      ? { ok: true, json: async () => ({ event_id: 'e1' }) }
      : { ok: true, body: new Response(refused).body };
  };
  const realFetch = globalThis.fetch;
  const realReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type};base64,${Buffer.from(buf).toString('base64')}`;
        this.onload?.();
      });
    }
  };
  globalThis.fetch = async () => new Response(new Blob(['png'], { type: 'image/png' }), { status: 200, headers: { 'content-type': 'image/png' } });
  try {
    await assert.rejects(makeVideo('waves', { fetchImpl, onNote: () => {} }), /No free AI video model/);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.FileReader = realReader;
  }
});
