import React, { useCallback, useEffect, useState } from 'react';
import { Circle, Square, Loader2, Sparkles, ScrollText, X } from 'lucide-react';
import { meetingsApi } from '../utils/pagesApi';
import { inDesktopWindow } from '../utils/device';

/**
 * A page as a meeting's notepad (backend: app/meetings.py). Record listens on
 * this computer to your microphone and to what the speakers play - no bot
 * joins the call - while you type your own notes. Stop, and the two are
 * transcribed here; Enhance writes the notes from yours plus the transcript.
 */

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function MeetingBar({ pageId, save, onEnhanced }) {
  const [state, setState] = useState(null);           // /status
  const [transcript, setTranscript] = useState('');
  const [templates, setTemplates] = useState([]);
  const [template, setTemplate] = useState('general');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const recordHere = inDesktopWindow();               // the microphone is this computer's

  const loadTranscript = useCallback(() => meetingsApi(`/${pageId}/transcript`)
    .then((r) => setTranscript(r.transcript)).catch(() => {}), [pageId]);

  useEffect(() => {
    loadTranscript();
    meetingsApi('/templates').then((r) => setTemplates(r.templates)).catch(() => {});
    meetingsApi('/status').then(setState).catch(() => {});
  }, [loadTranscript]);

  const here = state?.page_id === pageId;
  const live = here && (state.phase === 'recording' || state.phase === 'transcribing');

  // While this page's meeting runs, follow it; when it is transcribed, show it.
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(async () => {
      try {
        const next = await meetingsApi('/status');
        setState(next);
        if (next.phase === 'done') loadTranscript();
      } catch { /* the next tick tries again */ }
    }, 1000);
    return () => clearInterval(t);
  }, [live, loadTranscript]);

  const call = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const start = () => call(async () => { await save(); setState(await meetingsApi(`/${pageId}/start`, { method: 'POST' })); });
  const stop = () => call(async () => setState(await meetingsApi('/stop', { method: 'POST' })));
  const enhance = () => call(async () => {
    await save();
    const res = await meetingsApi(`/${pageId}/enhance`, { method: 'POST', body: JSON.stringify({ template }) });
    onEnhanced(res.text);
  });

  const elsewhere = state && !here && (state.phase === 'recording' || state.phase === 'transcribing');
  if (!recordHere && !transcript) return null;
  return (
    <div className="mb-4 rounded-xl border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        {here && state.phase === 'recording' ? (
          <>
            <span className="flex items-center gap-1 font-bold text-rose-500"><Circle className="h-3 w-3 animate-pulse fill-rose-500" /> Recording {clock(state.seconds)}</span>
            <button type="button" onClick={stop} disabled={busy} className="flex items-center gap-1 rounded-lg bg-rose-500 px-2 py-1 font-bold text-white disabled:opacity-50">
              <Square className="h-3 w-3 fill-white" /> Stop
            </button>
            <span className="text-zinc-500">{state.system_audio ? 'Your microphone and this computer\'s sound.' : 'Your microphone only.'} Let the others know you are recording.</span>
          </>
        ) : here && state.phase === 'transcribing' ? (
          <span className="flex items-center gap-1 font-semibold text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />
            {state.progress ? `Writing the transcript on this computer… ${Math.round(state.progress * 100)}%`
              : 'Getting the speech model ready (the first time it is downloaded)…'}</span>
        ) : (
          <>
            {recordHere && (
              <button type="button" onClick={start} disabled={busy || elsewhere} title={elsewhere ? 'A meeting is being recorded in another page' : 'No bot joins: SMARAN listens on this computer'}
                      className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 disabled:opacity-50 dark:hover:bg-zinc-800">
                <Circle className="h-3 w-3 fill-rose-500 text-rose-500" /> {transcript ? 'Record again' : 'Record meeting'}
              </button>
            )}
            {transcript && (
              <>
                <select value={template} onChange={(e) => setTemplate(e.target.value)} aria-label="Notes template"
                        className="rounded-lg bg-transparent px-1 py-1 font-semibold outline-none hover:bg-zinc-200 dark:hover:bg-zinc-800">
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button type="button" onClick={enhance} disabled={busy} className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 font-bold text-white disabled:opacity-50">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Enhance notes
                </button>
                <button type="button" onClick={() => setShowTranscript((s) => !s)} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
                  <ScrollText className="h-3.5 w-3.5" /> Transcript
                </button>
              </>
            )}
            {!transcript && <span className="text-zinc-500">Type your notes while it records; Enhance turns them and the transcript into meeting notes.</span>}
          </>
        )}
      </div>
      {here && state.phase === 'error' && <p className="mt-1 text-rose-500">{state.error}</p>}
      {here && state.phase === 'recording' && state.error && <p className="mt-1 text-amber-600 dark:text-amber-300">{state.error}</p>}
      {error && <p className="mt-1 text-rose-500">{error}</p>}
      {showTranscript && transcript && (
        <div className="relative mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-zinc-100 p-3 text-[13px] leading-relaxed dark:bg-zinc-900">
          <button type="button" aria-label="Close transcript" onClick={() => setShowTranscript(false)} className="absolute right-2 top-2"><X className="h-3.5 w-3.5" /></button>
          {transcript.replace(/\*\*/g, '')}
        </div>
      )}
    </div>
  );
}
