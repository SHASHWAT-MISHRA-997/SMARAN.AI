import { REMOVED_CLOUD_PROVIDERS } from './providerKinds.js';
/**
 * Talking to a model with no backend in the middle.
 *
 * The phone app has no Python behind it. Until now that meant it could do
 * nothing at all on its own: every request went to its own bundle of files,
 * and the only advice on offer was to go and pair a computer. Somebody who
 * installed a phone app to use on their phone was told to go and use a
 * desktop.
 *
 * So the phone talks to the provider directly, the way the editor extension
 * does. Your key is kept on the device and sent to the provider you chose and
 * nowhere else - there is no server of ours in between, and there is nothing
 * to pair unless you want the things that genuinely need a computer:
 * documents, local models, and control of that machine.
 *
 * The four shapes here are the same four the rest of this project uses.
 *
 * NVIDIA NIM is not here. Its free tier is real and it works in the desktop
 * app, but its API refuses cross-origin requests, so from a phone the call
 * never leaves the WebView. It was listed and greyed with that explanation
 * for a while; showing a provider that can never be picked was decided to be
 * worse than not showing it. Checked twice from a page, with Groq answering
 * 401 from the same page as a control.
 */

const KEY_STORE = 'sm_cloud_keys';
const PROVIDER_STORE = 'sm_direct_provider';
const MODEL_STORE = 'sm_direct_model';

/**
 * free_models says whether the free/paid split is worth showing.
 *
 * 'all'  - everything this key can run costs nothing on the free tier
 * 'some' - one catalogue with both in it, so the distinction matters
 * 'none' - billed
 *
 * Only 'some' providers get a Free/All switch. Filtering an 'all' catalogue
 * on a flag the host never sets would empty the list and look broken.
 */
export const PROVIDERS = [
  {
    // Runs on the phone itself: no internet, no key, no quota (utils/phoneModels).
    id: 'phone',
    free_models: 'all',
    label: 'On this phone (offline)',
    free: true,
    noKey: true,
    keyUrl: '',
    hint: 'Gemma 4, Qwen 3.5, Ministral 3 or LFM2.5-VL, downloaded once. Works with no internet.',
  },
  {
    id: 'gemini',
    free_models: 'all',
    label: 'Google Gemini',
    free: true,
    keyUrl: 'https://aistudio.google.com/app/apikey',
    billingUrl: 'https://aistudio.google.com/apikey',
    hint: 'Free tier (no card). A good first choice.',
  },
  {
    id: 'groq',
    free_models: 'all',
    label: 'Groq',
    free: true,
    keyUrl: 'https://console.groq.com/keys',
    billingUrl: 'https://console.groq.com/settings/billing',
    hint: 'Free tier (no card), and very fast.',
  },
  {
    id: 'openrouter',
    free_models: 'some',
    label: 'OpenRouter',
    free: true,
    keyUrl: 'https://openrouter.ai/keys',
    billingUrl: 'https://openrouter.ai/credits',
    hint: 'Many models behind one key; :free models need no card.',
  },
  {
    id: 'cohere',
    free_models: 'trial',
    label: 'Cohere',
    free: true,
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    billingUrl: 'https://dashboard.cohere.com/billing',
    hint: 'Free trial key (no card). Evaluation only.',
  },
  {
    id: 'siliconflow',
    free_models: 'some',
    label: 'SiliconFlow',
    free: true,
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    billingUrl: 'https://cloud.siliconflow.cn/account/billing',
    hint: 'Several models free, the rest billed.',
  },
  {
    id: 'anthropic',
    free_models: 'none',
    label: 'Anthropic Claude',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    billingUrl: 'https://console.anthropic.com/settings/billing',
    hint: 'Paid credits required.',
  },
  {
    id: 'openai',
    free_models: 'none',
    label: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    billingUrl: 'https://platform.openai.com/settings/organization/billing',
    hint: 'Paid credits required.',
  },
  {
    id: 'deepseek',
    free_models: 'none',
    label: 'DeepSeek',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    billingUrl: 'https://platform.deepseek.com/top_up',
    hint: 'Paid credits required (inexpensive).',
  },
];


const OPENAI_COMPATIBLE = {
  openai: 'https://api.openai.com/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
  siliconflow: 'https://api.siliconflow.cn/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
};

/* ── what is stored on this device ─────────────────────────────────────── */

export const loadKeys = () => {
  try {
    const keys = JSON.parse(localStorage.getItem(KEY_STORE) || '{}') || {};
    return Object.fromEntries(Object.entries(keys).filter(([id]) => !REMOVED_CLOUD_PROVIDERS.has(id)));
  } catch {
    return {};
  }
};

const PHONE_HEALTH_STORE = 'sm_phone_provider_health';

export const getPhoneProviderHealth = () => {
  try {
    return JSON.parse(localStorage.getItem(PHONE_HEALTH_STORE) || '{}') || {};
  } catch {
    return {};
  }
};

export const recordPhoneProviderHealth = (provider, state, detail = '') => {
  if (!provider) return;
  try {
    const all = getPhoneProviderHealth();
    if (!state || state === 'working') {
      if (provider in all) {
        delete all[provider];
        localStorage.setItem(PHONE_HEALTH_STORE, JSON.stringify(all));
      }
      return;
    }
    all[provider] = { state, detail: String(detail || '').slice(0, 200), at: Date.now() };
    localStorage.setItem(PHONE_HEALTH_STORE, JSON.stringify(all));
  } catch { /* storage disabled */ }
};

export const saveKey = (provider, key) => {
  if (REMOVED_CLOUD_PROVIDERS.has(provider)) throw new Error('This cloud provider has been removed.');
  const all = loadKeys();
  if (key && key.trim()) all[provider] = key.trim();
  else delete all[provider];
  localStorage.setItem(KEY_STORE, JSON.stringify(all));
  recordPhoneProviderHealth(provider, 'working');
  return all;
};

export const getProvider = () => {
  const id = localStorage.getItem(PROVIDER_STORE) || '';
  return REMOVED_CLOUD_PROVIDERS.has(id) ? '' : id;
};
const modelChoices = () => {
  try { return JSON.parse(localStorage.getItem('sm_direct_models') || '{}') || {}; } catch { return {}; }
};
export const setProvider = (id) => {
  const previous = getProvider();
  const models = modelChoices();
  const previousModel = localStorage.getItem(MODEL_STORE) || '';
  if (previous && previousModel) models[previous] = previousModel;
  const provider = REMOVED_CLOUD_PROVIDERS.has(id) ? '' : id || '';
  localStorage.setItem('sm_direct_models', JSON.stringify(models));
  localStorage.setItem(PROVIDER_STORE, provider);
  localStorage.setItem(MODEL_STORE, models[provider] || '');
};
/* Models built for one language. ALLaM answers in Arabic; asked "Speak in
   Hinglish" it apologised - in Arabic. It was never chosen by anybody: the
   default picker below sorted small models first and then alphabetically, and
   on Groq "allam-2-7b" comes first on both counts, so every phone that pasted
   a Groq key was quietly given an Arabic model. */
const LANGUAGE_SPECIALISTS = [
  { pattern: /allam|jais|acegpt|silma/i, language: 'ar' },
];

const specialistLanguage = (id) =>
  LANGUAGE_SPECIALISTS.find((s) => s.pattern.test(String(id || '')))?.language || '';

/* A specialist that was picked automatically is forgotten, and the default
   is chosen again - unless the reply language is the one it was built for,
   which is the one case where somebody plausibly wants it. */
export const getModel = () => {
  const id = localStorage.getItem(MODEL_STORE) || '';
  const language = specialistLanguage(id);
  if (language && (localStorage.getItem('sm_response_language') || 'en') !== language) {
    localStorage.removeItem(MODEL_STORE);
    return '';
  }
  return id;
};
export const setModel = (id) => {
  localStorage.setItem(MODEL_STORE, id || '');
  const provider = getProvider();
  if (!provider) return;
  const models = modelChoices();
  if (id) models[provider] = id; else delete models[provider];
  localStorage.setItem('sm_direct_models', JSON.stringify(models));
};

/** Is there a provider and a key to talk to right now? */
export const isReady = () => {
  const provider = getProvider();
  // The phone's own model needs no key: once chosen it is ready.
  return Boolean(provider && (provider === 'phone' || loadKeys()[provider]));
};

/* ── listing what a key can actually run ───────────────────────────────── */

const fetchCatalog = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(20000) });

export async function listModels(provider, key) {
  if (REMOVED_CLOUD_PROVIDERS.has(provider)) throw new Error('This cloud provider has been removed.');
  if (provider === 'cohere') {
    const models = [];
    let page = '';
    do {
      const query = new URLSearchParams({ endpoint: 'chat', page_size: '1000', ...(page ? { page_token: page } : {}) });
      const res = await fetchCatalog(`https://api.cohere.com/v1/models?${query}`, { headers: { Authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(`Cohere would not list its models (${res.status}). Check the key.`);
      const data = await res.json();
      models.push(...(data.models || []).filter((m) => m.name && !m.is_deprecated && (m.endpoints || []).includes('chat')).map((m) => ({ id: m.name })));
      const next = data.next_page_token || '';
      if (next === page) break;
      page = next;
    } while (page);
    return models;
  }
  if (provider === 'phone') {
    const { downloadedPhoneModels } = await import('./phoneModels.js');
    return (await downloadedPhoneModels()).map((m) => ({ id: m.id, free: true }));
  }
  if (provider === 'gemini') {
    const res = await fetchCatalog(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
    if (!res.ok) throw new Error(`Google would not list its models (${res.status}). Check the key.`);
    const data = await res.json();
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: m.name.split('/').pop() }));
  }

  if (provider === 'anthropic') {
    const res = await fetchCatalog('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        // Without this the browser's preflight is refused outright.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    if (!res.ok) throw new Error(`Anthropic would not list its models (${res.status}). Check the key.`);
    return ((await res.json()).data || []).map((m) => ({ id: m.id }));
  }

  if (provider === 'openrouter') {
    const res = await fetchCatalog('https://openrouter.ai/api/v1/models', {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
    });
    if (!res.ok) throw new Error(`OpenRouter would not list its models (${res.status}).`);
    return ((await res.json()).data || []).filter((m) => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text')).map((m) => ({
      id: m.id,
      free: String(m.pricing?.prompt ?? '') === '0' || m.id.endsWith(':free'),
    }));
  }

  const base = OPENAI_COMPATIBLE[provider];
  if (!base) throw new Error(`${provider} is not a provider this knows.`);
  const res = await fetchCatalog(`${base}/models`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
  if (!res.ok) throw new Error(`That provider would not list its models (${res.status}). Check the key.`);
  return ((await res.json()).data || []).map((m) => ({ id: m.id }));
}

export const NOT_CHAT = /embed|bge-|rerank|moderation|whisper|transcribe|tts|orpheus|prompt-guard|safeguard|computer-use|nano-banana|imagen|veo-|lyria|-image|native-audio|-live-|playai|distil-whisper/i;

/** Chat models first: nobody picking a model here wants an embedder. */
export const usable = (models) => {
  const score = (id) => {
    const n = id.toLowerCase();
    if (/embed|whisper|tts|image|vision|audio|rerank|moderation|guard|bge-/.test(n)) return 3;
    // Listed, but never offered first: a model for one language is the
    // wrong answer for everybody who does not speak it.
    if (specialistLanguage(n)) return 2;
    if (/flash|mini|small|lite|8b|7b|9b/.test(n)) return 0;
    return 1;
  };
  return [...models]
    // Not chat models, so never in the chat list: speech in and out, image
    // and video makers, safety classifiers, the computer-use preview. Groq
    // and Gemini listed them beside the chat models (phone, 2026-11-22).
    .filter((m) => !NOT_CHAT.test(m.id))
    .sort((a, b) => score(a.id) - score(b.id) || a.id.localeCompare(b.id));
};

/* Tried in turn when Gemini says a model is overloaded (503). Aliases Google
   keeps pointed at a current model, then the lighter ones that are seldom full. */
const GEMINI_OVERLOAD_FALLBACKS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];

/* In order of preference, per provider: fast, free-tier, general models that
   follow instructions and answer in the language they are asked in. */
const PREFERRED_DEFAULTS = {
  groq: [/^llama-3\.3-70b-versatile$/, /^openai\/gpt-oss-120b$/, /^llama-3\.1-8b-instant$/, /^openai\/gpt-oss-20b$/],
  gemini: [/^gemini-3\.7-flash$/, /^gemini-3\.5-flash$/, /^gemini-flash-latest$/, /^gemini-2\.5-flash$/],
  cohere: [/^command-a-plus-05-2026$/, /^command-a-03-2025$/, /^command-r-plus/],
  openrouter: [/^google\/gemma-4-26b-a4b-it:free$/, /^google\/gemma-4-31b-it:free$/, /^nvidia\/nemotron-3\.5-super-vl:free$/, /^meta-llama\/llama-3\.3-70b-instruct:free$/, /^deepseek\/deepseek-chat.*:free$/,
    /^google\/gemini-2\.0-flash.*:free$/, /^qwen\/qwen3.*:free$/, /^mistralai\/mistral-small.*:free$/],
};

/**
 * Choose one, so entering a key is the whole job.
 *
 * Pasting a key selected the provider and deliberately cleared the model, and
 * then said nothing. The next question was answered with "Pick a model in
 * Settings → AI Provider" - a second step nobody had been told about, on a
 * screen they had just closed. The list is already ordered smallest-and-
 * fastest first, which is the right default on a phone; anything else in it is
 * still one tap away.
 *
 * Returns the model id, or '' when the provider would not list anything -
 * a wrong key, usually, and that is worth seeing rather than papering over.
 */
export async function pickDefaultModel(provider, key) {
  if (provider === 'phone') {
    const { downloadedPhoneModels } = await import('./phoneModels.js');
    return (await downloadedPhoneModels())[0]?.id || '';
  }
  if (!provider || !key) return '';
  let models;
  try {
    models = usable(await listModels(provider, key));
  } catch {
    return '';
  }
  // Only where free and paid sit in one list. Elsewhere the flag is absent
  // and filtering on it would throw the whole catalogue away.
  const free = models.filter((m) => m.free);
  const pool = free.length ? free : models;
  // A known good general model when the provider has one; the size ordering
  // is only the fallback. Smallest-first put an Arabic model at the top of
  // Groq's list, and on others it picks toy models that cannot follow a
  // system prompt.
  const preferred = (PREFERRED_DEFAULTS[provider] || [])
    .map((pattern) => pool.find((m) => pattern.test(m.id)))
    .find(Boolean);
  const chosen = (preferred || pool.find((m) => !specialistLanguage(m.id)) || pool[0])?.id || '';
  if (chosen) setModel(chosen);
  return chosen;
}

/* ── one answer, streamed ──────────────────────────────────────────────── */

/**
 * Send the conversation and call `onToken` as the reply arrives.
 *
 * Streamed rather than waited for: on a phone, on mobile data, a model that
 * takes twenty seconds to finish looks broken if nothing appears until it is
 * done. Returns the whole reply once it ends.
 */
/** How long a provider may stay silent - before its first word or between
 *  words - before the request is given up. A thinking model is quiet for a
 *  while first; nothing honest is quiet for this long. */
export const SILENCE_LIMIT_MS = 45000;
/** Before the first word: Google's free tier took 43-57 s to start even
 *  "What is the capital of Japan?" (phone, 2026-11-22), so 45 s cut off
 *  answers that were on their way. The screen counts the seconds meanwhile. */
export const FIRST_WORD_LIMIT_MS = 120000;

/**
 * One streamed reply, with a time limit on silence.
 *
 * Without it a provider that stalled (seen: Gemini holding a request open for
 * minutes) left the chat spinning and Speak on "Waiting for model response"
 * for ever, with nothing said. Now it ends with the reason, and if part of
 * the answer had already arrived, that part is kept.
 */
export async function streamReply(options) {
  // A stalled request is not asked again: it has already waited two minutes
  // for a first word, and twice that is longer than anyone waits.
  try {
    return await streamWithLimit(options);
  } catch (error) {
    if (error?.gone && !options.signal?.aborted) {
      // The chosen model was retired: the one Google names, then its
      // always-current alias. The one that answers becomes the choice.
      const tries = [error.suggested, 'gemini-flash-latest', 'gemini-flash-lite-latest']
        .filter((m, i, all) => m && m !== options.model && all.indexOf(m) === i);
      for (const model of tries) {
        try {
          const text = await streamWithLimit({ ...options, model });
          setModel(model);
          return text;
        } catch (next) {
          if (!next?.gone) throw next;
        }
      }
      throw error;
    }
    if (error?.overloaded && !options.signal?.aborted) {
      // "This model is currently experiencing high demand" ended the reply
      // (seen on a fresh install, 2026-11-17). Once more after a breath,
      // then the other Gemini models, before showing the error.
      const tries = [options.model, ...GEMINI_OVERLOAD_FALLBACKS.filter((m) => m !== options.model)];
      let last = error;
      for (const [i, model] of tries.entries()) {
        await new Promise((resolve) => setTimeout(resolve, i === 0 ? 1500 : 300));
        if (options.signal?.aborted) break;
        try {
          return await streamWithLimit({ ...options, model });
        } catch (next) {
          last = next;
          if (!next?.overloaded) break;
        }
      }
      throw last;
    }
    if (error?.retryAfter && !options.signal?.aborted) {
      // The free AI asked to wait: said on screen, waited, asked again once.
      options.onWait?.(error.retryAfter);
      await new Promise((resolve) => setTimeout(resolve, error.retryAfter * 1000 + 500));
      if (!options.signal?.aborted) return streamWithLimit(options);
    }
    throw error;
  }
}

async function streamWithLimit(options) {
  const { provider, signal, onToken, silenceMs = SILENCE_LIMIT_MS, firstWordMs = options.silenceMs || FIRST_WORD_LIMIT_MS } = options;
  const watchdog = new AbortController();
  let timedOut = false;
  let timer = null;
  let got = '';
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; watchdog.abort(); }, got ? silenceMs : firstWordMs);
  };
  const passAbort = () => watchdog.abort();
  if (signal?.aborted) watchdog.abort();
  signal?.addEventListener?.('abort', passAbort, { once: true });
  arm();
  try {
    return await streamReplyOnce({
      ...options,
      signal: watchdog.signal,
      onToken: (text) => { got += text; arm(); onToken?.(text); },
    });
  } catch (error) {
    if (timedOut && !signal?.aborted) {
      if (got) return got;
      const who = PROVIDERS.find((p) => p.id === provider)?.label || provider || 'The provider';
      const stalled = new Error(`${who} did not answer for ${Math.round(firstWordMs / 1000)} seconds, so this was stopped. `
        + 'Try again, or pick another model in Settings → AI Provider.');
      stalled.stalled = true;
      throw stalled;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', passAbort);
  }
}

/**
 * Token counts as the provider reports them in its stream (never estimated):
 * OpenAI-style `usage` (Groq also as `x_groq.usage`), Gemini `usageMetadata`,
 * Anthropic `message_start` / `message_delta` usage.
 */
export function usageFrom(json, into = {}) {
  const u = json?.usage || json?.x_groq?.usage;
  if (u && (u.prompt_tokens != null || u.completion_tokens != null)) {
    if (u.prompt_tokens != null) into.promptTokens = u.prompt_tokens;
    if (u.completion_tokens != null) into.outputTokens = u.completion_tokens;
    // Groq says how long the model spent writing - the honest basis for speed.
    if (Number(u.completion_time) > 0) into.writeSeconds = Number(u.completion_time);
  }
  const g = json?.usageMetadata;
  if (g) {
    if (g.promptTokenCount != null) into.promptTokens = g.promptTokenCount;
    if (g.candidatesTokenCount != null) into.outputTokens = g.candidatesTokenCount;
  }
  const a = json?.message?.usage;            // anthropic message_start
  if (a?.input_tokens != null) into.promptTokens = a.input_tokens;
  if (json?.type === 'message_delta' && json?.usage?.output_tokens != null) into.outputTokens = json.usage.output_tokens;
  return into;
}

async function streamReplyOnce(options) {
  if (options.provider === 'phone' || !options.onStats) return streamReplyRaw(options);
  // A cloud reply, measured on this phone: when the first word came, how
  // long it all took, and the token counts the provider itself reported.
  const started = performance.now();
  let first = 0;
  const usage = {};
  const text = await streamReplyRaw({
    ...options,
    onToken: (t) => { if (!first && t) first = performance.now(); options.onToken?.(t); },
    onUsage: (json) => usageFrom(json, usage),
  });
  const ended = performance.now();
  const writing = first ? (ended - first) / 1000 : 0;
  options.onStats({
    cloud: true,
    ttft: first ? (first - started) / 1000 : null,
    seconds: (ended - started) / 1000,
    promptTokens: usage.promptTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    // Speed from the provider's own writing time when it gives one; else from
    // what this phone saw, only when there was enough of it to measure - a
    // reply that arrives in one burst gave "1168 tok/s" over 0.08 s.
    decodeSpeed: usage.outputTokens != null
      ? (usage.writeSeconds ? usage.outputTokens / usage.writeSeconds : (writing >= 0.5 ? usage.outputTokens / writing : null))
      : null,
  });
  return text;
}

async function streamReplyRaw({ provider, model, key, messages, signal, onToken, onStats, onUsage, audioBase64 }) {
  const push = (text) => { if (text) onToken?.(text); };

  if (provider === 'phone') {
    const { streamPhoneReply } = await import('./phoneModels.js');
    return streamPhoneReply({ model, messages, signal, onToken: push, onStats, audioBase64 });
  }

  if (provider === 'gemini') {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const body = { contents, generationConfig: { temperature: 0.6 } };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok) {
      const err = new Error(await readError(res, 'Google', 'gemini'));
      // 500/503 "high demand": Google's own capacity, not the key. Worth
      // another try, and another Gemini model is usually free at once.
      if (res.status === 503 || res.status === 500) err.overloaded = true;
      // 404 "models/gemini-2.5-flash is no longer available to new users.
      // Please update your code to use models/gemini-3.8-flash" - Google
      // still lists the model, so it can be chosen (phone, 2026-11-22).
      if (res.status === 404) {
        err.gone = true;
        err.suggested = (err.message.match(/use models\/([\w.-]*\w)/) || [])[1] || '';
      }
      throw err;
    }
    recordPhoneProviderHealth('gemini', 'working');
    return readSse(res, signal, (json) => {
      onUsage?.(json);
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('');
      push(text);
      return text;
    });
  }

  if (provider === 'anthropic') {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const body = {
      model,
      max_tokens: 4096,
      stream: true,
      messages: messages.filter((m) => m.role !== 'system'),
    };
    if (system) body.system = system;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(await readError(res, 'Anthropic', 'anthropic'));
    recordPhoneProviderHealth('anthropic', 'working');
    return readSse(res, signal, (json) => {
      onUsage?.(json);
      const text = json?.delta?.text || '';
      push(text);
      return text;
    });
  }

  const base = OPENAI_COMPATIBLE[provider];
  if (!base) throw new Error('No provider is set up on this device yet.');
  const ask = (withUsage) => fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    // include_usage: the provider's own token counts arrive in the last chunk.
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.6, ...(withUsage ? { stream_options: { include_usage: true } } : {}) }),
    signal,
  });
  let res = await ask(true);
  // A provider that does not know stream_options: asked again without it.
  if (res.status === 400 || res.status === 422) res = await ask(false);
  // Named: "The provider refused the key" left nothing to go on.
  if (!res.ok) throw new Error(await readError(res, PROVIDERS.find((p) => p.id === provider)?.label || provider, provider));
  recordPhoneProviderHealth(provider, 'working');
  return readSse(res, signal, (json) => {
    onUsage?.(json);
    const text = json?.choices?.[0]?.delta?.content || '';
    push(text);
    return text;
  });
}

/** Whatever the provider said went wrong, rather than a bare status code. */
async function readError(res, who, providerId = '') {
  let detail = '';
  let parsed = null;
  try {
    const body = await res.text();
    try {
      parsed = JSON.parse(body);
      detail = parsed?.error?.message || parsed?.detail || body.slice(0, 200);
    } catch {
      detail = body.slice(0, 200);
    }
  } catch { /* nothing readable came back */ }

  if (res.status === 402) {
    recordPhoneProviderHealth(providerId, 'no_credit', 'Out of credit — add balance or switch to a free/on-phone model');
    // "Insufficient Balance" was shown as a bare code and request id.
    return `${who} has no credit left on this key, so it cannot answer. Add balance on ${who}'s website, `
      + 'or switch to a free provider (Gemini, Groq) or a model that runs on this phone in Settings → AI Provider.';
  }
  if (res.status === 401 || res.status === 403) {
    recordPhoneProviderHealth(providerId, 'refused', 'Key refused or missing permission');
    return `${who} refused the key saved on this phone. Replace it in Settings → AI Provider.`;
  }
  if (res.status === 429) {
    recordPhoneProviderHealth(providerId, 'quota_used', 'Daily usage or rate limit reached');
    /* What was actually exhausted, not just that something was.
     *
     * This said "is rate-limiting this key. Wait a moment" for every 429,
     * which on a free tier is usually wrong advice: the limit that ran out
     * is often per day, and waiting a moment does nothing. Google says
     * which quota it was and how long to wait, in the error body, and all
     * of it was being thrown away.
     *
     * Nothing here claims to know a provider's limits - it repeats what
     * the provider said. */
    const details = parsed?.error?.details || [];
    const violation = details
      .flatMap((d) => d?.violations || [])
      .find((v) => v?.quotaId || v?.quotaMetric);
    const retry = details.find((d) => d?.retryDelay)?.retryDelay;
    const quota = String(violation?.quotaId || '');

    const perDay = /PerDay/i.test(quota);
    const freeTier = /free/i.test(quota);

    const parts = [`${who} would not answer: a usage limit has been reached.`];
    if (freeTier && perDay) {
      parts.push('It is a daily free-tier limit for this model, so waiting a'
        + ' moment will not help - choose a different model, or a different'
        + ' provider, until it resets.');
    } else if (perDay) {
      parts.push('It is a daily limit, so it will not clear by waiting.');
    } else if (retry) {
      parts.push(`It says to try again in ${retry}.`);
    } else {
      parts.push('Wait a moment, or pick another model or provider.');
    }
    if (quota) parts.push(`(${quota})`);
    return parts.join(' ');
  }
  return `${who} answered ${res.status}. ${detail}`;
}

/** Server-sent events, which all three shapes above speak. */
async function readSse(res, signal, take) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let whole = '';

  while (true) {
    if (signal?.aborted) {
      // Stopped: the reader is released so the request really ends.
      try { await reader.cancel(); } catch { /* already closed */ }
      throw new DOMException('Aborted', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        whole += take(JSON.parse(payload)) || '';
      } catch {
        // A half-written event is not an error; the rest still arrives.
      }
    }
  }
  return whole;
}

/**
 * The words in a recorded voice clip (WAV, base64), from the first
 * transcriber this phone has: the downloaded on-phone model, Groq's free
 * Whisper, or Gemini. '' when none is available or nothing was said.
 * A voice message sent as bare audio to a model that cannot hear (Groq's
 * gpt-oss) was answered "I can't process voice messages" (owner, 2026-11-23).
 */
export async function transcribeClip(audioBase64, { signal, phoneModel } = {}) {
  const keys = loadKeys();
  const clean = (t) => String(t || '').replace(/^\s*(transcript(ion)?|text)\s*:\s*/i, '').replace(/^["“]|["”]$/g, '').trim();
  const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
  // Names a recogniser cannot know (SMARAN, the person's own name...) as a hint,
  // then near-misses corrected to their listed spelling (utils/voiceVocab.js).
  const { vocabulary, whisperPrompt, correctNames } = await import('./voiceVocab.js');
  let savedFacts = [];
  try { savedFacts = JSON.parse(localStorage.getItem('sm_local_facts') || '[]'); } catch { /* none */ }
  const words = vocabulary(savedFacts);
  const tries = [];
  if (keys.groq) {
    tries.push(async () => {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'audio/wav' }), 'voice.wav');
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'json');
      form.append('prompt', whisperPrompt(words));
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${keys.groq}` }, body: form, signal });
      if (!res.ok) throw new Error(`Groq Whisper ${res.status}`);
      return clean((await res.json()).text);
    });
  }
  if (keys.gemini) {
    tries.push(async () => {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${encodeURIComponent(keys.gemini)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ contents: [{ role: 'user', parts: [
          { text: `Write down exactly the words spoken in this audio, in the language and script spoken, with punctuation. Names you may hear: ${words.slice(0, 30).join(', ')}. Output only the words.` },
          { inlineData: { mimeType: 'audio/wav', data: audioBase64 } },
        ] }] }),
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}`);
      const data = await res.json();
      return clean((data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(''));
    });
  }
  // The phone's own model last: offline it is the only one, but online the
  // dedicated transcribers are more exact (it once answered the clip instead).
  if (phoneModel) {
    tries.push(async () => clean(await streamReplyRaw({
      provider: 'phone', model: phoneModel, key: '', signal, audioBase64,
      messages: [
        { role: 'system', content: 'You are a speech-to-text transcriber. Write down exactly the words spoken in the audio, in the language and script they were spoken in, with punctuation. Do not answer, translate, summarise or add anything. If nothing is spoken, write nothing.' },
        { role: 'user', content: 'Transcribe this audio.' },
      ],
    })));
  }
  for (const [i, run] of tries.entries()) {
    try {
      const text = correctNames(await run(), words);
      // The last clip and what it became, kept on this phone only - so a
      // wrong transcript can be checked against the audio itself.
      try { localStorage.setItem('sm_last_voice', JSON.stringify({ at: Date.now(), via: i, text, audio: audioBase64.length < 1_500_000 ? audioBase64 : '' })); } catch { /* full */ }
      if (text) return text;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
    }
  }
  return '';
}

/** True when this phone can turn a voice clip into words. */
export async function canTranscribe() {
  const keys = loadKeys();
  if (keys.groq || keys.gemini) return true;
  try { return Boolean(await pickDefaultModel('phone')); } catch { return false; }
}

/* Gemini models tried in turn for a picture. gemini-2.5-flash, the old
   default, answers 404 "no longer available to new users" on keys made since
   late 2026 - Vision then failed outright on a phone with only a Gemini key.
   The "-latest" names are aliases Google keeps pointed at a current model;
   gemini-3.5-flash-lite is the one the desktop app's vision answered with
   in 2 s (2026-12-11). A 404 that names a replacement adds it next. */
const GEMINI_VISION_MODELS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash'];

const VISION_DEFAULT_MODELS = {
  gemini: 'gemini-flash-lite-latest',
  openrouter: 'google/gemma-4-26b-a4b-it:free',
  groq: 'meta-llama/llama-4-scout-17b-16e-instruct',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-20250514',
  siliconflow: 'Qwen/Qwen2.5-VL-7B-Instruct',
};

/** How long a phone model gets to start answering about a picture before a
 *  configured cloud vision model is asked instead. */
export const PHONE_VISION_WAIT_MS = 20000;

const LOOKS_MULTIMODAL = /vl|vision|gemma-?4|gemini|llama-4|gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|claude-sonnet|claude-opus|claude-haiku|omni|minicpm/i;

/**
 * Which downloaded phone model Vision should use: the one already chosen for
 * chat and voice when it can see. Taking the first vision model in the list
 * instead picked Gemma 4 E4B while chat ran E2B, so opening Vision threw the
 * loaded model away and loaded a 3.7 GB one - over two minutes of "Looking
 * closely..." on a OnePlus (2026-12-12), and the same again back in Voice.
 */
export function pickPhoneVisionModel(downloaded, selected) {
  const seeing = (downloaded || []).filter((m) => m && m.vision);
  if (!seeing.length) return '';
  const wanted = String(selected || '').toLowerCase();
  return (seeing.find((m) => String(m.id).toLowerCase() === wanted) || seeing[0]).id;
}

/**
 * Analyze an image frame directly on the device using either an offline phone
 * vision model (e.g. LFM2.5-VL) or a configured cloud vision key.
 */
export async function streamVisionReply({
  imageBase64,
  mimeType = 'image/jpeg',
  prompt = 'Describe what you see right now.',
  systemPrompt = 'You are SMARAN Live Vision looking through a live camera or screen feed. Answer concisely and accurately based only on what is visible.',
  signal,
  onToken,
  onStage,
  phoneWaitMs = PHONE_VISION_WAIT_MS,
} = {}) {
  const cleanB64 = String(imageBase64 || '').replace(/^data:image\/[^;]+;base64,/, '').trim();
  if (!cleanB64) throw new Error('No camera or screen frame was captured.');

  const provider = getProvider();
  const keys = loadKeys();
  const selectedModel = getModel();

  const cloudOrder = [
    ...(provider && provider !== 'phone' && keys[provider] && VISION_DEFAULT_MODELS[provider] ? [provider] : []),
    ...['gemini', 'openrouter', 'groq', 'openai', 'anthropic', 'siliconflow'].filter((p) => p !== provider && keys[p]),
  ];

  const tryPhoneModel = async () => {
    const { downloadedPhoneModels, streamPhoneReply } = await import('./phoneModels.js');
    const chosen = pickPhoneVisionModel(await downloadedPhoneModels(), selectedModel);
    if (!chosen) return null;
    // With a cloud key to fall back on, the phone gets phoneWaitMs to start
    // writing. Loading a model into memory took over two minutes on a OnePlus,
    // all of it a silent "Looking closely..." (2026-12-12); a cloud model
    // answers the same picture in seconds.
    const local = new AbortController();
    const quit = () => local.abort(signal.reason);
    signal?.addEventListener?.('abort', quit, { once: true });
    let wrote = false;
    let gaveUp = false;
    const timer = cloudOrder.length && phoneWaitMs > 0
      ? setTimeout(() => { if (!wrote) { gaveUp = true; local.abort(new Error('slow')); } }, phoneWaitMs)
      : null;
    try {
      const text = await streamPhoneReply({
        model: chosen,
        imageBase64: cleanB64,
        signal: local.signal,
        onStage,
        onToken: (chunk) => { if (chunk) wrote = true; onToken?.(chunk); },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt },
        ],
      });
      return { text: String(text || '').trim(), model: chosen, provider: 'phone' };
    } catch (err) {
      if (gaveUp && !signal?.aborted) return null;
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', quit);
    }
  };
  if (provider === 'phone') {
    const localRes = await tryPhoneModel();
    if (localRes) return localRes;
  }

  const order = cloudOrder;
  if (order.length) onStage?.('sending');

  const failures = [];
  for (const p of order) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const key = keys[p];
    const model = p === provider && LOOKS_MULTIMODAL.test(selectedModel) && !NOT_CHAT.test(selectedModel)
      ? selectedModel
      : VISION_DEFAULT_MODELS[p];
    try {
      if (p === 'gemini') {
        const candidates = [...new Set([model, ...GEMINI_VISION_MODELS])];
        let lastError = null;
        for (let i = 0; i < candidates.length; i += 1) {
          const gm = candidates[i];
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gm}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{
                role: 'user',
                parts: [
                  { inlineData: { mimeType, data: cleanB64 } },
                  { text: prompt },
                ],
              }],
              // Gemini 2.5 Flash "thinks" before answering unless told not to,
              // which added several seconds to every question about the
              // camera. Describing a picture needs no hidden reasoning.
              generationConfig: {
                temperature: 0.4,
                ...(String(gm || '').startsWith('gemini-2.5-flash') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
              },
            }),
          },
        );
        if (!res.ok) {
          lastError = new Error(await readError(res, 'Google', 'gemini'));
          // Gone (404) or busy (429/500/503): the next Gemini model, not
          // the next provider. A bad key (400/401/403) fails them all alike.
          if ([404, 429, 500, 503].includes(res.status)) {
            const suggested = (lastError.message.match(/use models\/([\w.-]*\w)/) || [])[1];
            if (suggested && !candidates.includes(suggested)) candidates.splice(i + 1, 0, suggested);
            continue;
          }
          throw lastError;
        }
        const text = await readSse(res, signal, (json) => {
          const chunk = (json?.candidates?.[0]?.content?.parts || []).filter((part) => !part.thought).map((part) => part.text || '').join('');
          if (chunk) onToken?.(chunk);
          return chunk;
        });
        if (text.trim()) return { text: text.trim(), model: gm, provider: p };
        }
        if (lastError) throw lastError;
      } else if (p === 'anthropic') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          signal,
          body: JSON.stringify({
            model,
            max_tokens: 1024,
            stream: true,
            system: systemPrompt,
            messages: [{
              role: 'user',
              content: [
                { type: 'image', source: { type: 'base64', media_type: mimeType, data: cleanB64 } },
                { type: 'text', text: prompt },
              ],
            }],
          }),
        });
        if (!res.ok) throw new Error(await readError(res, 'Anthropic', 'anthropic'));
        const text = await readSse(res, signal, (json) => {
          const chunk = json?.delta?.text || '';
          if (chunk) onToken?.(chunk);
          return chunk;
        });
        if (text.trim()) return { text: text.trim(), model, provider: p };
      } else {
        const base = OPENAI_COMPATIBLE[p];
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          signal,
          body: JSON.stringify({
            model,
            stream: true,
            temperature: 0.4,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  { type: 'image_url', image_url: { url: `data:${mimeType};base64,${cleanB64}` } },
                  { type: 'text', text: prompt },
                ],
              },
            ],
          }),
        });
        if (!res.ok) throw new Error(await readError(res, p, p));
        const text = await readSse(res, signal, (json) => {
          const chunk = json?.choices?.[0]?.delta?.content || '';
          if (chunk) onToken?.(chunk);
          return chunk;
        });
        if (text.trim()) return { text: text.trim(), model, provider: p };
      }
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      failures.push(`${p}: ${err.message}`);
    }
  }

  if (provider !== 'phone') {
    // Only a last resort: the cloud failure above is the one worth showing.
    const localFallback = await tryPhoneModel().catch(() => null);
    if (localFallback) return localFallback;
  }

  throw new Error(
    failures[0]
      || 'Add a free Gemini / OpenRouter / Groq key or download the offline LFM2.5-VL vision model in Settings → AI Provider.',
  );
}
