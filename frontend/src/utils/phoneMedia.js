/**
 * Pictures and short videos made straight from the phone, with no PC.
 *
 * The Images and Video screens asked the paired PC to do the work, so on a
 * phone used on its own they could not make anything (2026-11-10). These go
 * to the same free services the PC uses, from the phone itself:
 *
 *   * pictures: Pollinations, no key - about one picture every 45 seconds
 *     is allowed without a key, so several are made one after another,
 *     waiting the time the service asks for between them;
 *   * video: LTX-Video on Hugging Face, through its public Gradio API (it
 *     answers the app's origin). Free GPU time is shared and limited per
 *     connection, which is said plainly when it runs out.
 *
 * Only the description leaves the phone, to those two services.
 */

import { Capacitor } from '@capacitor/core';
import { device } from './devicePlugin.js';

// Told to services that ask who is calling: this build, not a version typed in once.
const APP_VERSION = (import.meta.env && import.meta.env.VITE_APP_VERSION) || 'dev';
export const SIZES = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024] };
const FLUX_SPACE = 'https://black-forest-labs-flux-1-schnell.hf.space';
const AI_HORDES = ['https://aihorde.net/api/v2', 'https://stablehorde.net/api/v2'];
const LTX = 'https://lightricks-ltx-video-distilled.hf.space';
const WAN_VIDEO = 'https://multimodalart-wan2-1-fast.hf.space';
const LTX_SIZES = { '16:9': [768, 448], '9:16': [448, 768], '1:1': [576, 576] };
const NON_PHOTO_RE = /\b(anime|cartoon|sketch|painting|watercolor|pixel|illustration|comic|vector|2d|line\s*art|chibi|manga)\b/i;

function enhanceVisualPrompt(prompt) {
  const clean = String(prompt || '').trim();
  if (!clean || NON_PHOTO_RE.test(clean) || /photorealistic|ultrarealistic|ultra-realistic|8k/i.test(clean)) return clean;
  return `${clean}, ultra-realistic, photorealistic, natural cinematic lighting, dramatic depth of field, volumetric light, rich shadows, sharp focus, 8k raw photo`;
}

function enhanceVideoPrompt(prompt) {
  const clean = String(prompt || '').trim();
  if (!clean) return clean;
  if (/35mm|anamorphic|cinematography|volumetric/i.test(clean)) return clean;
  return `${clean}, cinematic 35mm film, smooth dynamic motion, natural volumetric lighting, realistic physics and reflections, shallow depth of field, film color grading`;
}

async function httpJson(url, { method = 'GET', headers = {}, body, signal, fetchImpl = fetch } = {}) {
  if (Capacitor.isNativePlatform() && fetchImpl === fetch) {
    const res = await device.httpRequest({
      url,
      method,
      headers,
      body: body || '',
      responseType: 'text',
    });
    let parsed = null;
    if (typeof res?.data === 'string' && res.data.length) {
      try { parsed = JSON.parse(res.data); } catch { parsed = null; }
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, data: parsed };
  }
  const res = await fetchImpl(url, { method, headers, body, signal });
  let parsed = null;
  try { parsed = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data: parsed };
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
});

/**
 * The picture as a data: URL, or an error saying how long to wait.
 *
 * Loaded as an <img>, a picture over the free limit came back as a picture
 * too - Pollinations' yellow "Free limit reached" card - and was shown as the
 * result (seen on the phone, 2026-11-10). Fetched, the same request answers
 * HTTP 402 with Retry-After, which can be waited for.
 */
export async function loadImage(url, { fetchImpl = fetch, timeoutMs = 120000, signal } = {}) {
  if (Capacitor.isNativePlatform() && fetchImpl === fetch && typeof url === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')) {
    const res = await device.httpRequest({ url, method: 'GET', responseType: 'base64' });
    if (res.status < 200 || res.status >= 300 || !res.data) {
      throw new Error(`The picture service refused (HTTP ${res.status}).`);
    }
    const mime = String(res.contentType || 'image/webp').split(';')[0].trim() || 'image/webp';
    if (!mime.startsWith('image/')) throw new Error('The picture service answered without a picture.');
    return `data:${mime};base64,${res.data}`;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (response.status === 402 || response.status === 429) {
      const error = new Error('The free picture service allows one picture about every 45 seconds without a key.');
      error.retryAfter = Math.min(90, Number(response.headers.get('Retry-After')) || 46);
      throw error;
    }
    if (!response.ok) throw new Error(`The picture service refused (HTTP ${response.status}).`);
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('The picture service answered without a picture.');
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The picture could not be read.'));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    if (error.name === 'AbortError') throw new Error('The picture service did not answer in time.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** One picture from the free AI Horde queue: submit, wait for a worker, return its address. */
async function hordeImage(prompt, aspect = '1:1', { onNote = () => {}, signal, fetchImpl = fetch, pause = wait } = {}) {
  const [width, height] = aspect === '16:9' ? [576, 320] : aspect === '9:16' ? [320, 576] : [512, 512];
  let base = AI_HORDES[0];
  let submit = null;
  for (const candidate of AI_HORDES) {
    base = candidate;
    submit = await httpJson(`${base}/generate/async`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: '0000000000', 'Client-Agent': `SMARAN.AI:${APP_VERSION}:app` },
      body: JSON.stringify({
        prompt: `${enhanceVisualPrompt(prompt).slice(0, 850)} ### blurry, cartoon, anime, illustration, painting, low quality, plastic skin, oversaturated, distorted, watermark, text`,
        params: { steps: 24, cfg_scale: 7, karras: true, width, height, n: 1, sampler_name: 'k_euler_a' },
        nsfw: false,
        censor_nsfw: true,
      }),
      signal,
      fetchImpl,
    });
    if (submit.ok) break;
  }
  if (!submit?.ok) throw new Error(`AI Horde returned ${submit?.status || 'error'}`);
  const id = submit.data?.id;
  if (!id) throw new Error('AI Horde did not return a job id.');
  for (let poll = 0; poll < 60; poll += 1) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    await pause(1500, signal);
    const check = await httpJson(`${base}/generate/check/${id}`, { signal, fetchImpl });
    if (!check.ok || !check.data) continue;
    const state = check.data;
    if (state.faulted) throw new Error('AI Horde worker faulted.');
    if (state.done) {
      const doneRes = await httpJson(`${base}/generate/status/${id}`, { signal, fetchImpl });
      const imgUrl = doneRes.data?.generations?.[0]?.img;
      if (!imgUrl) throw new Error('AI Horde finished without an image.');
      return imgUrl;
    }
    if (state.wait_time) onNote(`AI Horde free queue: ~${state.wait_time}s…`);
  }
  throw new Error('AI Horde timed out.');
}

async function pollinationsImage(prompt, aspect = '1:1', { signal, load = loadImage } = {}) {
  const [width, height] = aspect === '16:9' ? [1024, 576] : aspect === '9:16' ? [576, 1024] : [768, 768];
  const seed = Math.floor(Math.random() * 2147483647);
  const enhanced = enhanceVisualPrompt(prompt).slice(0, 600);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(enhanced)}?width=${width}&height=${height}&model=flux&enhance=true&nologo=true&private=true&seed=${seed}`;
  return load(url, { signal });
}

export async function makeImages(prompt, { count = 4, aspect = '1:1', onNote = () => {}, onMade = async () => {}, signal, fetchImpl = fetch, load = loadImage, pause = wait } = {}) {
  const made = [];
  let lastError = null;
  const [width, height] = SIZES[aspect] || SIZES['1:1'];
  const cleanPrompt = enhanceVisualPrompt(prompt).slice(0, 1500);
  onNote(count > 1 ? `Generating ${count} images in parallel (FLUX.1-schnell)…` : 'Generating with FLUX.1-schnell…');

  const makeOne = async (idx) => {
    try {
      const start = await fetchImpl(`${FLUX_SPACE}/gradio_api/call/infer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: [cleanPrompt, Math.floor(Math.random() * 2147483647), true, width, height, 4] }),
        signal,
      });
      if (!start.ok) throw new Error(`Image service returned ${start.status}`);
      const { event_id: eventId } = await start.json();
      if (!eventId) throw new Error('Image service did not start a job.');
      const stream = await fetchImpl(`${FLUX_SPACE}/gradio_api/call/infer/${eventId}`, { signal });
      if (!stream.ok) throw new Error(`Image stream returned ${stream.status}`);
      const url = await gradioResult(stream, signal, 'image');
      const source = await load(url, { signal });
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      await onMade(source);
      made.push(source);
      return;
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
      lastError = error;
    }
    try {
      if (idx === 0) onNote('Switching to fast free AI Horde…');
      const hordeUrl = await hordeImage(cleanPrompt, aspect, { onNote: idx === 0 ? onNote : () => {}, signal, fetchImpl, pause });
      const source = await load(hordeUrl, { signal });
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      await onMade(source);
      made.push(source);
      return;
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
      lastError = error;
    }
    try {
      if (idx === 0) onNote('Generating via fast free backup…');
      if (idx > 0) await pause(idx * 4000, signal);
      const source = await pollinationsImage(cleanPrompt, aspect, { signal, load });
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      await onMade(source);
      made.push(source);
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
      lastError = error;
    }
  };

  await Promise.all(Array.from({ length: count }, (_, idx) => makeOne(idx)));
  if (!made.length) throw lastError || new Error('No picture could be made.');
  return made;
}

/** Read Gradio's event stream until the call completes; returns the output file. */
async function gradioResult(response, signal, kindLabel = 'video') {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  for (;;) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (event === 'error') {
          throw new Error(`Hugging Face refused the ${kindLabel} - almost always today's free GPU time being used up. Try again later, or use the PC.`);
        }
        if (event === 'complete') {
          const result = JSON.parse(payload)[0];
          const file = result && typeof result === 'object' && 'video' in result ? result.video : result;
          if (!file?.url) throw new Error(`The ${kindLabel} model finished without a file.`);
          return file.url;
        }
      }
    }
  }
  throw new Error(`The ${kindLabel} model stopped answering before it was ready - try again.`);
}

async function wanImageToVideo(imageDataUrl, prompt, { width, height, seconds, onNote = () => {}, signal, fetchImpl = fetch } = {}) {
  const imgBlob = await (await fetch(imageDataUrl)).blob();
  const form = new FormData();
  form.append('files', imgBlob, 'scene.png');
  const up = await fetchImpl(`${WAN_VIDEO}/gradio_api/upload`, { method: 'POST', body: form, signal });
  if (!up.ok) throw new Error(`Wan upload failed (${up.status})`);
  const [uploadedPath] = await up.json();
  if (!uploadedPath) throw new Error('Wan upload returned no path.');
  const neg = 'Bright tones, overexposed, static, blurred details, subtitles, paintings, worst quality, low quality, ugly, deformed, watermark, text';
  const dur = Math.max(2, Math.min(5, Number(seconds) || 4));
  onNote('Animating with Wan 2.1 AI Video (free)…');
  const started = await fetchImpl(`${WAN_VIDEO}/gradio_api/call/generate_video`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: [{ path: uploadedPath }, enhanceVideoPrompt(prompt).slice(0, 1000), height, width, neg, dur, 1.0, 4, 42, true],
    }),
  });
  if (!started.ok) throw new Error(`Wan video failed (${started.status})`);
  const { event_id: id } = await started.json();
  const stream = await fetchImpl(`${WAN_VIDEO}/gradio_api/call/generate_video/${id}`, { signal });
  return gradioResult(stream, signal);
}

/** A short AI video from LTX-Video, else Wan 2.1 from a FLUX keyframe; an error when neither will make it. */
export async function makeVideo(prompt, { aspect = '16:9', seconds = 5, onNote = () => {}, signal, fetchImpl = fetch } = {}) {
  const [width, height] = LTX_SIZES[aspect] || LTX_SIZES['16:9'];
  const negative = 'worst quality, inconsistent motion, blurry, jittery, distorted, watermark, text';
  const moviePrompt = enhanceVideoPrompt(prompt).slice(0, 1500);
  try {
    onNote('Generating real AI video (LTX-Video)…');
    const started = await fetchImpl(`${LTX}/gradio_api/call/text_to_video`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [moviePrompt, negative, null, null, height, width, 'text-to-video',
        Math.max(1, Math.min(8, Number(seconds) || 5)), 9, 42, true, 1, true] }),
    });
    if (!started.ok) throw new Error(`The video model could not start (HTTP ${started.status}).`);
    const { event_id: id } = await started.json();
    const stream = await fetchImpl(`${LTX}/gradio_api/call/text_to_video/${id}`, { signal });
    onNote('Rendering cinematic video…');
    return await gradioResult(stream, signal);
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
    onNote('Generating cinematic keyframe…');
    const [sceneUrl] = await makeImages(prompt, { count: 1, aspect, onNote, signal, fetchImpl });
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    try {
      return await wanImageToVideo(sceneUrl, prompt, { width, height, seconds, onNote, signal, fetchImpl });
    } catch (wanErr) {
      if (signal?.aborted || wanErr?.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
      // No AI video model would make it. Still pictures panned and joined
      // with made-up sound used to be handed over as "the video" here; that
      // is not what was asked for, so it is said plainly instead.
      throw new Error('No free AI video model could make this right now - the free GPU time is used up or busy. Try again later.');
    }
  }
}
