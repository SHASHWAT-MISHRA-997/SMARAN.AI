import React, { useEffect, useRef, useState } from 'react';
import { Globe, Loader2, AlertCircle, Square, Play, ShieldCheck, ExternalLink, X, Monitor, HelpCircle, ArrowLeft, RotateCw } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { runPhoneLlm, searchPublicSources } from '../utils/phoneStudios';
import { useDisplayLanguage } from '../utils/i18n';

/* Live browsing: SMARAN opens a real browser window on the computer and works
   through a task in it - opening pages, reading, clicking, typing - while each
   step appears here with a screenshot. The backend does the work
   (backend/app/live_browser.py); this screen starts it, shows it, stops it.

   It runs on the computer. A phone paired with that computer drives the
   computer's browser; a phone on its own has nothing to drive. */

const card = 'sm-glass-card rounded-2xl';
const field = 'w-full rounded-xl border border-indigo-500/25 bg-white/90 dark:bg-zinc-950/90 '
  + 'px-3.5 py-2.5 text-sm text-zinc-900 dark:text-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25';

const EXAMPLES = [
  'Find today\'s top headline on bbc.com/news',
  'What is the current price of the iPhone 16 on apple.com/in?',
  'Search Wikipedia for Chandrayaan-3 and tell me its launch date',
  'Find three highly rated Python courses on YouTube',
];

/* "Whole computer": the same loop over the whole screen - any app, not only
   a browser (backend/app/computer_agent.py). It clicks and types with your
   mouse and keyboard, so it needs Computer use on in Settings. */
const COMPUTER_EXAMPLES = [
  'Open Notepad and write a short note saying the build passed',
  'Open the Calculator and work out 1234 x 56',
  'Open Settings and tell me which Windows version this is',
];

const ACTION_LABEL = {
  open: 'Opened a page',
  click: 'Clicked',
  type: 'Typed',
  scroll: 'Scrolled',
  back: 'Went back',
};

const LIBRARY_KEY = 'smaran_browser_result_library';

export default function LiveBrowser({ owner, onOpenPairing }) {
  const { t } = useDisplayLanguage();
  const libraryKey = `${LIBRARY_KEY}:${owner || 'local'}`;
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [task, setTask] = useState('');
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState([]);
  const [note, setNote] = useState('');
  const [answer, setAnswer] = useState(null);
  const [library, setLibrary] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(libraryKey) || '[]'); return Array.isArray(saved) ? saved : []; }
    catch { return []; }
  });
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryStatus, setLibraryStatus] = useState('');
  const [error, setError] = useState('');
  const [enlarged, setEnlarged] = useState('');
  const endRef = useRef(null);
  const [mode, setMode] = useState('browser');     // 'browser' | 'computer'
  const sessionRef = useRef('');
  const computer = mode === 'computer';
  const [directUrl, setDirectUrl] = useState('https://example.com');
  const [directState, setDirectState] = useState({ open: false, url: '', title: '', screenshot: '', elements: [], summary: '' });
  const [directBusy, setDirectBusy] = useState(false);

  const actDirect = async (payload) => {
    if (phoneStandalone) {
      if (payload?.url) {
        setTask(`Open ${payload.url} and summarize what is on the page.`);
      }
      return;
    }
    setDirectBusy(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse/code-browser/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `In-built browser failed (${res.status})`);
      setDirectState((prev) => ({ ...prev, ...data }));
      if (data.refused) setError(data.summary || 'In-built browser could not open that URL.');
      else if (data.url) setDirectUrl(data.url);
    } catch (err) {
      setError(err.message || 'In-built browser action failed.');
    } finally {
      setDirectBusy(false);
    }
  };

  function saveLibrary(items, message) {
    try {
      localStorage.setItem(libraryKey, JSON.stringify(items));
      setLibrary(items);
      setLibraryStatus(message);
      return true;
    } catch {
      setLibraryStatus('Could not save the library on this device.');
      return false;
    }
  }

  const nativePhone = isNativeApp();
  const phoneStandalone = !API_BASE && nativePhone && !loadLink()?.url;

  useEffect(() => {
    if (phoneStandalone) {
      setStatus({ available: true, browser: 'Mobile Web Agent' });
      setStatusError('');
      return;
    }
    fetchWithAuth(`${API_BASE}/api/browse/status`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then(setStatus)
      .catch(() => setStatusError('Could not reach SMARAN.AI on your computer. Is the desktop app running?'));
  }, [phoneStandalone]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [steps, answer]);

  /* The live view: how long it has been working, and a way to tell it
     something mid-task (app/agent_steer.py) instead of only stopping it. */
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [steerText, setSteerText] = useState('');
  const [steerNote, setSteerNote] = useState('');
  useEffect(() => {
    if (!running || !startedAt) return undefined;
    const tick = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [running, startedAt]);
  const steer = async (event) => {
    event?.preventDefault();
    const text = steerText.trim();
    if (!text || !running) return;
    setSteerNote('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/browse/steer`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, kind: computer ? 'computer' : 'browse' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'It could not be told.');
      setSteerText('');
      setSteerNote('Sent - it reads this before its next step.');
    } catch (err) {
      setSteerNote(err.message);
    }
  };

  const start = async (event) => {
    event?.preventDefault();
    const wanted = task.trim();
    if (!wanted || running) return;
    setRunning(true);
    setStartedAt(Date.now());
    setElapsed(0);
    setSteerNote('');
    setSteps([]);
    setAnswer(null);
    setError('');
    setNote('');
    try {
      if (phoneStandalone) {
        if (computer) {
          setMode('browser');
        }
        setNote('Searching live web sources on phone…');
        const fullUrlMatch = wanted.match(/https?:\/\/[^\s)]+/i);
        const domainMatch = !fullUrlMatch && wanted.match(/\b([a-z0-9-]+(?:\.[a-z]{2,})+(?:\/[^\s),?!]*)?)\b/i);
        const targetUrl = fullUrlMatch ? fullUrlMatch[0] : (domainMatch ? `https://${domainMatch[1]}` : '');
        const sources = await searchPublicSources(wanted, 5);
        setSteps([{ step: 1, action: 'open', result: targetUrl ? `Targeting ${targetUrl}` : `Found ${sources.length} live source${sources.length === 1 ? '' : 's'}`, thought: wanted, url: targetUrl || sources[0]?.url || '' }]);
        let pageText = '';
        const fetchUrl = targetUrl || sources[0]?.url || '';
        if (fetchUrl) {
          setNote(`Reading ${fetchUrl}…`);
          try {
            const edgeRes = await fetch('https://srv2186499.hstgr.cloud/api/reader', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: fetchUrl, max_chars: 6000 }),
              signal: AbortSignal.timeout(10000),
            });
            if (edgeRes.ok) {
              const edgeData = await edgeRes.json().catch(() => null);
              if (edgeData?.ok && edgeData?.content) {
                pageText = String(edgeData.content).slice(0, 6000);
              }
            }
          } catch { /* fall back to r.jina.ai below */ }
          if (!pageText) {
            try {
              const readerRes = await fetch(`https://r.jina.ai/${fetchUrl}`, { signal: AbortSignal.timeout(12000) });
              if (readerRes.ok) pageText = (await readerRes.text()).slice(0, 6000);
            } catch { /* fallback to public search sources */ }
          }
          setSteps((all) => [...all, { step: 2, action: 'click', result: pageText ? 'Extracted live webpage content' : 'Cross-referencing search snippets', url: fetchUrl }]);
        }
        setNote('Synthesizing verified findings…');
        const context = [
          pageText ? `Page Content (${fetchUrl}):\n${pageText}` : '',
          sources.length ? `Search Results:\n${sources.map((s, i) => `[${i + 1}] ${s.title} (${s.url}): ${s.snippet}`).join('\n')}` : '',
        ].filter(Boolean).join('\n\n') || 'Use general knowledge and note if live page content was unavailable.';
        const reply = await runPhoneLlm({
          system: 'You are SMARAN Web Research Agent. Answer the user query clearly, concisely, and accurately using the fetched web/page context.',
          prompt: `Task: ${wanted}\n\nFetched Web Context:\n${context}`,
        });
        setSteps((all) => [...all, { step: all.length + 1, action: 'scroll', result: 'Compiled mobile web report' }]);
        setAnswer({ answer: reply, url: fetchUrl, task: wanted });
        return;
      }
      const res = await fetchWithAuth(`${API_BASE}${computer ? '/api/computer/run' : '/api/browse'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(computer ? { goal: wanted } : { task: wanted }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `The browser could not be started (${res.status}).`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === 'session') sessionRef.current = event.token;
          else if (event.type === 'status') setNote(event.message);
          else if (event.type === 'step' && computer) {
            setNote('');
            setSteps((all) => [...all, {
              step: event.n, action: event.label, thought: event.thought,
              result: event.result + (event.model ? ` · seen by ${event.model}${event.where && event.where !== 'local' ? ` (${event.where})` : ''}` : ''),
              failed: event.ok === false,
              screenshot: event.screenshot ? `data:image/jpeg;base64,${event.screenshot}` : '',
            }]);
          }
          else if (event.type === 'step') { setNote(''); setSteps((all) => [...all, event]); }
          else if (event.type === 'done' && computer) setAnswer({ answer: event.summary });
          else if (event.type === 'question') setAnswer({ answer: event.question, question: true });
          else if (event.type === 'done') setAnswer({ ...event, task: wanted });
          else if (event.type === 'steered') {
            setSteerNote('');
            setSteps((all) => [...all, { said: true, notes: event.notes, key: `said-${event.step}-${all.length}` }]);
          }
          else if (event.type === 'stopped') setNote('Stopped.');
          else if (event.type === 'error') setError(event.message);
        }
      }
    } catch (err) {
      setError(err.message || 'Live browsing stopped unexpectedly.');
    } finally {
      setRunning(false);
      // A note still marked "sent" when the run ends was never read.
      setSteerNote((n) => (n.startsWith('Sent') ? 'It stopped before reading your last note.' : n));
    }
  };

  const stop = async () => {
    setNote('Stopping after this step…');
    try {
      if (computer) {
        await fetchWithAuth(`${API_BASE}/api/control/stop`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: sessionRef.current || undefined }),
        });
      } else {
        await fetchWithAuth(`${API_BASE}/api/browse/stop`, { method: 'POST' });
      }
    } catch { /* shown by the stream */ }
  };

  // The whole-computer mode needs no browser; only the browser mode does.
  const ready = !statusError && (computer ? Boolean(status) : status?.available);

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-6 sm-cyber-grid">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="sm-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full sm-neon-badge text-[10px] font-black uppercase tracking-[0.18em] text-cyan-600 dark:text-cyan-300">
              <span className={`h-2 w-2 rounded-full ${running ? 'bg-rose-500 animate-ping' : 'bg-emerald-400'}`} />
              <span>{nativePhone ? 'MOBILE WEB AGENT' : computer ? 'FULL DESKTOP OPERATOR' : 'AUTONOMOUS WEB AGENT'}</span>
            </div>
            <h1 className="flex items-center gap-2.5 text-xl sm:text-2xl font-black text-zinc-900 dark:text-white">
              <Globe className="h-6 w-6 text-indigo-500" /> {t('live_browser_title', nativePhone ? 'Live Browser' : 'Live Browser & Computer Use')}
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
              {nativePhone
                ? 'Search live web sources, extract any webpage, and synthesize verified findings directly on your phone.'
                : 'Give it a mission and watch every live frame: SMARAN drives a real browser or desktop window on your computer, clicks, types, steers mid-flight, and reports verified findings.'}
            </p>
          </div>

          {!nativePhone && (
            <div className="grid w-full grid-cols-2 rounded-2xl border border-indigo-500/25 bg-zinc-100/80 dark:bg-zinc-900/90 p-1 shadow-inner sm:inline-flex sm:w-auto" role="tablist" aria-label="What SMARAN drives">
              {[['browser', 'Browser', Globe], ['computer', 'Whole computer', Monitor]].map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={mode === id} disabled={running}
                        onClick={() => { setMode(id); setSteps([]); setAnswer(null); setError(''); }}
                        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition cursor-pointer sm:px-3.5 ${mode === id ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-[0_0_16px_rgba(99,102,241,0.4)]' : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'}`}>
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <section className={`${card} space-y-3 p-4`}>
          <button type="button" className="text-sm font-bold" aria-expanded={libraryOpen} onClick={() => setLibraryOpen(open => !open)}>
            Library ({library.length})
          </button>
          {libraryStatus && <p role="status" className="text-xs">{libraryStatus}</p>}
          {libraryOpen && (library.length ? library.map(item => <details key={item.id} className="rounded-xl border p-3">
            <summary className="cursor-pointer break-words text-sm font-semibold">{item.task}</summary>
            <p className="my-2 whitespace-pre-wrap break-words text-sm">{item.answer}</p>
            {typeof item.url === 'string' && /^https?:\/\//i.test(item.url) && (
              <button type="button" onClick={() => actDirect({ action: 'open', url: item.url })}
                className="mr-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-500 underline cursor-pointer">
                <Globe className="h-3 w-3" /> Open in In-Built Browser
              </button>
            )}
            <button type="button" className="text-xs text-rose-500" onClick={() => saveLibrary(library.filter(row => row.id !== item.id), 'Result removed.')}>Remove result</button>
          </details>) : <p className="text-sm text-zinc-600 dark:text-zinc-400">No saved browser results yet.</p>)}
        </section>

        {statusError && (
          <div className={`${card} flex items-start gap-3 p-4 text-sm text-amber-700 dark:text-amber-300`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 space-y-2"><p>{statusError}</p>
              {isNativeApp() && !loadLink()?.url && <button type="button" onClick={onOpenPairing}
                className="rounded-lg border px-3 py-2 text-xs font-semibold">Link computer</button>}
            </div>
          </div>
        )}

        {status && !status.available && !computer && (
          <div className={`${card} flex items-start gap-3 p-4 text-sm text-amber-700 dark:text-amber-300`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>No Chrome, Chromium, Edge or Brave was found on this computer. Install one of them and come back.</p>
          </div>
        )}

        {ready && !computer && !phoneStandalone && (
          <section className={`${card} space-y-3 p-4 sm:p-5`} aria-label="In-built browser viewport">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-300 flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5" /> In-Built Browser (No External Tabs)
              </p>
              {directState.open && (
                <button
                  type="button"
                  disabled={directBusy}
                  onClick={async () => {
                    setDirectBusy(true);
                    try {
                      await fetchWithAuth(`${API_BASE}/api/browse/code-browser/close`, { method: 'POST' });
                      setDirectState({ open: false, url: '', title: '', screenshot: '', elements: [], summary: '' });
                    } finally { setDirectBusy(false); }
                  }}
                  className="text-[11px] font-semibold text-zinc-500 hover:text-rose-400 cursor-pointer"
                >
                  Close Session
                </button>
              )}
            </div>
            <form
              onSubmit={(e) => { e.preventDefault(); if (directUrl.trim()) actDirect({ action: 'open', url: directUrl.trim() }); }}
              className="flex items-center gap-2"
            >
              <button type="button" disabled={directBusy || !directState.open} onClick={() => actDirect({ action: 'back' })}
                      title="Back" className="rounded-xl border border-zinc-300 dark:border-zinc-700 p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button type="button" disabled={directBusy || !directState.open} onClick={() => actDirect({ action: 'read' })}
                      title="Reload" className="rounded-xl border border-zinc-300 dark:border-zinc-700 p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer">
                <RotateCw className={`h-4 w-4 ${directBusy ? 'animate-spin' : ''}`} />
              </button>
              <input
                type="url"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                data-testid="inbuilt-browser-url"
                placeholder="https://example.com or http://localhost:3000"
                className={`${field} flex-1`}
              />
              <button
                type="submit"
                data-testid="inbuilt-browser-go"
                disabled={directBusy || !directUrl.trim()}
                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
              >
                {directBusy ? 'Loading…' : 'Open'}
              </button>
            </form>
            {directState.screenshot && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="truncate font-semibold text-zinc-800 dark:text-zinc-200">{directState.title || directState.url}</span>
                </div>
                <button type="button" onClick={() => setEnlarged(directState.screenshot)} className="block w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-black">
                  <img src={directState.screenshot} alt="In-built browser view" className="mx-auto max-h-[380px] w-full object-contain" />
                </button>
                {Array.isArray(directState.elements) && directState.elements.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {directState.elements.slice(0, 12).map((el) => (
                      <button
                        key={el.index}
                        type="button"
                        disabled={directBusy}
                        onClick={() => actDirect({ action: 'click', element: el.index })}
                        className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-1 text-[11px] text-zinc-700 dark:text-zinc-300 hover:border-indigo-500 truncate max-w-[200px] cursor-pointer"
                        title={`Click #${el.index}: ${el.text || el.tag}`}
                      >
                        [{el.index}] {el.text || el.placeholder || el.tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {ready && (
          <form onSubmit={start} className={`${card} space-y-3 p-4 sm:p-5`}>
            <textarea
              value={task}
              onChange={(e) => setTask(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) start(e); }}
              rows={2}
              maxLength={2000}
              disabled={running}
              placeholder={computer
                ? 'What should it do on this computer? For example: open Notepad and write a shopping list.'
                : 'What should it find or do? For example: find the opening hours of the Red Fort.'}
              className={`${field} resize-y`}
            />
            <div className="flex flex-wrap gap-2">
              {(computer ? COMPUTER_EXAMPLES : EXAMPLES).map((example) => (
                <button key={example} type="button" disabled={running}
                        onClick={() => setTask(example)}
                        className="rounded-full border border-zinc-300 dark:border-zinc-700 px-3 py-1 text-[11px] text-zinc-600 dark:text-zinc-300 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-300 disabled:opacity-40 transition">
                  {example}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                {computer
                  ? 'It uses your mouse and keyboard - hands off while it works, or press Stop. It never types passwords or OTPs, and asks you before anything about money, buying, sending or the power button.'
                  : `A fresh window with no logins, using ${status.browser || 'your browser'}. It never types passwords or card details, and stops before paying, sending or deleting anything.`}
              </p>
              {running ? (
                <button type="button" onClick={stop}
                        className="inline-flex items-center gap-2 rounded-xl border border-rose-500/50 px-4 py-2 text-sm font-bold text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 transition">
                  <Square className="h-4 w-4" /> Stop
                </button>
              ) : (
                <button type="submit" disabled={!task.trim()}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-40 transition">
                  <Play className="h-4 w-4" /> Start
                </button>
              )}
            </div>
          </form>
        )}

        {(running || steps.length > 0) && (() => {
          const done = steps.filter((st) => !st.said);
          const latest = [...done].reverse().find((st) => st.screenshot);
          const last = done[done.length - 1];
          const mins = Math.floor(elapsed / 60);
          return (
            <section className={`${card} overflow-hidden`} aria-label="Live view">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
                <p className="flex items-center gap-2 text-xs font-bold text-zinc-900 dark:text-white">
                  <span className={`h-2 w-2 rounded-full ${running ? 'animate-pulse bg-rose-500' : 'bg-zinc-400'}`} />
                  {running ? 'Live' : 'Finished'} · step {done.length || 0}
                  {last && <span className="font-normal text-zinc-600 dark:text-zinc-400">- {ACTION_LABEL[last.action] || last.action}</span>}
                </p>
                <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">{mins}:{String(elapsed % 60).padStart(2, '0')}</span>
              </div>
              {latest ? (
                <button type="button" onClick={() => setEnlarged(latest.screenshot)} className="block w-full bg-black"
                        aria-label="Enlarge what the agent sees now">
                  <img src={latest.screenshot} alt="What the agent sees now" className="mx-auto max-h-[420px] w-full object-contain" />
                </button>
              ) : (
                <p className="flex items-center gap-2 px-4 py-6 text-xs text-zinc-600 dark:text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> {note || 'Starting…'}
                </p>
              )}
              {running && (
                <form onSubmit={steer} className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
                  <input value={steerText} onChange={(e) => setSteerText(e.target.value)} maxLength={500}
                         placeholder="Tell it something while it works - e.g. only the 2023 date, or use the English page"
                         className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
                  <button type="submit" disabled={!steerText.trim()}
                          className="shrink-0 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">
                    Tell it
                  </button>
                </form>
              )}
              {steerNote && <p className="px-4 pb-2 text-[11px] text-zinc-600 dark:text-zinc-400">{steerNote}</p>}
            </section>
          );
        })()}

        {(steps.length > 0 || note || running) && (
          <ol className="space-y-3">
            {steps.map((step) => (step.said ? (
              <li key={step.key} className="ml-9 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200">
                <span className="font-bold">You told it:</span> {step.notes.join(' · ')}
              </li>
            ) : (
              <li key={step.step} className={`${card} flex gap-3 p-3`}>
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-[11px] font-black text-indigo-600 dark:text-indigo-300">
                  {/* Counted on screen: a step spent reading your note has no row of its own. */}
                  {steps.filter((x) => !x.said).indexOf(step) + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-bold ${step.failed ? 'text-rose-600 dark:text-rose-300' : 'text-zinc-900 dark:text-white'}`}>
                    {ACTION_LABEL[step.action] || step.action}
                    <span className="ml-2 font-normal text-zinc-600 dark:text-zinc-400">{step.result}</span>
                  </p>
                  {step.thought && <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{step.thought}</p>}
                  {step.url && (
                    <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-indigo-600 dark:text-indigo-300">
                      <ExternalLink className="h-3 w-3 shrink-0" /> <span className="truncate">{step.url}</span>
                    </p>
                  )}
                </div>
                {step.screenshot && (
                  <button type="button" onClick={() => setEnlarged(step.screenshot)}
                          className="shrink-0 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700"
                          aria-label={`Enlarge screenshot of step ${step.step}`}>
                    <img src={step.screenshot} alt="" className="h-20 w-32 object-cover object-top" />
                  </button>
                )}
              </li>
            )))}
            {running && (
              <li className="flex items-center gap-2 px-1 text-xs text-zinc-600 dark:text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin" /> {note || 'Working on the next step…'}
              </li>
            )}
          </ol>
        )}

        {error && (
          <div className={`${card} flex items-start gap-3 p-4 text-sm text-rose-700 dark:text-rose-300`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <p>{error}</p>
          </div>
        )}

        {answer && (
          <div className={`${card} border-indigo-500/40 p-4 sm:p-5`}>
            <p className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
              {answer.question ? <><HelpCircle className="h-3.5 w-3.5" /> SMARAN needs you</> : 'Answer'}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-900 dark:text-white">{answer.answer}</p>
            {/* It saved, and said so at the top of the page in the Library
                box, out of sight of this button - so pressing it looked like
                nothing happened. It now says so here, and the Library opens. */}
            {!running && !computer && !answer.question && answer.answer && (() => {
              const saved = library.some(item => item.answer === String(answer.answer) && (item.url || '') === (answer.url || ''));
              return (
                <button type="button" disabled={saved}
                  className={`mt-2 mr-3 inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold ${saved ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-300' : 'cursor-pointer hover:border-indigo-400'}`}
                  onClick={() => {
                    const result = { task: answer.task || 'Browser result', answer: String(answer.answer), url: answer.url || '', savedAt: new Date().toISOString() };
                    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), number => number.toString(16).padStart(8, '0')).join('');
                    if (saveLibrary([{ ...result, id }, ...library], 'Saved to Library.')) setLibraryOpen(true);
                  }}>{saved ? '✓ Saved to Library' : 'Save result'}</button>
              );
            })()}
            {libraryStatus && libraryStatus.startsWith('Could not') && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">{libraryStatus}</p>}
            {answer.url && (
              <button type="button" onClick={() => actDirect({ action: 'open', url: answer.url })}
                 className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline cursor-pointer">
                <Globe className="h-3 w-3" /> View Source Inside In-Built Browser
              </button>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {enlarged && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4"
             onClick={() => setEnlarged('')} role="dialog" aria-modal="true" aria-label="Screenshot">
          <button type="button" aria-label="Close" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white">
            <X className="h-5 w-5" />
          </button>
          <img src={enlarged} alt="Screenshot of the browser" className="max-h-full max-w-full rounded-xl" />
        </div>
      )}
    </div>
  );
}
