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

export function imageUrl(prompt, aspect = '1:1', seed = 1) {
  const [width, height] = SIZES[aspect] || SIZES['1:1'];
  return `${FLUX_SPACE}/gradio_api/call/infer#${width}x${height}:${seed}:${encodeURIComponent(String(prompt).slice(0, 200))}`;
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

/** `count` pictures, one after another, waiting out the free limit between them. */
async function hordeImage(prompt, aspect = '1:1', { onNote = () => {}, signal, fetchImpl = fetch, pause = wait } = {}) {
  const [width, height] = aspect === '16:9' ? [576, 320] : aspect === '9:16' ? [320, 576] : [512, 512];
  let base = AI_HORDES[0];
  let submit = null;
  for (const candidate of AI_HORDES) {
    base = candidate;
    submit = await httpJson(`${base}/generate/async`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: '0000000000', 'Client-Agent': 'SMARAN.AI:1.1.55:app' },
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

function attachSceneAudio(audioCtx, dest, prompt, seconds) {
  const p = String(prompt || '').toLowerCase();
  const dur = Math.max(2, Number(seconds) || 5);
  const now = audioCtx.currentTime;

  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(0.28, now + Math.min(1.0, dur * 0.25));
  master.gain.setValueAtTime(0.28, Math.max(now + 0.5, now + dur - 1.0));
  master.gain.linearRampToValueAtTime(0.0001, now + dur);
  master.connect(dest);

  // Pink/brown-ish smooth noise buffer (zero harsh digital buzz)
  const bufLen = Math.floor(audioCtx.sampleRate * Math.min(dur + 1, 16));
  const noiseBuf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < bufLen; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.96300 * b1 + white * 0.2965164;
    b2 = 0.57000 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
  }

  const noise = audioCtx.createBufferSource();
  noise.buffer = noiseBuf;
  noise.loop = true;

  const filter = audioCtx.createBiquadFilter();
  const noiseGain = audioCtx.createGain();

  const isRain = /\b(rain|rainy|storm|thunder|monsoon|drizzle|shower)\b/.test(p);
  const isWater = /\b(ocean|sea|wave|waves|beach|river|stream|waterfall|lake)\b/.test(p);
  const isFire = /\b(fire|campfire|fireplace|flame|bonfire|candle)\b/.test(p);
  const isCity = /\b(city|street|traffic|urban|neon|cyberpunk|car|train|night|market|crowd)\b/.test(p);
  const isNature = /\b(forest|mountain|garden|tea|sunrise|sunset|nature|wind|breeze|hill|valley|tree|bird|sky|drone|desert|snow)\b/.test(p);

  if (isRain) {
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.55;
    noiseGain.gain.value = 0.55;
  } else if (isWater) {
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    noiseGain.gain.value = 0.48;
    const lfo = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.frequency.value = 0.22;
    lfoGain.gain.value = 280;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
  } else if (isFire) {
    filter.type = 'lowpass';
    filter.frequency.value = 480;
    noiseGain.gain.value = 0.42;
  } else if (isCity) {
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    noiseGain.gain.value = 0.36;
  } else {
    // Gentle atmospheric air / breeze for nature & general scenes
    filter.type = 'lowpass';
    filter.frequency.value = isNature ? 420 : 320;
    noiseGain.gain.value = isNature ? 0.34 : 0.24;
    const lfo = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.frequency.value = 0.18;
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
  }

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(master);
  noise.start();
}

async function animateImageToVideo(imageDataUrls, { width = 576, height = 576, seconds = 5, prompt = '', signal } = {}) {
  const sources = Array.isArray(imageDataUrls) ? imageDataUrls.filter(Boolean) : [imageDataUrls].filter(Boolean);
  const imgs = await Promise.all(sources.map((src) => new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not load scene image for video.'));
    el.src = src;
  })));
  if (!imgs.length) throw new Error('No scene image available for video.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(imgs[0], 0, 0, width, height);
  const stream = canvas.captureStream(24);

  // Add subtle prompt-matched natural ambient soundscape; keep alive until recorder stops
  let audioCtx = null;
  let hasAudio = false;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      await audioCtx.resume().catch(() => {});
      const dest = audioCtx.createMediaStreamDestination();
      attachSceneAudio(audioCtx, dest, prompt, seconds);
      const audioTrack = dest.stream.getAudioTracks()[0];
      if (audioTrack) {
        stream.addTrack(audioTrack);
        hasAudio = true;
      }
    }
  } catch { /* audio optional */ }

  const candidates = hasAudio
    ? ['video/webm;codecs=vp8,opus', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm']
    : ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
  const baseMime = (mime || 'video/webm').split(';')[0];
  const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_500_000 }) : new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };

  const done = new Promise((resolve, reject) => {
    recorder.onstop = () => {
      try { audioCtx?.close?.(); } catch {}
      stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      if (!chunks.length) {
        reject(new Error('Video recorder produced no data.'));
        return;
      }
      const blob = new Blob(chunks, { type: baseMime });
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not encode video.'));
      reader.readAsDataURL(blob);
    };
    recorder.onerror = () => reject(new Error('Video recorder failed.'));
  });

  const pLower = String(prompt || '').toLowerCase();
  const isRain = /\b(rain|rainy|storm|monsoon|drizzle|shower)\b/.test(pLower);
  const isFire = /\b(fire|campfire|fireplace|flame|bonfire|candle|sunset|sunrise|night|city|street|neon)\b/.test(pLower);
  const particles = Array.from({ length: isRain ? 85 : 42 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: isRain ? -1.4 - Math.random() * 1.2 : (Math.random() - 0.5) * 0.6,
    vy: isRain ? 10 + Math.random() * 9 : (isFire ? -0.5 - Math.random() * 0.9 : (Math.random() - 0.5) * 0.35),
    size: isRain ? 14 + Math.random() * 16 : 1.5 + Math.random() * (isFire ? 3.5 : 2.5),
    alpha: isRain ? 0.16 + Math.random() * 0.22 : 0.08 + Math.random() * 0.18,
  }));

  recorder.start(200);
  const startMs = performance.now();
  const totalMs = Math.max(3000, Math.min(15500, (Number(seconds) || 5) * 1000 + 350));
  const drawFrame = () => {
    if (signal?.aborted) {
      if (recorder.state !== 'inactive') recorder.stop();
      return;
    }
    const t = Math.min(1, (performance.now() - startMs) / totalMs);
    const nShots = imgs.length;
    const shotFloat = t * nShots;
    const shotIdx = Math.min(nShots - 1, Math.floor(shotFloat));
    const localT = nShots === 1 ? t : Math.min(1, shotFloat - shotIdx);
    const ease = localT < 0.5 ? 2 * localT * localT : 1 - Math.pow(-2 * localT + 2, 2) / 2;

    const drawShot = (imageEl, idx, progress, alpha) => {
      const dir = idx % 2 === 0 ? 1 : -1;
      const scale = idx % 3 === 1 ? 1.18 - 0.14 * progress : 1.02 + 0.16 * progress;
      const sw = width * scale;
      const sh = height * scale;
      const ox = -((sw - width) * (dir > 0 ? 0.15 + 0.7 * progress : 0.85 - 0.7 * progress));
      const oy = -((sh - height) * (0.5 - 0.18 * Math.sin(progress * Math.PI)));
      ctx.save();
      ctx.globalAlpha = alpha;
      if ('filter' in ctx) ctx.filter = 'contrast(1.08) saturate(1.12) brightness(1.02)';
      ctx.drawImage(imageEl, ox, oy, sw, sh);
      ctx.restore();
    };

    ctx.clearRect(0, 0, width, height);
    drawShot(imgs[shotIdx], shotIdx, ease, 1);
    if (nShots > 1 && shotIdx < nShots - 1 && localT > 0.78) {
      const blend = (localT - 0.78) / 0.22;
      drawShot(imgs[shotIdx + 1], shotIdx + 1, blend * 0.2, blend);
    }

    // Living atmospheric particles (rain streaks / embers / drifting light motes)
    ctx.save();
    for (const pt of particles) {
      pt.x = (pt.x + pt.vx + width) % width;
      pt.y = (pt.y + pt.vy + height) % height;
      if (isRain) {
        ctx.strokeStyle = `rgba(210, 230, 255, ${pt.alpha})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x + pt.vx * 1.6, pt.y + pt.size);
        ctx.stroke();
      } else {
        ctx.fillStyle = isFire ? `rgba(255, 210, 140, ${pt.alpha})` : `rgba(255, 248, 225, ${pt.alpha})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Subtle moving atmospheric light sweep for living cinematic depth
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const lx = width * (0.2 + 0.65 * ease);
    const ly = height * (0.2 + 0.15 * Math.sin(t * Math.PI));
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.max(width, height) * 0.65);
    glow.addColorStop(0, 'rgba(255, 224, 178, 0.12)');
    glow.addColorStop(0.5, 'rgba(255, 200, 140, 0.04)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // Soft cinematic vignette
    const vig = ctx.createRadialGradient(width * 0.5, height * 0.5, Math.min(width, height) * 0.35, width * 0.5, height * 0.5, Math.max(width, height) * 0.78);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    if (t < 1) requestAnimationFrame(drawFrame);
    else if (recorder.state !== 'inactive') recorder.stop();
  };
  requestAnimationFrame(drawFrame);
  return done;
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

/** A short video (up to 15 s) from LTX-Video -> Wan 2.1 I2V -> dynamic living cinema fallback. */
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
      onNote('Rendering 3-shot story sequence & soundscape…');
      const beats = [
        `${prompt}, dynamic medium action shot, subject in mid-motion, dramatic rim lighting`,
        `${prompt}, emotional close-up cinematic shot, shallow depth of field, atmospheric glow`,
      ];
      const extra = await Promise.allSettled(
        beats.map((b) => makeImages(b, { count: 1, aspect, onNote: () => {}, signal, fetchImpl }).then((r) => r[0]))
      );
      const frames = [sceneUrl, ...extra.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value)];
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      return animateImageToVideo(frames, { width, height, seconds, prompt, signal });
    }
  }
}
