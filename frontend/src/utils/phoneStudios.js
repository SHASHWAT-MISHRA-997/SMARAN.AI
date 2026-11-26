import {
  getModel,
  getProvider,
  loadKeys,
  pickDefaultModel,
  streamReply,
  transcribeClip,
} from './standalone.js';
import * as nativeSpeech from './nativeSpeech.js';

const CUSTOM_AGENTS_STORE = 'sm_phone_custom_agents_v1';
const PODCASTS_STORE = 'sm_phone_podcasts_v1';
const MEETING_TEMPLATES_STORE = 'sm_phone_meeting_templates_v1';

const BUILT_IN_SPECIALISTS = [
  {
    id: 'smartspend',
    name: 'SmartSpend - AI Expense Tracker',
    tagline: 'AI-powered daily expense calculator & savings analyzer',
    description: 'AI-powered daily expense calculator that helps you log expenses, categorize spending, and spot savings opportunities.',
    category: 'Finance',
    author: 'SMARAN Studio',
    rank: 1,
    builtin: true,
    system_prompt: 'You are SmartSpend, an analytical daily expense and personal budget advisor inside SMARAN.AI. Always organize logged items into a clean markdown table (Item, Category, Amount, Notes), calculate daily/monthly totals accurately, flag recurring subscriptions, and give concise savings recommendations.',
    starter_prompt: 'Analyze and categorize my expenses for this week and suggest 3 practical cost optimizations.',
  },
  {
    id: 'cyclecoach',
    name: 'CycleCoach AI',
    tagline: 'AI-powered cycling & endurance performance coach',
    description: 'AI-powered cycling and endurance coach that calculates speed, cadence, zones, and recovery plans.',
    category: 'Fitness',
    author: 'SMARAN Studio',
    rank: 2,
    builtin: true,
    system_prompt: 'You are CycleCoach AI, an evidence-based cycling and endurance training coach. Compute training zones, average speeds, power-to-weight estimates, hydration schedules, and progressive weekly plans clearly.',
    starter_prompt: 'Build a 4-week progressive cycling plan for 3 rides/week to boost 40km average speed safely.',
  },
  {
    id: 'persona-pro',
    name: 'Customer Persona Pro',
    tagline: 'Structured buyer personas & Jobs-To-Be-Done analysis',
    description: 'In-depth customer personas, JTBD frameworks, and buyer psychology from short product briefs.',
    category: 'Marketing',
    author: 'SMARAN Studio',
    rank: 3,
    builtin: true,
    system_prompt: 'You are Customer Persona Pro. From any product or SaaS brief, generate 3 sharply differentiated buyer personas with demographics, jobs-to-be-done, core pains, objections, buying triggers, and messaging hooks.',
    starter_prompt: 'Create 3 detailed buyer personas with JTBD and messaging hooks for an enterprise AI workspace.',
  },
  {
    id: 'multi-image-promptor',
    name: 'PrismShot — Multi-Image Promptor',
    tagline: 'Studio-grade multi-angle visual & storyboard prompts',
    description: 'Turn a single creative concept into studio-grade multi-angle image and video prompts.',
    category: 'Creative',
    author: 'SMARAN Studio',
    builtin: true,
    system_prompt: 'You are PrismShot, a visual director and prompt architect. Convert any concept into 5 cohesive shot prompts (Hero Wide, Detail Macro, Dramatic Low-Angle, Lifestyle Action, Editorial Overhead) specifying lens, lighting, palette, and aspect ratio.',
    starter_prompt: 'Generate 5 studio photography shot prompts for a flagship wireless audio headset launch.',
  },
  {
    id: 'viralpost',
    name: 'ViralPost.AI — Content Engine',
    tagline: 'High-retention hooks, threads, and social distribution calendars',
    description: 'Craft high-retention posts, threads, hooks, and content calendars tailored to your audience.',
    category: 'Social',
    author: 'SMARAN Studio',
    builtin: true,
    system_prompt: 'You are ViralPost.AI inside SMARAN.AI. Write punchy hooks backed by clear insight (no empty hype), adapt messaging across LinkedIn, X threads, and short video scripts, and include a clear CTA.',
    starter_prompt: 'Draft 5 non-cliche launch post hooks and a full thread explaining local-first private AI assistants.',
  },
  {
    id: 'autostartup',
    name: 'AutoStartup — 1-Day Startup Builder',
    tagline: 'Lean canvas, pricing tiers, GTM roadmap, and MVP spec',
    description: 'Turn raw startup ideas into validated lean canvases, pricing matrices, GTM plans, and MVP specs.',
    category: 'Business',
    author: 'SMARAN Studio',
    builtin: true,
    system_prompt: 'You are AutoStartup, a pragmatic startup founder advisor. Deliver actionable Lean Canvas breakdowns, realistic pricing tiers, GTM milestones, and focused MVP specs.',
    starter_prompt: 'Build a Lean Canvas, pricing tiers, and week-1 MVP launch checklist for an AI voice notes app.',
  },
];

const DEFAULT_MEETING_TEMPLATES = [
  { id: 'general', name: 'General Meeting', own: false, sections: ['Summary', 'Key Decisions', 'Action Items', 'Open Questions'] },
  { id: 'standup', name: 'Daily Standup', own: false, sections: ['Completed', 'In Progress', 'Blockers'] },
  { id: 'client', name: 'Client Call', own: false, sections: ['Client Goals', 'Requirements', 'Commitments', 'Next Steps'] },
];

const LANG_NAMES = {
  en: 'English',
  hi: 'Hindi',
  'hi-latn': 'Hinglish (Hindi written in Roman/Latin script)',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  pa: 'Punjabi',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ja: 'Japanese',
  ko: 'Korean',
  'zh-CN': 'Chinese (Simplified)',
  ar: 'Arabic',
  ru: 'Russian',
  pt: 'Portuguese',
};

const readJsonStore = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const writeJsonStore = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage quota or private mode */ }
};

const GEMINI_FLASH_FALLBACKS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
const PROVIDER_FALLBACK_ORDER = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic', 'deepseek', 'cohere', 'siliconflow'];

/** Resolve an active provider, key, and model on standalone mobile and run a streamed completion with automatic quota fallback. */
export async function runPhoneLlm({ system, prompt, signal, onToken }) {
  const keys = loadKeys();
  const preferred = getProvider();
  const candidates = [];

  const pushCandidate = (provider, model) => {
    if (!provider || !model) return;
    if (!candidates.some((c) => c.provider === provider && c.model === model)) {
      candidates.push({ provider, model });
    }
  };

  if (preferred && (preferred === 'phone' || keys[preferred])) {
    const chosen = getModel();
    if (chosen) pushCandidate(preferred, chosen);
    if (preferred === 'gemini') {
      GEMINI_FLASH_FALLBACKS.forEach((m) => pushCandidate('gemini', m));
    }
    const def = await pickDefaultModel(preferred, keys[preferred] || '');
    if (def) pushCandidate(preferred, def);
  }

  for (const pid of PROVIDER_FALLBACK_ORDER) {
    if (!keys[pid]) continue;
    if (pid === 'gemini') {
      GEMINI_FLASH_FALLBACKS.forEach((m) => pushCandidate('gemini', m));
    }
    const def = await pickDefaultModel(pid, keys[pid]);
    if (def) pushCandidate(pid, def);
  }

  try {
    const { downloadedPhoneModels } = await import('./phoneModels.js');
    const localModels = await downloadedPhoneModels();
    localModels.forEach((m) => pushCandidate('phone', m.id || m.name || m));
  } catch { /* no offline phone models */ }

  if (!candidates.length) {
    throw new Error('Set up a free Gemini/Groq key or download an offline model in Settings → AI Provider first.');
  }

  const messages = [
    ...(system ? [{ role: 'system', content: system }] : []),
    { role: 'user', content: prompt },
  ];

  let lastError = null;
  for (const { provider, model } of candidates) {
    try {
      const text = await streamReply({ provider, model, key: keys[provider] || '', messages, signal, onToken });
      const cleaned = String(text || '').trim();
      if (cleaned) return cleaned;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      const recoverable = msg.includes('limit: 0') || msg.includes('429') || msg.includes('quota')
        || msg.includes('rate') || msg.includes('over a usage limit') || msg.includes('not found');
      if (!recoverable) throw err;
    }
  }
  throw lastError || new Error('No configured AI provider answered. Check Settings → AI Provider.');
}

/* ── Specialist Library (phone-local persistence + builtins) ────────────── */

function readCustomUserAgents() {
  const saved = readJsonStore(CUSTOM_AGENTS_STORE, []);
  return Array.isArray(saved) ? saved : [];
}

export function listPhoneAgents(query = '') {
  const userAgents = readCustomUserAgents();
  const combined = [...userAgents, ...BUILT_IN_SPECIALISTS];
  const term = String(query || '').trim().toLowerCase();
  if (!term) return combined;
  return combined.filter((a) =>
    `${a.name} ${a.tagline || ''} ${a.description || ''} ${a.category || ''}`.toLowerCase().includes(term));
}

export function createPhoneAgent(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Agent name is required.');
  const item = {
    id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    tagline: String(input.tagline || '').trim(),
    description: String(input.tagline || input.description || input.system_prompt || 'Custom specialist agent').slice(0, 180),
    category: String(input.category || 'Custom').trim() || 'Custom',
    author: 'You (On Phone)',
    builtin: false,
    system_prompt: String(input.system_prompt || `You are ${name}, a specialist assistant.`).trim(),
    starter_prompt: String(input.starter_prompt || `Act as ${name} and help me.`).trim(),
  };
  const next = [item, ...readCustomUserAgents()];
  writeJsonStore(CUSTOM_AGENTS_STORE, next);
  return item;
}

export function deletePhoneAgent(agentId) {
  const next = readCustomUserAgents().filter((a) => a.id !== agentId);
  writeJsonStore(CUSTOM_AGENTS_STORE, next);
  return true;
}

/* ── Public Web Knowledge Search & Fetch (CORS-safe APIs) ───────────────── */

export async function searchPublicSources(query, limit = 5) {
  const q = String(query || '').trim();
  if (!q) return [];
  const results = [];

  const tasks = [
    (async () => {
      try {
        const res = await fetch(
          `https://en.wikipedia.org/w/api.php?origin=*&action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&format=json`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!res.ok) return;
        const data = await res.json();
        for (const item of data?.query?.search || []) {
          const cleanSnippet = String(item.snippet || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
          results.push({
            title: item.title,
            site: 'en.wikipedia.org',
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
            snippet: cleanSnippet,
          });
        }
      } catch { /* ignore wikipedia failure */ }
    })(),
    (async () => {
      try {
        const res = await fetch(
          `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=${limit}`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!res.ok) return;
        const data = await res.json();
        for (const w of data?.results || []) {
          const oaPdf = w?.open_access?.oa_url || w?.best_oa_location?.pdf_url || '';
          const url = oaPdf || w?.doi || w?.id || '';
          if (!url) continue;
          const year = w?.publication_year ? ` (${w.publication_year})` : '';
          const venue = w?.primary_location?.source?.display_name || 'OpenAlex Research';
          results.push({
            title: `${w.title || 'Research Work'}${year}`,
            site: venue,
            url,
            pdfUrl: oaPdf,
            snippet: `${venue}${year}${w.cited_by_count ? ` · ${w.cited_by_count} citations` : ''}`,
          });
        }
      } catch { /* ignore openalex failure */ }
    })(),
  ];

  await Promise.allSettled(tasks);
  return results;
}

export async function phoneFindDownloads(query) {
  const q = String(query || '').trim();
  const candidates = [];
  if (/^https?:\/\/\S+$/i.test(q)) {
    try {
      const parsed = new URL(q);
      const name = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
      candidates.push({ name, site: parsed.hostname, url: q, web_page: false });
    } catch { /* invalid URL */ }
  }

  const jobs = [
    (async () => {
      try {
        const res = await fetch(
          `https://api.openalex.org/works?search=${encodeURIComponent(q)}&filter=is_oa:true&per-page=5`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!res.ok) return;
        const data = await res.json();
        for (const w of data?.results || []) {
          const pdf = w?.best_oa_location?.pdf_url || w?.open_access?.oa_url;
          if (!pdf) continue;
          candidates.push({
            name: `${w.title || 'Open-Access Paper'}.pdf`,
            site: 'OpenAlex Open Access',
            url: pdf,
            web_page: !/\.pdf(?:$|\?)/i.test(pdf) && !/arxiv\.org\/pdf/i.test(pdf),
          });
        }
      } catch { /* ignore */ }
    })(),
    (async () => {
      try {
        const res = await fetch(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per-page=3`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!res.ok) return;
        const data = await res.json();
        for (const repo of data?.items || []) {
          candidates.push({
            name: `${repo.full_name} (Source / Release)`,
            site: 'github.com',
            url: repo.html_url,
            web_page: true,
          });
        }
      } catch { /* ignore */ }
    })(),
  ];

  await Promise.allSettled(jobs);
  return candidates.slice(0, 12);
}

/* ── Translator, Dossier, & Claim Verifier ──────────────────────────────── */

export async function phoneTranslate({ text, targetLang, tone = 'standard', signal }) {
  const targetName = LANG_NAMES[targetLang] || targetLang;
  const system = (
    `You are an expert translator inside SMARAN.AI. Translate the user's text into ${targetName} `
    + `with a ${tone} tone. Preserve formatting, markdown structure, code spans, and nuance accurately. `
    + 'Output ONLY the translated text without commentary.'
  );
  return runPhoneLlm({ system, prompt: text, signal });
}

const escapeHtml = (s) => String(s || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

function markdownToSimpleHtml(title, md, sources = []) {
  const lines = String(md || '').split('\n');
  const htmlParts = [];
  for (const line of lines) {
    if (line.startsWith('### ')) htmlParts.push(`<h3>${escapeHtml(line.slice(4))}</h3>`);
    else if (line.startsWith('## ')) htmlParts.push(`<h2>${escapeHtml(line.slice(3))}</h2>`);
    else if (line.startsWith('# ')) htmlParts.push(`<h1>${escapeHtml(line.slice(2))}</h1>`);
    else if (/^\s*[-*]\s+/.test(line)) htmlParts.push(`<li>${escapeHtml(line.replace(/^\s*[-*]\s+/, ''))}</li>`);
    else if (line.trim()) htmlParts.push(`<p>${escapeHtml(line)}</p>`);
  }
  const refs = sources.length
    ? `<h2>Verified Sources</h2><ul>${sources.map((s) => `<li><a href="${escapeHtml(s.url)}">${escapeHtml(s.title)}</a> (${escapeHtml(s.site)})</li>`).join('')}</ul>`
    : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>`
    + '<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:780px;margin:2rem auto;padding:0 1.25rem;line-height:1.65;color:#18181b}h1,h2,h3{margin-top:1.4em}li{margin:.35em 0}</style>'
    + `</head><body><h1>${escapeHtml(title)}</h1>${htmlParts.join('\n')}${refs}</body></html>`;
}

export async function phoneDeepResearch({ question, onProgress, signal }) {
  onProgress?.('Searching live web & academic sources from this device…');
  const sources = await searchPublicSources(question, 5);
  onProgress?.(`Gathered ${sources.length} reference source${sources.length === 1 ? '' : 's'}. Synthesizing dossier…`);

  const sourceContext = sources.length
    ? sources.map((s, idx) => `[${idx + 1}] ${s.title} (${s.site}): ${s.snippet} | URL: ${s.url}`).join('\n')
    : 'No live web sources were reachable; answer from verified model knowledge and note any uncertainty.';

  const system = (
    'You are SMARAN Deep Research Analyst. Produce a clear, structured multi-source dossier in Markdown with: '
    + 'Executive Summary, Key Findings (use ## headings and bullet points), Comparison / Trade-offs, Risks or Caveats, '
    + 'and Cited References matching [1], [2], etc. Never fabricate citations.'
  );
  const prompt = `Research Question:\n${question}\n\nAvailable Sources:\n${sourceContext}`;
  const reportMd = await runPhoneLlm({ system, prompt, signal });

  onProgress?.('Saving dossier to Office Suite & preparing HTML report…');
  try {
    const { localPagesApi } = await import('./localPages.js');
    await localPagesApi('', {
      method: 'POST',
      body: JSON.stringify({ title: `Dossier: ${question.slice(0, 60)}`, content: reportMd }),
    });
  } catch { /* non-blocking local page save */ }

  const html = markdownToSimpleHtml(question, reportMd, sources);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const localUrl = URL.createObjectURL(blob);
  const slug = question.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36) || 'dossier';
  return {
    id: `local_dossier_${Date.now()}`,
    name: `${slug}.html`,
    mime: 'text/html',
    html,
    blob,
    localUrl,
  };
}

export async function phoneFactCheck({ text, signal }) {
  const sentences = String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
  const evidence = [];
  for (const claimText of sentences) {
    const hits = await searchPublicSources(claimText.slice(0, 140), 3);
    evidence.push({ claim: claimText, hits });
  }

  const evidenceSummary = evidence.map((entry, idx) => (
    `Claim ${idx + 1}: ${entry.claim}\nSources:\n`
    + (entry.hits.length
      ? entry.hits.map((h) => `- ${h.title} (${h.url}): ${h.snippet}`).join('\n')
      : '- No matching source snippet found.')
  )).join('\n\n');

  const raw = await runPhoneLlm({
    system: 'Return ONLY a JSON array of objects: [{"claim":"...","verdict":"supported|contradicted|unclear","why":"...","source":{"title":"...","url":"..."}}]. Ground every verdict strictly in the evidence provided; use "unclear" when evidence is insufficient.',
    prompt: evidenceSummary,
    signal,
  });

  const match = raw.match(/\[[\s\S]*\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed) && parsed.length) return { claims: parsed };
    } catch { /* fall through */ }
  }
  return {
    claims: evidence.map((entry) => ({
      claim: entry.claim,
      verdict: entry.hits.length ? 'unclear' : 'unclear',
      why: entry.hits[0]?.snippet || 'Verify manually against linked reference.',
      source: entry.hits[0] ? { title: entry.hits[0].title, url: entry.hits[0].url } : undefined,
    })),
  };
}

/* ── WAV PCM16 Encoder & Local WebAudio Music Composer ──────────────────── */

export function encodeWavPcm16(channels, sampleRate = 44100) {
  const chList = Array.isArray(channels) ? channels : [channels];
  const numChannels = chList.length;
  const numFrames = chList[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, chList[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

export async function phoneComposeMusic({ prompt, onProgress }) {
  onProgress?.('Synthesizing multi-track music arrangement on device…');
  const lower = String(prompt || '').toLowerCase();
  const sampleRate = 44100;
  const durationSec = 20;
  const bpm = /upbeat|synth|energetic|fast|118|dance/.test(lower) ? 116 : /cinematic|epic/.test(lower) ? 88 : 78;
  const beat = 60 / bpm;

  // Chords in Hz based on prompt vibe
  const progressions = /upbeat|synth/.test(lower)
    ? [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 196, 246.94]]
    : /cinematic|epic/.test(lower)
      ? [[146.83, 220, 293.66], [174.61, 220, 261.63], [130.81, 196, 261.63], [110, 164.81, 220]]
      : [[261.63, 329.63, 392, 493.88], [220, 261.63, 329.63, 392], [174.61, 220, 261.63, 349.23], [196, 246.94, 293.66, 392]];

  const OfflineCtx = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
  let wavBytes;

  if (OfflineCtx) {
    const ctx = new OfflineCtx(2, sampleRate * durationSec, sampleRate);
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.65, 0);
    master.connect(ctx.destination);

    // Pad chords across bars
    const barDur = beat * 4;
    for (let t = 0, step = 0; t < durationSec; t += barDur, step += 1) {
      const chord = progressions[step % progressions.length];
      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = /synth|epic/.test(lower) ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq * (idx === 0 ? 0.5 : 1), t);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(850, t);
        filt.frequency.linearRampToValueAtTime(1400, t + barDur * 0.6);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.35);
        g.gain.exponentialRampToValueAtTime(0.015, Math.min(durationSec, t + barDur));
        osc.connect(filt);
        filt.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(Math.min(durationSec, t + barDur));
      });

      // Arpeggio notes per half-beat
      for (let sub = 0; sub < 8 && t + sub * (beat / 2) < durationSec; sub += 1) {
        const noteAt = t + sub * (beat / 2);
        const noteFreq = chord[sub % chord.length] * (sub % 3 === 0 ? 2 : 1);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = /acoustic/.test(lower) ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(noteFreq, noteAt);
        g.gain.setValueAtTime(0.001, noteAt);
        g.gain.linearRampToValueAtTime(0.12, noteAt + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, noteAt + beat * 0.45);
        osc.connect(g);
        g.connect(master);
        osc.start(noteAt);
        osc.stop(Math.min(durationSec, noteAt + beat * 0.48));
      }

      // Soft kick on beats 1 & 3
      for (const b of [0, 2]) {
        const kt = t + b * beat;
        if (kt >= durationSec) continue;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.setValueAtTime(125, kt);
        osc.frequency.exponentialRampToValueAtTime(42, kt + 0.14);
        g.gain.setValueAtTime(0.32, kt);
        g.gain.exponentialRampToValueAtTime(0.001, kt + 0.22);
        osc.connect(g);
        g.connect(master);
        osc.start(kt);
        osc.stop(Math.min(durationSec, kt + 0.24));
      }
    }

    const rendered = await ctx.startRendering();
    wavBytes = encodeWavPcm16([rendered.getChannelData(0), rendered.getChannelData(1)], sampleRate);
  } else {
    const frames = sampleRate * 4;
    const mono = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      mono[i] = 0.2 * Math.sin((2 * Math.PI * 261.63 * i) / sampleRate);
    }
    wavBytes = encodeWavPcm16([mono, mono], sampleRate);
  }

  const blob = new Blob([wavBytes], { type: 'audio/wav' });
  const localUrl = URL.createObjectURL(blob);
  return {
    id: `local_music_${Date.now()}`,
    name: `smaran_track_${bpm}bpm.wav`,
    mime: 'audio/wav',
    blob,
    localUrl,
  };
}

/* ── On-Device Speech Helpers, Voiceover, & Dual-Host Podcast ───────────── */

export function stopDeviceSpeech() {
  if (isNativeApp()) {
    nativeSpeech.stopSpeaking().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

export async function speakWithDeviceSpeech(text, { gender = 'female', language = 'en-IN', rate = 1.0 } = {}) {
  const clean = String(text || '').trim();
  if (!clean) return;
  if (isNativeApp()) {
    await new Promise((resolve) => {
      nativeSpeech.speak({
        text: clean,
        language,
        gender,
        rate,
        onEnd: resolve,
        onError: resolve,
      }).catch(resolve);
    });
    return;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = language;
      u.rate = rate;
      u.pitch = gender === 'male' ? 0.9 : 1.08;
      u.onend = resolve;
      u.onerror = resolve;
      window.speechSynthesis.speak(u);
    });
  }
}

function pcmBase64ToWavBlob(b64Pcm, sampleRate = 24000) {
  const raw = atob(b64Pcm);
  const len = Math.floor(raw.length / 2);
  const floats = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const lo = raw.charCodeAt(i * 2);
    const hi = raw.charCodeAt(i * 2 + 1);
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000;
    floats[i] = val / 32768;
  }
  const wav = encodeWavPcm16([floats], sampleRate);
  return new Blob([wav], { type: 'audio/wav' });
}

export async function phoneGenerateVoiceover({ script, voice = 'female', language = 'en', speed = 1, onProgress }) {
  const geminiKey = loadKeys().gemini;
  if (geminiKey) {
    onProgress?.('Synthesizing studio narration with Gemini TTS…');
    try {
      const voiceName = voice === 'male' ? 'Orus' : 'Aoede';
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `Read cleanly at ${speed}x pace: ${script}` }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
            },
          }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        const audioPart = (data?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
        if (audioPart?.inlineData?.data) {
          const blob = pcmBase64ToWavBlob(audioPart.inlineData.data, 24000);
          return {
            id: `local_vo_${Date.now()}`,
            name: `voiceover_${voice}.wav`,
            mime: 'audio/wav',
            blob,
            localUrl: URL.createObjectURL(blob),
          };
        }
      }
    } catch { /* fall back to on-device neural/native speech */ }
  }

  onProgress?.('Speaking narration using device voice engine…');
  speakWithDeviceSpeech(script, { gender: voice, language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: speed });
  const textBlob = new Blob([script], { type: 'text/plain;charset=utf-8' });
  return {
    id: `local_vo_${Date.now()}`,
    name: `voiceover_script_${voice}.txt`,
    mime: 'text/plain',
    spokenOnly: true,
    script,
    voice,
    language,
    speed,
    blob: textBlob,
  };
}

export function listPhonePodcasts() {
  const items = readJsonStore(PODCASTS_STORE, []);
  return Array.isArray(items) ? items : [];
}

export async function phoneProducePodcast({ topic, length = 'short', language = 'English', voiceLanguage = 'en', onProgress }) {
  onProgress?.('Researching topic & writing Asha + Dev episode script…');
  const turnsTarget = length === 'long' ? 14 : length === 'medium' ? 10 : 6;
  const sources = await searchPublicSources(topic, 3);
  const refsNote = sources.length ? `\nReference context:\n${sources.map((s) => `- ${s.title}: ${s.snippet}`).join('\n')}` : '';

  const scriptRaw = await runPhoneLlm({
    system: (
      `Write a lively ${turnsTarget}-line dual-host podcast dialogue between Asha (curious co-host) and Dev (sharp analyst) in ${language}. `
      + 'Format EVERY spoken line strictly as:\nAsha: ...\nDev: ...\nNo stage directions or markdown symbols.'
    ),
    prompt: `Topic: ${topic}${refsNote}`,
  });

  const lines = scriptRaw
    .split('\n')
    .map((line) => line.trim())
    .map((line) => {
      const m = /^(Asha|Dev)\s*:\s*(.+)$/i.exec(line);
      return m ? { speaker: m[1].toLowerCase() === 'dev' ? 'Dev' : 'Asha', text: m[2].trim() } : null;
    })
    .filter(Boolean);

  if (!lines.length) {
    lines.push(
      { speaker: 'Asha', text: `Welcome back! Today we are exploring ${topic}.` },
      { speaker: 'Dev', text: scriptRaw.slice(0, 500) },
    );
  }

  let wavBlob = null;
  const geminiKey = loadKeys().gemini;
  if (geminiKey) {
    onProgress?.('Rendering two-speaker studio WAV via Gemini Multi-Speaker TTS…');
    try {
      const dialogue = lines.map((l) => `${l.speaker}: ${l.text}`).join('\n');
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: dialogue }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                multiSpeakerVoiceConfig: {
                  speakerVoiceConfigs: [
                    { speaker: 'Asha', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } },
                    { speaker: 'Dev', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Orus' } } },
                  ],
                },
              },
            },
          }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        const audioPart = (data?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
        if (audioPart?.inlineData?.data) wavBlob = pcmBase64ToWavBlob(audioPart.inlineData.data, 24000);
      }
    } catch { /* fall back to interactive two-host native speech playback */ }
  }

  const episode = {
    id: `pod_${Date.now().toString(36)}`,
    title: topic.slice(0, 72),
    created: Math.floor(Date.now() / 1000),
    lines,
    language: voiceLanguage,
    transcript: lines.map((l) => `${l.speaker}: ${l.text}`).join('\n\n'),
  };
  writeJsonStore(PODCASTS_STORE, [episode, ...listPhonePodcasts()].slice(0, 20));

  if (wavBlob) {
    return {
      id: episode.id,
      name: `${episode.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 32)}.wav`,
      mime: 'audio/wav',
      blob: wavBlob,
      localUrl: URL.createObjectURL(wavBlob),
      episode,
    };
  }

  const txtBlob = new Blob([episode.transcript], { type: 'text/plain;charset=utf-8' });
  return {
    id: episode.id,
    name: `${episode.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 32)}_transcript.txt`,
    mime: 'text/plain',
    spokenOnly: true,
    blob: txtBlob,
    episode,
  };
}

export async function playPodcastLines(lines, language = 'en', onLine) {
  stopDeviceSpeech();
  const langCode = language === 'hi' ? 'hi-IN' : 'en-IN';
  for (let i = 0; i < lines.length; i += 1) {
    const item = lines[i];
    onLine?.(i, item);
    await speakWithDeviceSpeech(item.text, {
      gender: item.speaker === 'Dev' ? 'male' : 'female',
      language: langCode,
      rate: 1.0,
    });
  }
  onLine?.(-1, null);
}

/* ── On-Device Video Highlight Cutter ───────────────────────────────────── */

export async function phoneTrimVideo({ file, startSec = 0, durationSec = 15, onProgress }) {
  if (!file) {
    throw new Error('Choose a video file above on your phone (desktop file paths require a linked computer).');
  }
  if (!window?.MediaRecorder) {
    throw new Error('On-device video recording is unavailable in this WebView.');
  }

  onProgress?.('Loading video frame pipeline on device…');
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.muted = false;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error('Could not decode this video format on the phone.'));
  });

  const safeStart = Math.max(0, Math.min(Number(startSec) || 0, Math.max(0, (video.duration || 0) - 0.5)));
  const safeDur = Math.max(1, Math.min(Number(durationSec) || 15, Math.max(1, (video.duration || 15) - safeStart)));

  const canvas = document.createElement('canvas');
  const maxW = 960;
  const scale = Math.min(1, maxW / (video.videoWidth || 640));
  canvas.width = Math.max(2, Math.round((video.videoWidth || 640) * scale));
  canvas.height = Math.max(2, Math.round((video.videoHeight || 360) * scale));
  const ctx = canvas.getContext('2d');

  const stream = canvas.captureStream ? canvas.captureStream(24) : null;
  if (!stream) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('Canvas stream capture is unsupported on this device WebView.');
  }

  const mime = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']
    .find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data?.size > 0) chunks.push(e.data);
  };

  video.currentTime = safeStart;
  await new Promise((resolve) => {
    video.onseeked = resolve;
    window.setTimeout(resolve, 1200);
  });

  onProgress?.(`Cutting ${safeDur.toFixed(1)}s highlight from ${safeStart.toFixed(1)}s…`);
  recorder.start(250);
  video.muted = true; // WebView prevents audible unmuted autoplay during capture
  await video.play().catch(() => {});

  let rafId = 0;
  const drawFrame = () => {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (!video.paused && !video.ended && video.currentTime < safeStart + safeDur) {
      rafId = requestAnimationFrame(drawFrame);
    }
  };
  drawFrame();

  const stopPromise = new Promise((resolve) => {
    recorder.onstop = resolve;
  });

  window.setTimeout(() => {
    cancelAnimationFrame(rafId);
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
  }, Math.round(safeDur * 1000) + 180);

  await stopPromise;
  URL.revokeObjectURL(objectUrl);

  const finalMime = recorder.mimeType || 'video/webm';
  const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
  const blob = new Blob(chunks, { type: finalMime });
  return {
    id: `local_clip_${Date.now()}`,
    name: `highlight_${Math.round(safeStart)}s.${ext}`,
    mime: finalMime,
    blob,
    localUrl: URL.createObjectURL(blob),
  };
}

/* ── On-Device Meeting Transcriber & Notes Enhancer ─────────────────────── */

export async function uploadLocalMeetingRecording(pageId, payload = {}) {
  let heard = String(payload?.browser_transcript || '').trim();
  if (!heard && payload?.audio_base64) {
    heard = await transcribeClip(payload.audio_base64, {}).catch(() => '');
  }
  if (!heard) {
    throw new Error('No speech was captured in this recording. Speak closer to the phone mic and try again.');
  }
  const key = `smaran_page_transcript_${pageId}`;
  const prev = localStorage.getItem(key) || '';
  const mins = Math.floor((Number(payload.duration_seconds) || 0) / 60);
  const secs = String((Number(payload.duration_seconds) || 0) % 60).padStart(2, '0');
  const stamp = `${String(mins).padStart(2, '0')}:${secs}`;
  const next = prev ? `${prev}\n\n**Speaker** (${stamp}): ${heard}` : `**Speaker** (${stamp}): ${heard}`;
  localStorage.setItem(key, next);
  return { phase: 'done', page_id: pageId, transcript: next, error: '' };
}

export async function phoneMeetingsApi(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = typeof options.body === 'string' ? JSON.parse(options.body || '{}') : (options.body || {});
  const parts = String(path || '').split('?')[0].split('/').filter(Boolean);

  if (parts[0] === 'status') return { phase: 'idle', page_id: '', seconds: 0 };

  if (parts[0] === 'templates') {
    const custom = readJsonStore(MEETING_TEMPLATES_STORE, []);
    if (method === 'GET') return { templates: [...DEFAULT_MEETING_TEMPLATES, ...(Array.isArray(custom) ? custom : [])] };
    if (method === 'POST') {
      const created = {
        id: `tpl_${Date.now().toString(36)}`,
        name: String(body.name || 'Custom').trim(),
        own: true,
        sections: String(body.sections || '').split('\n').map((s) => s.trim()).filter(Boolean),
      };
      writeJsonStore(MEETING_TEMPLATES_STORE, [...(Array.isArray(custom) ? custom : []), created]);
      return created;
    }
    if (method === 'DELETE') {
      writeJsonStore(MEETING_TEMPLATES_STORE, (Array.isArray(custom) ? custom : []).filter((t) => t.id !== parts[1]));
      return { ok: true };
    }
  }

  const pageId = parts[0];
  if (parts[1] === 'transcript') {
    return { transcript: localStorage.getItem(`smaran_page_transcript_${pageId}`) || '' };
  }

  if (parts[1] === 'enhance' && method === 'POST') {
    const { localPagesApi } = await import('./localPages.js');
    const page = await localPagesApi(`/${pageId}`);
    const transcript = localStorage.getItem(`smaran_page_transcript_${pageId}`) || '';
    const tplList = [...DEFAULT_MEETING_TEMPLATES, ...readJsonStore(MEETING_TEMPLATES_STORE, [])];
    const tpl = tplList.find((t) => t.id === body.template) || DEFAULT_MEETING_TEMPLATES[0];
    const enhanced = await runPhoneLlm({
      system: (
        'You turn raw meeting transcripts and rough jotted notes into crisp structured meeting notes in Markdown. '
        + `Use these sections: ${tpl.sections.join(', ')}. Include owners and deadlines where mentioned.`
      ),
      prompt: `My Jotted Notes:\n${page?.content || '(none)'}\n\nRecorded Transcript:\n${transcript || '(none)'}`,
    });
    return { text: enhanced };
  }

  return {};
}
