import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, Loader2, AlertCircle, Square, Play, Download } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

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
  comfy: { base: '/api/image/comfy', jobs: '/api/image', file: '/api/image/file', ext: 'png', noun: 'image', names: 'your ComfyUI checkpoints',
           placeholder: 'Describe the picture. ComfyUI on this computer makes it with the checkpoint you choose - or with your own workflow below.' },
  image: { base: '/api/image', file: '/api/image/file', ext: 'png', noun: 'image', names: 'Flux, Stable Diffusion 3.5, Qwen-Image, Seedream, Ideogram',
           placeholder: 'Describe the picture: subject, style, light, framing. For example: a watercolour of a Varanasi ghat at dawn.' },
};

export default function CloudVideo({ kind = 'video' }) {
  const K = KINDS[kind] || KINDS.video;
  const comfy = kind === 'comfy';
  const jobsBase = K.jobs || K.base;
  const [workflow, setWorkflow] = useState('');
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [model, setModel] = useState('');
  const [provider, setProvider] = useState('');
  const [keyDrafts, setKeyDrafts] = useState({});
  const [keyBusy, setKeyBusy] = useState('');
  const [keyNote, setKeyNote] = useState('');
  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState(4);
  const [aspect, setAspect] = useState('16:9');
  // Grok Imagine's Speed / Quality modes and four pictures per prompt.
  const [quality, setQuality] = useState(() => localStorage.getItem('sm_image_quality') || 'standard');
  const [count, setCount] = useState(() => Number(localStorage.getItem('sm_image_count') || 1));
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const timer = useRef(null);

  const load = useCallback(() => fetchWithAuth(`${API_BASE}${K.base}${comfy ? '' : '/cloud'}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((data) => {
      if (comfy) {
        setInfo({ ...data, configured: data.running });
        setModel((m) => m || data.models?.[0]?.id || data.model || '');
        return;
      }
      setInfo(data);
      const ready = (data.providers || []).filter((p) => p.ready && p.models?.length);
      const firstFree = ready.find((p) => !/paid/i.test(p.cost || '')) || ready[0];
      setProvider((current) => (ready.some((p) => p.id === current) ? current : firstFree?.id || ''));
    })
    .catch(() => setLoadError('Could not reach SMARAN on this computer.')), [kind]);

  useEffect(() => {
    load();
    return () => window.clearTimeout(timer.current);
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
    if (!comfy && chosen && !chosen.models.some((m) => m.id === model)) setModel(chosen.models[0]?.id || '');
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
        body: JSON.stringify({ provider: keyProvider, api_key: value }),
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
    const tick = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}${jobsBase}/job/${id}`);
        const record = await res.json();
        setJob({ ...record, id });
        if (record.status === 'running') timer.current = window.setTimeout(tick, POLL_MS);
        else if (record.status !== 'completed') setError(record.error || `The ${K.noun} was not made.`);
      } catch (err) { setError(err.message); }
    };
    tick();
  }, []);

  const start = async (event) => {
    event?.preventDefault();
    if (!prompt.trim() || job?.status === 'running') return;
    setError('');
    setJob({ status: 'running', messages: [comfy ? 'Sending to ComfyUI…' : `Sending to ${chosen?.label || 'the cloud'}…`] });
    try {
      const res = await fetchWithAuth(`${API_BASE}${K.base}${comfy ? '' : '/cloud'}/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'video'
          ? { prompt: prompt.trim(), provider, model, duration: Number(duration), aspect_ratio: aspect }
          : { prompt: prompt.trim(), model, aspect_ratio: aspect,
              ...(comfy ? { workflow } : { provider, count: Number(count), quality }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `The ${K.noun} could not be started.`);
      watch(data.job_id);
    } catch (err) { setJob(null); setError(err.message); }
  };

  /* Grok Imagine's "extend from frame": the finished clip's last frame is
     carried on with the prompt as it now reads, and the two are joined. */
  const extend = async () => {
    if (!job?.id || !prompt.trim()) return;
    const source = job.id;
    setError('');
    setJob({ status: 'running', messages: ['Continuing the video from its last frame…'] });
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/video/cloud/extend`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, prompt: prompt.trim(), duration: Math.min(Number(duration) || 4, 8) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'The video could not be continued.');
      watch(data.job_id);
    } catch (err) { setJob(null); setError(err.message); }
  };

  const stop = () => job?.id && kind !== 'image' && fetchWithAuth(`${API_BASE}${jobsBase}/job/${job.id}/stop`, { method: 'POST' }).catch(() => {});

  if (loadError) return <p className={`${card} p-4 text-sm text-amber-600`}>{loadError}</p>;
  if (!info) return <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Checking what can make it…</p>;

  if (comfy && !info.configured) {
    return (
      <div className={`${card} space-y-2 p-4 text-sm`}>
        <p className="font-bold text-zinc-900 dark:text-white">ComfyUI is not running on this computer</p>
        <p className="text-zinc-500">{info.error} SMARAN uses the ComfyUI you already have - its checkpoints (Flux, SD 3.5, SDXL...) and any workflow you export from it. Nothing leaves this computer.</p>
        <a href="https://github.com/comfyanonymous/ComfyUI" target="_blank" rel="noopener noreferrer" className="inline-block rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">Get ComfyUI</a>
      </div>
    );
  }

  /* Providers that need a key, each with a box to paste it in. Shown on its
     own when nothing can answer yet, and folded under the form otherwise. */
  const missing = comfy ? [] : (info.providers || []).filter((p) => !p.ready || !p.models?.length);
  const keyPanel = missing.length > 0 && (
    <div className="space-y-2">
      {missing.map((p) => (
        <div key={p.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-xs font-bold text-zinc-900 dark:text-white">{p.label} <span className="font-normal text-zinc-500">- {p.cost}</span></p>
          <p className="mt-0.5 text-[11px] text-zinc-500">{p.why}</p>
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
      {keyNote && <p className="text-[11px] text-zinc-500">{keyNote}</p>}
    </div>
  );

  if (!comfy && !usable.length) {
    return (
      <div className={`${card} space-y-3 p-4 text-sm`}>
        <p className="font-bold text-zinc-900 dark:text-white">Add a key to make {K.noun}s in the cloud</p>
        {keyPanel}
      </div>
    );
  }

  const running = job?.status === 'running';
  const pill = (p) => (
    <button key={p.id} type="button" onClick={() => setProvider(p.id)} disabled={running}
            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${provider === p.id ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-zinc-300 text-zinc-600 hover:border-indigo-400 dark:border-zinc-700 dark:text-zinc-300'}`}>
      {p.label} <span className="font-normal opacity-80">· {p.cost}</span>
    </button>
  );
  return (
    <div className="space-y-4">
      <form onSubmit={start} className={`${card} space-y-3 p-4 sm:p-5`}>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} maxLength={2000} disabled={running}
                  placeholder={K.placeholder}
                  className={`${field} resize-y`} />
        <div className="grid gap-3 sm:grid-cols-3">
          {!comfy && (
            <div className="sm:col-span-3 flex flex-wrap gap-2">
              {(freeUsable.length ? freeUsable : usable).map(pill)}
              {freeUsable.length > 0 && paidUsable.length > 0 && (
                paidUsable.some((p) => p.id === provider) ? paidUsable.map(pill) : (
                  <details className="self-center text-xs">
                    <summary className="cursor-pointer text-zinc-500">Paid, with your own key</summary>
                    <div className="mt-2 flex flex-wrap gap-2">{paidUsable.map(pill)}</div>
                  </details>
                )
              )}
            </div>
          )}
          <label className="text-xs font-bold text-zinc-500 sm:col-span-3">Model
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`}>
              {(comfy ? (info.models?.length ? info.models : [{ id: info.model }]) : (chosen?.models || [])).map((m) => (
                <option key={m.id} value={m.id}>{m.label || m.id}{m.note ? ` - ${m.note}` : ''}{m.description ? ` - ${m.description.slice(0, 70)}` : ''}</option>
              ))}
            </select>
          </label>
          {kind === 'image' && (
            <div className="sm:col-span-3 grid gap-3 sm:grid-cols-2">
              <div className="text-xs font-bold text-zinc-500">Mode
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
              <label className="text-xs font-bold text-zinc-500">Pictures
                <select value={count} onChange={(e) => { setCount(Number(e.target.value)); localStorage.setItem('sm_image_count', e.target.value); }}
                        disabled={running} className={`${field} mt-1`}>
                  <option value={1}>1 picture</option><option value={2}>2 pictures</option><option value={4}>4 pictures - pick the best</option>
                </select>
              </label>
            </div>
          )}
          {kind === 'video' ? (
          <label className="text-xs font-bold text-zinc-500">Length (seconds)
            <input type="number" min={1} max={provider === 'huggingface' ? 8 : 60} value={duration} onChange={(e) => setDuration(e.target.value)} disabled={running} className={`${field} mt-1`} />
          </label>) : <div className="hidden sm:block" />}
          <label className="text-xs font-bold text-zinc-500">Shape
            <select value={aspect} onChange={(e) => setAspect(e.target.value)} disabled={running} className={`${field} mt-1`}>
              <option value="16:9">16:9 wide</option><option value="9:16">9:16 phone / reels</option><option value="1:1">1:1 square</option>
            </select>
          </label>
          <div className="flex items-end">
            {running ? (
              <button type="button" onClick={stop} disabled={kind === 'image'} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/50 px-4 py-2 text-sm font-bold text-rose-500">
                <Square className="h-4 w-4" /> Stop
              </button>
            ) : (
              <button type="submit" disabled={!prompt.trim() || (!model && !workflow.trim())} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">
                <Play className="h-4 w-4" /> {comfy ? 'Make it in ComfyUI' : 'Make it in the cloud'}
              </button>
            )}
          </div>
        </div>
        {comfy && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold text-zinc-500">Use my own ComfyUI workflow (optional)</summary>
            <p className="my-1 text-[11px] text-zinc-500">In ComfyUI: Workflow -&gt; Export (API). Paste it here and write {'{{prompt}}'} where the prompt goes. Any nodes - ControlNet, IP-Adapter, LoRA, upscalers.</p>
            <textarea value={workflow} onChange={(e) => setWorkflow(e.target.value)} rows={4} disabled={running}
                      placeholder='{"6": {"class_type": "CLIPTextEncode", "inputs": {"text": "{{prompt}}", ...}}, ...}'
                      className={`${field} font-mono text-[11px]`} />
          </details>
        )}
        {chosen?.key_optional && !chosen.has_key && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold text-zinc-500">More free {K.noun}s each day - add a free {chosen.label} token</summary>
            <p className="my-1 text-[11px] text-zinc-500">Without one, everyone on your internet connection shares a few minutes of free GPU a day. A free token gives your account its own. It stays on this computer.</p>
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
            {keyNote && <p className="mt-1 text-[11px] text-zinc-500">{keyNote}</p>}
          </details>
        )}
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-500"><Cloud className="h-3.5 w-3.5" /> {comfy
          ? `ComfyUI at ${info.url}${info.device ? ` on ${info.device}` : ''} - nothing leaves this computer.`
          : `The prompt goes to ${chosen?.label || 'the provider'} (${chosen?.cost || ''}); the ${K.noun} is saved on this computer.`}</p>
        {keyPanel && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold text-zinc-500">Other providers (optional, your own key)</summary>
            <div className="mt-2">{keyPanel}</div>
          </details>
        )}
      </form>

      {job && (
        <div className={`${card} space-y-2 p-4`}>
          {job.messages?.slice(-4).map((m, i) => <p key={i} className="text-xs text-zinc-500">{m}</p>)}
          {running && <p className="flex items-center gap-2 text-xs text-indigo-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Working…</p>}
          {job.status === 'completed' && (
            <>
              {kind === 'video'
                ? (
                  <>
                    <video controls src={`${API_BASE}${K.file}/${job.id}`} className="w-full rounded-xl bg-black" />
                    <div className="flex flex-wrap items-center gap-3">
                      <a href={`${API_BASE}${K.file}/${job.id}`} download={`smaran-${job.id}.${K.ext}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                      {/* Shown since a real run was watched end to end: a 1.9 s
                          LTX clip continued by Wan 2.2 into a 3.9 s video, the
                          join seamless and the new part doing what was asked. */}
                      <button type="button" onClick={extend} disabled={!prompt.trim()}
                              title="Carries on from the last frame, doing what the prompt box now says, and joins the two"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 px-2.5 py-1 text-xs font-bold text-indigo-500 disabled:opacity-40">
                        <Play className="h-3.5 w-3.5" /> Continue this video
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-500">To continue it, change the prompt above to what should happen next, then press Continue this video.</p>
                  </>
                )
                : (
                  <div className={(job.result?.files?.length || 1) > 1 ? 'grid grid-cols-2 gap-2' : ''}>
                    {(job.result?.files || [job.id]).map((id) => (
                      <figure key={id} className="space-y-1">
                        <img src={`${API_BASE}${K.file}/${id}`} alt={prompt} className="w-full rounded-xl bg-black object-contain" />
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
      {error && <p className={`${card} flex items-start gap-2 p-3 text-sm text-rose-600`}><AlertCircle className="mt-0.5 h-4 w-4" /> {error}</p>}
    </div>
  );
}
