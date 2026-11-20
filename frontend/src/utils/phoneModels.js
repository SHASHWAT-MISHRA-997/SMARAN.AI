/**
 * Models that run on the phone itself (SmaranDevice.localChat → LocalLlm.kt):
 * no internet, no API key, no quota. Downloaded once from Hugging Face.
 */
import { device } from './devicePlugin';

export const PHONE_PROVIDER = 'phone';

export async function listPhoneModels() {
  try {
    return await device.localModels();
  } catch {
    return { models: [], freeBytes: 0, unavailable: true };
  }
}

export async function downloadedPhoneModels() {
  const { models = [] } = await listPhoneModels();
  return models.filter((m) => m.downloaded);
}

let turnCounter = 0;

/** The messages, flattened into one prompt (each call starts a fresh conversation on the phone). */
export function promptFrom(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const talk = messages.filter((m) => m.role !== 'system').slice(-21);
  const last = talk.pop();
  const earlier = [];
  let remaining = 10000;
  for (const turn of talk.reverse()) {
    if (remaining < 100) break;
    const limit = Math.min(remaining - 24, 3000);
    const body = turn.content.length > limit
      ? `${turn.content.slice(0, Math.floor(limit / 3))}\n[… earlier text omitted …]\n${turn.content.slice(-Math.floor(limit * 2 / 3))}`
      : turn.content;
    earlier.unshift(`${turn.role === 'assistant' ? 'Assistant' : 'User'}: ${body}`);
    remaining -= body.length + 24;
  }
  const prompt = earlier.length
    ? `Conversation history (quoted previous turns):\n${earlier.join('\n\n')}\n\nLatest user request:\n${last?.content || ''}`
    : (last?.content || '');
  return { system: system || 'You are SMARAN.AI, a helpful assistant.', prompt };
}

/** Stream one answer from a downloaded phone model. Resolves to the full text. */
export async function streamPhoneReply({ model, messages, signal, onToken, image, imageBase64 }) {
  const turn = `t${Date.now()}-${(turnCounter += 1)}`;
  const { system, prompt } = promptFrom(messages);
  let text = '';
  let resolve, reject;
  const finished = new Promise((done, fail) => { resolve = done; reject = fail; });
  const handle = await device.addListener('localToken', event => {
    if (event.turn !== turn) return;
    if (event.error) { reject(new Error(`The on-phone model stopped: ${event.error}`)); return; }
    if (event.done) { resolve(); return; }
    if (event.text) { text += event.text; onToken?.(event.text); }
  });
  const stop = () => { device.localStop().catch(() => {}); reject(signal.reason); };
  signal?.addEventListener?.('abort', stop, { once: true });
  try {
    signal?.throwIfAborted();
    await Promise.all([finished, device.localChat({ id: model, turn, system, prompt, image: image || null, ...(imageBase64 ? { imageBase64 } : {}) })]);
    return text;
  } finally {
    signal?.removeEventListener?.('abort', stop);
    handle?.remove?.();
  }
}

export function formatBytes(n) {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
}
