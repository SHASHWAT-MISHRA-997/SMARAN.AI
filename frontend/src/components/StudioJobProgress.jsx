import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Clock, ExternalLink, Globe, Loader2, Sparkles } from 'lucide-react';
import { formatElapsed } from './GenerationProgress';

const RAW_ENGINE_RE = /\b(hugging\s*face|ai\s*horde|nvidia|cloudflare|wan\s*2\.?2|ltx(?:-?video)?|gradio|storyboard|space)\b/i;

function cleanProgressMessage(msg, kind) {
  const text = String(msg || '').trim();
  if (!text) return '';
  if (RAW_ENGINE_RE.test(text)) {
    return kind === 'video' ? 'Generating video frames cleanly…' : 'Generating high-resolution visual…';
  }
  return text;
}

/**
 * Real stage-driven progress card for Image Studio & Video Studio.
 *
 * Every percentage, stage status, research source, and elapsed second shown
 * here comes directly from backend job state and real wall-clock timestamps.
 */
export default function StudioJobProgress({ job, kind, providerLabel, stopping }) {
  const running = job?.status === 'running';
  const mountMs = useRef(Date.now());
  const startedMs = job?.started ? job.started * 1000 : mountMs.current;
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!running) {
      setNowMs(Date.now());
      return undefined;
    }
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  const elapsedSec = running
    ? Math.max(0, (nowMs - startedMs) / 1000)
    : job?.updated && job?.started
      ? Math.max(0, job.updated - job.started)
      : Math.max(0, (nowMs - startedMs) / 1000);

  const hasPct = typeof job?.progress === 'number' && !Number.isNaN(job.progress);
  const pct = hasPct ? Math.min(100, Math.max(0, Math.round(job.progress))) : null;
  const stages = Array.isArray(job?.stages) ? job.stages.filter((s) => s.status !== 'skipped') : [];
  const sources = Array.isArray(job?.research_sources) ? job.research_sources : [];
  const rawMessages = Array.isArray(job?.messages) ? job.messages : [];
  const detailText = cleanProgressMessage(job?.stage_detail, kind);
  const seen = new Set();
  const recentMessages = rawMessages
    .map((m) => cleanProgressMessage(m, kind))
    .filter((m) => {
      if (!m || m === detailText || seen.has(m)) return false;
      seen.add(m);
      return true;
    })
    .slice(-3);

  const title = running
    ? stopping
      ? 'Cancelling generation'
      : job?.stage || `Creating your ${kind}`
    : job?.status === 'stopped'
      ? 'Generation stopped'
      : job?.status === 'completed'
        ? 'Your creation is ready'
        : 'Generation finished without an output';

  return (
    <div className="space-y-3">
      <div className="studio-job-heading">
        <span className="flex items-center gap-2 min-w-0">
          {running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-500 shrink-0" />
          ) : (
            <i className="studio-job-dot" />
          )}
          <span className="truncate">{title}</span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {providerLabel && (
            <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              {providerLabel}
            </span>
          )}
          <span className="studio-timer-pill" aria-label="Elapsed time">
            <Clock className="h-3 w-3" />
            <span>{formatElapsed(elapsedSec)}</span>
          </span>
          {pct !== null && (
            <span className="studio-pct-pill" aria-label="Progress percentage">
              {pct}%
            </span>
          )}
        </div>
      </div>

      {running && (
        pct !== null ? (
          <div className="studio-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="studio-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        ) : (
          <div className="studio-job-track"><span /></div>
        )
      )}

      {stages.length > 0 && (
        <ul className="studio-stage-list" aria-label="Pipeline stages">
          {stages.map((st) => (
            <li key={st.id} className={`studio-stage-item is-${st.status}`}>
              {st.status === 'done' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : st.status === 'active' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-500" />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0 opacity-45" />
              )}
              <span>{st.label}</span>
            </li>
          ))}
        </ul>
      )}

      {detailText && running && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 text-violet-500 shrink-0" />
          <span>{detailText}</span>
        </p>
      )}

      {recentMessages.length > 0 && (running || job?.status !== 'completed') && (
        <div className="space-y-0.5">
          {recentMessages.map((m, i) => (
            <p key={i} className="text-[11px] text-zinc-600 dark:text-zinc-400">
              {m}
            </p>
          ))}
        </div>
      )}

      {sources.length > 0 && (
        <details className="studio-sources-box">
          <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
            <Globe className="h-3.5 w-3.5 text-indigo-500" />
            <span>Researched {sources.length} web {sources.length === 1 ? 'source' : 'sources'}</span>
          </summary>
          <ul className="mt-2 space-y-1">
            {sources.map((src, idx) => (
              <li key={idx} className="text-[11px]">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <span className="truncate max-w-[420px]">{src.title || src.url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
