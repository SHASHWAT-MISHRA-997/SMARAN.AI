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

/**
 * What an on-phone model is told, the way Google AI Edge Gallery runs it.
 *
 * The phone used to get the desktop's whole system prompt - language, code,
 * safety and "about SMARAN" rules, about 2,000 tokens - re-read before every
 * answer, with earlier turns flattened into one quoted block. On a 4,096-token
 * 2-4B model that spent half the context on rules, slowed the first word and
 * pulled answers off course: the owner got clearly worse replies than Edge
 * Gallery with the same Gemma (2026-11-22). Now: one plain sentence, uploaded
 * documents when the person asked about them, and the conversation as real
 * user/model turns (LocalLlm.kt keeps them as the engine's own messages).
 */
export const PHONE_SYSTEM = 'You are SMARAN.AI, a helpful assistant. Answer directly and accurately.';
const MAX_HISTORY_CHARS = 6000;   // ~1,500 tokens of earlier turns, leaving room to answer

export function phoneTurnsFrom(messages) {
  const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const rag = systemText.indexOf('STRICT RAG MODE');
  const system = rag >= 0 ? `${PHONE_SYSTEM}\n\n${systemText.slice(rag)}` : PHONE_SYSTEM;
  const talk = messages.filter((m) => m.role !== 'system');
  const last = talk.pop();
  const history = [];
  let room = MAX_HISTORY_CHARS;
  for (const turn of talk.reverse()) {
    const text = String(turn.content || '').trim();
    if (!text) continue;
    if (text.length > room) break;
    history.unshift({ role: turn.role === 'assistant' ? 'model' : 'user', text });
    room -= text.length;
  }
  // The engine expects turns to alternate starting with the person.
  while (history.length && history[0].role !== 'user') history.shift();
  return { system, history, prompt: String(last?.content || '') };
}

/** Stream one answer from a downloaded phone model. Resolves to the full text.
 *  onStats gets the engine's measurements: speed, first-token time, tokens, memory. */
export async function streamPhoneReply({ model, messages, signal, onToken, onStats, onStage, image, imageBase64, audioBase64 }) {
  const turn = `t${Date.now()}-${(turnCounter += 1)}`;
  const { system, history, prompt } = phoneTurnsFrom(messages);
  let text = '';
  let resolve, reject;
  const finished = new Promise((done, fail) => { resolve = done; reject = fail; });
  const handle = await device.addListener('localToken', event => {
    if (event.turn !== turn) return;
    if (event.stage) { onStage?.(event.stage); return; }
    if (event.error) { reject(new Error(`The on-phone model stopped: ${event.error}`)); return; }
    if (event.done) {
      try { onStats?.(JSON.parse(event.info || '{}')); } catch { /* older app build: info was plain text */ }
      resolve();
      return;
    }
    if (event.text) { text += event.text; onToken?.(event.text); }
  });
  const stop = () => { device.localStop().catch(() => {}); reject(signal.reason); };
  signal?.addEventListener?.('abort', stop, { once: true });
  try {
    signal?.throwIfAborted();
    await Promise.all([finished, device.localChat({
      id: model, turn, system, history, prompt, image: image || null,
      ...(imageBase64 ? { imageBase64 } : {}), ...(audioBase64 ? { audioBase64 } : {}),
    })]);
    return text;
  } finally {
    signal?.removeEventListener?.('abort', stop);
    handle?.remove?.();
  }
}

export function formatBytes(n) {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
}
