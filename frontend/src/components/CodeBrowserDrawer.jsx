import React, { useCallback, useEffect, useState } from 'react';
import {
  Globe, X, ArrowLeft, RefreshCw, MousePointerClick,
  ArrowUp, ArrowDown, Monitor, Hand, Power, Send, Loader2, ExternalLink, Play,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * In-Built Browser panel embedded directly inside SMARAN.AI Code.
 * Lets both the user and the coding agent open, inspect, click, type, test local
 * dev servers or websites, take over the real Chromium window to log in / publish,
 * and hand control back seamlessly.
 */
export default function CodeBrowserDrawer({ open, onClose }) {
  const [urlInput, setUrlInput] = useState('http://localhost:3000');
  const [taskInput, setTaskInput] = useState('');
  const [state, setState] = useState({
    open: false,
    window: false,
    taken: false,
    url: '',
    title: '',
    action: '',
    screenshot: '',
    elements: [],
    text: '',
    summary: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typeTarget, setTypeTarget] = useState('');
  const [typeValue, setTypeValue] = useState('');
  const [typeEnter, setTypeEnter] = useState(true);
  const [autoSteps, setAutoSteps] = useState([]);
  const [autoRunning, setAutoRunning] = useState(false);

  const refresh = useCallback(async () => {
    if (!open) return;
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse/code-browser`);
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({ ...prev, ...data }));
        if (data.url && data.url !== 'about:blank') {
          setUrlInput((curr) => curr || data.url);
        }
      }
    } catch {
      /* backend may be offline on standalone mobile */
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    refresh();
    const timer = setInterval(refresh, 2500);
    const onRefresh = () => { void refresh(); };
    window.addEventListener('smaran:code-browser-refresh', onRefresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('smaran:code-browser-refresh', onRefresh);
    };
  }, [open, refresh]);

  const act = async (payload) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse/code-browser/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setState((prev) => ({ ...prev, ...data }));
      if (data.refused) setError(data.summary || 'The browser did not take that step.');
      else if (data.url) setUrlInput(data.url);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const controlWindow = async (endpoint) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse/code-browser/${endpoint}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setState((prev) => ({ ...prev, ...data }));
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const runAutonomous = async (e) => {
    e.preventDefault();
    if (!taskInput.trim() || autoRunning) return;
    setAutoRunning(true);
    setError('');
    setAutoSteps([]);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Its own browser (localhost allowed, kept open, shown here), not
        // the Live Browser's separate window.
        body: JSON.stringify({ task: taskInput.trim(), target: 'code' }),
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || `HTTP ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const ev = JSON.parse(line);
            if (ev.type === 'step' || ev.type === 'done' || ev.type === 'error') {
              setAutoSteps((prev) => [...prev.slice(-8), ev]);
              if (ev.screenshot) setState((prev) => ({ ...prev, screenshot: ev.screenshot, url: ev.url || prev.url }));
              if (ev.type === 'error') setError(ev.message || 'Browser task failed');
            }
          } catch { /* skip malformed line */ }
        }
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setAutoRunning(false);
      void refresh();
    }
  };

  if (!open) return null;

  return (
    <aside
      aria-label="In-Built Browser"
      className="fixed right-3 top-14 bottom-24 z-40 flex w-[min(94vw,480px)] flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-xl"
    >
      <header className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="h-4 w-4 shrink-0 text-cyan-400" />
          <span className="truncate text-xs font-bold">SMARAN In-Built Browser</span>
          {state.open && (
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
              {state.taken ? 'Interactive Window' : 'Live'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!state.taken ? (
            <button
              type="button"
              onClick={() => controlWindow('take-over')}
              disabled={busy}
              title="Open real Chromium window on this PC (log in / operate manually)"
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              <Monitor className="h-3 w-3" /> Open Window
            </button>
          ) : (
            <button
              type="button"
              onClick={() => controlWindow('hand-back')}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Hand className="h-3 w-3" /> Hand Back
            </button>
          )}
          <button
            type="button"
            onClick={() => controlWindow('close')}
            disabled={busy || !state.open}
            title="Close browser session"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400 disabled:opacity-30"
          >
            <Power className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide In-Built Browser"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <form
        onSubmit={(e) => { e.preventDefault(); act({ action: 'open', url: urlInput.trim() }); }}
        className="flex items-center gap-1.5 border-b border-zinc-800 bg-zinc-900/70 px-2.5 py-2"
      >
        <button
          type="button"
          onClick={() => act({ action: 'back' })}
          disabled={busy}
          title="Back"
          className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => act({ action: 'read' })}
          disabled={busy}
          title="Refresh view"
          className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        </button>
        <input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="http://localhost:3000 or https://..."
          className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-white outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          disabled={busy || !urlInput.trim()}
          className="rounded-lg bg-cyan-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
        >
          Go
        </button>
      </form>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200">
            {error}
          </div>
        )}

        {state.title || state.url ? (
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="truncate font-semibold text-zinc-200">{state.title || state.url}</span>
            {state.url && (
              <a
                href={state.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-cyan-400 hover:underline"
              >
                <ExternalLink className="h-3 w-3" /> Open externally
              </a>
            )}
          </div>
        ) : null}

        <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
          {state.screenshot ? (
            <img
              src={state.screenshot}
              alt="In-Built Browser viewport"
              className="w-full max-h-[280px] object-contain"
            />
          ) : (
            <div className="flex h-40 flex-col items-center justify-center gap-2 px-4 text-center text-[11px] text-zinc-500">
              <Globe className="h-6 w-6 text-zinc-600" />
              <span>Enter any local dev URL (e.g. http://localhost:3000) or website above, or ask the Code agent to open & test it.</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => act({ action: 'scroll', direction: 'up' })}
            disabled={busy || !state.open}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] hover:bg-zinc-800 disabled:opacity-40"
          >
            <ArrowUp className="h-3 w-3" /> Scroll up
          </button>
          <button
            type="button"
            onClick={() => act({ action: 'scroll', direction: 'down' })}
            disabled={busy || !state.open}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] hover:bg-zinc-800 disabled:opacity-40"
          >
            <ArrowDown className="h-3 w-3" /> Scroll down
          </button>
        </div>

        {Array.isArray(state.elements) && state.elements.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Clickable / Input Elements (click to trigger)
            </p>
            <div className="flex max-h-36 flex-wrap gap-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/50 p-2">
              {state.elements.map((el) => {
                const idx = el.id ?? el.n;
                const label = el.text || el.label || el.placeholder || el.tag || `#${idx}`;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (['input', 'textarea', 'select'].includes(String(el.tag || '').toLowerCase())) {
                        setTypeTarget(String(idx));
                      } else {
                        act({ action: 'click', element: Number(idx) });
                      }
                    }}
                    disabled={busy}
                    className="inline-flex max-w-[200px] items-center gap-1 truncate rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-[10px] text-zinc-200 hover:border-cyan-500/60 hover:text-cyan-200"
                    title={`${el.tag || 'el'} #${idx}: ${label}`}
                  >
                    <MousePointerClick className="h-2.5 w-2.5 shrink-0 text-cyan-400" />
                    <span className="font-mono text-zinc-400">[{idx}]</span>
                    <span className="truncate">{String(label).slice(0, 32)}</span>
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!typeTarget.trim()) return;
                act({ action: 'type', element: Number(typeTarget), text: typeValue, enter: typeEnter });
              }}
              className="flex items-center gap-1.5"
            >
              <input
                value={typeTarget}
                onChange={(e) => setTypeTarget(e.target.value)}
                placeholder="#id"
                className="w-14 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-mono outline-none focus:border-cyan-500"
              />
              <input
                value={typeValue}
                onChange={(e) => setTypeValue(e.target.value)}
                placeholder="Text to type…"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] outline-none focus:border-cyan-500"
              />
              <label className="flex items-center gap-1 text-[10px] text-zinc-400">
                <input type="checkbox" checked={typeEnter} onChange={(e) => setTypeEnter(e.target.checked)} />
                Enter
              </label>
              <button
                type="submit"
                disabled={busy || !typeTarget.trim()}
                className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-500 disabled:opacity-40"
                title="Type into element"
              >
                <Send className="h-3 w-3" />
              </button>
            </form>
          </div>
        )}

        <form onSubmit={runAutonomous} className="space-y-1.5 border-t border-zinc-800 pt-2.5">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            Autonomous Browser Agent (operate, test &amp; verify)
          </label>
          <div className="flex gap-1.5">
            <input
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="e.g. Open http://localhost:3000, test login & report errors"
              className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={autoRunning || !taskInput.trim()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              {autoRunning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              Run
            </button>
          </div>
          {autoSteps.length > 0 && (
            <ul className="max-h-28 overflow-y-auto space-y-1 rounded-lg bg-zinc-900/70 p-2 text-[10px] text-zinc-300">
              {autoSteps.map((s, idx) => (
                <li key={idx} className="truncate">
                  {s.type === 'done'
                    ? `✓ ${s.answer}`
                    : s.type === 'error'
                      ? `✗ ${s.message}`
                      : `• [${s.step}] ${s.action}: ${s.result}`}
                </li>
              ))}
            </ul>
          )}
        </form>
      </div>
    </aside>
  );
}
