import React, { useState } from 'react';
import {
  Check,
  ClipboardPaste,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

const THEMES = {
  amber: {
    shell: 'sm-key-portal--amber border-amber-500/35 dark:border-amber-400/30',
    glow: 'from-amber-500/20 via-orange-500/10 to-transparent',
    emblem: 'from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/30',
    cta: 'from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:via-orange-400 hover:to-amber-500 shadow-amber-900/35',
    ring: 'focus-within:border-amber-400 focus-within:ring-amber-500/25',
    stepNum: 'text-amber-600 dark:text-amber-300 border-amber-500/30 bg-amber-500/10',
    save: 'from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 shadow-amber-900/30',
  },
  emerald: {
    shell: 'sm-key-portal--emerald border-emerald-500/35 dark:border-emerald-400/30',
    glow: 'from-emerald-500/20 via-teal-500/10 to-transparent',
    emblem: 'from-emerald-400 via-teal-500 to-cyan-500 shadow-emerald-500/30',
    cta: 'from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:via-teal-400 hover:to-emerald-500 shadow-emerald-900/35',
    ring: 'focus-within:border-emerald-400 focus-within:ring-emerald-500/25',
    stepNum: 'text-emerald-600 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
    save: 'from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 shadow-emerald-900/30',
  },
  cloudflare: {
    shell: 'sm-key-portal--cloudflare border-orange-500/35 dark:border-orange-400/30',
    glow: 'from-orange-500/20 via-amber-500/10 to-transparent',
    emblem: 'from-orange-400 via-amber-500 to-yellow-500 shadow-orange-500/30',
    cta: 'from-orange-500 via-amber-500 to-orange-600 hover:from-orange-400 hover:via-amber-400 hover:to-orange-500 shadow-orange-900/35',
    ring: 'focus-within:border-orange-400 focus-within:ring-orange-500/25',
    stepNum: 'text-orange-600 dark:text-orange-300 border-orange-500/30 bg-orange-500/10',
    save: 'from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 shadow-orange-900/30',
  },
  sky: {
    shell: 'sm-key-portal--sky border-sky-500/35 dark:border-sky-400/30',
    glow: 'from-sky-500/20 via-cyan-500/10 to-transparent',
    emblem: 'from-sky-400 via-cyan-500 to-indigo-500 shadow-sky-500/30',
    cta: 'from-sky-500 via-cyan-500 to-indigo-600 hover:from-sky-400 hover:via-cyan-400 hover:to-indigo-500 shadow-sky-900/35',
    ring: 'focus-within:border-sky-400 focus-within:ring-sky-500/25',
    stepNum: 'text-sky-600 dark:text-sky-300 border-sky-500/30 bg-sky-500/10',
    save: 'from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 shadow-sky-900/30',
  },
  indigo: {
    shell: 'sm-key-portal--indigo border-indigo-500/35 dark:border-indigo-400/30',
    glow: 'from-indigo-500/22 via-violet-500/12 to-transparent',
    emblem: 'from-indigo-400 via-violet-500 to-fuchsia-500 shadow-indigo-500/35',
    cta: 'from-indigo-500 via-violet-600 to-indigo-600 hover:from-indigo-400 hover:via-violet-500 hover:to-indigo-500 shadow-indigo-900/40',
    ring: 'focus-within:border-indigo-400 focus-within:ring-indigo-500/25',
    stepNum: 'text-indigo-600 dark:text-indigo-300 border-indigo-500/30 bg-indigo-500/10',
    save: 'from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 shadow-indigo-900/35',
  },
};

const BADGE_TONE = {
  free: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  highlight: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  optional: 'border-zinc-400/35 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300',
  info: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
};

export default function ApiKeyPortalCard({
  theme = 'indigo',
  title,
  subtitle,
  badges = [],
  ctaLabel = 'Get free API key',
  ctaHost = '',
  url,
  value = '',
  onChange,
  onSave,
  placeholder = 'Paste your API key',
  ariaLabel,
  busy = false,
  saved = false,
  steps = null,
  formatHint = '',
  note = '',
  className = '',
}) {
  const [reveal, setReveal] = useState(false);
  const [pasteNotice, setPasteNotice] = useState('');
  const palette = THEMES[theme] || THEMES.indigo;
  const trimmed = String(value || '').trim();

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text && text.trim()) {
        onChange?.(text.trim());
        setPasteNotice('Pasted');
        window.setTimeout(() => setPasteNotice(''), 1400);
      }
    } catch {
      /* Clipboard permission unavailable; manual Ctrl+V works normally */
    }
  };

  return (
    <section className={`sm-key-portal relative overflow-hidden rounded-2xl border p-4 transition-all duration-300 ${palette.shell} ${className}`}>
      {/* Specular top rim */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/25" />
      {/* Ambient spotlight */}
      <div aria-hidden="true" className={`pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-gradient-to-br ${palette.glow} blur-2xl`} />

      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${palette.emblem} text-white shadow-lg ring-1 ring-white/25`}>
            <KeyRound className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="text-xs sm:text-[13px] font-extrabold tracking-tight text-zinc-900 dark:text-white">
                {title}
              </h4>
              {badges.map((b, i) => (
                <span
                  key={`${b.label}-${i}`}
                  className={`rounded-full border px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider ${BADGE_TONE[b.tone] || BADGE_TONE.optional}`}
                >
                  {b.label}
                </span>
              ))}
            </div>
            {subtitle && (
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300/90">
                {subtitle}
              </p>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3 w-3" /> Stays private on this device
              </span>
              {formatHint && (
                <span className="rounded-md border border-zinc-300/70 dark:border-zinc-700/80 bg-zinc-100/80 dark:bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                  {formatHint}
                </span>
              )}
            </div>
          </div>
        </div>

        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={`sm-key-cta group relative inline-flex shrink-0 flex-col items-start sm:items-end justify-center rounded-xl bg-gradient-to-r ${palette.cta} px-3.5 py-2 text-white shadow-lg ring-1 ring-white/25 transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0`}
          >
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-black tracking-tight">
              <Sparkles className="h-3.5 w-3.5 opacity-90" />
              <span>{ctaLabel}</span>
              <ExternalLink className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
            {ctaHost && (
              <span className="mt-0.5 font-mono text-[9.5px] font-medium text-white/80">
                {ctaHost}
              </span>
            )}
          </a>
        )}
      </div>

      {Array.isArray(steps) && steps.length > 0 && (
        <ol className="relative mt-3 grid gap-1.5 sm:grid-cols-3">
          {steps.map((text, idx) => (
            <li
              key={idx}
              className="flex items-center gap-2 rounded-xl border border-zinc-200/80 bg-white/55 px-2.5 py-1.5 text-[10.5px] font-medium text-zinc-700 dark:border-white/8 dark:bg-white/[0.03] dark:text-zinc-300"
            >
              <span className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border text-[10px] font-black ${palette.stepNum}`}>
                {idx + 1}
              </span>
              <span className="truncate">{text}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="relative mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className={`sm-key-well flex flex-1 items-center gap-1.5 rounded-xl border border-zinc-300/90 bg-white/90 px-2.5 py-1.5 ring-0 transition-all dark:border-zinc-700/85 dark:bg-zinc-950/90 ${palette.ring}`}>
          <input
            type={reveal ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel || placeholder}
            className="min-w-0 flex-1 bg-transparent px-1 py-1 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          {typeof navigator !== 'undefined' && navigator.clipboard?.readText && (
            <button
              type="button"
              onClick={handlePaste}
              title="Paste from clipboard"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-bold text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white transition cursor-pointer"
            >
              <ClipboardPaste className="h-3 w-3" />
              <span className="hidden sm:inline">{pasteNotice || 'Paste'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            aria-label={reveal ? 'Hide key' : 'Show key'}
            title={reveal ? 'Hide key' : 'Show key'}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white transition cursor-pointer"
          >
            {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>

        <button
          type="button"
          onClick={onSave}
          disabled={busy || !trimmed}
          className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r ${palette.save} px-4 py-2 text-xs font-black text-white shadow-md ring-1 ring-white/20 transition-all hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-40 disabled:shadow-none cursor-pointer`}
        >
          {busy ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Checking…</span>
            </>
          ) : saved ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Saved</span>
            </>
          ) : (
            <span>Save key</span>
          )}
        </button>
      </div>

      {note && (
        <p className="relative mt-2 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
          {note}
        </p>
      )}
    </section>
  );
}
