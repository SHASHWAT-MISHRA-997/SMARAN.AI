import React, { useState, useEffect, useRef } from 'react';
import { isChatProvider, parseCloudModel } from '../utils/providerKinds';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import GenerationProgress, { htmlProgress } from './GenerationProgress';
import { takeStudioPrompt } from '../utils/studioHandoff';
import { Sparkles, Plus, Code2, ArrowUp, FileText, Smartphone, Presentation, LayoutGrid, Film, Monitor, User, Box, Search, Mail, Palette, BookOpen, ChevronDown, X, Check, RefreshCw, ArrowRight } from 'lucide-react';
import { withImageFallback, withMatchingPhotos } from '../utils/designImages';

// One photo per alt text from Openverse (backend app/design_photos.py).
const fetchPhotos = (alts, topic = '') => fetchWithAuth(`${API_BASE}/api/design/photos`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ alts, topic }),
}).then((r) => (r.ok ? r.json() : { photos: [] })).then((d) => d.photos || []);
import { haptic } from '../utils/haptics';

export const DESIGN_SYSTEMS = [
  {
    id: 'modernist',
    name: 'Modernist',
    description: 'Bold typography, high contrast, clean architectural grid layout',
    colors: ['#000000', '#ffffff', '#2563eb', '#f3f4f6'],
    font: 'Inter / Helvetica',
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Neon',
    description: 'Dark backgrounds, electric cyan & magenta accents, glowing borders',
    colors: ['#09090e', '#00f3ff', '#ff0055', '#ffe600'],
    font: 'JetBrains Mono / Space Grotesk',
  },
  {
    id: 'minimal',
    name: 'Minimal Clean',
    description: 'Understated elegance, generous whitespace, whisper-thin borders',
    colors: ['#ffffff', '#18181b', '#71717a', '#f4f4f5'],
    font: 'Geist / SF Pro',
  },
  {
    id: 'nordic',
    name: 'Nordic SaaS',
    description: 'Soft slate tones, rounded corners, modern Scandinavian app aesthetic',
    colors: ['#0f172a', '#38bdf8', '#818cf8', '#f8fafc'],
    font: 'Outfit / Plus Jakarta Sans',
  },
  {
    id: 'glassmorphism',
    name: 'Glassmorphism',
    description: 'Frosted blur overlays, translucent panels, luminous gradient depth',
    colors: ['rgba(255,255,255,0.1)', '#6366f1', '#ec4899', '#0f172a'],
    font: 'Inter / Urbanist',
  },
  {
    id: 'neobrutalism',
    name: 'Neo-Brutalism',
    description: 'High-saturation pops, thick black outlines, raw drop shadows',
    colors: ['#ffde59', '#ff5757', '#000000', '#ffffff'],
    font: 'Cabinet Grotesk / Lexend',
  },
  {
    id: 'synthwave',
    name: 'Retro Synthwave',
    description: 'Neon sunset gradients, wireframe horizon, 80s arcade vibe',
    colors: ['#2e0854', '#f72585', '#7209b7', '#4cc9f0'],
    font: 'Orbitron / Exo 2',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Dark',
    description: 'Pure deep black, minimal slate tones, razor-sharp focus',
    colors: ['#000000', '#121212', '#27272a', '#fafafa'],
    font: 'Inter / Roboto Mono',
  },
];

export const DESIGN_TEMPLATES = [
  {
    id: 'blank',
    name: 'Blank Canvas',
    category: 'General',
    icon: FileText,
    prompt: 'Create a clean, bespoke web design from scratch with semantic structure, responsive grid, and modern typography.',
  },
  {
    id: 'mobile_app',
    name: 'Mobile App UI',
    category: 'Mobile',
    icon: Smartphone,
    prompt: 'Design an intuitive mobile application UI with bottom navigation, responsive cards, touch gestures, and fluid micro-interactions.',
  },
  {
    id: 'slides',
    name: 'Interactive Slides',
    category: 'Presentation',
    icon: Presentation,
    prompt: 'Create an interactive presentation slide deck with high-impact visuals, speaker notes, keyboard navigation, and smooth transitions.',
  },
  {
    id: 'document',
    name: 'Technical Document',
    category: 'Docs',
    icon: FileText,
    prompt: 'Format a publication-grade technical document with structured headings, callout alerts, code snippets, and interactive table of contents.',
  },
  {
    id: 'wireframe',
    name: 'UX Wireframe',
    category: 'Design',
    icon: LayoutGrid,
    prompt: 'Construct a low-fidelity wireframe layout mapping user flows, content hierarchy, component states, and key calls-to-action.',
  },
  {
    id: 'animation',
    name: 'CSS Animation',
    category: 'Visuals',
    icon: Film,
    prompt: 'Build dynamic CSS and SVG micro-animations with staggered keyframes, physics-based springs, and responsive interaction states.',
  },
  {
    id: 'ui_mockups',
    name: 'Dashboard Mockup',
    category: 'Web',
    icon: Monitor,
    prompt: 'Generate a realistic interactive analytics dashboard featuring metrics cards, real-time chart canvas, filter bars, and data tables.',
  },
  {
    id: 'resume',
    name: 'Executive Résumé',
    category: 'Docs',
    icon: User,
    prompt: 'Design a modern executive resume with timeline milestones, skill proficiency meters, publication links, and crisp typography.',
  },
  {
    id: '3d_object',
    name: '3D Interactive Viewport',
    category: 'Visuals',
    icon: Box,
    prompt: 'Implement a Three.js interactive 3D viewport displaying a rendered geometry with orbit controls, ambient lighting, and texture maps.',
  },
  {
    id: 'research',
    name: 'Research Paper',
    category: 'Docs',
    icon: Search,
    prompt: 'Synthesize a deep-dive research paper layout with executive summary, methodology breakdown, comparative data tables, and formal citations.',
  },
  {
    id: 'html_email',
    name: 'HTML Email Bulletin',
    category: 'Marketing',
    icon: Mail,
    prompt: 'Code a responsive, cross-client HTML email template with bulletin hero, CTA buttons, card grid, and bulletproof table formatting.',
  },
  {
    id: 'typography',
    name: 'Design Token System',
    category: 'Design',
    icon: Palette,
    prompt: 'Curate a cohesive design token system specifying primary/accent palettes, WCAG AAA contrast scales, typography ladder, and spacing tokens.',
  },
];

/* The models this machine can really reach, discovered at runtime.
 *
 * This list used to be six fixed entries - SMARAN Core (Llama 3.1), Claude 3.5
 * Sonnet, GPT-4o, Omni, Gemini 1.5 Pro, Director AI - and none of them was a
 * model id anything would recognise. `model` is matched only against installed
 * local models, so every one of those fell through to automatic routing:
 * picking Claude and picking GPT-4o produced the same request and the same
 * engine answered both. The picker changed nothing it claimed to change.
 *
 * Cloud models are not selected through `model` at all; they need
 * cloud_provider, cloud_model and the key, which is why naming one there could
 * never have worked. Local models come from the Ollama engine, cloud models
 * from the providers that actually have a key saved.
 */
/* Only a provider's own live list is offered: a guessed list named models
   (gemini-1.5-flash, llama3.1-70b) the providers no longer serve. */

/* Embedding models answer nothing; offering one as a design engine would give
   a picker entry that always fails. */
const EMBEDDING_HINTS = ['embed', 'bge-', 'gte-'];

/* The saved key for a provider, read at send time rather than held in state,
   so a key added in Settings mid-session is picked up without a reload. */
function cloudKeyFor(provider) {
  try {
    return (JSON.parse(localStorage.getItem('sm_cloud_api_keys') || '{}'))[provider] || '';
  } catch {
    return '';
  }
}

/* A provider's live list is alphabetical and full of things that cannot write
   a page - Gemini returned 44, led by "antigravity-preview" and
   "deep-research". Keep models that write text, general ones first. */
const NOT_FOR_PAGES = /(embed|tts|audio|image|imagen|veo|vision-only|computer-use|research|aqa|live|robotics|learnlm|guard|whisper|moderation)/i;
export function rankCloudModels(list) {
  const usable = list.filter((m) => !NOT_FOR_PAGES.test(m));
  const score = (m) => {
    const id = m.toLowerCase();
    let s = 0;
    if (/preview|exp|experimental/.test(id)) s += 50;           // stable before previews
    if (/flash/.test(id)) s -= 20;                               // fast, good at HTML
    if (/pro|70b|large|sonnet|gpt-4/.test(id)) s -= 10;
    if (/lite|mini|nano|8b|1b|3b/.test(id)) s += 5;
    const version = parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    return s - Math.min(version, 9);                             // newer first
  };
  return (usable.length ? usable : list).slice().sort((a, b) => score(a) - score(b));
}

async function discoverModels() {
  const models = [];

  // 1. Installed Local Engine (Ollama / vLLM)
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/models/engine`);
    if (res.ok) {
      const engine = await res.json();
      (engine.models || [])
        .filter((id) => !EMBEDDING_HINTS.some((hint) => id.toLowerCase().includes(hint)))
        .forEach((id) => models.push({
          id,
          name: id,
          desc: 'Installed locally · served by Ollama',
          local: true,
        }));
    }
  } catch { /* no local engine */ }

  /* 2. Hugging Face weights downloaded through the Model Matrix are not
     listed: Ollama cannot serve them, so picking one always ended in "No live
     AI model returned a response". */

  // 3a. The backend's own ranking for designing a page (/api/cloud/ranked-
  //     models): only models that write text, from providers that answer.
  //     Every id each provider lists was offered before - voices, OCR,
  //     embeddings, safety filters, retired models - and providers with no
  //     credit. The keys never reach the page.
  let backendRanked = false;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/cloud/ranked-models?task=design`);
    if (res.ok) {
      backendRanked = true;
      ((await res.json()).models || []).slice(0, 16).forEach(({ provider, model }) => {
        const id = `cloud:${provider}:${model}`;
        if (!models.some((x) => x.id === id)) {
          models.push({ id, name: `${model} (${provider.toUpperCase()})`, desc: `Cloud API · ${provider.toUpperCase()} · key saved in Settings`, provider, model });
        }
      });
    }
  } catch { /* no backend */ }

  // 3. Configured Cloud API Models
  try {
    const keys = JSON.parse(localStorage.getItem('sm_cloud_api_keys') || '{}');
    const byProvider = JSON.parse(localStorage.getItem('sm_cloud_provider_models') || '{}');

    Object.entries(keys).forEach(([provider, keyVal]) => {
      if (backendRanked) return; // the backend's ranked list already covers its providers
      if (!keyVal || !keyVal.trim()) return; // No key saved for this provider
      if (!isChatProvider(provider)) return; // video or decisions, not pages
      const providerList = (Array.isArray(byProvider[provider]) && byProvider[provider].length > 0)
        ? byProvider[provider]
        : [];

      providerList.slice(0, 8).forEach((model) => {
        if (models.some((x) => x.id === `cloud:${provider}:${model}`)) return;
        models.push({
          id: `cloud:${provider}:${model}`,
          name: `${model} (${provider.toUpperCase()})`,
          desc: `Cloud API · ${provider.toUpperCase()}`,
          provider,
          model,
        });
      });
    });
  } catch { /* nothing cached yet */ }

  // Fallback if absolutely nothing is found
  if (models.length === 0) {
    models.push({
      id: 'qwen2.5-coder:7b',
      name: 'qwen2.5-coder:7b',
      desc: 'Local model',
      local: true,
    });
  }

  return models;
}

const LAST_DESIGN_KEY = 'sm_design_last';
/** The page still being made on the server, to pick up after leaving Design. */
const DESIGN_JOB_KEY = 'sm_design_job';

/** The last finished design, so it is still here after leaving the page. */
function lastDesign() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_DESIGN_KEY) || '{}');
    return { prompt: String(saved.prompt || ''), result: String(saved.result || '') };
  } catch {
    return { prompt: '', result: '' };
  }
}

// `onNavigate` and `onClose` are still passed by App but no longer read:
// generating keeps you on this screen instead of sending you to chat.
export default function SmaranDesignView({ onEnsureSession, onOpenTerminal }) {
  // A request handed over from a voice call ("make a website for my bakery")
  // starts by itself once the models are known.
  const handed = useRef(null);
  if (handed.current === null) handed.current = takeStudioPrompt('design');
  const [prompt, setPrompt] = useState(() => handed.current || lastDesign().prompt);
  const autoStart = useRef(Boolean(handed.current));
  const [selectedSystem, setSelectedSystem] = useState(DESIGN_SYSTEMS[0]);
  const [isSystemOpen, setIsSystemOpen] = useState(false);
  // Design keeps its own choice. It started from the chat's each time and
  // never saved a pick, so the model chosen here was gone on the next visit.
  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      return localStorage.getItem('sm_design_model') || localStorage.getItem('sm_selected_model') || '';
    } catch { return ''; }
  });
  useEffect(() => {
    try { if (selectedModel) localStorage.setItem('sm_design_model', selectedModel); } catch { /* storage off */ }
  }, [selectedModel]);
  // Facts on the generated page, checked against the web (backend fact_check.py).
  const [facts, setFacts] = useState(null);
  const checkFacts = async (html) => {
    let text = html;
    try {
      // Parsed, never rendered: no script in the page runs here.
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('script, style, noscript, svg').forEach((n) => n.remove());
      text = (doc.body?.textContent || html).replace(/\s+/g, ' ').trim();
    } catch { /* plain text */ }
    setFacts({ loading: true });
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/fact-check`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => ({}));
      setFacts(res.ok ? data : { error: data.detail || `HTTP ${res.status}` });
    } catch (e) {
      setFacts({ error: String(e?.message || e) });
    }
  };
  const [models, setModels] = useState([]);
  const [isModelOpen, setIsModelOpen] = useState(false);
  const [codeMode, setCodeMode] = useState(false);
  const [activeTab, setActiveTab] = useState('templates'); // 'templates' | 'systems' | 'projects'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');
  /* The result is shown here rather than in the chat.
     Generating used to build a prompt, hand it to ChatArea and navigate away,
     so the one screen built for designing was the one screen that never showed
     a design. Everything below keeps it in place. */
  const [result, setResult] = useState(() => lastDesign().result);
  const [generating, setGenerating] = useState(false);

  // Keep the finished design, so leaving the page does not lose it.
  useEffect(() => {
    if (!generating && result) {
      try { localStorage.setItem(LAST_DESIGN_KEY, JSON.stringify({ prompt, result: result.slice(0, 400000) })); } catch { /* storage full: not worth failing over */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generating, result]);

  // A voice request that arrives while this page is already open.
  useEffect(() => {
    const arrived = () => {
      const next = takeStudioPrompt('design');
      if (next) { setPrompt(next); autoStart.current = true; }
    };
    window.addEventListener('smaran:studio-prompt', arrived);
    return () => window.removeEventListener('smaran:studio-prompt', arrived);
  }, []);
  const [liveModel, setLiveModel] = useState('');
  const [liveSource, setLiveSource] = useState('');
  const [fallbackNote, setFallbackNote] = useState('');
  const [genError, setGenError] = useState('');

  // A page finished (or failed) while you were looking elsewhere: say so.
  const wasGenerating = useRef(false);
  useEffect(() => {
    if (wasGenerating.current && !generating) haptic(genError ? 'error' : 'success');
    wasGenerating.current = generating;
  }, [generating, genError]);
  const abortRef = useRef(null);
  const jobIdRef = useRef(null);
  // Leaving the page stops listening; the job itself keeps running on the server.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Back on the page with a page still being made (or just finished): replay
  // it from the start and follow it to the end.
  useEffect(() => {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(DESIGN_JOB_KEY) || 'null'); } catch { saved = null; }
    if (!saved?.id || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    jobIdRef.current = saved.id;
    setGenerating(true);
    setGenError('');
    if (saved.prompt) setPrompt(saved.prompt);
    (async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/jobs/${saved.id}/stream?offset=0`, { signal: controller.signal });
        if (!res.ok || !res.body) { localStorage.removeItem(DESIGN_JOB_KEY); return; }
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let text = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            let parsed;
            try { parsed = JSON.parse(line); } catch { continue; }
            if (parsed.error) setGenError(String(parsed.error));
            if (parsed.model_routed) setLiveModel(parsed.model_routed);
            if (parsed.fallback_reason) setFallbackNote(parsed.model_routed ? `${parsed.fallback_reason} - written by ${parsed.model_routed} instead.` : parsed.fallback_reason);
            if (parsed.token) { text += parsed.token; setResult(text); }
            if (parsed.translated_response) { text = parsed.translated_response; setResult(text); }
          }
        }
        localStorage.removeItem(DESIGN_JOB_KEY);
        if (text.trim()) {
          const matched = await withMatchingPhotos(text, fetchPhotos, prompt);
          if (matched !== text) setResult(matched);
        }
      } catch (err) {
        if (err?.name !== 'AbortError') setGenError(err?.message || 'Could not pick the page up again.');
      } finally {
        if (abortRef.current === controller) {
          setGenerating(false);
          abortRef.current = null;
        }
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { discoverModels().then(setModels).catch(() => {}); }, []);

  const systemDropdownRef = useRef(null);
  const modelDropdownRef = useRef(null);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (systemDropdownRef.current && !systemDropdownRef.current.contains(e.target)) {
        setIsSystemOpen(false);
      }
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target)) {
        setIsModelOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelectTemplate = (tpl) => {
    setSelectedTemplate(tpl);
    setPrompt(tpl.prompt);
  };

  /* Pull the first code block out of a reply, so a preview can be rendered
     from what the model actually wrote rather than from the prose around it.

     The closing fence is optional, which it was not before. The old pattern
     required ``` at both ends, so it matched nothing until the very last
     token arrived: for the whole of a generation the panel showed raw source
     with a literal ```html sitting at the top of it, and if the model ended
     without closing the fence - which they do - the preview never appeared at
     all. The result read as "Design Studio only shows code".

     Taking the rest of the text when there is no closing fence means the
     preview builds up as the HTML streams in, and a reply that never closes
     its fence still renders. */
  const firstCodeBlock = (text) => {
    const source = text || '';

    // The page, when there is one: a reply that opened with a chart or JSON
    // block had that previewed instead of the website under it.
    const page = /```html[ \t]*\r?\n([\s\S]*?)(?:```|$)/i.exec(source);
    if (page && page[1].trim()) {
      return { lang: 'html', code: page[1] };
    }
    const fenced = /```([a-zA-Z0-9+-]*)[ \t]*\r?\n([\s\S]*?)(?:```|$)/.exec(source);
    if (fenced && fenced[2].trim()) {
      return { lang: (fenced[1] || '').toLowerCase(), code: fenced[2] };
    }

    /* No fence at all. A model asked for a page sometimes just writes one,
       and refusing to preview it because it lacks decoration would be a
       strange thing to explain to whoever is looking at the screen. */
    const bare = /^\s*(?:<!DOCTYPE html|<html[\s>])/i.test(source);
    return bare ? { lang: 'html', code: source } : null;
  };

  // Start a handed-over request once a model to run it is known.
  useEffect(() => {
    if (autoStart.current && prompt.trim() && models.length && selectedModel && !generating) {
      autoStart.current = false;
      handleCreate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, models.length, selectedModel]);

  const handleCreate = async () => {
    if (!prompt.trim() || abortRef.current) return;
    setGenerating(true);
    setGenError('');
    setResult('');
    setLiveModel('');
    setLiveSource('');
    setFallbackNote('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // Stay on this screen: the result renders here in Design Studio,
      // so asking for a session must not contaminate chat/code or switch views.
      const session = await onEnsureSession?.({ switchView: false, section: 'design' });
      controller.signal.throwIfAborted();
      /* The design system is described, not just named.
         Only `System=<name>` used to be sent, while the palette, the fonts and
         the sentence describing the system all sat unused in the object - so
         choosing Cyberpunk Neon over Minimal Clean changed one word of the
         prompt and the results looked much the same whichever was picked. */
      /* The pick, even when it is not in the ranked list on screen. That list
         holds a few models per provider; a model chosen in Chat or earlier
         (cloud:gemini:gemini-3.8-flash) was not in it, so only `model` was
         sent, the backend - which reads `model` for local models only - fell
         back to automatic routing, and a different model wrote the page. */
      const listed = models.find((m) => m.id === selectedModel);
      const chosenModel = listed?.provider ? listed : (parseCloudModel(selectedModel) || listed);
      const system = selectedSystem;
      const systemBrief =
        `Design system: ${system.name} - ${system.description}. `
        + `Build the palette from ${system.colors.join(', ')}. `
        + `Typography in the spirit of ${system.font}.`;

      /* A seed, so the same brief twice does not return the same page twice.
         Nothing here tells the model what to draw; it exists only to break the
         tie toward whichever layout it would otherwise always reach for. */
      const variantSeed = Math.random().toString(36).slice(2, 8);

      const finalPrompt =
        `[SMARAN Design: System=${system.name}, Mode=${codeMode ? 'Code' : 'Visual'}, Variant=${variantSeed}]

`
        + `${prompt.trim()}

`
        + `${systemBrief}

`
        + 'Follow the brief above closely - its subject, its wording and anything it asks for '
        + 'specifically should be visible in the result, not replaced by a generic equivalent.\n\n'
        + 'Production grade, not a demo: real content rather than lorem ipsum, a considered '
        + 'type scale and spacing rhythm, states for anything interactive, and a layout that '
        + 'works from 360px to widescreen.\n\n'
        + 'Compose a distinct layout for this brief rather than the usual centred hero over '
        + 'three feature cards. Vary the structure, the focal point and the rhythm from what '
        + 'you would produce by default.\n\n'
        + 'Return one complete, self-contained HTML document in a single ```html fenced block. '
        + 'Inline all CSS and JavaScript so it renders on its own with no build step and no external files. '
        + 'Do not split it across several blocks.';

      const res = await fetchWithAuth(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        /* A cloud model is routed by provider, key and model name. Sending it
           as `model` does nothing at all: the backend matches that field
           against installed local models only, so anything it does not
           recognise falls through to automatic routing - which is how this
           picker came to change the label and nothing else. */
        body: JSON.stringify({
          session_id: session?.id,
          prompt: finalPrompt,
          collections: [],
          /* Without this the backend assumed "chat": it sampled near-greedily,
             so the Variant seed above changed nothing and the same brief
             returned the same page byte for byte, and it re-filed the session
             under Chat, where every design showed up as a stray conversation. */
          section: 'design',
          ...(chosenModel?.provider
            ? {
              model: chosenModel.model,
              cloud_provider: chosenModel.provider,
              cloud_model: chosenModel.model,
              cloud_api_key: cloudKeyFor(chosenModel.provider),
            }
            : { model: selectedModel || 'qwen2.5-coder:7b' }),
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        // The server says why; a bare status code left people guessing.
        const why = await res.json().then((d) => (typeof d?.detail === 'string' ? d.detail : '')).catch(() => '');
        setGenError(why || `The engine returned ${res.status}. Check the model in Settings and try again.`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let text = '';
      let engineError = false;
      const consumeLine = (line) => {
        if (!line.trim()) return;
        const parsed = JSON.parse(line);
        if (parsed.type === 'job') {
          // The page runs on the server as a job: remembered, so leaving this
          // screen and coming back picks it up instead of losing it.
          jobIdRef.current = parsed.job_id;
          localStorage.setItem(DESIGN_JOB_KEY, JSON.stringify({ id: parsed.job_id, prompt }));
          return;
        }
        if (parsed.error) {
          engineError = true;
          setGenError(String(parsed.error));
        }
        /* What is actually running, taken from the stream rather than
           guessed. The backend names the model it routed to and where it is
           executing - "gemini-3.5-flash", "Cloud API - Gemini" - and that is
           the honest answer to "what is it doing right now". A fixed caption
           would read the same whether the work went to the local GPU or to a
           provider, which is exactly the kind of thing that looks informative
           and tells you nothing. */
        if (parsed.model_routed) setLiveModel(parsed.model_routed);
        if (parsed.execution_source) setLiveSource(parsed.execution_source);
        // The model picked did not answer: say which one did, and why.
        if (parsed.fallback_reason) setFallbackNote(parsed.model_routed ? `${parsed.fallback_reason} - written by ${parsed.model_routed} instead.` : parsed.fallback_reason);
        if (parsed.token) { text += parsed.token; setResult(text); }
        if (parsed.translated_response) { text = parsed.translated_response; setResult(text); }
      };
      for (;;) {
        const { done, value } = await reader.read();
        controller.signal.throwIfAborted();
        if (done) {
          buffer += decoder.decode();
          consumeLine(buffer);
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          consumeLine(line);
        }
      }
      if (!text.trim() && !engineError) setGenError('The engine returned nothing. Try again, or pick a different model.');
      localStorage.removeItem(DESIGN_JOB_KEY);
      // Photos of what the page is about, not whatever the model remembered.
      if (text.trim()) {
        const matched = await withMatchingPhotos(text, fetchPhotos, prompt);
        if (matched !== text) { text = matched; setResult(matched); }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setGenError(err?.message || 'Could not reach the local engine.');
      }
    } finally {
      if (abortRef.current === controller) {
        setGenerating(false);
        abortRef.current = null;
      }
    }
  };

  // Stop means stop: the job on the server too, not only this screen listening.
  const stopGenerating = () => {
    const jobId = jobIdRef.current;
    if (jobId) fetchWithAuth(`${API_BASE}/api/jobs/${jobId}/cancel`, { method: 'POST' }).catch(() => {});
    localStorage.removeItem(DESIGN_JOB_KEY);
    abortRef.current?.abort();
  };
  const categories = ['All', 'Web', 'Mobile', 'Presentation', 'Docs', 'Design', 'Visuals'];

  const filteredTemplates = DESIGN_TEMPLATES.filter((t) => {
    if (activeCategory !== 'All' && t.category !== activeCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return t.name.toLowerCase().includes(q) || t.prompt.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-zinc-50 dark:bg-[#141517] text-zinc-900 dark:text-zinc-100 overflow-y-auto transition-colors duration-200">
      {/* Top Header */}
      <header className="px-6 py-4 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/80 bg-white/90 dark:bg-[#17181c]/90 backdrop-blur shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 via-orange-600 to-indigo-600 flex items-center justify-center text-white shadow-md">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="text-base font-bold tracking-tight text-zinc-900 dark:text-white">SMARAN Design</h1>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 uppercase tracking-wider">
              Studio
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTutorial(true)}
            className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-300 transition cursor-pointer flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
            <span className="hidden sm:inline">Guide</span>
          </button>
          {onOpenTerminal && (
            <button
              type="button"
              onClick={onOpenTerminal}
              className="p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition cursor-pointer"
              title="Open Terminal"
            >
              <Code2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Hero Center Section */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 flex flex-col items-center justify-start">
        <h2 className="text-3xl sm:text-4xl font-serif tracking-tight text-zinc-900 dark:text-white mb-6 text-center">
          What should we create?
        </h2>

        {/* Sites was removed: it turned a brief into a page exactly as this
            does, and two screens for one job read as the same feature twice.
            What Sites added - keeping the result - is kept here instead. */}
        <p className="-mt-3 mb-6 max-w-xl text-center text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          Describe a website, app screen, slide deck or document. SMARAN builds it here - preview it, copy it,
          or download it as an HTML file. Your last design stays here when you come back.
        </p>

        {/* Main Floating Prompt Card */}
        <div className="w-full bg-white dark:bg-[#1e2024] border border-zinc-200 dark:border-zinc-800/90 rounded-3xl p-4 shadow-xl mb-6 focus-within:border-indigo-500 dark:focus-within:border-zinc-600 transition-all">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleCreate();
              }
            }}
            placeholder="Describe what you want to create, attach files, or pick a template below..."
            rows={3}
            className="w-full bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 outline-none resize-none leading-relaxed"
          />

          {/* Prompt card action row */}
          <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-200 dark:border-zinc-800/60 flex-wrap">
            <div className="flex items-center gap-2">
              {/* Design System Picker */}
              <div className="relative" ref={systemDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsSystemOpen(!isSystemOpen)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700/80 hover:border-zinc-300 dark:hover:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
                  title="Choose active design system"
                >
                  <div
                    className="w-3.5 h-3.5 rounded-full border border-black/10 dark:border-white/20 shadow-xs"
                    style={{ backgroundColor: selectedSystem.colors[2] || '#6366f1' }}
                  />
                  <span className="text-[11px] text-zinc-400 hidden sm:inline">Design system:</span>
                  <span className="font-semibold text-zinc-900 dark:text-white">{selectedSystem.name}</span>
                  <ChevronDown className="w-3 h-3 text-zinc-400" />
                </button>

                {isSystemOpen && (
                  <div className="absolute top-full mt-1.5 left-0 w-72 bg-white dark:bg-[#1a1b1e] border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100 max-h-72 overflow-y-auto overscroll-contain">
                    <div className="px-2 py-1 text-[10px] font-black uppercase text-zinc-400">
                      Select Design System
                    </div>
                    {DESIGN_SYSTEMS.map((sys) => (
                      <button
                        key={sys.id}
                        onClick={() => {
                          setSelectedSystem(sys);
                          setIsSystemOpen(false);
                        }}
                        className={`w-full text-left p-2 rounded-xl text-xs transition flex items-start gap-2.5 cursor-pointer ${
                          selectedSystem.id === sys.id
                            ? 'bg-indigo-50 dark:bg-indigo-600/20 text-indigo-600 dark:text-indigo-300'
                            : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
                        }`}
                      >
                        <div className="flex gap-1 shrink-0 mt-0.5">
                          {sys.colors.slice(0, 3).map((c, i) => (
                            <span
                              key={i}
                              className="w-2.5 h-2.5 rounded-full border border-black/10"
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-zinc-900 dark:text-white flex items-center justify-between">
                            <span>{sys.name}</span>
                            {selectedSystem.id === sys.id && <Check className="w-3 h-3 text-indigo-500" />}
                          </div>
                          <p className="text-[10px] text-zinc-500 truncate mt-0.5">{sys.description}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Code Toggle Button */}
              <button
                type="button"
                onClick={() => setCodeMode(!codeMode)}
                className={`px-2.5 py-1.5 rounded-xl border text-xs transition cursor-pointer flex items-center gap-1.5 ${
                  codeMode
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-600/20 text-indigo-600 dark:text-indigo-300 font-bold'
                    : 'border-zinc-200 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
                title="Toggle Code vs Visual Preview output"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{codeMode ? 'Code Mode' : 'Visual Mode'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Model Picker */}
              <div className="relative" ref={modelDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsModelOpen(!isModelOpen)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
                >
                  <span className="text-[10px] text-zinc-400">Model:</span>
                  {/* The entry's name, not its id: a cloud id reads
                      "cloud:gemini:gemini-3.5-flash", which is routing detail
                      rather than something to show on a button. */}
                  <span className="font-semibold text-zinc-900 dark:text-white">
                    {models.find((m) => m.id === selectedModel)?.name || selectedModel}
                  </span>
                  <ChevronDown className="w-3 h-3 text-zinc-400" />
                </button>

                {isModelOpen && (
                  /* The rounded frame clips; the list scrolls inside it. The
                     scrolling box itself had the rounded corners, so the
                     scrollbar ran straight past the curve and out of the box. */
                  <div className="absolute top-full mt-1.5 right-0 w-72 overflow-hidden bg-white dark:bg-[#1a1b1e] border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="sm-inset-scroll max-h-[min(60vh,440px)] overflow-y-auto overscroll-contain p-1.5">
                    {/* The list scrolls by itself; the page behind it stays put.
                        With every provider's models it ran off the screen and
                        scrolling moved the whole page instead. */}
                    <div className="sticky -top-1.5 z-10 bg-white px-2 py-1 text-[10px] font-black uppercase text-zinc-400 dark:bg-[#1a1b1e]">
                      Select Generation Model
                    </div>
                    {models.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          setSelectedModel(m.id);
                          setIsModelOpen(false);
                        }}
                        className={`w-full text-left p-2 rounded-xl text-xs transition cursor-pointer ${
                          selectedModel === m.id
                            ? 'bg-indigo-600 text-white font-bold'
                            : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span>{m.name}</span>
                          {selectedModel === m.id && <Check className="w-3 h-3" />}
                        </div>
                        <p className={`text-[10px] mt-0.5 truncate ${selectedModel === m.id ? 'text-indigo-200' : 'text-zinc-400'}`}>
                          {m.desc}
                        </p>
                      </button>
                    ))}
                  </div>
                  </div>
                )}
              </div>

              {/* Submit Arrow */}
              <button
                type="button"
                onClick={handleCreate}
                disabled={!prompt.trim() || generating}
                className="w-8 h-8 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 disabled:opacity-40 text-white flex items-center justify-center transition cursor-pointer shadow-md shadow-orange-600/30"
                title="Generate Design (Ctrl+Enter)"
              >
                {generating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* ================= RESULT, SHOWN HERE =================
            The design is rendered on this screen. It used to be handed to the
            chat and this view navigated away, so the one screen built for
            designing never showed a design. */}
        {/* What it is doing, while it does it. This screen showed a spinning
            icon and the words "Generating…" for the whole of a generation
            that can run a long time, so there was no way to tell a slow job
            from a stalled one, or to see that anything was arriving at all.
            The percentage comes from how much of the HTML document has been
            written - the model's own closing tags - and not from a timer
            dressed up as progress. */}
        {generating && (
          <GenerationProgress
            className="w-full mb-3"
            label={
              result ? 'Writing the page'
                : liveModel ? `${liveModel} is thinking`
                  : 'Contacting the engine'
            }
            percent={htmlProgress(result)}
            received={result.length}
            detail={[liveSource, liveModel && !result ? '' : liveModel]
              .filter(Boolean).join(' · ')}
          />
        )}

        {(generating || result || genError) && (
          <div className="w-full mb-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70">
              <span className="text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                {generating ? 'Generating…' : 'Result'}
              </span>
              <div className="flex items-center gap-2">
                {generating && (
                  <button
                    type="button"
                    onClick={stopGenerating}
                    className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    Stop
                  </button>
                )}
                {!!result && !generating && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(firstCodeBlock(result)?.code || result)}
                    className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    Copy
                  </button>
                )}
                {!!result && !generating && (
                  <button
                    type="button"
                    onClick={() => {
                      const code = withImageFallback(firstCodeBlock(result)?.code || result);
                      const url = URL.createObjectURL(new Blob([code], { type: 'text/html' }));
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = `${(prompt || 'design').slice(0, 40).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'design'}.html`;
                      link.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    Download .html
                  </button>
                )}
                {!!result && !generating && (
                  <button
                    type="button"
                    disabled={facts?.loading}
                    onClick={() => checkFacts(firstCodeBlock(result)?.code || result)}
                    title="Search the web for each fact on this page and mark what holds up"
                    className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                  >
                    {facts?.loading ? 'Checking facts…' : 'Check facts'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopGenerating();
                    abortRef.current = null;
                    setGenerating(false);
                    setResult('');
                    setGenError('');
                    setFacts(null);
                  }}
                  aria-label="Close result"
                  className="p-1 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {genError && (
              <p role="alert" className="px-4 py-3 text-[12px] leading-relaxed text-amber-700 dark:text-amber-300">
                {genError}
              </p>
            )}

            {facts && !facts.loading && (
              <div className="border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 text-[12px]">
                <div className="flex items-center justify-between">
                  <p className="font-black text-zinc-800 dark:text-zinc-100">Fact check</p>
                  <button type="button" onClick={() => setFacts(null)} aria-label="Close fact check"
                          className="p-1 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><X className="w-3.5 h-3.5" /></button>
                </div>
                {facts.error && <p className="mt-1 text-rose-500">{facts.error}</p>}
                {facts.note && <p className="mt-1 text-zinc-500">{facts.note}</p>}
                <ul className="mt-1.5 space-y-1.5">
                  {(facts.claims || []).map((c, i) => (
                    <li key={i} className="flex gap-2">
                      <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase ${
                        c.verdict === 'supported' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : c.verdict === 'contradicted' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                          : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'}`}>{c.verdict}</span>
                      <span className="min-w-0 text-zinc-700 dark:text-zinc-300">
                        {c.claim}
                        {c.why && <span className="text-zinc-500"> — {c.why}</span>}
                        {c.source?.url?.startsWith('http') && (
                          <a href={c.source.url} target="_blank" rel="noopener noreferrer" className="ml-1 text-indigo-500 underline">source</a>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Visual mode previews the HTML the model wrote; Code mode, and
                anything that is not a self-contained document, shows the text. */}
            {!genError && result && !codeMode && firstCodeBlock(result)?.code ? (
              <>
                {/* A document that never reached its <body> cannot draw
                    anything, and an empty white rectangle looks like a
                    finished page that happens to be blank. A local model
                    stopping early is ordinary - it ran out of room part way
                    through the stylesheet - so the panel says that rather
                    than leaving the frame to imply success. Checked only once
                    generating has stopped, because mid-stream the body
                    legitimately has not arrived yet. */}
                {fallbackNote && (
                  <p className="px-4 py-2 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400 border-b border-amber-500/20 bg-amber-500/5">
                    {/* The reason already names who wrote it; "chosen" is wrong for Auto. */}
                    Not written by the first choice: {fallbackNote}
                  </p>
                )}
                {!generating && !/<body[\s>]/i.test(firstCodeBlock(result).code) && (
                  <p className="px-4 py-2 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400 border-b border-amber-500/20 bg-amber-500/5">
                    The model stopped before it wrote the page body, so there is nothing to show
                    below. The part it did write is on the Code tab. Generating again, or picking
                    a larger model, usually finishes it.
                  </p>
                )}
                {(() => {
                  const doc = withImageFallback(firstCodeBlock(result).code);
                  /* A fresh frame for each page. In the desktop app's
                     webview a frame whose srcDoc changed while the page was
                     still being written stayed blank white - the design was
                     made, and setting the same srcDoc again showed it
                     (2026-10-11). The key gives each finished page its own
                     frame. */
                  let hash = 0;
                  for (let i = 0; i < doc.length; i += 1) hash = ((hash * 31) + doc.charCodeAt(i)) | 0;
                  return (
                    <iframe
                      key={`${doc.length}-${hash}`}
                      title="Design preview"
                      sandbox="allow-scripts"
                      srcDoc={doc}
                      className="w-full h-[520px] bg-white"
                    />
                  );
                })()}
              </>
            ) : (
              !genError && (
                <pre className="max-h-[520px] overflow-auto px-4 py-3 text-[11px] leading-relaxed font-mono whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
                  {result || (generating ? 'Waiting for the first tokens…' : '')}
                </pre>
              )
            )}
          </div>
        )}

        {/* ================= DYNAMIC TAB CONTENT ================= */}

        {/* 1. TEMPLATES TAB */}
        {activeTab === 'templates' && (
          <div className="w-full mb-6">
            <div className="flex items-center justify-between mb-3 px-1 flex-wrap gap-2">
              <span className="text-[11px] font-black uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                Choose a template
              </span>

              {/* Category Pills */}
              <div className="flex items-center gap-1 overflow-x-auto">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setActiveCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      activeCategory === cat
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              {filteredTemplates.map((t) => {
                const Icon = t.icon;
                const isSelected = selectedTemplate?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTemplate(t)}
                    className={`p-3 rounded-2xl border flex flex-col items-center justify-center text-center transition-all cursor-pointer group relative min-h-[100px] ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-600/15 shadow-md shadow-indigo-500/20'
                        : 'border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#1b1c20] hover:bg-zinc-50 dark:hover:bg-zinc-800/60 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 flex items-center justify-center text-zinc-500 dark:text-zinc-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 group-hover:scale-110 transition mb-2">
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 group-hover:text-zinc-900 dark:group-hover:text-white leading-tight">
                      {t.name}
                    </span>
                    <span className="text-[9px] text-zinc-400 mt-1 uppercase font-bold">
                      {t.category}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. DESIGN SYSTEMS TAB */}
        {activeTab === 'systems' && (
          <div className="w-full mb-6 animate-in fade-in duration-200">
            <div className="flex items-center justify-between mb-3 px-1">
              <span className="text-[11px] font-black uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                Design System Library
              </span>
              <span className="text-xs text-indigo-500 font-bold">
                Active: {selectedSystem.name}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {DESIGN_SYSTEMS.map((sys) => {
                const isSelected = selectedSystem.id === sys.id;
                return (
                  <div
                    key={sys.id}
                    onClick={() => setSelectedSystem(sys)}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 shadow-md ring-1 ring-indigo-500'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#1b1c20] hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-sm text-zinc-900 dark:text-white flex items-center gap-2">
                        {sys.name}
                        {isSelected && <Check className="w-4 h-4 text-indigo-500" />}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400">{sys.font}</span>
                    </div>

                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3 leading-relaxed">
                      {sys.description}
                    </p>

                    <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800/60">
                      <div className="flex items-center gap-1.5">
                        {sys.colors.map((color, i) => (
                          <span
                            key={i}
                            className="w-4 h-4 rounded-md border border-black/10 shadow-xs"
                            style={{ backgroundColor: color }}
                            title={color}
                          />
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSystem(sys);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Use System'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. PROJECTS TAB */}
        {activeTab === 'projects' && (
          <div className="w-full mb-6 animate-in fade-in duration-200">
            <div className="flex items-center justify-between mb-3 px-1">
              <span className="text-[11px] font-black uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                Example Projects & Prototypes
              </span>
              <button
                onClick={() => {
                  setPrompt('Create an innovative responsive SaaS design project with modern aesthetics');
                  setActiveTab('templates');
                }}
                className="text-xs font-bold text-indigo-500 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Start New Design
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                {
                  id: 'proj-1',
                  name: 'Neon Fintech Mobile App',
                  system: 'Cyberpunk Neon',
                  mode: 'Visual',
                  time: 'Example template',
                  prompt: 'Mobile crypto wallet and real-time transaction graphs with neon theme.',
                },
                {
                  id: 'proj-2',
                  name: 'SaaS Metrics Dashboard',
                  system: 'Nordic SaaS',
                  mode: 'Code',
                  time: 'Example template',
                  prompt: 'Multi-tenant analytics overview with responsive charts and dark mode.',
                },
                {
                  id: 'proj-3',
                  name: 'Executive Portfolio',
                  system: 'Minimal Clean',
                  mode: 'Visual',
                  time: 'Example template',
                  prompt: 'Architectural portfolio featuring masonry grid and typography tokens.',
                },
              ].map((proj) => (
                <div
                  key={proj.id}
                  className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#1b1c20] hover:border-indigo-500/50 transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-sm text-zinc-900 dark:text-white truncate">
                        {proj.name}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 font-semibold">
                        {proj.system}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 leading-relaxed mb-3">
                      {proj.prompt}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800/60 text-xs">
                    <span className="text-[10px] text-zinc-400">{proj.time}</span>
                    <button
                      onClick={() => {
                        setPrompt(proj.prompt);
                        const sys = DESIGN_SYSTEMS.find((s) => s.name === proj.system) || DESIGN_SYSTEMS[0];
                        setSelectedSystem(sys);
                        setCodeMode(proj.mode === 'Code');
                        setActiveTab('templates');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                    >
                      Use example <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Dock Navigation matching Claude Design Studio */}
      <footer className="mt-auto px-6 py-3 border-t border-zinc-200 dark:border-zinc-800/80 bg-white/90 dark:bg-[#17181c] shrink-0 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'templates', label: 'Templates' },
            { id: 'systems', label: 'Design systems' },
            { id: 'projects', label: 'Projects' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-zinc-900 text-white dark:bg-zinc-800 dark:text-white shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Search bar */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search templates & tokens..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-200 placeholder-zinc-400 dark:placeholder-zinc-500 outline-none focus:border-indigo-500 w-36 sm:w-56"
            />
          </div>
        </div>
      </footer>

      {/* Tutorial Modal */}
      {showTutorial && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1b1c20] border border-zinc-200 dark:border-zinc-800 rounded-3xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" /> SMARAN Design Studio
              </h3>
              <button
                onClick={() => setShowTutorial(false)}
                className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <p>
                <strong>1. Choose a Template:</strong> Select from 12 pre-built design patterns ranging from mobile apps and animations to interactive slides and 3D objects.
              </p>
              <p>
                <strong>2. Pick a Design System:</strong> Apply tokens from Modernist, Cyberpunk, Nordic SaaS, or Minimal Clean to style your layout automatically.
              </p>
              <p>
                {/* Named four models that were never in the picker and are
                    not there now. Instructions that name specific options
                    have to be rewritten whenever the options change, so this
                    describes what the list contains instead. */}
                <strong>3. Select AI Model:</strong> Leave it on Auto, or choose one of the models this machine can actually reach — whatever is installed locally, plus any cloud provider whose key you have saved.
              </p>
              <p>
                <strong>4. Full Artifact Generation:</strong> SMARAN compiles interactive HTML/CSS/JS web applications, wireframes, and live previews ready to export.
              </p>
            </div>
            <button
              onClick={() => setShowTutorial(false)}
              className="mt-6 w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-md shadow-indigo-600/25"
            >
              Get Started
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
