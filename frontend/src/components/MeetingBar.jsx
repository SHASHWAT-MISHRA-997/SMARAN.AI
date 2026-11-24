import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Square, Loader2, Sparkles, ScrollText, X } from 'lucide-react';
import { meetingsApi, uploadMeetingRecording } from '../utils/pagesApi';
import { inDesktopWindow } from '../utils/device';
import { isNativeApp } from '../utils/hostLink';
import * as nativeSpeech from '../utils/nativeSpeech';

/**
 * A page as a meeting's notepad (backend: app/meetings.py). Record listens on
 * this computer to your microphone and to what the speakers play - no bot
 * joins the call - while you type your own notes. Stop, and the two are
 * transcribed here; Enhance writes the notes from yours plus the transcript.
 */

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => {
    const result = String(reader.result || '');
    resolve(result.includes(',') ? result.split(',')[1] : result);
  };
  reader.onerror = () => reject(new Error('Could not read recorded audio.'));
  reader.readAsDataURL(blob);
});

export default function MeetingBar({ pageId, save, onEnhanced }) {
  const [state, setState] = useState(null);           // /status
  const [transcript, setTranscript] = useState('');
  const [templates, setTemplates] = useState([]);
  const [template, setTemplate] = useState('general');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [browserRec, setBrowserRec] = useState({ active: false, transcribing: false, seconds: 0, liveText: '' });
  const mediaRecRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const speechRef = useRef(null);
  const nativeSpeechStopRef = useRef(null);
  const speechTextRef = useRef('');
  const recTimerRef = useRef(null);
  const canBrowserRecord = typeof window !== 'undefined' && Boolean(
    isNativeApp() || navigator?.mediaDevices?.getUserMedia || window.SpeechRecognition || window.webkitSpeechRecognition
  );
  const recordHere = inDesktopWindow() || canBrowserRecord;

  const loadTranscript = useCallback(() => meetingsApi(`/${pageId}/transcript`)
    .then((r) => setTranscript(r.transcript))
    .catch(() => {
      try {
        const local = localStorage.getItem(`smaran_page_transcript_${pageId}`);
        if (local) setTranscript(local);
      } catch { /* ignore */ }
    }), [pageId]);

  const loadTemplates = useCallback(() => meetingsApi('/templates').then((r) => setTemplates(Array.isArray(r?.templates) ? r.templates : [])).catch(() => {}), []);
  // A template of one's own: its name and the sections (one a line).
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    loadTranscript();
    loadTemplates();
    meetingsApi('/status').then(setState).catch(() => {});
  }, [loadTranscript, loadTemplates]);

  useEffect(() => () => {
    clearInterval(recTimerRef.current);
    try {
      if (typeof nativeSpeechStopRef.current?.cancel === 'function') nativeSpeechStopRef.current.cancel();
      else if (typeof nativeSpeechStopRef.current === 'function') nativeSpeechStopRef.current();
    } catch { /* ignore */ }
    try { speechRef.current?.stop(); } catch { /* ignore */ }
    try { mediaRecRef.current?.stop(); } catch { /* ignore */ }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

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

  const startBrowserCapture = async () => {
    chunksRef.current = [];
    speechTextRef.current = '';

    let stream = null;
    if (!isNativeApp() && navigator?.mediaDevices?.getUserMedia) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
        .find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.start(500);
      mediaRecRef.current = recorder;
    }

    if (isNativeApp()) {
      try {
        nativeSpeechStopRef.current = await nativeSpeech.listen({
          language: 'en-IN',
          continuous: true,
          onText: (heard) => {
            speechTextRef.current = heard;
            setBrowserRec((prev) => ({ ...prev, liveText: heard }));
          },
          onEnd: () => { nativeSpeechStopRef.current = null; },
        });
      } catch (err) {
        if (!stream) throw err;
      }
    } else {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        try {
          const rec = new SR();
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (evt) => {
            let finalized = '';
            let interim = '';
            for (let i = 0; i < evt.results.length; i += 1) {
              const line = evt.results[i][0]?.transcript || '';
              if (evt.results[i].isFinal) finalized += `${line} `;
              else interim += `${line} `;
            }
            const combined = `${finalized}${interim}`.trim();
            speechTextRef.current = combined;
            setBrowserRec((prev) => ({ ...prev, liveText: combined }));
          };
          rec.onerror = () => {};
          rec.start();
          speechRef.current = rec;
        } catch { /* SpeechRecognition optional */ }
      }
    }

    if (!stream && !speechRef.current && !nativeSpeechStopRef.current) {
      throw new Error('Microphone recording is not available in this browser.');
    }

    clearInterval(recTimerRef.current);
    setBrowserRec({ active: true, transcribing: false, seconds: 0, liveText: '' });
    recTimerRef.current = setInterval(() => {
      setBrowserRec((prev) => ({ ...prev, seconds: prev.seconds + 1 }));
    }, 1000);
  };

  const stopBrowserCapture = async () => {
    clearInterval(recTimerRef.current);
    try {
      const stopNative = nativeSpeechStopRef.current;
      nativeSpeechStopRef.current = null;
      if (typeof stopNative?.cancel === 'function') stopNative.cancel();
      else if (typeof stopNative === 'function') await stopNative();
    } catch { /* ignore */ }
    try { speechRef.current?.stop(); } catch { /* ignore */ }
    speechRef.current = null;

    const recorder = mediaRecRef.current;
    const duration = browserRec.seconds;
    setBrowserRec((prev) => ({ ...prev, active: false, transcribing: true }));

    try {
      let blob = null;
      if (recorder && recorder.state !== 'inactive') {
        blob = await new Promise((resolve) => {
          recorder.onstop = () => {
            const type = recorder.mimeType || 'audio/webm';
            resolve(chunksRef.current.length ? new Blob(chunksRef.current, { type }) : null);
          };
          recorder.stop();
        });
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      mediaRecRef.current = null;

      const audio_base64 = blob ? await blobToBase64(blob) : '';
      const res = await uploadMeetingRecording(pageId, {
        audio_base64: audio_base64 || null,
        mime_type: blob?.type || 'audio/webm',
        browser_transcript: speechTextRef.current || '',
        duration_seconds: duration,
      });
      if (res?.transcript) setTranscript(res.transcript);
      else await loadTranscript();
      setState(res);
    } finally {
      setBrowserRec({ active: false, transcribing: false, seconds: 0, liveText: '' });
    }
  };

  const start = () => call(async () => {
    if (await save() === false) throw new Error('Save the meeting notes before recording.');
    if (inDesktopWindow()) {
      try {
        setState(await meetingsApi(`/${pageId}/start`, { method: 'POST' }));
        return;
      } catch {
        // Fall through to browser/WebView MediaRecorder + SpeechRecognition capture.
      }
    }
    await startBrowserCapture();
  });

  const stop = () => call(async () => {
    if (browserRec.active) {
      await stopBrowserCapture();
      return;
    }
    setState(await meetingsApi('/stop', { method: 'POST' }));
  });
  const enhance = () => call(async () => {
    if (await save() === false) throw new Error('Save the meeting notes before enhancing them.');
    const res = await meetingsApi(`/${pageId}/enhance`, { method: 'POST', body: JSON.stringify({ template }) });
    onEnhanced(res.text);
  });

  const saveTemplate = () => call(async () => {
    const made = await meetingsApi('/templates', { method: 'POST', body: JSON.stringify(draft) });
    await loadTemplates();
    setTemplate(made.id);
    setDraft(null);
  });
  const removeTemplate = () => call(async () => {
    await meetingsApi(`/templates/${template}`, { method: 'DELETE' });
    setTemplate('general');
    await loadTemplates();
  });
  const chosenIsOwn = templates.some((t) => t.id === template && t.own);

  const elsewhere = state && !here && (state.phase === 'recording' || state.phase === 'transcribing');
  if (!recordHere && !transcript) return null;
  return (
    <div className="mb-4 rounded-xl border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        {browserRec.active || (here && state?.phase === 'recording') ? (
          <>
            <span className="flex items-center gap-1 font-bold text-rose-500">
              <Circle className="h-3 w-3 animate-pulse fill-rose-500" /> Recording {clock(browserRec.active ? browserRec.seconds : state.seconds)}
            </span>
            <button type="button" onClick={stop} disabled={busy} className="flex items-center gap-1 rounded-lg bg-rose-500 px-2 py-1 font-bold text-white disabled:opacity-50">
              <Square className="h-3 w-3 fill-white" /> Stop
            </button>
            <span className="text-zinc-600 dark:text-zinc-400">
              {browserRec.active
                ? (browserRec.liveText ? `Live: "${browserRec.liveText.slice(-80)}"` : 'Listening to your microphone…')
                : (state.system_audio ? 'Your microphone and this computer\'s sound.' : 'Your microphone only.')}
              {' '}Let the others know you are recording.
            </span>
          </>
        ) : browserRec.transcribing || (here && state?.phase === 'transcribing') ? (
          <span className="flex items-center gap-1 font-semibold text-zinc-600 dark:text-zinc-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />
            {browserRec.transcribing
              ? 'Transcribing and saving your recording…'
              : (state.progress ? `Writing the transcript on this computer… ${Math.round(state.progress * 100)}%`
                : 'Getting the speech model ready (the first time it is downloaded)…')}</span>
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
                <select value={template} aria-label="Notes template"
                        onChange={(e) => (e.target.value === '__new' ? setDraft({ name: '', sections: '' }) : setTemplate(e.target.value))}
                        className="rounded-lg bg-transparent px-1 py-1 font-semibold outline-none hover:bg-zinc-200 dark:hover:bg-zinc-800">
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.own ? ' (yours)' : ''}</option>)}
                  <option value="__new">+ New template…</option>
                </select>
                {chosenIsOwn && (
                  <button type="button" onClick={removeTemplate} disabled={busy} title="Remove this template"
                          className="rounded-lg px-1 py-1 text-zinc-600 dark:text-zinc-400 hover:text-rose-500"><X className="h-3.5 w-3.5" /></button>
                )}
                <button type="button" onClick={enhance} disabled={busy} className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 font-bold text-white disabled:opacity-50">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Enhance notes
                </button>
                <button type="button" onClick={() => setShowTranscript((s) => !s)} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
                  <ScrollText className="h-3.5 w-3.5" /> Transcript
                </button>
              </>
            )}
            {!transcript && <span className="text-zinc-600 dark:text-zinc-400">Type your notes while it records; Enhance turns them and the transcript into meeting notes.</span>}
          </>
        )}
      </div>
      {draft && (
        <form onSubmit={(e) => { e.preventDefault(); if (draft.name.trim() && draft.sections.trim()) saveTemplate(); }}
              className="mt-2 space-y-1.5 rounded-lg bg-zinc-100 p-2 dark:bg-zinc-900">
          <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={60}
                 placeholder="Template name, e.g. Client review" aria-label="Template name"
                 className="w-full rounded-md border border-zinc-300 bg-transparent px-2 py-1 outline-none dark:border-zinc-700" />
          <textarea value={draft.sections} onChange={(e) => setDraft({ ...draft, sections: e.target.value })} rows={4}
                    placeholder={'One section a line, e.g.\nWhat the client said\nWhat we promised\nNext steps'} aria-label="Template sections"
                    className="w-full rounded-md border border-zinc-300 bg-transparent px-2 py-1 outline-none dark:border-zinc-700" />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !draft.name.trim() || !draft.sections.trim()}
                    className="rounded-lg bg-indigo-600 px-2 py-1 font-bold text-white disabled:opacity-50">Save template</button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-lg px-2 py-1 font-semibold">Cancel</button>
          </div>
        </form>
      )}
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
