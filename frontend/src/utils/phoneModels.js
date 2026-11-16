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
  const talk = messages.filter((m) => m.role !== 'system').slice(-12);
  const last = talk.pop();
  const earlier = talk.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`).join('\n');
  const prompt = earlier ? `Conversation so far:\n${earlier}\n\nUser: ${last?.content || ''}` : (last?.content || '');
  return { system: system || 'You are SMARAN.AI, a helpful assistant.', prompt };
}

/** Stream one answer from a downloaded phone model. Resolves to the full text. */
export async function streamPhoneReply({ model, messages, signal, onToken, image }) {
  const turn = `t${Date.now()}-${(turnCounter += 1)}`;
  const { system, prompt } = promptFrom(messages);
  let text = '';
  let handle;
  const finished = new Promise((resolve, reject) => {
    device.addListener('localToken', (event) => {
      if (event.turn !== turn) return;
      if (event.error) { reject(new Error(`The on-phone model stopped: ${event.error}`)); return; }
      if (event.done) { resolve(event.info || ''); return; }
      if (event.text) { text += event.text; onToken?.(event.text); }
    }).then((h) => { handle = h; });
  });
  const stop = () => { device.localStop().catch(() => {}); };
  signal?.addEventListener?.('abort', stop, { once: true });
  try {
    await device.localChat({ id: model, turn, system, prompt, image: image || null });
    await finished;
    return text;
  } finally {
    signal?.removeEventListener?.('abort', stop);
    handle?.remove?.();
  }
}

export function formatBytes(n) {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
}
