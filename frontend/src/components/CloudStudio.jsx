import { studioOptions } from '../utils/studioOptions';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, HardDrive, Loader2, AlertCircle, Square, Play, Download, Sparkles, FileCode2, SlidersHorizontal, ChevronDown } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { useAuthedSrc } from '../utils/authedSrc';
import StudioJobProgress from './StudioJobProgress';
import StockMediaPanel from './StockMediaPanel';
import LocalDreamPanel from './LocalDreamPanel';
import ApiKeyPortalCard from './ApiKeyPortalCard';
import { emitPetState } from '../utils/petEvents';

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
const POLL_MS = 1000;

const KINDS = {
  video: { base: '/api/video', file: '/api/video/file', ext: 'mp4', noun: 'video', names: 'Wan 2.2, LTX-Video',
           placeholder: 'Describe the clip: subject, action, camera, light. For example: a red kite over Jaipur at sunrise, slow drone shot.' },
  image: { base: '/api/image', file: '/api/image/file', ext: 'png', noun: 'image', names: 'Flux, Stable Diffusion 3.5, Qwen-Image, Seedream, Ideogram',
           placeholder: 'Describe the picture: subject, style, light, framing. For example: a watercolour of a Varanasi ghat at dawn.' },
};

const SMART_ENGINE_PROVIDERS = new Set(['huggingface', 'aihorde', 'nvidia', 'cloudflare', 'storyboard']);

function hostLabelFor(url) {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '')}`;
  } catch {
    return '';
  }
}

function themeForProvider(id) {
  if (id === 'nvidia') return 'emerald';
  if (id === 'huggingface') return 'amber';
  if (id === 'cloudflare') return 'cloudflare';
  return 'indigo';
}

function displayEngineLabel(where, providerId) {
  const id = String(where || providerId || '').trim().toLowerCase();
  if (id === 'diagram' || id === 'diagram-studio') return 'Research Figure Engine';
  if (id === 'gemini') return 'Gemini API';
  if (id === 'local') return 'Local GPU';
  if (id.startsWith('stock-')) return `Stock · ${id.slice(6)}`;
  if (!id || SMART_ENGINE_PROVIDERS.has(id)) return 'SMARAN Smart Engine';
  return 'SMARAN Smart Engine';
}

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
  const [imageMode, setImageMode] = useState(() => localStorage.getItem('sm_image_mode') || 'auto');
  const [imageSize, setImageSize] = useState(() => localStorage.getItem('sm_image_size') || '2K');
  const [dpi, setDpi] = useState(() => Number(localStorage.getItem('sm_image_dpi') || 0));
  const [videoRes, setVideoRes] = useState(() => localStorage.getItem('sm_video_resolution') || '1080p');
  const [enhancePrompt, setEnhancePrompt] = useState(() => localStorage.getItem('sm_studio_research') !== 'off');
  const [studioTab, setStudioTab] = useState('generate'); // 'generate' | 'i2v' | 'stock'
  const [videoFramePreview, setVideoFramePreview] = useState('');
  const [job, setJob] = useState(null);
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState(false);
  const [reference, setReference] = useState(null);
  const [videoFrame, setVideoFrame] = useState(null);
  const [referenceBusy, setReferenceBusy] = useState(false);
  useEffect(()=>()=>{if(reference?.preview)URL.revokeObjectURL(reference.preview);},[reference]);
  useEffect(() => () => { if (videoFramePreview) URL.revokeObjectURL(videoFramePreview); }, [videoFramePreview]);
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
      setProvider((current) => {
        const curObj = ready.find((p) => p.id === current);
        const curDepleted = curObj && (curObj.status === 'quota_used' || curObj.status === 'no_credit' || curObj.status === 'refused');
        if (curObj && (!curDepleted || !firstFree)) return current;
        return firstFree?.id || '';
      });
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
          if (record.status === 'completed') {
            setLibraryRevision(v => v + 1);
            emitPetState('happy', `Your ${K.noun} is ready!`);
          } else if (record.status === 'stopped') {
            setLibraryRevision(v => v + 1);
            emitPetState('idle', '');
          } else if (record.status === 'failed') {
            setError(record.error || `The ${K.noun} was not made.`);
            emitPetState('sad', `Couldn't finish that ${K.noun}`);
          }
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
    if (studioTab === 'i2v' && !videoFrame) {
      setError('Choose a starting photo to animate into video.');
      return;
    }
    if (videoFrame && !['huggingface', 'storyboard'].includes(provider)) {
      setError('Switch to SMARAN Smart Engine in Advanced Engine Settings to animate a starting photo.');
      return;
    }
    if (/paid/i.test(chosen?.cost || '') && !approved) { setConfirmPaid(true); return; }
    setConfirmPaid(false);
    stopPending.current = false;
    setStopping(false);
    setError('');
    emitPetState('running', `Creating your ${K.noun}…`);
    setJob({
      status: 'running',
      started: Date.now() / 1000,
      progress: 2,
      stage: enhancePrompt ? 'Web Research & Analysis' : 'Starting Pipeline',
      stage_detail: 'Initializing pipeline…',
      messages: [`Starting ${kind} pipeline…`],
    });
    try {
      const requested = studioOptions(prompt);
      const effectiveSize = requested.imageSize || imageSize;
      const effectiveDpi = dpi || (imageMode === 'diagram' ? 300 : 0);
      const effectiveVideoRes = requested.videoResolution || videoRes;
      const options = kind === 'video'
          ? {
              prompt: prompt.trim(),
              provider,
              model,
              duration: requested.duration || Number(duration),
              aspect_ratio: requested.aspect || aspect,
              resolution: effectiveVideoRes,
              narration,
              music,
              enhance_prompt: enhancePrompt && provider !== 'gemini' && !videoFrame,
              auto_fallback: provider !== 'gemini',
            }
          : {
              prompt: prompt.trim(),
              caption: caption.trim(),
              model,
              aspect_ratio: requested.aspect || aspect,
              provider,
              count: Number(count),
              quality,
              image_size: effectiveSize,
              mode: reference || provider === 'local' ? 'photo' : imageMode,
              dpi: effectiveDpi,
              enhance_prompt: enhancePrompt && !reference && provider !== 'local' && provider !== 'gemini',
              auto_fallback: provider !== 'gemini' && provider !== 'local',
              ...(reference ? { reference_id: reference.id, reference_strength: 0.3 } : {}),
            };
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
    setJob({
      status: 'running',
      started: Date.now() / 1000,
      progress: 5,
      stage: 'Reading Last Frame',
      stage_detail: 'Preparing continuation…',
      messages: ['Continuing the video from its last frame…'],
    });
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

  if (loadError) return <p className={`${card} p-4 text-sm text-amber-600`}>{loadError}</p>;
  if (!info) return <p className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Checking what can make it…</p>;


  /* Providers that need a key, each with a highlighted redirect portal card. */
  const missing = (info.providers || []).filter((p) => !p.ready || !p.models?.length);
  const keyPanel = missing.length > 0 && (
    <div className="space-y-3">
      {missing.map((p) => (
        <ApiKeyPortalCard
          key={p.id}
          theme={themeForProvider(p.id)}
          title={p.label}
          subtitle={p.why}
          badges={[
            { label: p.cost || 'API key', tone: /free/i.test(p.cost || '') ? 'free' : 'highlight' },
            ...(p.key_optional ? [{ label: 'Optional', tone: 'optional' }] : []),
          ]}
          ctaLabel={/free/i.test(p.cost || '') ? `Get free ${p.label} key` : `Open ${p.label} API keys`}
          ctaHost={hostLabelFor(p.key_url)}
          url={p.key_url}
          value={keyDrafts[p.key_provider] || ''}
          onChange={(val) => setKeyDrafts((d) => ({ ...d, [p.key_provider]: val }))}
          onSave={() => saveKey(p.key_provider)}
          placeholder={`Paste your ${p.label} key`}
          ariaLabel={`${p.label} API key`}
          busy={keyBusy === p.key_provider}
          note={keyNote}
          steps={['Open provider console', 'Copy your API key', 'Paste below & press Save']}
        />
      ))}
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
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                provider === p.id
                  ? 'border-indigo-400/70 bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-900/35 ring-1 ring-white/20'
                  : depleted
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-zinc-300 bg-white/80 text-zinc-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700/80 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-indigo-400/60 dark:hover:text-white'
              }`}>
        <span className={`h-1.5 w-1.5 rounded-full ${provider === p.id ? 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]' : depleted ? 'bg-amber-400' : 'bg-zinc-400 dark:bg-zinc-500'}`} />
        <span>{p.label}</span>
        <span className="font-normal opacity-80">· {depleted ? (p.status === 'no_credit' ? 'no credit' : p.status === 'refused' ? 'key issue' : 'quota used') : p.cost}</span>
      </button>
    );
  };
  const chosenDepleted = chosen && (chosen.status === 'quota_used' || chosen.status === 'no_credit' || chosen.status === 'refused');
  const healthyAlternative = freeUsable.find((p) => p.id !== provider && (!p.status || p.status === 'ready'));
  const allFreeDepleted = freeUsable.length > 0 && !freeUsable.some((p) => !p.status || p.status === 'ready');
  const showDepletedNotice = (provider === 'gemini' && chosenDepleted) || allFreeDepleted;
  const hasCloudflare = usable.some((p) => p.id === 'cloudflare');
  const selectTab = (tab) => {
    setStudioTab(tab);
    setError('');
    if (tab !== 'i2v' && videoFrame) {
      if (videoFramePreview) URL.revokeObjectURL(videoFramePreview);
      setVideoFrame(null);
      setVideoFramePreview('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={`${kind === 'video' ? 'Video' : 'Image'} workflows`}>
        <button
          type="button"
          role="tab"
          aria-selected={studioTab === 'generate'}
          onClick={() => selectTab('generate')}
          className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
            studioTab === 'generate'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-zinc-300 bg-white text-zinc-700 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
          }`}
        >
          {kind === 'video' ? 'Text to Video' : 'Text to Image / Figure'}
        </button>
        {kind === 'video' && (
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'i2v'}
            onClick={() => selectTab('i2v')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              studioTab === 'i2v'
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-zinc-300 bg-white text-zinc-700 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            Image to Video
          </button>
        )}
        {kind === 'image' && (
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'local'}
            onClick={() => selectTab('local')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              studioTab === 'local'
                ? 'border-violet-500 bg-violet-600 text-white'
                : 'border-zinc-300 bg-white text-zinc-700 hover:border-violet-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            Local Models (Offline)
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={studioTab === 'stock'}
          onClick={() => selectTab('stock')}
          className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
            studioTab === 'stock'
              ? 'border-emerald-500 bg-emerald-600 text-white'
              : 'border-zinc-300 bg-white text-zinc-700 hover:border-emerald-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
          }`}
        >
          {kind === 'video' ? 'Stock B-Roll (Optional)' : 'Stock Photos (Optional)'}
        </button>
      </div>

      {studioTab === 'stock' ? (
        <StockMediaPanel kind={kind} onSaved={() => setLibraryRevision((v) => v + 1)} />
      ) : studioTab === 'local' && kind === 'image' ? (
        <LocalDreamPanel mode="pc" onSaved={() => setLibraryRevision((v) => v + 1)} />
      ) : (
      <form onSubmit={start} className="studio-composer space-y-4 p-5 sm:p-6">
        <div className="studio-composer-heading"><h2><Sparkles className="mr-2 inline h-4 w-4 text-violet-400"/>{studioTab === 'i2v' ? 'Animate a photo into video' : `Describe your ${kind === 'video' ? 'scene' : 'vision'}`}</h2><span className="studio-eyebrow">{studioTab === 'i2v' ? 'IMAGE TO VIDEO' : kind === 'video' ? 'TEXT TO VIDEO' : 'IMAGE & FIGURE STUDIO'}</span></div>
        {showDepletedNotice && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
            <p className="font-bold">
              {provider === 'gemini'
                ? `${chosen?.label || 'Gemini'}: ${chosen?.status === 'no_credit' ? 'Credits exhausted' : chosen?.status === 'refused' ? 'Key needs attention' : 'Quota limit reached'}`
                : 'SMARAN Smart Engine: Free cloud GPUs are temporarily busy'}
            </p>
            {provider === 'gemini' && chosen?.status_detail && <p className="text-[11px] opacity-90">{chosen.status_detail}</p>}
            <div className="flex flex-wrap gap-2 pt-0.5">
              {healthyAlternative && (
                <button type="button" onClick={() => setProvider(healthyAlternative.id)}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-500">
                  Switch to SMARAN Smart Engine (Free)
                </button>
              )}
              {provider === 'gemini' && chosen?.billing_url && (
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
            <input value={caption} maxLength={80} disabled={running} placeholder="e.g. Kawasaki Ninja H2R (leave empty for no text)"
              onChange={(event) => setCaption(event.target.value.replace(/[^ -~]/g, ''))} className={field} />
          </label>
        )}
        {kind === 'video' && (studioTab === 'i2v' || videoFrame) && <div className="studio-reference">
          {videoFramePreview && <img src={videoFramePreview} alt="Starting frame preview" />}
          <div>
            <strong>Starting photo · Image to Video</strong>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">Upload a photo and describe the motion. SMARAN Smart Engine generates smooth 720p / 1080p / 4K video motion automatically.</p>
            <label className="studio-reference-upload">
              {videoFrame ? videoFrame.name : 'Choose starting photo'}
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={running}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024) { setError('Choose a photo up to 10 MB.'); return; }
                  setError('');
                  if (videoFramePreview) URL.revokeObjectURL(videoFramePreview);
                  setVideoFrame(file);
                  setVideoFramePreview(URL.createObjectURL(file));
                }} />
            </label>
            {videoFrame && (
              <button type="button" disabled={running} onClick={() => {
                if (videoFramePreview) URL.revokeObjectURL(videoFramePreview);
                setVideoFrame(null);
                setVideoFramePreview('');
              }}>Remove photo</button>
            )}
          </div>
        </div>}
        {kind==='image'&&(provider==='local'||reference)&&<div className="studio-reference">
          {reference&&<img src={reference.preview} alt="Your local reference photo"/>}
          <div><strong>Reference photo · stays on this PC</strong><p>For an exact product shape, upload a photo you can use. Low-strength generation keeps more of its geometry; logos and specifications still need checking.</p>
            <label className="studio-reference-upload">{referenceBusy?'Saving reference…':reference?'Replace reference':'Upload reference photo'}<input type="file" className="sr-only" aria-label="Upload local reference photo" accept="image/png,image/jpeg,image/webp" disabled={running||referenceBusy} onChange={uploadReference}/></label>
            {reference&&<button type="button" disabled={running} onClick={()=>setReference(null)}>Clear reference</button>}
          </div>
        </div>}
        <div className="studio-output-preview" aria-label="Requested output">
          <span>{provider === 'local' ? 'Local GPU' : provider === 'gemini' ? 'Gemini API' : 'SMARAN Smart Engine · Auto'}</span>
          <span>{requestedOutput.aspect || aspect}</span>
          {kind === 'video'
            ? <span>{requestedOutput.duration || duration} seconds</span>
            : <span>{imageMode === 'diagram' ? 'Vector + PNG figure' : `${count} ${Number(count) === 1 ? 'image' : 'images'}`}</span>}
          <span>{provider === 'local' ? localSize : kind === 'video' ? (requestedOutput.videoResolution || videoRes) : `${requestedOutput.imageSize || imageSize}${dpi || imageMode === 'diagram' ? ` · ${dpi || 300} DPI` : ''}`}</span>
          {enhancePrompt && <span>Web Research + Architect</span>}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {kind === 'image' && (
            <div className="sm:col-span-3 grid gap-3 sm:grid-cols-2">
              <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Creation mode
                <div className="mt-1 flex gap-1 rounded-xl border border-zinc-300 p-1 dark:border-zinc-700" role="radiogroup" aria-label="Creation mode">
                  {[['auto', 'Auto (Smart)'], ['photo', 'AI Visual'], ['diagram', 'Research Figure']].map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={imageMode === id} disabled={running}
                            onClick={() => { setImageMode(id); localStorage.setItem('sm_image_mode', id); }}
                            className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${imageMode === id ? 'bg-indigo-600 text-white' : 'text-zinc-600 dark:text-zinc-300'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="mt-1 block text-[10px] font-normal">
                  {imageMode === 'diagram'
                    ? 'Crisp 300/600 DPI vector SVG + PNG diagrams with zero text typos.'
                    : imageMode === 'auto'
                      ? 'Auto-routes academic figures & charts to vector engine, scenes to AI.'
                      : 'Photorealistic or artistic AI visuals.'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Resolution
                  <select value={requestedOutput.imageSize || imageSize} onChange={(e) => { setImageSize(e.target.value); localStorage.setItem('sm_image_size', e.target.value); }}
                          disabled={running || Boolean(requestedOutput.imageSize)} className={`${field} mt-1 text-xs`}>
                    <option value="1K">1K Standard</option>
                    <option value="2K">2K Crisp HD</option>
                    <option value="4K">4K Ultra HD</option>
                  </select>
                </label>
                <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Journal DPI
                  <select value={dpi} onChange={(e) => { const v = Number(e.target.value); setDpi(v); localStorage.setItem('sm_image_dpi', String(v)); }}
                          disabled={running} className={`${field} mt-1 text-xs`}>
                    <option value={0}>{imageMode === 'diagram' ? '300 DPI (Auto)' : 'Standard'}</option>
                    <option value={300}>300 DPI (Journal)</option>
                    <option value={600}>600 DPI (Print)</option>
                  </select>
                </label>
              </div>
              <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Quality & Speed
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
                        disabled={running || imageMode === 'diagram'} className={`${field} mt-1`}>
                  <option value={1}>1 picture</option><option value={2}>2 pictures</option><option value={4}>4 pictures - pick the best</option>
                </select>
              </label>
            </div>
          )}
          {kind === 'video' ? (
          <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400">
            <div className="grid grid-cols-2 gap-2">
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
              <label>Resolution
                <select value={requestedOutput.videoResolution || videoRes} onChange={(e) => { setVideoRes(e.target.value); localStorage.setItem('sm_video_resolution', e.target.value); }}
                        disabled={running || Boolean(requestedOutput.videoResolution)} className={`${field} mt-1 text-xs`}>
                  <option value="720p">720p Fast</option>
                  <option value="1080p">1080p Full HD</option>
                  <option value="4k">4K Ultra HD</option>
                </select>
              </label>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-normal">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={narration} disabled={running || provider === 'gemini'}
                       onChange={(e) => { setNarration(e.target.checked); localStorage.setItem('sm_video_voice', e.target.checked ? 'on' : 'off'); }} />
                Narrator voice-over (not character dialogue)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={music} disabled={running || provider === 'gemini'}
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
              <button type="submit" disabled={!prompt.trim() || !model || (studioTab === 'i2v' && !videoFrame)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-900/10 transition hover:bg-violet-500 disabled:opacity-40">
                <Sparkles className="h-4 w-4" /> {studioTab === 'i2v' ? 'Animate photo' : `Generate ${kind}`}
              </button>
            )}
          </div>
          <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
            <input type="checkbox" checked={enhancePrompt} disabled={running || provider === 'gemini' || provider === 'local'}
                   onChange={(e) => { setEnhancePrompt(e.target.checked); localStorage.setItem('sm_studio_research', e.target.checked ? 'on' : 'off'); }} />
            <span>Web Research &amp; Prompt Architect — researches subject facts and enriches visual details automatically</span>
          </label>
        </div>
        {kind === 'video' && (
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            {provider === 'gemini'
              ? 'Native character dialogue and scene audio. Specify each speaker’s exact lines, language, pacing and camera moves in the prompt. Extra narrator/music is not added. Prompt resolution is honored; Google 1080p/4K video is upscaled.'
              : 'Creates 720p / 1080p / 4K video with optional narration and background music.'}
          </p>
        )}
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
          {provider === 'local'
            ? <><HardDrive className="h-3.5 w-3.5"/>Your prompt stays on this PC. Uses your local GPU, with no per-generation API fee or provider logo. Keep the PC on.</>
            : provider === 'gemini'
              ? <><Cloud className="h-3.5 w-3.5" />{`The prompt goes to Gemini (${chosen?.cost || 'paid'}); the ${K.noun} is saved on this computer.`}</>
              : <><Cloud className="h-3.5 w-3.5" />SMARAN Smart Engine researches your prompt, chooses the best available engine automatically, and saves the result on this computer.</>}
        </p>
        <details className="group pt-1 text-xs">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/80 px-3 py-2 font-bold text-zinc-700 transition hover:border-indigo-400/50 hover:text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:border-indigo-500/40 dark:hover:text-white">
            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>Advanced Engine Settings (Optional)</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-3.5 rounded-2xl border border-indigo-500/20 bg-gradient-to-b from-zinc-50/90 to-white/95 p-4 shadow-sm dark:border-indigo-500/25 dark:from-zinc-900/85 dark:to-zinc-950/95">
            <div className="flex flex-wrap gap-2">
              {(freeUsable.length ? freeUsable : usable).map(pill)}
              {freeUsable.length > 0 && paidUsable.length > 0 && (
                paidUsable.some((p) => p.id === provider) ? paidUsable.map(pill) : (
                  <details className="self-center text-xs">
                    <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">Paid, with your own key</summary>
                    <div className="mt-2 flex flex-wrap gap-2">{paidUsable.map(pill)}</div>
                  </details>
                )
              )}
            </div>
            <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-300">Model
              <select value={model} onChange={(e) => setModel(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`}>
                {(chosen?.models || []).map((m) => (
                  <option key={m.id} value={m.id}>{m.label || m.id}{m.note ? ` - ${m.note}` : ''}{m.description ? ` - ${m.description.slice(0, 70)}` : ''}</option>
                ))}
              </select>
            </label>
            {chosen?.key_optional && !chosen.has_key && (
              <ApiKeyPortalCard
                theme="amber"
                title={`More free ${K.noun}s each day — optional ${chosen.label} token`}
                subtitle="Without one, everyone on your internet connection shares a few minutes of free GPU a day. An optional token gives your account its own dedicated allowance."
                badges={[
                  { label: 'Free · No card', tone: 'free' },
                  { label: 'Optional', tone: 'optional' },
                  { label: 'Read access is enough', tone: 'info' },
                ]}
                ctaLabel={`Get free ${chosen.label} token`}
                ctaHost={hostLabelFor(chosen.key_url)}
                url={chosen.key_url}
                value={keyDrafts[chosen.key_provider] || ''}
                onChange={(val) => setKeyDrafts((d) => ({ ...d, [chosen.key_provider]: val }))}
                onSave={() => saveKey(chosen.key_provider)}
                placeholder={`Paste your ${chosen.label} token`}
                ariaLabel={`${chosen.label} token`}
                busy={keyBusy === chosen.key_provider}
                note={keyNote}
                steps={['Open Hugging Face tokens', 'Create a free Read token', 'Paste below & press Save']}
              />
            )}
            {keyPanel}
            {kind === 'image' && !hasCloudflare && (
              <ApiKeyPortalCard
                theme="cloudflare"
                title="Cloudflare Workers AI"
                subtitle="Optional extra FLUX.1-schnell & SDXL-Lightning fallback for ultra-fast generation."
                badges={[
                  { label: 'Free Tier · 10k neurons/day', tone: 'free' },
                  { label: 'Optional', tone: 'optional' },
                ]}
                formatHint="Paste as ACCOUNT_ID:API_TOKEN"
                ctaLabel="Get Account ID & Workers AI Token"
                ctaHost="dash.cloudflare.com"
                url="https://dash.cloudflare.com/"
                value={keyDrafts.cloudflare || ''}
                onChange={(val) => setKeyDrafts((d) => ({ ...d, cloudflare: val }))}
                onSave={() => saveKey('cloudflare')}
                placeholder="ACCOUNT_ID:API_TOKEN"
                ariaLabel="Cloudflare Workers AI credentials"
                busy={keyBusy === 'cloudflare'}
                steps={['Open Cloudflare Dashboard', 'Copy Account ID & AI Token', 'Paste ACCOUNT_ID:API_TOKEN']}
              />
            )}
          </div>
        </details>
      </form>
      )}
      {error && <div role="alert" className="media-library-error"><div className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/><div><strong>Generation needs attention</strong><p className="mt-1">{error}</p>{/quota|credit|billing/i.test(error) && <p className="mt-2 text-xs">Free cloud GPUs are temporarily at capacity. Retry in a moment, or check Advanced Engine Settings.</p>}</div></div></div>}

      {job && (
        <div className="studio-job-card space-y-3" role="status" aria-live="polite">
          <StudioJobProgress job={job} kind={kind} providerLabel={displayEngineLabel(job.result?.where, provider)} stopping={stopping} />
          {running && kind === 'image' && (job.result?.files?.length || 0) > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {job.result.files.map((id) => (
                <figure key={id} className="space-y-1">
                  <AuthedMedia url={`${API_BASE}${K.file}/${id}`} alt={prompt} className="w-full rounded-xl bg-black object-contain" />
                </figure>
              ))}
            </div>
          )}
          {job.status === 'completed' && (
            <>
              {kind === 'video'
                ? (
                  <>
                    <AuthedMedia video url={`${API_BASE}${K.file}/${job.id}`} controls controlsList="nodownload" className="w-full rounded-xl bg-black" />
                    <div className="flex flex-wrap items-center gap-3">
                      <a href={`${API_BASE}${K.file}/${job.id}`} download={`smaran-${job.id}.${K.ext}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                        <Download className="h-3.5 w-3.5" /> Download{job.result?.width ? ` (${job.result.width}×${job.result.height})` : job.result?.resolution ? ` (${job.result.resolution})` : ''}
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
                      <figure key={id} className="space-y-1.5">
                        <AuthedMedia url={`${API_BASE}${K.file}/${id}`} alt={prompt} className="w-full rounded-xl bg-black object-contain" />
                        <div className="flex flex-wrap items-center gap-3">
                          <a href={`${API_BASE}${K.file}/${id}`} download={`smaran-${id}.${K.ext}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                            <Download className="h-3.5 w-3.5" /> Download PNG{job.result?.dpi ? ` (${job.result.dpi} DPI)` : ''}
                          </a>
                          {job.result?.svg_files?.includes(id) && (
                            <a href={`${API_BASE}/api/image/svg/${id}`} download={`smaran-${id}.svg`} className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              <FileCode2 className="h-3.5 w-3.5" /> Download SVG (Vector)
                            </a>
                          )}
                          {job.result?.width && job.result?.height && (
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {job.result.width}×{job.result.height}px
                            </span>
                          )}
                        </div>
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
