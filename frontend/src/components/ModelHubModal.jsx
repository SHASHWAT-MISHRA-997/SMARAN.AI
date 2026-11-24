import React, { useState, useEffect } from 'react';
import { isChatProvider } from '../utils/providerKinds';
import { X, Cpu, CheckCircle2, RefreshCw, Key, ExternalLink, Zap, Cloud, Info } from 'lucide-react';
import ModelInfoPanel from './ModelInfoPanel';
import OllamaManager from './OllamaManager';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import * as standalone from '../utils/standalone';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { companionHeaders } from '../utils/companionAuth';

/* On the phone a key is checked with the provider itself and kept on the
   phone - the store the phone's chat reads (utils/standalone.js). It used to
   go through the paired PC: with no PC paired, or a paired PC that could not
   be reached (seen on the owner's phone: the request never arrived), a
   working Groq key came back "verification failed" with no reason shown.
   The PC still gets the key too when it answers. */
const onPhone = () => isNativeApp();
const phoneOnly = () => isNativeApp() && !loadLink()?.url;
const phoneCanCheck = (id) => standalone.PROVIDERS.some((x) => x.id === id);

const cloudProvider = ({ id, name, color, getKeyUrl, placeholder, purpose = '' }) => ({
  id,
  name,
  color,
  getKeyUrl,
  placeholder,
  purpose,
  chatCompatible: isChatProvider(id),
  category: 'provider-api',
  badge: 'Provider API',
  tag: '',
  models: [],
  // A provider that is not for chat says what it is for, before a key is saved.
  description: purpose ? purpose.replace(/^Key saved\. /, '') : `Connect directly to ${name} with a user-supplied API key.`,
  specs: 'Models are listed only after this key passes a live provider model-list request. Pricing, quota, regions, and rate limits remain provider-controlled.',
});

const CLOUD_PROVIDERS = [
  cloudProvider({ id: 'cohere', name: 'Cohere', color: 'from-teal-500/20 via-emerald-500/10 to-zinc-950/40 border-teal-500/40 text-teal-300', getKeyUrl: 'https://dashboard.cohere.com/api-keys', placeholder: 'Cohere API key' }),
  cloudProvider({ id: 'groq', name: 'Groq', color: 'from-orange-500/20 via-amber-500/10 to-orange-950/40 border-orange-500/40 text-orange-400', getKeyUrl: 'https://console.groq.com/keys', placeholder: 'gsk_...' }),
  cloudProvider({ id: 'openrouter', name: 'OpenRouter', color: 'from-purple-500/20 via-indigo-500/10 to-purple-950/40 border-purple-500/40 text-purple-400', getKeyUrl: 'https://openrouter.ai/keys', placeholder: 'sk-or-v1-...' }),
  cloudProvider({ id: 'gemini', name: 'Google AI Studio (Gemini)', color: 'from-blue-500/20 via-cyan-500/10 to-blue-950/40 border-cyan-500/40 text-cyan-400', getKeyUrl: 'https://aistudio.google.com/app/apikey', placeholder: 'AIzaSy...' }),
  cloudProvider({ id: 'openai', name: 'OpenAI API', color: 'from-emerald-500/20 via-teal-500/10 to-zinc-950/40 border-emerald-500/40 text-emerald-400', getKeyUrl: 'https://platform.openai.com/api-keys', placeholder: 'sk-...' }),
  cloudProvider({ id: 'anthropic', name: 'Anthropic Claude API', color: 'from-orange-500/20 via-amber-500/10 to-zinc-950/40 border-orange-500/40 text-orange-300', getKeyUrl: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-...' }),
  cloudProvider({ id: 'sambanova', name: 'SambaNova Cloud', color: 'from-pink-500/20 via-rose-500/10 to-pink-950/40 border-pink-500/40 text-pink-400', getKeyUrl: 'https://cloud.sambanova.ai/', placeholder: 'sn_...' }),
  cloudProvider({ id: 'mesh', name: 'Mesh API (AI Fiesta) — paid, pay as you go', color: 'from-fuchsia-500/20 via-violet-500/10 to-fuchsia-950/40 border-fuchsia-500/40 text-fuchsia-400', getKeyUrl: 'https://meshapi.ai/', placeholder: 'rsk_...',
    purpose: 'Key saved. Mesh is a paid gateway to hundreds of models (GPT, Claude, Gemini and more) with its own automatic fallback. It is billed by Mesh from the balance you add there - SMARAN uses it only after every free route, and only because you saved this key.' }),
  cloudProvider({ id: 'deepseek', name: 'DeepSeek Official', color: 'from-sky-500/20 via-blue-500/10 to-sky-950/40 border-sky-500/40 text-sky-400', getKeyUrl: 'https://platform.deepseek.com/api_keys', placeholder: 'sk-...' }),
  cloudProvider({ id: 'huggingface', name: 'Hugging Face Inference', color: 'from-yellow-500/20 via-amber-500/10 to-yellow-950/40 border-yellow-500/40 text-yellow-400', getKeyUrl: 'https://huggingface.co/settings/tokens', placeholder: 'hf_...' }),
  cloudProvider({ id: 'nvidia', name: 'NVIDIA Build (NIM)', color: 'from-green-500/20 via-emerald-500/10 to-green-950/40 border-green-500/40 text-green-400', getKeyUrl: 'https://build.nvidia.com/', placeholder: 'nvapi-...' }),
  cloudProvider({ id: 'typesafe', name: 'TypeSafe Jev — fast safety decisions', color: 'from-lime-500/20 via-emerald-500/10 to-lime-950/40 border-lime-500/40 text-lime-400', getKeyUrl: 'https://typesafe.ai', placeholder: 'ts-...',
    purpose: 'Key saved. Jev adds a second, fast safety check: before Computer use clicks or types, and before SMARAN Code edits a file in Smart mode, it asks Jev whether the step is risky - and asks you when it is. It never makes anything less careful, and it is not a chat model.' }),
  cloudProvider({ id: 'pexels', name: 'Pexels — photos for Design Studio', color: 'from-teal-500/20 via-emerald-500/10 to-teal-950/40 border-teal-500/40 text-teal-400', getKeyUrl: 'https://www.pexels.com/api/', placeholder: 'Pexels API key',
    purpose: 'Key saved. Design Studio now finds the photos for a page on Pexels - professional photos, free to use, and much closer to the subject than the open library it uses without a key. Only the short search words are sent. Remove the key to go back to Openverse.' }),
];



const MODEL_CHOICE_STORE = 'sm_cloud_model_choice';
const NOT_A_CHAT_PICK = /allam|jais|guard|whisper|orpheus|tts|embed|rerank|moderation|safeguard|playai/i;
const readJson = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; }
};

const ModelHubModal = ({ isOpen, onClose, token, onModelChange, onSelectModel }) => {
  const setModel = onModelChange || onSelectModel;
  // Show PC's local Ollama models on desktop AND whenever a phone is connected to the PC.
  // Hide only on standalone phone (not linked to any PC).
  const [hasPcHost, setHasPcHost] = useState(() => !phoneOnly());
  const [activeTab, setActiveTab] = useState(() => (!phoneOnly() ? 'local' : 'cloud')); // 'local' | 'cloud'

  useEffect(() => {
    const refresh = () => {
      const linked = !phoneOnly();
      setHasPcHost(linked);
      if (!linked) setActiveTab('cloud');
    };
    refresh();
    window.addEventListener('smaran:link-changed', refresh);
    return () => window.removeEventListener('smaran:link-changed', refresh);
  }, [isOpen]);
  // Installing a model Ollama has but this catalogue does not.
  const [pullNote, setPullNote] = useState('');
  // Which model's details are open (catalogue entry or cloud model), if any.
  const [infoTarget, setInfoTarget] = useState(null);
  // Local tab: what is on this PC, or the whole Ollama library.
  const [localView, setLocalView] = useState('pc');
  const startPull = async (name) => {
    if (!name) return;
    setPullNote(`Starting ${name}…`);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/models/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...companionHeaders() },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPullNote(`Could not start: ${data?.detail || `HTTP ${res.status}`}`);
        return;
      }
      // Poll the same progress the catalogue downloads report, and pass on
      // Ollama's own words when it refuses - an unknown tag and a full disk
      // read very differently.
      const poll = setInterval(async () => {
        try {
          const s = await fetchWithAuth(`${API_BASE}/api/models/download-status`, {
            headers: { ...companionHeaders() },
          });
          const state = (await s.json())?.downloads?.[name];
          if (!state) return;
          if (state.status === 'error') {
            clearInterval(poll);
            setPullNote(`${name} failed: ${state.error}`);
          } else if (state.status === 'complete') {
            clearInterval(poll);
            setPullNote(`${name} is installed.`);
          } else {
            setPullNote(`${name}: ${state.percent || 0}%${state.total_gb ? ` of ${state.total_gb} GB` : ''}`);
          }
        } catch  { /* keep polling */ }
      }, 1500);
    } catch (err) {
      setPullNote(`Could not start: ${String(err).slice(0, 80)}`);
    }
  };
  // Cloud API Keys state (persisted in localStorage)
  const [apiKeys, setApiKeys] = useState(() => {
    try {
      const saved = localStorage.getItem('sm_cloud_api_keys');
      return saved ? JSON.parse(saved) : {};
    } catch  {
      return {};
    }
  });

  const [keySaveNotice, setKeySaveNotice] = useState(null);
  /* The lists a key returned last time are shown straight away and refreshed
     behind them. They used to start empty on every open and fill in as each
     provider answered, so the page grew under the finger and a tap landed on
     something else (seen on the owner's phone: "Details" opened a provider's
     website). And the model picked for each provider is remembered: it used
     to start empty too, so every open quietly picked the first one again
     (qwen3.8-27b one time, gpt-oss-20b the next). */
  const [cloudModels, setCloudModels] = useState(() => {
    const picked = readJson(MODEL_CHOICE_STORE);
    const inChat = readJson('sm_cloud_selected_models');
    return inChat.provider && inChat.model && !picked[inChat.provider]
      ? { ...picked, [inChat.provider]: inChat.model } : picked;
  });
  const [providerModels, setProviderModels] = useState(() => readJson('sm_cloud_provider_models'));
  const chooseCloudModel = (providerId, modelId) => {
    if (!modelId) return;
    setCloudModels((prev) => ({ ...prev, [providerId]: modelId }));
    try { localStorage.setItem(MODEL_CHOICE_STORE, JSON.stringify({ ...readJson(MODEL_CHOICE_STORE), [providerId]: modelId })); } catch { /* storage full or off */ }
  };
  const keepChoice = (providerId, models) => setCloudModels((prev) => {
    const inChat = readJson('sm_cloud_selected_models');
    const wanted = [prev[providerId], readJson(MODEL_CHOICE_STORE)[providerId],
      inChat.provider === providerId ? inChat.model : ''];
    const kept = wanted.find((id) => id && models.includes(id));
    // Never a model that is not for chatting as a first pick: alphabetical
    // order put allam-2-7b (Arabic only) first on Groq.
    const general = models.find((id) => !NOT_A_CHAT_PICK.test(id));
    return { ...prev, [providerId]: kept || general || models[0] };
  });
  const [providerLoading, setProviderLoading] = useState({});
  const [providerErrors, setProviderErrors] = useState({});
  const [providerNotices, setProviderNotices] = useState({});

  const loadProviderModels = async (providerId, apiKey) => {
    const key = String(apiKey || '').trim();
    if (!key) return false;
    setProviderLoading((prev) => ({ ...prev, [providerId]: true }));
    setProviderErrors((prev) => ({ ...prev, [providerId]: null }));
    if (onPhone() && (phoneCanCheck(providerId) || phoneOnly())) {
      try {
        const models = standalone.usable(await standalone.listModels(providerId, key)).map((m) => m.id);
        setProviderModels((prev) => ({ ...prev, [providerId]: models }));
        try { localStorage.setItem('sm_cloud_provider_models', JSON.stringify({ ...readJson('sm_cloud_provider_models'), [providerId]: models })); } catch { /* storage full or off */ }
        if (models.length) keepChoice(providerId, models);
        else setProviderErrors((prev) => ({ ...prev, [providerId]: 'This key returned no selectable chat models.' }));
        return models.length > 0;
      } catch (e) {
        const known = standalone.PROVIDERS.map((x) => x.label).join(', ');
        const reason = /not a provider this knows/.test(e.message || '')
          ? `On the phone by itself SMARAN talks to ${known}. Pair your PC (Settings -> Devices) for this one.`
          : (e.message === 'Failed to fetch' ? 'Could not reach the provider - check the internet connection.' : e.message);
        setProviderErrors((prev) => ({ ...prev, [providerId]: reason }));
        setKeySaveNotice(reason);
        return false;
      } finally {
        setProviderLoading((prev) => ({ ...prev, [providerId]: false }));
      }
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...companionHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ provider: providerId, api_key: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not load provider models.');
      const models = [...new Set((data.models || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      setProviderModels((prev) => ({ ...prev, [providerId]: models }));
      setProviderNotices((prev) => ({ ...prev, [providerId]: data.notice || '' }));
      try { const cached = JSON.parse(localStorage.getItem('sm_cloud_provider_models') || '{}'); localStorage.setItem('sm_cloud_provider_models', JSON.stringify({ ...cached, [providerId]: models })); } catch  {}
      if (models.length) keepChoice(providerId, models);
      else setProviderErrors((prev) => ({ ...prev, [providerId]: 'This key returned no selectable chat models.' }));
      return models.length > 0;
    } catch (e) {
      const reason = e.message === 'Failed to fetch'
        ? 'Could not reach SMARAN on your PC to check the key - is it open?'
        : (e.message || 'Could not load provider models.');
      setProviderErrors((prev) => ({ ...prev, [providerId]: reason }));
      return false;
    }
    finally { setProviderLoading((prev) => ({ ...prev, [providerId]: false })); }
  };

  const handleSaveApiKey = async (providerId, keyVal) => {
    const cleanKey = keyVal.trim();
    try {
      if (onPhone() && (phoneCanCheck(providerId) || phoneOnly())) {
        if (cleanKey && !(await loadProviderModels(providerId, cleanKey))) {
          setKeySaveNotice(`${providerId.toUpperCase()} key was not saved - the reason is under the key.`);
          setTimeout(() => setKeySaveNotice(null), 6000);
          return;
        }
        standalone.saveKey(providerId, cleanKey);
        if (cleanKey && !standalone.isReady()) standalone.setProvider(providerId);
        const updated = { ...apiKeys };
        if (cleanKey) updated[providerId] = cleanKey; else delete updated[providerId];
        setApiKeys(updated);
        localStorage.setItem('sm_cloud_api_keys', JSON.stringify(updated));
        // The paired PC as well, when it answers - it checks the key again itself.
        let onPc = '';
        if (!phoneOnly()) {
          try {
            const pc = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...companionHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify({ provider: providerId, api_key: cleanKey }),
            });
            onPc = pc.ok ? ' and on your PC' : ' (your PC did not take it)';
          } catch {
            onPc = ' (your PC could not be reached, so not there)';
          }
        }
        setKeySaveNotice(cleanKey
          ? `${providerId.toUpperCase()} key works - saved on this phone${onPc}.`
          : `${providerId.toUpperCase()} key removed from this phone${onPc}.`);
        setTimeout(() => setKeySaveNotice(null), 6000);
        return;
      }
      if (!cleanKey) {
        const removeResponse = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...companionHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ provider: providerId, api_key: '' }),
        });
        if (!removeResponse.ok) throw new Error('The backend did not confirm key removal.');
        const updated = { ...apiKeys };
        delete updated[providerId];
        setApiKeys(updated);
        localStorage.setItem('sm_cloud_api_keys', JSON.stringify(updated));
        setProviderModels((prev) => { const next = { ...prev }; delete next[providerId]; return next; });
        window.dispatchEvent(new CustomEvent('smaran:models-changed'));
        setKeySaveNotice(`${providerId.toUpperCase()} key removed.`);
        return;
      }
      const verified = await loadProviderModels(providerId, cleanKey);
      if (verified) {
        const saveResponse = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...companionHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ provider: providerId, api_key: cleanKey }),
        });
        const saveBody = await saveResponse.json().catch(() => ({}));
        if (!saveResponse.ok || saveBody.verified !== true) throw new Error(saveBody.detail || 'The backend did not confirm this provider key.');
        const updated = { ...apiKeys, [providerId]: cleanKey };
        setApiKeys(updated);
        localStorage.setItem('sm_cloud_api_keys', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('smaran:models-changed'));
        setKeySaveNotice(`${providerId.toUpperCase()} provider probe passed; the key is configured for this runtime.`);
      } else {
        setKeySaveNotice(`${providerId.toUpperCase()} key was not saved: the check failed - the reason is under the key.`);
      }
      setTimeout(() => setKeySaveNotice(null), 4000);
    } catch (e) {
      console.error('Failed to save API key', e);
      setKeySaveNotice(e.message || 'Provider key was not configured.');
      setTimeout(() => setKeySaveNotice(null), 4000);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    Object.entries(apiKeys).forEach(([providerId, apiKey]) => {
      const provider = CLOUD_PROVIDERS.find((item) => item.id === providerId);
      if (provider?.chatCompatible && apiKey) loadProviderModels(providerId, apiKey);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-4 animate-in fade-in duration-150"
           style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}>
        {/* dvh tracks the visible viewport as mobile browser bars show/hide, so
            the modal never extends under them and strand its scrollable pane. */}
        <div className="w-full max-w-6xl h-[94dvh] sm:h-auto sm:max-h-[94dvh] bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150 text-left">

          {/* Main Modal Header */}
          {/* Header stays a single row at every width: stacking it on mobile
              pushed the close button onto its own line and left dead space. */}
          <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-zinc-800/80 bg-zinc-900/40 backdrop-blur-sm flex flex-row items-start justify-between gap-2 sm:gap-3 shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Cpu className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-lg font-black text-white tracking-wide flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="bg-gradient-to-r from-amber-400 via-orange-500 to-indigo-400 bg-clip-text text-transparent font-extrabold">SMARAN</span>
                  <span className="text-white font-extrabold px-1.5 py-0.5 rounded-md bg-gradient-to-r from-indigo-600 via-purple-600 to-amber-500 text-[10px] sm:text-xs shadow-[0_0_10px_rgba(99,102,241,0.5)]">.AI</span>
                  <span className="text-zinc-200 sm:ml-1 font-bold">Model Hub & Cloud APIs</span>
                </h2>
                <p className="text-[11px] sm:text-xs text-zinc-400 mt-0.5">
                  Installed local models and provider-confirmed cloud model access.
                </p>
              </div>
            </div>

            {/* Modal Action buttons */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={onClose}
                aria-label="Close model hub"
                className="p-2 text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* The key notice floats over the page: in the header's button row it
              squeezed the title to one word per line on a phone, and as a line
              of its own it pushed everything down as it appeared. */}
          {keySaveNotice && (
            <p role="status" className={`fixed bottom-6 left-1/2 z-[10003] w-[min(92vw,36rem)] -translate-x-1/2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur ${
              /works|passed|removed/i.test(keySaveNotice)
                ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20'
                : 'text-amber-300 bg-amber-500/10 border-amber-500/20'}`}>
              {keySaveNotice}
            </p>
          )}

          {/* Primary View Navigation Tabs */}
          <div className="px-3 sm:px-6 pt-3 pb-0 bg-zinc-900/30 border-b border-zinc-800/80 flex items-center gap-2 shrink-0 overflow-x-auto">
            {hasPcHost && (
              <button
                onClick={() => setActiveTab('local')}
                className={`flex min-w-0 shrink-0 items-center gap-2 px-3 sm:px-4 py-2.5 rounded-t-2xl text-xs font-black transition-all border-t border-x cursor-pointer ${
                  activeTab === 'local'
                    ? 'bg-zinc-950 border-zinc-800 text-indigo-400 shadow-md'
                    : 'bg-zinc-900/40 border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Cpu className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="sm:hidden">Local Models (PC)</span>
                <span className="hidden sm:inline">Local Hardware Models (VRAM / RAM)</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('cloud')}
              className={`flex min-w-0 shrink-0 items-center gap-2 px-3 sm:px-4 py-2.5 rounded-t-2xl text-xs font-black transition-all border-t border-x cursor-pointer ${
                activeTab === 'cloud'
                  ? 'bg-zinc-950 border-zinc-800 text-amber-400 shadow-md'
                  : 'bg-zinc-900/40 border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Zap className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="sm:hidden">Cloud APIs</span>
                <span className="hidden sm:inline">Cloud Provider Keys</span>
                <span className="hidden sm:inline px-2 py-0.5 text-[9px] font-black rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-black uppercase tracking-wider shadow-sm">
                  Live model probe
                </span>
              </span>
            </button>
          </div>

          {/* TAB 1: LOCAL HARDWARE MODELS */}
          {hasPcHost && activeTab === 'local' && (
            /* One scrolling column, not a pinned block with a scrolling list
               under it. The install row, the company chips and the capability
               chips together are taller than a short window, so on a laptop
               screen the cards below were cut off at the top: all you could see
               of each was "Download Model Weights", with the model's name above
               the fold and no way to scroll to it. */
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <div className="flex flex-wrap gap-2 border-b border-zinc-800/80 bg-zinc-900/20 px-5 py-3">
                {[['pc', 'On this PC'], ['library', 'Ollama library']].map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setLocalView(id)}
                          className={`rounded-xl border px-3.5 py-1.5 text-[11px] font-black transition ${localView === id ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'}`}>
                    {label}
                  </button>
                ))}
              </div>
              {/* The SMARAN catalogue tab is gone: it downloaded models for vLLM, which does
                 not run on Windows, so they never answered (2026-11-07). */}
              <OllamaManager view={localView} onPull={startPull} pullNote={pullNote} setModel={setModel} onClose={onClose} />
            </div>
          )}

          {/* TAB 2: CLOUD PROVIDER KEYS */}
          {activeTab === 'cloud' && (
            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-6">

              {/* Informational Guidance Card */}
              <div className="p-5 rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-950/30 via-zinc-900/80 to-purple-950/30 shadow-xl flex items-start gap-4">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 text-amber-400">
                  <Zap className="w-5 h-5 animate-pulse" />
                </div>
                <div className="space-y-1.5 text-xs">
                  <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                    <span>Provider-confirmed cloud models</span>
                  </h3>
                  <p className="text-zinc-300 leading-relaxed font-semibold">
                    Add a provider key to query its live model-list endpoint. A model is shown only when that provider returns it for the key. Pricing, quota, regions, and rate limits are controlled by the provider account.
                  </p>
                </div>
              </div>

{/* Provider cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {CLOUD_PROVIDERS.map((provider) => {
                  const savedKey = apiKeys[provider.id] || '';
                  const providerConfirmed = (providerModels[provider.id] || []).length > 0;

                  return (
                    <div
                      key={provider.id}
                      className={`rounded-2xl border bg-gradient-to-br ${provider.color} p-5 flex flex-col justify-between space-y-4 shadow-lg transition-all hover:scale-[1.01] hover:shadow-2xl`}
                    >
                      <div className="space-y-3">
                        {/* Header Badge */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg bg-zinc-950/80 border border-zinc-800 text-zinc-300 flex items-center gap-1.5">
                            <Cloud className="w-3 h-3 text-indigo-400" />
                            {provider.badge}
                          </span>
                          <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
                            {provider.tag}
                          </span>
                        </div>

                        {/* Title & Description */}
                        <div>
                          <h4 className="text-base font-black text-white flex items-center justify-between">
                            <span>{provider.name}</span>
                          </h4>
                          <p className="text-xs text-zinc-300 mt-1 leading-relaxed font-semibold">
                            {provider.description}
                          </p>
                        </div>

                        {/* Specs */}
                        <div className="text-[11px] font-bold text-indigo-300 bg-zinc-950/80 border border-zinc-800/80 p-2.5 rounded-xl leading-snug">
                          {provider.specs}
                        </div>

                        {/* Available Models Chips */}
                        <div className="space-y-1">
                          <span className="text-[10px] font-black uppercase text-zinc-400">Models returned for this key:</span>
                          <div className="flex flex-wrap gap-1.5">
                            {(providerModels[provider.id] || []).slice(0, 12).map((m) => (
                              <span key={m} className="text-[10px] font-bold text-zinc-200 bg-zinc-900/90 border border-zinc-700 px-2 py-0.5 rounded-md">
                                {m}
                              </span>
                            ))}
                            {!savedKey && <span className="text-[10px] text-zinc-500">No API key saved; no models are claimed as available.</span>}
                            {savedKey && !providerLoading[provider.id] && !(providerModels[provider.id] || []).length && <span className="text-[10px] text-amber-300">No provider-confirmed models yet. Refresh or check the key.</span>}
                          </div>
                        </div>
                      </div>

                      {/* Direct API Key Action Box */}
                      <div className="pt-3 border-t border-zinc-800/80 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-zinc-300 flex items-center gap-1">
                            <Key className="w-3.5 h-3.5 text-amber-400" /> API Key Setup
                          </span>

                          {/* Direct Clickable 1-Click Link to Key Page */}
                          <a
                            href={provider.getKeyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sm-key-cta relative px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-amber-500 hover:from-amber-300 hover:via-orange-400 hover:to-amber-400 text-zinc-950 text-[11px] font-black flex items-center gap-1.5 shadow-lg shadow-amber-900/35 ring-1 ring-white/30 transition-all cursor-pointer hover:-translate-y-0.5"
                            title={`Click to open ${provider.name} direct API key creation dashboard`}
                          >
                            <span>Get API key</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>

                        {/* Inline Key Entry Input */}
                        <div className="flex items-center gap-2">
                          <input
                            type="password"
                            placeholder={provider.placeholder}
                            defaultValue={savedKey}
                            id={`key-input-${provider.id}`}
                            className="sm-key-well flex-1 bg-zinc-950/90 border border-zinc-700/80 focus:border-amber-400 focus:ring-2 focus:ring-amber-500/20 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 outline-none transition"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const el = document.getElementById(`key-input-${provider.id}`);
                              if (el) handleSaveApiKey(provider.id, el.value);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white font-black text-xs shadow-md ring-1 ring-white/20 transition-all cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                        {providerErrors[provider.id] && <p className="text-[11px] font-bold text-amber-300">{providerErrors[provider.id]}</p>}
                        {savedKey && provider.chatCompatible && (
                          <div className="mt-2 space-y-2">
                            <div className="flex gap-2">
                              <select value={cloudModels[provider.id] || ''} onChange={(e) => chooseCloudModel(provider.id, e.target.value)} disabled={!(providerModels[provider.id] || []).length} className="min-w-0 flex-1 bg-zinc-950 border border-emerald-500/30 rounded-xl px-3 py-2 text-[11px] font-mono text-white outline-none disabled:opacity-60">
                                <option value="">{providerLoading[provider.id] ? 'Loading models from provider…' : 'Save key to load real provider models'}</option>
                                {(providerModels[provider.id] || []).map((modelId) => <option key={modelId} value={modelId}>{modelId}</option>)}
                              </select>
                              <button type="button" onClick={() => loadProviderModels(provider.id, savedKey)} disabled={providerLoading[provider.id]} title="Refresh models from provider" className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-indigo-300 hover:bg-zinc-800 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${providerLoading[provider.id] ? 'animate-spin' : ''}`} /></button>
                            </div>
                            {providerNotices[provider.id] && <p className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-[10px] font-bold leading-relaxed text-sky-200">{providerNotices[provider.id]}</p>}
                            <button type="button" disabled={!cloudModels[provider.id]} onClick={() => setInfoTarget({ kind: 'cloud', provider: provider.id, id: cloudModels[provider.id] })} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-[11px] font-black text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"><Info className="w-3.5 h-3.5" /> Details of the selected model</button>
                            <button type="button" disabled={!cloudModels[provider.id]} onClick={() => { const modelId = cloudModels[provider.id]; localStorage.setItem('sm_cloud_selected_models', JSON.stringify({ provider: provider.id, model: modelId })); chooseCloudModel(provider.id, modelId); setModel?.(`cloud:${provider.id}:${modelId}`); onClose?.(); }} className="w-full rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-[11px] font-black text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50">Use selected Cloud API model in Chat</button>
                          </div>
                        )}
                        {savedKey && !provider.chatCompatible && <p className="text-[10px] font-bold text-zinc-400">{provider.purpose || 'Key saved. This provider is listed for direct access, but it is not connected to the chat engine yet.'}</p>}
                        {savedKey && (
                          <div className={`text-[10px] font-extrabold flex items-center gap-1 ${providerConfirmed ? 'text-emerald-400' : 'text-zinc-400'}`}>
                            <CheckCircle2 className="w-3 h-3" /> {providerConfirmed ? `Provider probe passed for ${provider.name}` : `Key stored in this browser; ${provider.name} access is not confirmed`}
                          </div>
                        )}
                      </div>

                    </div>
                  );
                })}
              </div>

            </div>
          )}

        </div>
      </div>

      {infoTarget && (
        <ModelInfoPanel
          target={infoTarget}
          onClose={() => setInfoTarget(null)}
          onPull={startPull}
          pullNote={pullNote}
        />
      )}
    </>
  );
};

export default ModelHubModal;
