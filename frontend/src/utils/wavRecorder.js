/**
 * A voice message for an on-phone model, recorded the way Google AI Edge
 * Gallery's "Ask audio" sends it: 16 kHz, mono, 16-bit PCM WAV.
 *
 * The WebView records Opus/WebM; Gemma's audio encoder wants plain PCM, so the
 * clip is decoded and resampled here with the browser's own audio APIs -
 * nothing extra to install. Clips are capped at 30 seconds, the length the
 * model's audio window takes.
 */
export const MAX_CLIP_SECONDS = 30;
const RATE = 16000;

/** 16-bit PCM mono samples as a WAV file. */
export function encodeWav(samples, rate = RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Any recorded blob → { base64 WAV, seconds }. */
export async function blobToWav(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const decoded = await new Ctx().decodeAudioData(await blob.arrayBuffer());
  const seconds = Math.min(decoded.duration, MAX_CLIP_SECONDS);
  const offline = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const mono = (await offline.startRendering()).getChannelData(0);
  return { base64: toBase64(encodeWav(mono)), seconds };
}

/** Start recording; resolves to a stop() that returns the WAV clip. */
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const recorder = new MediaRecorder(stream);
  const parts = [];
  recorder.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
  recorder.start();
  const auto = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, MAX_CLIP_SECONDS * 1000);
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
  return {
    async stop() {
      clearTimeout(auto);
      if (recorder.state === 'recording') recorder.stop();
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      return blobToWav(new Blob(parts, { type: recorder.mimeType || 'audio/webm' }));
    },
    cancel() {
      clearTimeout(auto);
      if (recorder.state === 'recording') recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
