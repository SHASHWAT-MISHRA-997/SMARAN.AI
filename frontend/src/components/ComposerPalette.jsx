import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AtSign,
  Blocks,
  Bot,
  Boxes,
  Brain,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronRight,
  Cpu,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Gauge,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MessageSquare,
  Minimize2,
  NotebookPen,
  Plug,
  PlusCircle,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  SquareSlash,
  Terminal,
  Upload,
  Users,
  Video,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { MENTION_CATEGORIES } from '../utils/composerMentionsActions';
import { isChatProvider, parseCloudModel } from '../utils/providerKinds';

const NOT_A_CHAT_MODEL = /allam|jais|guard|whisper|orpheus|tts|embed|rerank|moderation|safeguard|playai/i;

const PROVIDER_DISPLAY = {
  gemini: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA NIM',
  huggingface: 'Hugging Face',
  cohere: 'Cohere',
  deepseek: 'DeepSeek',
  sambanova: 'SambaNova',
  mesh: 'Mesh API',
  openai: 'OpenAI',
  anthropic: 'Claude',
};

const KIND_META = {
  file: { icon: FileCode2, tone: 'text-sky-500 dark:text-sky-400', bg: 'bg-sky-500/12 border-sky-500/25' },
  folder: { icon: Folder, tone: 'text-amber-500 dark:text-amber-400', bg: 'bg-amber-500/12 border-amber-500/25' },
  agent: { icon: Bot, tone: 'text-indigo-500 dark:text-indigo-400', bg: 'bg-indigo-500/12 border-indigo-500/25' },
  plugin: { icon: Blocks, tone: 'text-emerald-500 dark:text-emerald-400', bg: 'bg-emerald-500/12 border-emerald-500/25' },
  mcp: { icon: Plug, tone: 'text-teal-500 dark:text-teal-400', bg: 'bg-teal-500/12 border-teal-500/25' },
  doc: { icon: FileText, tone: 'text-violet-500 dark:text-violet-400', bg: 'bg-violet-500/12 border-violet-500/25' },
  chat: { icon: MessageSquare, tone: 'text-zinc-500 dark:text-zinc-300', bg: 'bg-zinc-500/12 border-zinc-500/25' },
  memory: { icon: Brain, tone: 'text-fuchsia-500 dark:text-fuchsia-400', bg: 'bg-fuchsia-500/12 border-fuchsia-500/25' },
};

const ACTION_ICON = {
  plan: Terminal,
  teamwork: Users,
  swarm: Layers,
  goal: Zap,
  compact: Minimize2,
  learn: Brain,
  browser: Globe,
  vision: Search,
  research: Globe,
  compare: Sparkles,
  enhance: Wand2,
  notes: NotebookPen,
  tasks: CheckSquare,
  schedule: CalendarClock,
  image: ImageIcon,
  video: Video,
  new: PlusCircle,
};

/** Antigravity-style `+` menu anchored above the composer button (desktop wide & compact). */
export function PlusMenuPortal({
  open,
  anchor,
  onClose,
  onOpenMentions,
  onOpenActions,
  onAttachFiles,
  onAttachFolder,
  onOpenApp,
  isWebSearchEnabled = false,
  onToggleWebSearch,
  isRagEnabled = false,
  onToggleRag,
  codeTeam = false,
  onToggleCodeTeam,
  autoCorrect = false,
  onToggleAutoCorrect,
  onEnhancePrompt,
  enhancing = false,
  canEnhance = false,
  onOpenCompare,
  selectedLanguage = 'en',
  languages = [],
  onChangeLanguage,
  activeSection = 'chat',
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !anchor) return null;

  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 310));
  const bottom = Math.max(16, anchor.bottom);

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close composer plus menu"
        onClick={onClose}
        className="fixed inset-0 z-[70] cursor-default bg-transparent"
      />
      <div
        data-testid="composer-plus-menu"
        role="menu"
        className="lg-popover fixed z-[71] w-[296px] max-h-[75vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-white/98 dark:bg-[#18191c]/98 backdrop-blur-xl p-1.5 shadow-2xl"
        style={{ left, bottom }}
      >
        <button
          type="button"
          role="menuitem"
          data-testid="plus-menu-mentions"
          onClick={() => { onClose(); onOpenMentions?.(); }}
          className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <AtSign className="w-4 h-4 text-zinc-700 dark:text-zinc-200 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">Mentions</span>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">Files, folders, agents, plugins & docs</span>
          </div>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400">@</span>
        </button>

        <button
          type="button"
          role="menuitem"
          data-testid="plus-menu-actions"
          onClick={() => { onClose(); onOpenActions?.(); }}
          className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <SquareSlash className="w-4 h-4 text-zinc-700 dark:text-zinc-200 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">Actions</span>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">/plan, /teamwork, /goal, /learn, /vision</span>
          </div>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400">/</span>
        </button>

        <div className="my-1.5 border-t border-zinc-200/80 dark:border-white/[0.07]" />

        <button
          type="button"
          role="menuitem"
          onClick={() => { onClose(); onAttachFiles?.(); }}
          className="w-full flex items-center gap-3 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Attach files</span>
        </button>

        {onAttachFolder && (
          <button
            type="button"
            role="menuitem"
            onClick={() => { onClose(); onAttachFolder(); }}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Upload folder</span>
          </button>
        )}

        <div className="my-1.5 border-t border-zinc-200/80 dark:border-white/[0.07]" />
        <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">Capabilities & Grounding</p>

        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={isWebSearchEnabled}
          data-testid="plus-menu-web"
          onClick={() => onToggleWebSearch?.(!isWebSearchEnabled)}
          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Live Web Search</span>
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isWebSearchEnabled ? 'bg-blue-500/20 text-blue-500 dark:text-blue-400' : 'text-zinc-400'}`}>
            {isWebSearchEnabled ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={isRagEnabled}
          data-testid="plus-menu-rag"
          onClick={() => onToggleRag?.(!isRagEnabled)}
          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Brain className="w-3.5 h-3.5 text-purple-500 shrink-0" />
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Answer from My Files (RAG)</span>
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isRagEnabled ? 'bg-purple-500/20 text-purple-500 dark:text-purple-400' : 'text-zinc-400'}`}>
            {isRagEnabled ? 'ON' : 'OFF'}
          </span>
        </button>

        {activeSection === 'code' && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={codeTeam}
            data-testid="plus-menu-team"
            onClick={() => onToggleCodeTeam?.()}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Multi-Agent Team</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${codeTeam ? 'bg-cyan-500/20 text-cyan-500 dark:text-cyan-300' : 'text-zinc-400'}`}>
              {codeTeam ? 'ON' : 'OFF'}
            </span>
          </button>
        )}

        <div className="flex items-center gap-1 px-1.5 py-1">
          <button
            type="button"
            disabled={enhancing || !canEnhance}
            onClick={() => { onClose(); onEnhancePrompt?.(); }}
            className="flex-1 flex items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-40"
          >
            <Wand2 className="w-3.5 h-3.5 text-fuchsia-500 shrink-0" />
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">Enhance Prompt</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleAutoCorrect?.()}
            title="Toggle automatic typo fix before sending"
            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
              autoCorrect
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.05]'
            }`}
          >
            Auto-Fix {autoCorrect ? 'ON' : 'OFF'}
          </button>
        </div>

        <button
          type="button"
          role="menuitem"
          data-testid="plus-menu-compare"
          onClick={() => { onClose(); onOpenCompare?.(); }}
          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Compare Models Side-by-Side</span>
        </button>

        {languages.length > 0 && (
          <div className="flex items-center gap-2.5 px-3 py-1.5">
            <Globe className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex-1">Reply in</span>
            <select
              aria-label="Reply language"
              value={selectedLanguage}
              onChange={(e) => onChangeLanguage?.(e.target.value)}
              className="text-xs font-bold text-zinc-900 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 outline-none cursor-pointer"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code} className="bg-white dark:bg-zinc-900">
                  {l.flag} {l.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="my-1.5 border-t border-zinc-200/80 dark:border-white/[0.07]" />
        <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">Workspace Apps</p>
        {[
          ['notes', 'Notes', 'Persistent notepad in this chat', NotebookPen],
          ['tasks', 'Tasks', 'Interactive checklist kept across visits', CheckSquare],
          ['schedule', 'Schedule', 'Recurring scheduled automations', CalendarClock],
        ].map(([id, label, hint, Icon]) => (
          <button
            key={id}
            type="button"
            role="menuitem"
            onClick={() => { onClose(); onOpenApp?.(id); }}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Icon className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">{label}</span>
              <span className="block text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{hint}</span>
            </div>
          </button>
        ))}
      </div>
    </>,
    document.body,
  );
}

/**
 * Antigravity-style Model Dropdown anchored above the composer model pill.
 * Loads real Ollama installed models + verified configured Cloud API models.
 */
export function ModelSelectorPortal({
  open,
  anchor,
  onClose,
  selectedModel = 'auto',
  onSelectModel,
  codeTeam = false,
  onSetCodeTeam,
  activeSection = 'chat',
  apiBase = '',
  fetchWithAuth = fetch,
  onOpenUsage,
  onOpenModelHub,
}) {
  const [localModels, setLocalModels] = useState([]);
  const [cloudEntries, setCloudEntries] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);

    const buildCloudList = (modelsMap) => {
      const rows = [];
      for (const [provider, models] of Object.entries(modelsMap || {})) {
        if (!isChatProvider(provider) || !Array.isArray(models)) continue;
        for (const modelId of models) {
          const clean = String(modelId || '').trim();
          if (!clean || NOT_A_CHAT_MODEL.test(clean)) continue;
          rows.push({
            id: `cloud:${provider}:${clean}`,
            provider,
            providerLabel: PROVIDER_DISPLAY[provider] || provider,
            model: clean,
          });
        }
      }
      return rows;
    };

    let cachedModels = {};
    let savedKeys = {};
    try { cachedModels = JSON.parse(localStorage.getItem('sm_cloud_provider_models') || '{}') || {}; } catch {}
    try { savedKeys = JSON.parse(localStorage.getItem('sm_cloud_api_keys') || '{}') || {}; } catch {}
    setCloudEntries(buildCloudList(cachedModels));

    (async () => {
      try {
        const [catRes, keysRes] = await Promise.all([
          fetchWithAuth(`${apiBase}/api/models/catalog`, { credentials: 'include' }).catch(() => null),
          fetchWithAuth(`${apiBase}/api/cloud/keys-status`, { credentials: 'include' }).catch(() => null),
        ]);
        if (!cancelled && catRes?.ok) {
          const catData = await catRes.json().catch(() => ({}));
          if (Array.isArray(catData.installed_models)) {
            setLocalModels(catData.installed_models.map((m) => String(m || '').trim()).filter(Boolean));
          }
        }
        const configured = keysRes?.ok
          ? ((await keysRes.json().catch(() => ({}))).configured_providers || [])
          : [];
        const providersToProbe = Array.from(new Set([...configured, ...Object.keys(savedKeys)]))
          .filter((p) => isChatProvider(p) && (!Array.isArray(cachedModels[p]) || !cachedModels[p].length));

        if (providersToProbe.length && !cancelled) {
          const nextMap = { ...cachedModels };
          await Promise.all(providersToProbe.map(async (provider) => {
            try {
              const res = await fetchWithAuth(`${apiBase}/api/cloud/models`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider, api_key: String(savedKeys[provider] || '').trim() }),
              });
              if (!res?.ok) return;
              const data = await res.json().catch(() => ({}));
              if (Array.isArray(data.models) && data.models.length) {
                nextMap[provider] = data.models;
              }
            } catch { /* ignore individual provider timeouts */ }
          }));
          if (!cancelled) {
            try { localStorage.setItem('sm_cloud_provider_models', JSON.stringify(nextMap)); } catch {}
            setCloudEntries(buildCloudList(nextMap));
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [open, apiBase, fetchWithAuth]);

  const parsedCurrent = useMemo(() => parseCloudModel(selectedModel), [selectedModel]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !anchor) return null;

  const width = Math.min(340, window.innerWidth - 16);
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const bottom = Math.max(16, anchor.bottom);
  const isAuto = !selectedModel || selectedModel === 'auto';

  const pickCloud = (entry) => {
    try {
      const selected = JSON.parse(localStorage.getItem('sm_cloud_selected_models') || '{}') || {};
      selected[entry.provider] = entry.model;
      localStorage.setItem('sm_cloud_selected_models', JSON.stringify(selected));
    } catch {}
    onSetCodeTeam?.(false);
    onSelectModel?.(entry.id);
    onClose();
  };

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close model menu"
        onClick={onClose}
        className="fixed inset-0 z-[70] cursor-default bg-transparent"
      />
      <div
        data-testid="composer-model-menu"
        role="listbox"
        aria-label="Select AI Model"
        className="lg-popover fixed z-[71] rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-white/98 dark:bg-[#18191c]/98 backdrop-blur-xl shadow-2xl overflow-hidden flex flex-col max-h-[420px]"
        style={{ left, bottom, width }}
      >
        <div className="px-3.5 pt-3 pb-1.5 flex items-center justify-between shrink-0">
          <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Model</span>
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />}
        </div>

        <div className="overflow-y-auto px-1.5 pb-1.5 space-y-0.5 flex-1">
          {/* Orchestrator Auto */}
          <button
            type="button"
            role="option"
            aria-selected={isAuto && !codeTeam}
            data-testid="model-option-orchestrator"
            onClick={() => {
              onSetCodeTeam?.(false);
              onSelectModel?.('auto');
              onClose();
            }}
            className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
              isAuto && !codeTeam
                ? 'bg-zinc-100 dark:bg-white/[0.08]'
                : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
            }`}
          >
            <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
              Orchestrator{' '}
              <span className="font-medium text-zinc-500 dark:text-zinc-400">Auto Router</span>
            </span>
            <span className="shrink-0 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
              Smart
            </span>
            {isAuto && !codeTeam ? (
              <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            )}
          </button>

          {/* Multi-agent Orchestrator Team (when in Code section) */}
          {activeSection === 'code' && (
            <button
              type="button"
              role="option"
              aria-selected={codeTeam}
              data-testid="model-option-team"
              onClick={() => {
                onSetCodeTeam?.(true);
                onClose();
              }}
              className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                codeTeam
                  ? 'bg-zinc-100 dark:bg-white/[0.08]'
                  : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                Orchestrator{' '}
                <span className="font-medium text-zinc-500 dark:text-zinc-400">Multi-Agent Team</span>
              </span>
              <span className="shrink-0 rounded-full border border-cyan-500/35 bg-cyan-500/12 px-2 py-0.5 text-[10px] font-semibold text-cyan-600 dark:text-cyan-300">
                Team
              </span>
              {codeTeam ? (
                <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              )}
            </button>
          )}

          {/* Local Ollama Models */}
          {localModels.map((modelId) => {
            const active = selectedModel === modelId && !codeTeam;
            return (
              <button
                key={`local:${modelId}`}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onSetCodeTeam?.(false);
                  onSelectModel?.(modelId);
                  onClose();
                }}
                className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-100 dark:bg-white/[0.08]'
                    : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {modelId}{' '}
                  <span className="font-normal text-zinc-500 dark:text-zinc-400">Local</span>
                </span>
                <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                  Private
                </span>
                {active ? (
                  <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
              </button>
            );
          })}

          {/* Verified Cloud Models */}
          {cloudEntries.slice(0, 24).map((entry) => {
            const active = !codeTeam && parsedCurrent?.provider === entry.provider && parsedCurrent?.model === entry.model;
            return (
              <button
                key={entry.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => pickCloud(entry)}
                className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-100 dark:bg-white/[0.08]'
                    : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {entry.model}{' '}
                  <span className="font-normal text-zinc-500 dark:text-zinc-400">{entry.providerLabel}</span>
                </span>
                {entry.model.endsWith(':free') && (
                  <span className="shrink-0 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                    Free
                  </span>
                )}
                {active ? (
                  <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Footer links (View Usage + Model Hub & API Keys) */}
        <div className="border-t border-zinc-200 dark:border-white/[0.08] p-1.5 space-y-0.5 bg-zinc-50/70 dark:bg-black/20 shrink-0">
          {onOpenUsage && (
            <button
              type="button"
              data-testid="model-menu-view-usage"
              onClick={() => { onClose(); onOpenUsage(); }}
              className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Gauge className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
              <span className="text-[13px] font-medium text-zinc-800 dark:text-zinc-200 flex-1">View Usage</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>
          )}
          {onOpenModelHub && (
            <button
              type="button"
              data-testid="model-menu-open-hub"
              onClick={() => { onClose(); onOpenModelHub(); }}
              className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Boxes className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
              <span className="text-[13px] font-medium text-zinc-800 dark:text-zinc-200 flex-1">Model Hub & API Keys</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** Antigravity-style Shield approval & execution depth menu. */
export function ShieldPolicyPortal({
  open,
  anchor,
  onClose,
  approvalMode = 'smart',
  onSelectApprovalMode,
  codeAutonomy = 'standard',
  onToggleAutonomy,
  activeSection = 'chat',
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !anchor) return null;

  const width = Math.min(312, window.innerWidth - 16);
  const left = Math.max(8, Math.min(anchor.left - width + 32, window.innerWidth - width - 8));
  const bottom = Math.max(16, anchor.bottom);

  const MODES = [
    {
      id: 'manual',
      label: 'Request Review',
      hint: 'Every command requires approval.',
      icon: Eye,
      tone: 'text-zinc-300',
    },
    {
      id: 'default',
      label: 'Default',
      hint: 'Ask before sensitive operations.',
      icon: Lock,
      tone: 'text-zinc-300',
    },
    {
      id: 'smart',
      label: 'Auto',
      badge: 'Default',
      hint: 'Automatically decide if commands run.',
      icon: Shield,
      tone: 'text-sky-400',
    },
    {
      id: 'off',
      label: 'Turbo',
      hint: 'Run all commands without restrictions.',
      icon: ShieldAlert,
      tone: 'text-amber-400',
    },
  ];

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close local permissions menu"
        onClick={onClose}
        className="fixed inset-0 z-[70] cursor-default bg-transparent"
      />
      <div
        data-testid="composer-shield-menu"
        role="menu"
        className="lg-popover fixed z-[71] rounded-2xl border border-zinc-200 dark:border-white/10 bg-white/98 dark:bg-[#1b1c20]/98 backdrop-blur-xl p-1.5 shadow-2xl"
        style={{ left, bottom, width }}
      >
        <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          Local Permissions
        </p>
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = approvalMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              data-testid={`shield-mode-${m.id}`}
              onClick={() => { onSelectApprovalMode?.(m.id); onClose(); }}
              className={`w-full flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                active ? 'bg-zinc-100 dark:bg-white/[0.08]' : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
              }`}
            >
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${m.tone}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{m.label}</span>
                  {m.badge && (
                    <span className="rounded-full bg-zinc-200/80 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 leading-none">
                      {m.badge}
                    </span>
                  )}
                </div>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">{m.hint}</span>
              </div>
              {active && <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0 mt-1" />}
            </button>
          );
        })}

        {activeSection === 'code' && (
          <>
            <div className="my-1.5 border-t border-zinc-200/80 dark:border-white/[0.07]" />
            <p className="px-3 pb-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
              Coding Autonomy
            </p>
            <button
              type="button"
              role="menuitem"
              data-testid="shield-autonomy-toggle"
              onClick={() => { onToggleAutonomy?.(); onClose(); }}
              className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-zinc-100/80 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {codeAutonomy === 'factory' ? (
                <Layers className="w-4 h-4 text-fuchsia-400 shrink-0" />
              ) : (
                <Cpu className="w-4 h-4 text-zinc-400 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {codeAutonomy === 'factory' ? 'Software Factory · 120 Steps' : 'Standard Agent · 48 Steps'}
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                  {codeAutonomy === 'factory'
                    ? 'Full-stack scaffolding + QA gate active'
                    : 'Click to enable Software Factory (120 steps)'}
                </span>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                codeAutonomy === 'factory'
                  ? 'bg-fuchsia-500/20 text-fuchsia-400'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
              }`}>
                {codeAutonomy === 'factory' ? 'Factory' : 'Standard'}
              </span>
            </button>
          </>
        )}
      </div>
    </>,
    document.body,
  );
}

/** Floating autocomplete palette for `@ Mentions` and `/ Actions`. */
export function ComposerAutocompletePortal({
  open,
  mode, // 'mention' | 'action'
  anchor,
  items = [],
  activeIndex = 0,
  onHoverIndex,
  onSelect,
  onClose,
  mentionCategory = 'all',
  onMentionCategoryChange,
  query = '',
  loading = false,
  workspaceOpen = false,
}) {
  const activeItemRef = useRef(null);

  useEffect(() => {
    if (open && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex, items.length]);

  if (!open || !anchor) return null;

  const width = Math.min(540, Math.max(290, anchor.width || 460));
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const bottom = Math.max(16, anchor.bottom);
  const isMention = mode === 'mention';

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close autocomplete palette"
        onClick={onClose}
        className="fixed inset-0 z-[72] cursor-default bg-transparent"
      />
      <div
        data-testid="composer-palette"
        data-mode={mode}
        role="listbox"
        aria-label={isMention ? 'Mentions' : 'Actions'}
        className="lg-popover fixed z-[73] rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-white/98 dark:bg-[#18191c]/98 backdrop-blur-xl shadow-2xl overflow-hidden flex flex-col max-h-[360px]"
        style={{ left, bottom, width }}
      >
        <div className="px-3.5 py-2 border-b border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between gap-2 bg-zinc-50/90 dark:bg-black/20 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isMention ? (
              <AtSign className="w-4 h-4 text-indigo-500 shrink-0" />
            ) : (
              <SquareSlash className="w-4 h-4 text-violet-500 shrink-0" />
            )}
            <span className="text-xs font-black tracking-tight text-zinc-900 dark:text-zinc-100">
              {isMention ? 'Mentions' : 'Actions'}
            </span>
            {query ? (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 truncate max-w-[160px]">
                {isMention ? `@${query}` : `/${query}`}
              </span>
            ) : (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isMention ? 'Attach file, agent, plugin, doc, or memory' : 'Run workflow, memory, or studio action'}
              </span>
            )}
          </div>
          <span className="hidden sm:inline text-[10px] text-zinc-400 dark:text-zinc-500 font-semibold shrink-0">
            ↑↓ Navigate · ↵ Select · Esc
          </span>
        </div>

        {isMention && (
          <div className="px-2.5 py-1.5 border-b border-zinc-200/60 dark:border-white/[0.06] flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 bg-white/60 dark:bg-transparent">
            {MENTION_CATEGORIES.map((cat) => {
              const active = mentionCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onMentionCategoryChange?.(cat.id)}
                  className={`shrink-0 px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="overflow-y-auto p-1.5 space-y-0.5 flex-1">
          {loading && !items.length && (
            <div className="px-3 py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Loading workspace & extensions…
            </div>
          )}
          {!loading && !items.length && (
            <div className="px-3 py-5 text-center space-y-1">
              <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                No matching {isMention ? 'mentions' : 'actions'}
              </p>
              {isMention && !workspaceOpen && mentionCategory === 'file' && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Open a project folder in the sidebar to mention project files and folders.
                </p>
              )}
            </div>
          )}
          {items.map((item, idx) => {
            const active = idx === activeIndex;
            const kindStyle = KIND_META[item.kind] || KIND_META.file;
            const Icon = isMention ? kindStyle.icon : (ACTION_ICON[item.id] || SquareSlash);
            return (
              <button
                key={isMention ? `${item.kind}:${item.id}` : item.id}
                ref={active ? activeItemRef : null}
                type="button"
                role="option"
                aria-selected={active}
                data-testid={isMention ? `mention-item-${item.kind}-${item.id}` : `action-item-${item.id}`}
                onMouseEnter={() => onHoverIndex?.(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect?.(item);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-50 dark:bg-white/[0.09] ring-1 ring-indigo-500/40'
                    : 'hover:bg-zinc-100/80 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                  isMention ? kindStyle.bg : 'bg-violet-500/12 border-violet-500/25'
                }`}>
                  <Icon className={`w-3.5 h-3.5 ${isMention ? kindStyle.tone : 'text-violet-500 dark:text-violet-400'}`} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                      {isMention ? item.label : item.command}
                    </span>
                    {!isMention && (
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                        {item.label}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {isMention ? item.subtitle : item.description}
                  </p>
                </div>
                {item.badge && (
                  <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** Removable pills rendered above the input bar for attached @ Mentions. */
export function AttachedMentionsBar({ mentions = [], onRemove }) {
  if (!mentions.length) return null;
  return (
    <div
      data-testid="attached-mentions-bar"
      className="max-w-4xl mx-auto mb-1.5 flex flex-wrap items-center gap-1.5"
    >
      {mentions.map((m) => {
        const meta = KIND_META[m.kind] || KIND_META.file;
        const Icon = meta.icon;
        return (
          <span
            key={`${m.kind}:${m.id}`}
            title={`${m.kind}: ${m.id}`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-bold ${meta.bg} text-zinc-800 dark:text-zinc-100`}
          >
            <Icon className={`w-3 h-3 shrink-0 ${meta.tone}`} />
            <span className="max-w-[180px] truncate">@{m.label || m.id}</span>
            <button
              type="button"
              onClick={() => onRemove?.(m)}
              aria-label={`Remove mention ${m.label || m.id}`}
              className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
