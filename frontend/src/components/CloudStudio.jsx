import { studioOptions } from '../utils/studioOptions';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, HardDrive, Loader2, AlertCircle, Square, Play, Download, Sparkles, ArrowRight } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { useAuthedSrc } from '../utils/authedSrc';

function AuthedMedia({ video, url, alt, ...rest }) {
  const src = useAuthedSrc(url);
  if (!src) return <div className={`${rest.className || ''} aspect-video animate-pulse`} aria-label={alt || 'Loading'} />;
  return video ? <video {...rest} src={src} /> : <img {...rest} src={src} alt={alt} />;
}
import MediaLibrary from './MediaLibrary';
import { takeStudioPrompt } from '../utils/studioHandoff';

/* Pictures and video made in the cloud, with the keys this computer holds.

   It used to be Replicate alone: without a Replicate key the tab was a link
   and nothing else, so "Cloud" did not work for anyone who had not paid
   Replicate - while the NVIDIA key already saved could make FLUX pictures
   for free. Now every provider that can answer is offered, best first, each
   says what it costs, and a missing key is pasted here rather than hunted
   for elsewhere (app/cloud_media.py). The finished file is kept on this
   computer. */

const card = 'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60';
const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white outline-none focus:border-indigo-500';
const POLL_MS = 2500;

const KINDS = {
  video: { base: '/api/video', file: '/api/video/file', ext: 'mp4', noun: 'video', names: 'Wan 2.2, LTX-Video',
           placeholder: 'Describe the clip: subject, action, camera, light. For example: a red kite over Jaipur at sunrise, slow drone shot.' },
  image: { base: '/api/image', file: '/api/image/file', ext: 'png', noun: 'image', names: 'Flux, Stable Diffusion 3.5, Qwen-Image, Seedream, Ideogram',
           placeholder: 'Describe the picture: subject, style, light, framing. For example: a watercolour of a Varanasi ghat at dawn.' },
};

export default function CloudVideo({ kind = 'video' }) {
  const K = KINDS[kind] || KINDS.video;
  const jobsBase = K.base;
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [model, setModel] = useState('');
  const [provider, setProvider] = useState('');
  const [keyDrafts, setKeyDrafts] = useState({});
  const [keyBusy, setKeyBusy] = useState('');
  const [keyNote, setKeyNote] = useState('');
  // Asked for by voice or chat ("ek sunset ki image banao"): the words arrive
  // as the prompt, and it starts by itself once a provider is ready.
  const handoff = kind === 'image' ? 'images' : 'videos';
  const [prompt, setPrompt] = useState(() => takeStudioPrompt(handoff));
  const autoStart = useRef(Boolean(prompt));
  // 10 s by default: the free models make 5-8 s at a time and the server
  // carries the clip on from its last frame to reach the length asked.
  const [duration, setDuration] = useState(10);
  const [narration, setNarration] = useState(() => localStorage.getItem('sm_video_voice') === 'on');
  const [caption, setCaption] = useState('');
  const [music, setMusic] = useState(() => localStorage.getItem('sm_video_music') === 'on');
  const [aspect, setAspect] = useState('16:9');
  // Grok Imagine's Speed / Quality modes and four pictures per prompt.
  const [quality, setQuality] = useState(() => localStorage.getItem('sm_image_quality') || 'standard');
  // Four to choose from unless the person picked otherwise: one picture read
  // as "it only ever makes one" (2026-11-10).
  const [count, setCount] = useState(() => Number(localStorage.getItem('sm_image_count') || 4));
  const [job, setJob] = useState(null);
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState(false);
  const [nativeOutput, setNativeOutput] = useState(false);
  const [reference, setReference] = useState(null);
  const [videoFrame, setVideoFrame] = useState(null);
  const [referenceBusy, setReferenceBusy] = useState(false);
  useEffect(()=>()=>{if(reference?.preview)URL.revokeObjectURL(reference.preview);},[reference]);
  const uploadReference=async event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    if(file.size>10*1024*1024){setError('Choose a reference photo under 10 MB.');return;}
    setReferenceBusy(true);setError('');
    try{
      const form=new FormData();form.append('file',file);
      const response=await fetchWithAuth(`${API_BASE}/api/image/reference`,{method:'POST',body:form});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.detail||'Could not save the local reference.');
      if(alive.current)setReference({id:data.reference_id,preview:URL.createObjectURL(file),name:file.name});
    }catch(failure){if(alive.current)setError(failure.message);}
    finally{if(alive.current)setReferenceBusy(false);}
  };
  const timer = useRef(null);
  const watchEpoch = useRef(0);
  const stopPending = useRef(false);
  const promptRef = useRef(null);
  const alive = useRef(true);

  const load = useCallback(() => fetchWithAuth(`${API_BASE}${K.base}/cloud`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((data) => {
      setInfo(data);
      const ready = (data.providers || []).filter((p) => p.ready && p.models?.length);
      const healthy = ready.filter((p) => !p.status || p.status === 'ready');
      const pool = healthy.length ? healthy : ready;
      const firstFree = pool.find((p) => !/paid/i.test(p.cost || '')) || pool[0];
      setProvider((current) => (ready.some((p) => p.id === current) ? current : firstFree?.id || ''));
    })
    .catch(() => setLoadError('Could not reach SMARAN on this computer.')), [kind]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; ++watchEpoch.current; window.clearTimeout(timer.current); };
  }, [load]);

  // Free first, and paid only where asked for: a paid provider is never
  // the one selected by itself, and its button sits folded away.
  const isPaid = (p) => /paid/i.test(p.cost || '');
  const usable = (info?.providers || []).filter((p) => p.ready && p.models?.length)
    .sort((a, b) => Number(isPaid(a)) - Number(isPaid(b)));
  const freeUsable = usable.filter((p) => !isPaid(p));
  const paidUsable = usable.filter(isPaid);
  const chosen = usable.find((p) => p.id === provider);
  useEffect(() => {
    if (chosen && !chosen.models.some((m) => m.id === model)) {
      const preferred = kind === 'video' ? chosen.models.find((m) => m.id === 'ltx-video') : null;
      setModel(preferred?.id || chosen.models[0]?.id || '');
    }
  }, [provider, info]);

  /* A key pasted here is checked with the provider before it is kept - the
     same path as Model Hub - and the list reloads with what it opened. */
  const saveKey = async (keyProvider) => {
    const value = (keyDrafts[keyProvider] || '').trim();
    if (!value) return;
    setKeyBusy(keyProvider);
    setKeyNote('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: keyProvider, api_key: value, ...(keyProvider === 'huggingface' ? { scope: 'spaces' } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'The key was not accepted.');
      setKeyDrafts((d) => ({ ...d, [keyProvider]: '' }));
      setKeyNote('Key checked and saved on this computer.');
      await load();
      setProvider(keyProvider);
    } catch (err) {
      setKeyNote(err.message);
    } finally {
      setKeyBusy('');
    }
  };

  const watch = useCallback((id) => {
    const epoch = ++watchEpoch.current;
    window.clearTimeout(timer.current);
    const tick = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}${jobsBase}/job/${id}`);
        if (!alive.current || epoch !== watchEpoch.current) return;
        if (res.status === 404) { localStorage.removeItem(`sm_studio_job_${kind}`); setJob(null); setStopping(false); return; }
        if (!res.ok) throw new Error('Could not check generation progress.');
        const record = await res.json();
        if (!alive.current || epoch !== watchEpoch.current) return;
        setJob({ ...record, id });
        if (record.status === 'running') timer.current = window.setTimeout(tick, POLL_MS);
        else {
          localStorage.removeItem(`sm_studio_job_${kind}`);
          setStopping(false);
          if (record.status === 'completed' || record.status === 'stopped') setLibraryRevision(v => v + 1);
          if (record.status === 'failed') setError(record.error || `The ${K.noun} was not made.`);
        }
      } catch (err) {
        if (!alive.current || epoch !== watchEpoch.current) return;
        setError(err.message);
        timer.current = window.setTimeout(tick, POLL_MS * 2);
      }
    };
    tick();
  }, [jobsBase, K.noun, kind]);

  useEffect(() => {
    const id = localStorage.getItem(`sm_studio_job_${kind}`);
    if (/^[a-f0-9]{12}$/.test(id || '')) watch(id);
    return () => { ++watchEpoch.current; window.clearTimeout(timer.current); };
  }, [kind, watch]);

  const start = async (event, approved = false) => {
    event?.preventDefault();
    if (!prompt.trim() || job?.status === 'running') return;
    if(referenceBusy)return;
    if(reference && provider!=='local'){setError('Choose This PC to use your reference photo. It is never sent to a cloud provider.');return;}
    if (videoFrame && provider !== 'huggingface') {
      setError('Select a free motion model to animate a photo.');
      return;
    }
    if (incompatibleSize) return;
    if (/paid/i.test(chosen?.cost || '') && !approved) { setConfirmPaid(true); return; }
    setConfirmPaid(false);
    stopPending.current = false;
    setStopping(false);
    setError('');
    setJob({ status: 'running', messages: [`Sending to ${chosen?.label || 'the cloud'}…`] });
    try {
      const requested = studioOptions(prompt);
      const options = kind === 'video'
          ? { prompt: prompt.trim(), provider, model, duration: requested.duration || Number(duration), aspect_ratio: requested.aspect || aspect, resolution: nativeOutput && provider !== 'gemini' ? undefined : requested.videoResolution || (provider === 'gemini' ? '720p' : undefined), narration, music }
          : { prompt: prompt.trim(), caption: caption.trim(), model, aspect_ratio: requested.aspect || aspect,
              provider, count: Number(count), quality, image_size: nativeOutput && provider !== 'gemini' ? '1K' : requested.imageSize || '1K',
              ...(reference?{reference_id:reference.id,reference_strength:.3}:{}) };
      const upload = kind === 'video' && videoFrame;
      const body = upload ? new FormData() : JSON.stringify(options);
      if (upload) {
        body.set('file', videoFrame);
        body.set('options', JSON.stringify(options));
      }
      const res = await fetchWithAuth(`${API_BASE}${K.base}/cloud/${upload ? 'animate' : 'generate'}`, {
        method: 'POST', headers: upload ? {} : { 'Content-Type': 'application/json' }, body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `The ${K.noun} could not be started.`);
      localStorage.setItem(`sm_studio_job_${kind}`, data.job_id);
      if (stopPending.current) await stopKnownJob(data.job_id);
      else if (alive.current) watch(data.job_id);
    } catch (err) { setJob(null); setStopping(false); setError(err.message); }
  };

  /* Grok Imagine's "extend from frame": the finished clip's last frame is
     carried on with the prompt as it now reads, and the two are joined. */
  const extend = async () => {
    if (!job?.id || !prompt.trim()) return;
    const source = job.id;
    stopPending.current = false;
    setStopping(false);
    setError('');
    setJob({ status: 'running', messages: ['Continuing the video from its last frame…'] });
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/video/cloud/extend`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, prompt: prompt.trim(), duration: Math.min(Number(duration) || 4, 8) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'The video could not be continued.');
      localStorage.setItem(`sm_studio_job_${kind}`, data.job_id);
      if (stopPending.current) await stopKnownJob(data.job_id);
      else if (alive.current) watch(data.job_id);
    } catch (err) { setJob(null); setStopping(false); setError(err.message); }
  };

  useEffect(() => {
    const arrived = () => {
      const next = takeStudioPrompt(handoff);
      if (next) { setPrompt(next); autoStart.current = true; }
    };
    window.addEventListener('smaran:studio-prompt', arrived);
    return () => window.removeEventListener('smaran:studio-prompt', arrived);
  }, [handoff]);

  useEffect(() => {
    if (autoStart.current && prompt.trim() && provider && model && job?.status !== 'running') {
      autoStart.current = false;
      start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, model, prompt]);

  const stopKnownJob = async id => {
    window.clearTimeout(timer.current);
    ++watchEpoch.current;
    try {
      const response = await fetchWithAuth(`${API_BASE}${jobsBase}/job/${id}/stop`, { method: 'POST', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Could not confirm cancellation. Try Stop again.');
      const result = await response.json();
      if (alive.current) {
        setJob(previous=>({...previous,id,status:result.status}));
        setError(''); setLibraryRevision(v=>v+1); watch(id);
      }
    } catch (err) { if(alive.current) {setError(err.message); watch(id);} }
    finally { if(alive.current) setStopping(false); }
  };
  const stop = () => {
    stopPending.current = true;
    setStopping(true);
    if (job?.id) void stopKnownJob(job.id);
  };
  const focusPrompt = () => { promptRef.current?.scrollIntoView({behavior:'smooth',block:'center'}); promptRef.current?.focus(); };
  const editPrompt = value => {setPrompt(value); focusPrompt();};
  const requestedOutput = studioOptions(prompt);
  const localSize = ({'1:1':'768 × 768','16:9':'1024 × 576','9:16':'576 × 1024'})[requestedOutput.aspect || aspect] || '768 × 768';
  const incompatibleSize = provider !== 'gemini' && !nativeOutput && (kind === 'video' ? requestedOutput.videoResolution && requestedOutput.videoResolution !== '720p' : requestedOutput.imageSize && requestedOutput.imageSize !== '1K');
  useEffect(()=>setNativeOutput(false),[prompt,provider]);

  if (loadError) return <p className={`${card} p-4 text-sm text-amber-600`}>{loadError}</p>;
  if (!info) return <p className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Checking what can make it…</p>;


  /* Providers that need a key, each with a box to paste it in. Shown on its
     own when nothing can answer yet, and folded under the form otherwise. */
  const missing = (info.providers || []).filter((p) => !p.ready || !p.models?.length);
  const keyPanel = missing.length > 0 && (
    <div className="space-y-2">
      {missing.map((p) => p.download_url ? (
        <div key={p.id} className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
          <p className="text-xs font-bold text-zinc-900 dark:text-white">{p.label} <span className="font-normal text-emerald-600 dark:text-emerald-300">- {p.cost}</span></p>
          <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">{p.why}</p>
          <p className="mt-1 text-[10px] text-zinc-600 dark:text-zinc-400">The MiniMax H3 model is used under the MiniMax H3 Community License (not offered in the EU, UK, South Korea or USA). FreeVideo's installer shows the terms.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {p.status === 'not_installed' && <a href={p.download_url} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">Get FreeVideo</a>}
            <button type="button" onClick={load} className="rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-bold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Refresh</button>
          </div>
        </div>
      ) : (
        <div key={p.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-xs font-bold text-zinc-900 dark:text-white">{p.label} <span className="font-normal text-zinc-600 dark:text-zinc-400">- {p.cost}</span></p>
          <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">{p.why}</p>
          <div className="mt-2 flex gap-2">
            <input type="password" autoComplete="off" value={keyDrafts[p.key_provider] || ''} placeholder={`Paste your ${p.label} key`}
                   onChange={(e) => setKeyDrafts((d) => ({ ...d, [p.key_provider]: e.target.value }))}
                   className={`${field} flex-1 font-mono text-xs`} />
            <button type="button" onClick={() => saveKey(p.key_provider)} disabled={keyBusy === p.key_provider || !(keyDrafts[p.key_provider] || '').trim()}
                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
              {keyBusy === p.key_provider ? 'Checking…' : 'Save'}
            </button>
          </div>
          <a href={p.key_url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-[11px] font-bold text-indigo-500">Where do I get one?</a>
        </div>
      ))}
      {keyNote && <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{keyNote}</p>}
    </div>
  );

  if (!usable.length) {
    return (
      <div className={`${card} space-y-3 p-4 text-sm`}>
        <p className="font-bold text-zinc-900 dark:text-white">Add a key to make {K.noun}s in the cloud</p>
        {keyPanel}
      </div>
    );
  }

  const running = job?.status === 'running';
  const pill = (p) => {
    const depleted = p.status === 'quota_used' || p.status === 'no_credit' || p.status === 'refused';
    return (
      <button key={p.id} type="button" onClick={() => setProvider(p.id)} disabled={running}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition ${provider === p.id ? 'border-indigo-500 bg-indigo-600 text-white' : depleted ? 'border-amber-500/40 text-amber-600 dark:text-amber-300' : 'border-zinc-300 text-zinc-600 hover:border-indigo-400 dark:border-zinc-700 dark:text-zinc-300'}`}>
        {p.label} <span className="font-normal opacity-80">· {depleted ? (p.status === 'no_credit' ? 'no credit' : p.status === 'refused' ? 'key issue' : 'quota used') : p.cost}</span>
      </button>
    );
  };
  const chosenDepleted = chosen && (chosen.status === 'quota_used' || chosen.status === 'no_credit' || chosen.status === 'refused');
  const healthyAlternative = freeUsable.find((p) => p.id !== provider && (!p.status || p.status === 'ready'));
  return (
    <div className="space-y-4">
      <form onSubmit={start} className="studio-composer space-y-4 p-5 sm:p-6">
        <div className="studio-composer-heading"><h2><Sparkles className="mr-2 inline h-4 w-4 text-violet-400"/>Describe your {kind === 'video' ? 'scene' : 'vision'}</h2><span className="studio-eyebrow">{kind === 'video' ? 'MOTION & STORY' : 'IMAGE GENERATION'}</span></div>
        {chosenDepleted && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
            <p className="font-bold">
              {chosen.label}: {chosen.status === 'no_credit' ? 'Credits exhausted' : chosen.status === 'refused' ? 'Key needs attention' : 'Daily free GPU quota reached'}
            </p>
            {chosen.status_detail && <p className="text-[11px] opacity-90">{chosen.status_detail}</p>}
            <div className="flex flex-wrap gap-2 pt-0.5">
              {healthyAlternative && (
                <button type="button" onClick={() => setProvider(healthyAlternative.id)}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-500">
                  Switch to {healthyAlternative.label} ({healthyAlternative.cost})
                </button>
              )}
              {chosen.billing_url && (
                <a href={chosen.billing_url} target="_blank" rel="noopener noreferrer"
                   className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] font-bold underline">
                  Check credits / plan ↗
                </a>
              )}
            </div>
          </div>
        )}
        <label className="studio-prompt-label" htmlFor={`studio-prompt-${kind}`}>Your prompt</label>
        <textarea ref={promptRef} data-studio-prompt id={`studio-prompt-${kind}`} value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} disabled={running}
                  placeholder={K.placeholder}
                  className={`${field} resize-y`} />
        {kind === 'image' && (
          <label className="block space-y-1 text-xs font-semibold">
            <span>Exact caption (optional, English characters)</span>
            <input value={caption} maxLength={80} disabled={running} placeholder="Kawasaki Ninja H2R"
              onChange={(event) => setCaption(event.target.value.replace(/[^ -~]/g, ''))} className={field} />
          </label>
        )}
        {kind === 'video' && <div className="studio-reference">
          <label className="studio-reference-upload">
            {videoFrame ? videoFrame.name : 'Upload a starting photo'}
            <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={running}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                if (file.size > 10 * 1024 * 1024) { setError('Choose a photo up to 10 MB.'); return; }
                setError('');
                setVideoFrame(file);
              }} />
          </label>
          {videoFrame && <button type="button" disabled={running} onClick={() => setVideoFrame(null)}>Remove photo</button>}
          <p className="text-xs text-zinc-600 dark:text-zinc-400">Describe the motion. Generating with a photo sends it to the selected Hugging Face motion model.</p>
        </div>}
        {kind==='image'&&(provider==='local'||reference)&&<div className="studio-reference">
          {reference&&<img src={reference.preview} alt="Your local reference photo"/>}
          <div><strong>Reference photo · stays on this PC</strong><p>For an exact product shape, upload a photo you can use. Low-strength generation keeps more of its geometry; logos and specifications still need checking.</p>
            <label className="studio-reference-upload">{referenceBusy?'Saving reference…':reference?'Replace reference':'Upload reference photo'}<input type="file" className="sr-only" aria-label="Upload local reference photo" accept="image/png,image/jpeg,image/webp" disabled={running||referenceBusy} onChange={uploadReference}/></label>
            {reference&&<button type="button" disabled={running} onClick={()=>setReference(null)}>Clear reference</button>}
          </div>
        </div>}
        <div className="studio-output-preview" aria-label="Requested output"><span>{requestedOutput.aspect || aspect}</span>{kind === 'video' ? <span>{requestedOutput.duration || duration} seconds</span> : <span>{count} {Number(count) === 1 ? 'image' : 'images'}</span>}<span>{provider === 'local' ? localSize : nativeOutput && provider !== 'gemini' ? 'Native supported size' : kind === 'video' ? requestedOutput.videoResolution || 'Native supported size' : requestedOutput.imageSize || '1K'}</span>{(requestedOutput.aspect || requestedOutput.duration || requestedOutput.videoResolution || requestedOutput.imageSize) && <small>Prompt settings shown; unsupported sizes need your choice</small>}</div>
        {incompatibleSize && <div className="studio-compatibility" role="status"><strong>Your prompt asks for {kind === 'video' ? requestedOutput.videoResolution : requestedOutput.imageSize} output.</strong>{chosen?.label} does not support that requested size here. Choose its native output size, or use a provider that supports your request.
          <div><button type="button" onClick={()=>setNativeOutput(true)}>Use supported size <ArrowRight size={12}/></button>{usable.some(p=>p.id==='gemini') && <button type="button" onClick={()=>setProvider('gemini')}>Choose Google Gemini <ArrowRight size={12}/></button>}</div></div>}
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            <div className="sm:col-span-3 flex flex-wrap gap-2">
              {(freeUsable.length ? freeUsable : usable).map(pill)}
              {(() => {
                const fv = (info.providers || []).find((p) => p.id === 'freevideo' && !p.ready);
                return fv && (
                  <span className="flex items-center gap-2 rounded-full border border-dashed border-emerald-500/50 px-3 py-1 text-xs text-emerald-700 dark:text-emerald-300" title={fv.why}>
                    This PC · FreeVideo: {fv.status === 'not_running' ? 'open FreeVideo, then' : 'free & offline -'}
                    {fv.status === 'not_installed' && <a href={fv.download_url} target="_blank" rel="noopener noreferrer" className="font-bold underline">get it</a>}
                    <button type="button" onClick={load} className="font-bold underline">refresh</button>
                  </span>
                );
              })()}
              {freeUsable.length > 0 && paidUsable.length > 0 && (
                paidUsable.some((p) => p.id === provider) ? paidUsable.map(pill) : (
                  <details className="self-center text-xs">
                    <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">Paid, with your own key</summary>
                    <div className="mt-2 flex flex-wrap gap-2">{paidUsable.map(pill)}</div>
                  </details>
                )
              )}
            </div>
          )}
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400 sm:col-span-3">Model
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`}>
              {(chosen?.models || []).map((m) => (
                <option key={m.id} value={m.id}>{m.label || m.id}{m.note ? ` - ${m.note}` : ''}{m.description ? ` - ${m.description.slice(0, 70)}` : ''}</option>
              ))}
            </select>
          </label>
          {kind === 'image' && (
            <div className="sm:col-span-3 grid gap-3 sm:grid-cols-2">
              <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Mode
                <div className="mt-1 flex gap-1 rounded-xl border border-zinc-300 p-1 dark:border-zinc-700" role="radiogroup" aria-label="Speed or quality">
                  {[['speed', 'Speed'], ['standard', 'Standard'], ['quality', 'Quality']].map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={quality === id} disabled={running}
                            onClick={() => { setQuality(id); localStorage.setItem('sm_image_quality', id); }}
                            className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${quality === id ? 'bg-indigo-600 text-white' : 'text-zinc-600 dark:text-zinc-300'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="mt-1 block text-[10px] font-normal">{quality === 'speed' ? 'Fewer steps - fastest.' : quality === 'quality' ? 'Most detail - slower.' : 'Balanced.'}</span>
              </div>
              <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Pictures
                <select value={count} onChange={(e) => { setCount(Number(e.target.value)); localStorage.setItem('sm_image_count', e.target.value); }}
                        disabled={running} className={`${field} mt-1`}>
                  <option value={1}>1 picture</option><option value={2}>2 pictures</option><option value={4}>4 pictures - pick the best</option>
                </select>
              </label>
            </div>
          )}
          {kind === 'video' ? (
          <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400">
            <label>Length
              {provider === 'huggingface' ? (
                <select value={requestedOutput.duration || duration} onChange={(e) => setDuration(Number(e.target.value))} disabled={running || Boolean(requestedOutput.duration)} title={requestedOutput.duration ? 'Length is set in your prompt' : ''} className={`${field} mt-1`}>
                  {requestedOutput.duration && ![5,10,15].includes(requestedOutput.duration) && <option value={requestedOutput.duration}>{requestedOutput.duration} seconds (from prompt)</option>}
                  <option value={5}>5 seconds</option><option value={10}>10 seconds</option><option value={15}>15 seconds</option>
                </select>
              ) : (
                <input type="number" min={1} max={60} value={requestedOutput.duration || duration} onChange={(e) => setDuration(e.target.value)} disabled={running || Boolean(requestedOutput.duration)} title={requestedOutput.duration ? 'Length is set in your prompt' : ''} className={`${field} mt-1`} />
              )}
            </label>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-normal">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={narration} disabled={running || provider === 'gemini' || provider === 'freevideo'}
                       onChange={(e) => { setNarration(e.target.checked); localStorage.setItem('sm_video_voice', e.target.checked ? 'on' : 'off'); }} />
                Narrator voice-over (not character dialogue)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={music} disabled={running || provider === 'gemini' || provider === 'freevideo'}
                       onChange={(e) => { setMusic(e.target.checked); localStorage.setItem('sm_video_music', e.target.checked ? 'on' : 'off'); }} />
                Music
              </label>
            </div>
          </div>) : <div className="hidden sm:block" />}
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Shape
            <select value={requestedOutput.aspect || aspect} onChange={(e) => setAspect(e.target.value)} disabled={running || Boolean(requestedOutput.aspect)} title={requestedOutput.aspect ? 'Shape is set in your prompt' : ''} className={`${field} mt-1`}>
              <option value="16:9">16:9 wide</option><option value="9:16">9:16 phone / reels</option><option value="1:1">1:1 square</option>
            </select>
          </label>
          <div className="flex items-end">
            {running ? (
              <button type="button" onClick={stop} disabled={stopping} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/50 px-4 py-3 text-sm font-bold text-rose-500 disabled:opacity-50">
                {stopping ? <Loader2 className="h-4 w-4 animate-spin"/> : <Square className="h-4 w-4" />} {stopping ? 'Cancelling…' : 'Stop generation'}
              </button>
            ) : (
              <button type="submit" disabled={!prompt.trim() || !model || incompatibleSize} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-900/10 transition hover:bg-violet-500 disabled:opacity-40">
                <Sparkles className="h-4 w-4" /> Generate {kind}
              </button>
            )}
          </div>
        </div>
        {kind === 'video' && <p className="text-xs text-zinc-600 dark:text-zinc-400">{provider === 'freevideo' ? 'MiniMax H3 on this PC makes the picture and its sound together, up to 60 seconds, free with no quota. Light is the quickest; a 6-8 GB GPU takes many minutes per clip, so keep the PC on. Every video is marked AI-generated.' : provider === 'gemini' ? 'Native character dialogue and scene audio. Specify each speaker’s exact lines, language, pacing and camera moves in the prompt. Extra narrator/music is not added. Prompt resolution is honored; Google 1080p/4K video is upscaled.' : 'Silent motion model: does not generate lip-synced character dialogue. Optional narrator/music is separate. For natural dialogue choose Google native-audio video.'}</p>}
        {chosen?.key_optional && !chosen.has_key && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold text-zinc-600 dark:text-zinc-400">More free {K.noun}s each day - add a free {chosen.label} token</summary>
            <p className="my-1 text-[11px] text-zinc-600 dark:text-zinc-400">Without one, everyone on your internet connection shares a few minutes of free GPU a day. A free token gives your account its own. It stays on this computer.</p>
            <div className="flex gap-2">
              <input type="password" autoComplete="off" value={keyDrafts[chosen.key_provider] || ''} placeholder={`Paste your ${chosen.label} token`}
                     onChange={(e) => setKeyDrafts((d) => ({ ...d, [chosen.key_provider]: e.target.value }))}
                     className={`${field} flex-1 font-mono text-xs`} />
              <button type="button" onClick={() => saveKey(chosen.key_provider)} disabled={keyBusy === chosen.key_provider || !(keyDrafts[chosen.key_provider] || '').trim()}
                      className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
                {keyBusy === chosen.key_provider ? 'Checking…' : 'Save'}
              </button>
            </div>
            <a href={chosen.key_url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-[11px] font-bold text-indigo-500">Get a free token (read access is enough)</a>
            {keyNote && <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">{keyNote}</p>}
          </details>
        )}
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">{provider === 'freevideo' ? <><HardDrive className="h-3.5 w-3.5"/>Your prompt stays on this PC: made by MiniMax H3 through FreeVideo, free and offline.</> : provider === 'local' ? <><HardDrive className="h-3.5 w-3.5"/>Your prompt stays on this PC. Uses your local GPU, with no per-generation API fee or provider logo. Keep the PC on.</> : <><Cloud className="h-3.5 w-3.5" />{`The prompt goes to ${chosen?.label || 'the provider'} (${chosen?.cost || ''}); the ${K.noun} is saved on this computer.`}</>}</p>
        {keyPanel && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold text-zinc-600 dark:text-zinc-400">Other providers (optional, your own key)</summary>
            <div className="mt-2">{keyPanel}</div>
          </details>
        )}
      </form>
      {error && <div role="alert" className="media-library-error"><div className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/><div><strong>Generation needs attention</strong><p className="mt-1">{error}</p>{/quota|credit|billing/i.test(error) && <p className="mt-2 text-xs">This provider cannot generate with the current quota. Select another available provider, or review your account’s media API access before trying again.</p>}</div></div></div>}

      {job && (
        <div className="studio-job-card space-y-2" role="status" aria-live="polite">
          <div className="studio-job-heading"><span><i className="studio-job-dot"/>{running ? stopping ? 'Cancelling generation' : `Creating your ${kind}` : job.status === 'stopped' ? 'Generation stopped' : job.status === 'completed' ? 'Your creation is ready' : 'Generation finished without an output'}</span>{job.started && <span className="text-xs font-normal text-zinc-600 dark:text-zinc-400">{chosen?.label}</span>}</div>
          {job.messages?.slice(-4).map((m, i) => <p key={i} className="text-xs text-zinc-600 dark:text-zinc-400">{m}</p>)}
          {running && <><div className="studio-job-track"><span/></div><p className="text-xs text-zinc-600 dark:text-zinc-400">{stopping ? 'Confirming cancellation…' : 'Waiting for the provider. You can stop this request at any time.'}</p></>}
          {job.status === 'completed' && (
            <>
              {kind === 'video'
                ? (
                  <>
                    <AuthedMedia video url={`${API_BASE}${K.file}/${job.id}`} controls controlsList="nodownload" className="w-full rounded-xl bg-black" />
                    <div className="flex flex-wrap items-center gap-3">
                      <a href={`${API_BASE}${K.file}/${job.id}`} download={`smaran-${job.id}.${K.ext}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                      {/* Shown since a real run was watched end to end: a 1.9 s
                          LTX clip continued by Wan 2.2 into a 3.9 s video, the
                          join seamless and the new part doing what was asked. */}
                      <button type="button" onClick={extend} disabled={!prompt.trim() || provider === 'gemini'}
                              title="Carries on from the last frame, doing what the prompt box now says, and joins the two"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 px-2.5 py-1 text-xs font-bold text-indigo-500 disabled:opacity-40">
                        <Play className="h-3.5 w-3.5" /> Continue this video
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400">To continue it, change the prompt above to what should happen next, then press Continue this video.</p>
                  </>
                )
                : (
                  <div className={(job.result?.files?.length || 1) > 1 ? 'grid grid-cols-2 gap-2' : ''}>
                    {(job.result?.files || [job.id]).map((id) => (
                      <figure key={id} className="space-y-1">
                        <AuthedMedia url={`${API_BASE}${K.file}/${id}`} alt={prompt} className="w-full rounded-xl bg-black object-contain" />
                        <a href={`${API_BASE}${K.file}/${id}`} download={`smaran-${id}.${K.ext}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                          <Download className="h-3.5 w-3.5" /> Download
                        </a>
                      </figure>
                    ))}
                  </div>
                )}
            </>
          )}
        </div>
      )}
      {confirmPaid && <div role="dialog" aria-label="Confirm paid generation" className={`${card} space-y-2 p-4 text-sm`}>
        <p>Generate with {chosen?.label}, {model}? This uses your API quota and can incur provider charges. Consumer-app free credits do not apply.</p>
        <button type="button" onClick={()=>start(undefined,true)} className="mr-4 font-bold text-indigo-500">Confirm generation</button>
        <button type="button" onClick={()=>setConfirmPaid(false)}>Cancel</button>
      </div>}
      <MediaLibrary kind={kind} revision={libraryRevision} onEdit={editPrompt} onCreate={focusPrompt} onDelete={() => { setJob(null); localStorage.removeItem(`sm_studio_job_${kind}`); }} />
    </div>
  );
}
