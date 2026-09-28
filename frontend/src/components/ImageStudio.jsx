import React, { useCallback, useEffect, useRef, useState } from 'react';
import { takeStudioPrompt } from '../utils/studioHandoff';
import { Image as ImageIcon, Loader2, AlertCircle, Download, Sparkles, ChevronDown, RefreshCw, Cpu, Cloud, Workflow, Wand2 } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { isNativeApp } from '../utils/hostLink';
import MediaPackages from './MediaPackages';
import CloudVideo from './CloudStudio';
import ModelLibrary from './ModelLibrary';

/**
 * A screen for making pictures.
 *
 * The machinery already existed and had no front door: /api/image/* could
 * list models, start a job and report progress, but the only way to reach it
 * was to type "draw me a…" into chat and hope the intent was recognised. That
 * hides every choice the API takes - which model, what size, how many steps -
 * and gives no way to see what was made earlier in the session.
 *
 * Two things this screen refuses to do, because both would be lying:
 *
 * It does not offer a model the card cannot run. The API answers `runnable`
 * and a `reason` per model, read from the machine's own VRAM, and an
 * unrunnable model is shown disabled with that reason next to it rather than
 * left clickable to fail minutes later.
 *
 * It does not pretend to work with no engine behind it. A phone with no
 * paired computer has no backend at all, and says so plainly instead of
 * showing a prompt box that could never produce anything.
 */

const SIZES = [
  { label: 'Square', width: 1024, height: 1024, hint: '1:1' },
  { label: 'Portrait', width: 832, height: 1216, hint: '2:3' },
  { label: 'Landscape', width: 1216, height: 832, hint: '3:2' },
  { label: 'Wide', width: 1280, height: 720, hint: '16:9' },
];

/* Slow enough not to hammer a machine that is busy generating, fast enough
   that the progress line does not feel stuck. */
const POLL_MS = 1500;

const card = 'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60';
const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 '
  + 'px-3 py-2.5 text-sm text-zinc-900 dark:text-white outline-none focus:border-indigo-500';

// Image-to-image on this computer: the picture is the starting point and the
// strength says how far the result may move from it. Hosted editing is not
// offered - NVIDIA's FLUX Kontext only takes its own sample pictures.
const STRENGTHS = [
  { value: 0.35, label: 'Light touch - colours, light, small details' },
  { value: 0.6, label: 'Balanced - new style, same picture' },
  { value: 0.8, label: 'Strong - keeps only the layout' },
];

const ChangePicture = ({ sourceJob, busy, onStart }) => {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [strength, setStrength] = useState(0.6);
  const [upload, setUpload] = useState(null);   // { name, data }
  const [useOwn, setUseOwn] = useState(!sourceJob);
  const [error, setError] = useState('');

  useEffect(() => { if (!sourceJob) setUseOwn(true); }, [sourceJob]);

  const pick = (file) => {
    setError('');
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError('Choose a PNG, JPEG or WebP picture.'); return; }
    if (file.size > 12 * 1024 * 1024) { setError('That picture is over 12 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => setUpload({ name: file.name, data: String(reader.result) });
    reader.onerror = () => setError('That picture could not be read.');
    reader.readAsDataURL(file);
  };

  const start = async (event) => {
    event.preventDefault();
    if (!instruction.trim() || busy) return;
    const fromOwn = useOwn || !sourceJob;
    if (fromOwn && !upload) { setError('Choose the picture to change first.'); return; }
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/image/edit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: instruction.trim(), strength,
          ...(fromOwn ? { image_base64: upload.data } : { source_job: sourceJob }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'The change could not be started.');
      onStart(data.job_id, instruction.trim());
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
              className="flex w-full items-center justify-between gap-2 p-3 text-left">
        <span className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
          <Wand2 className="h-4 w-4 text-indigo-500" /> Change a picture
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <form onSubmit={start} className="space-y-3 border-t border-zinc-200 p-3 text-xs dark:border-zinc-800">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Picture to change">
            {sourceJob && (
              <button type="button" role="radio" aria-checked={!useOwn} onClick={() => setUseOwn(false)}
                      className={`rounded-lg border px-2.5 py-1.5 font-bold ${!useOwn ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-zinc-300 text-zinc-500 dark:border-zinc-700'}`}>
                The picture above
              </button>
            )}
            <label className={`cursor-pointer rounded-lg border px-2.5 py-1.5 font-bold ${useOwn ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-zinc-300 text-zinc-500 dark:border-zinc-700'}`}>
              {upload ? `Your picture: ${upload.name}` : 'Choose your own picture…'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
                     onChange={(e) => { setUseOwn(true); pick(e.target.files?.[0]); }} />
            </label>
          </div>
          <textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2}
                    aria-label="What to change"
                    placeholder="Describe the result — e.g. 'the same fox as a watercolour painting at sunset'."
                    className="w-full rounded-xl border border-zinc-300 bg-white p-2.5 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
          <label className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-zinc-600 dark:text-zinc-300">How much to change</span>
            <select value={strength} onChange={(e) => setStrength(Number(e.target.value))} aria-label="How much to change"
                    className="rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              {STRENGTHS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Made on this computer with Stable Diffusion 1.5 - the picture is not sent anywhere. About a minute on a 6 GB card.
          </p>
          {error && <p className="text-rose-600 dark:text-rose-300">{error}</p>}
          <button type="submit" disabled={busy || !instruction.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white disabled:opacity-40">
            <Wand2 className="h-3.5 w-3.5" /> Change it
          </button>
        </form>
      )}
    </div>
  );
};

const ImageStudio = () => {
  // This PC (private, free, offline) or the cloud (FLUX on the free NVIDIA
  // key, Pollinations, or Replicate if you add one). Remembered.
  const [engine, setEngine] = useState(() => {
    try { const saved = localStorage.getItem('smaran.image.engine'); return ['cloud', 'comfy'].includes(saved) ? saved : 'local'; } catch { return 'local'; }
  });
  const [cloudPick, setCloudPick] = useState(null);
  /* The ComfyUI tab only when ComfyUI answers on this PC. Shown always, it
     was a tab that said "not running" and linked to GitHub - a dead end in
     the middle of a page where This PC and Cloud both already work. */
  const [comfyUp, setComfyUp] = useState(false);
  useEffect(() => {
    let live = true;
    fetchWithAuth(`${API_BASE}/api/image/comfy`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => { if (!live) return; setComfyUp(Boolean(d.running)); if (!d.running) setEngine((e) => (e === 'comfy' ? 'local' : e)); })
      .catch(() => { if (live) setEngine((e) => (e === 'comfy' ? 'local' : e)); });
    return () => { live = false; };
  }, []);
  const chooseEngine = (id) => {
    setEngine(id);
    try { localStorage.setItem('smaran.image.engine', id); } catch { /* private mode */ }
  };
  const [catalogue, setCatalogue] = useState(null);
  const [loadError, setLoadError] = useState('');
  // Asked for by voice ("ek sunset ki image banao"): the words arrive as the
  // prompt, and the picture starts once a model that can make it is chosen.
  const [prompt, setPrompt] = useState(() => takeStudioPrompt('images'));
  const autoStart = useRef(Boolean(prompt));
  const [negative, setNegative] = useState('');
  const [model, setModel] = useState('');
  const [size, setSize] = useState(SIZES[0]);
  const [steps, setSteps] = useState(28);
  const [guidance, setGuidance] = useState(7);
  const [seed, setSeed] = useState('');
  const [advanced, setAdvanced] = useState(false);

  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [gallery, setGallery] = useState([]);
  const polling = useRef(null);

  const loadModels = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/image/models`);
      if (!res.ok) throw new Error('The engine did not answer.');
      const data = await res.json();
      setCatalogue(data);
      // Default to the first model this machine can actually run, rather than
      // the first in the list - otherwise the form opens pre-set to something
      // that refuses.
      // Automatic when anything can make a picture - the hosted model or this
      // machine, as Settings allow; otherwise the first local model, so the
      // screen says what it would need.
      const anySource = (data.sources || []).some((src) => src.usable);
      const usable = (data.models || []).find((m) => m.runnable) || (data.models || [])[0];
      if (anySource) {
        setModel('auto');
      } else if (usable) {
        setModel(usable.id);
        if (usable.default_size) {
          setSize({ label: 'Square', width: usable.default_size, height: usable.default_size, hint: '1:1' });
        }
      }
    } catch {
      setLoadError((API_BASE || !isNativeApp())
        ? 'Could not reach the image engine. Is SMARAN.AI running on this machine?'
        : 'Making pictures needs the SMARAN.AI desktop app. This device has no engine to ask.');
    }
  }, []);

  useEffect(() => { loadModels(); }, [loadModels]);
  useEffect(() => () => window.clearTimeout(polling.current), []);

  const sources = catalogue?.sources || [];
  const firstSource = sources.find((src) => src.usable);
  const chosen = model === 'auto'
    ? { id: 'auto', runnable: Boolean(firstSource),
        reason: sources.map((src) => `${src.label}: ${src.why}`).join('; ') || 'No source is allowed.' }
    : (catalogue?.models || []).find((m) => m.id === model);
  const imageSource = catalogue?.prefs?.image_source || 'auto';

  const changeSource = async (value) => {
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/image/prefs`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_source: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'The setting was not saved.');
      setCatalogue((current) => ({ ...current, prefs: data.prefs, sources: data.sources, automatic: data.automatic }));
    } catch (err) {
      setError(err.message);
    }
  };
  // "Hosted models only" lived here and in the Cloud tab; the Cloud tab is
  // the one place for it now. A saved choice of it becomes Automatic.
  useEffect(() => {
    if (imageSource === 'cloud') changeSource('auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageSource]);

  // Already on screen when the next request is spoken.
  useEffect(() => {
    const arrived = () => {
      const next = takeStudioPrompt('images');
      if (next) { setPrompt(next); autoStart.current = true; }
    };
    window.addEventListener('smaran:studio-prompt', arrived);
    return () => window.removeEventListener('smaran:studio-prompt', arrived);
  }, []);

  const watch = useCallback((jobId) => {
    const tick = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/image/job/${jobId}`);
        if (!res.ok) throw new Error('The job could not be read.');
        const record = await res.json();
        setJob(record);
        if (record.status === 'completed') {
          setGallery((all) => [{
            id: jobId,
            prompt: record.result?.prompt || prompt,
            width: record.result?.width,
            height: record.result?.height,
            seed: record.result?.seed,
            model: record.result?.model,
            ext: String(record.result?.path || '').toLowerCase().endsWith('.jpg') ? 'jpg' : 'png',
          }, ...all].slice(0, 24));
          return;
        }
        if (record.status === 'failed') {
          setError(record.error || 'The picture could not be made.');
          return;
        }
        polling.current = window.setTimeout(tick, POLL_MS);
      } catch (err) {
        setError(err.message);
      }
    };
    tick();
  }, [prompt]);

  const generate = async (event) => {
    event?.preventDefault?.();
    if (!prompt.trim() || job?.status === 'running') return;
    setError('');
    setJob({ status: 'running', messages: ['Starting…'] });
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/image/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          model,
          width: size.width,
          height: size.height,
          steps: Number(steps),
          guidance_scale: Number(guidance),
          // An empty box means "pick one", not "use zero".
          seed: seed.trim() === '' ? null : Number(seed),
          negative_prompt: negative.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'The picture could not be started.');
      setJob({ status: 'running', messages: ['Queued…'], id: data.job_id });
      watch(data.job_id);
    } catch (err) {
      setJob(null);
      setError(err.message);
    }
  };

  const running = job?.status === 'running';
  const latest = job?.status === 'completed' ? job : null;
  const finishedId = latest ? (job.id || gallery[0]?.id) : null;

  // The spoken request starts by itself once there is something to make it with.
  // Without a runnable model it stays filled in, and the screen says what to install.
  useEffect(() => {
    if (autoStart.current && prompt.trim() && chosen?.runnable && job?.status !== 'running') {
      autoStart.current = false;
      generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, prompt]);

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-black text-zinc-900 dark:text-white">
            <ImageIcon className="h-5 w-5 text-indigo-500" /> Images
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {engine === 'comfy'
              ? 'Made by the ComfyUI on this computer - its checkpoints, or any workflow you export from it.'
              : engine === 'cloud'
              ? 'Made in the cloud in seconds - FLUX on your free NVIDIA key, Pollinations, or Replicate. Each says what it costs; the picture is saved here.'
              : 'Automatic picks the best source that can answer: a hosted model when you allow it (your prompt is sent to that service), otherwise this computer, where nothing leaves the machine. Every picture says which one made it.'}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-zinc-300 dark:border-zinc-700 p-1" role="tablist" aria-label="Where the picture is made">
          {[['local', 'This PC', Cpu], ...(comfyUp ? [['comfy', 'ComfyUI', Workflow]] : []), ['cloud', 'Cloud (faster)', Cloud]].map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={engine === id} onClick={() => chooseEngine(id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${engine === id ? 'bg-indigo-600 text-white' : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'}`}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        {engine === 'cloud' && <CloudVideo kind="image" pick={cloudPick} />}
        {engine === 'comfy' && <CloudVideo kind="comfy" />}
        {engine === 'local' && (<>
        {loadError && (
          <div className={`${card} flex items-start gap-3 p-4 text-sm text-amber-700 dark:text-amber-300`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p>{loadError}</p>
              {(API_BASE || !isNativeApp()) && (
                <button type="button" onClick={loadModels}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold underline">
                  <RefreshCw className="h-3 w-3" /> Try again
                </button>
              )}
            </div>
          </div>
        )}

        {/* The packages the models need, with the installer; the models
            are read again once they are in. */}
        <MediaPackages onStatus={(state) => {
          if (state?.installed && !(catalogue?.models || []).some((m) => m.runnable)) loadModels();
        }} />

        {catalogue && (
          <form onSubmit={generate} className={`${card} space-y-4 p-4 sm:p-5`}>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Describe the picture — what is in it, and how it should look."
              className={`${field} resize-y`}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value)} className={field}>
                  <option value="auto" disabled={!firstSource}>
                    Automatic — best available{firstSource ? ` (now: ${firstSource.label})` : ' — nothing can run'}
                  </option>
                  {(catalogue.models || []).map((m) => (
                    <option key={m.id} value={m.id} disabled={!m.runnable}>
                      {m.display_name}{m.runnable ? '' : ' — cannot run here'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Shape</span>
                <select
                  value={size.label}
                  onChange={(e) => setSize(SIZES.find((s) => s.label === e.target.value) || SIZES[0])}
                  className={field}
                >
                  {SIZES.map((s) => (
                    <option key={s.label} value={s.label}>{s.label} · {s.width}×{s.height} ({s.hint})</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Where Automatic may make a picture, and what each source is
                doing right now - usable, or why not. */}
            <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <label className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Where pictures are made</span>
                <select value={imageSource} onChange={(e) => changeSource(e.target.value)} className={`${field} w-auto`}
                        aria-label="Where pictures are made">
                  <option value="auto">Automatic — fastest place for this computer</option>
                  <option value="local">This computer only — nothing is sent anywhere</option>
                </select>
              </label>
              {imageSource === 'auto' && catalogue?.automatic && (
                <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">{catalogue.automatic}</p>
              )}
              <ul className="mt-2 space-y-1 text-[11px]">
                {sources.map((src) => (
                  <li key={`${src.kind}-${src.model}`} className="flex items-center gap-2">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${src.usable ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                    <span className="font-bold text-zinc-700 dark:text-zinc-200">{src.label}</span>
                    <span className="text-zinc-500">{src.usable ? (src.kind === 'cloud' ? 'ready — prompt goes to NVIDIA' : 'ready — stays on this computer') : src.why}</span>
                  </li>
                ))}
              </ul>
            </div>

            <ModelLibrary kind="image" onUse={(engine, pick) => { setCloudPick(pick || null); chooseEngine(engine); }} />

            {/* The reason a model will not run, from the engine rather than
                guessed here: it knows the card and the weights. */}
            {chosen && !chosen.runnable && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-200">
                {chosen.reason}
              </p>
            )}
            {chosen?.runnable && model !== 'auto' && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {chosen.download_gb ? `About ${chosen.download_gb} GB downloads the first time it is used. ` : ''}
                {chosen.notes || ''}
              </p>
            )}

            <button type="button" onClick={() => setAdvanced((v) => !v)}
                    className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
              <ChevronDown className={`h-3.5 w-3.5 transition ${advanced ? 'rotate-180' : ''}`} />
              Advanced
            </button>

            {advanced && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Avoid</span>
                  <input value={negative} onChange={(e) => setNegative(e.target.value)}
                         placeholder="Things that should not appear" className={field} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Steps · {steps}</span>
                  <input type="range" min="1" max="60" value={steps}
                         onChange={(e) => setSteps(e.target.value)} className="w-full accent-indigo-500" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                    How closely to follow the words · {guidance}
                  </span>
                  <input type="range" min="0" max="20" step="0.5" value={guidance}
                         onChange={(e) => setGuidance(e.target.value)} className="w-full accent-indigo-500" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                    Seed — leave empty for a different picture each time
                  </span>
                  <input value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))}
                         inputMode="numeric" placeholder="Random" className={field} />
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={running || !prompt.trim() || !chosen?.runnable}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {running ? 'Making the picture…' : 'Make the picture'}
            </button>
          </form>
        )}

        {error && (
          <div className={`${card} flex items-start gap-3 p-4 text-sm text-red-600 dark:text-red-400`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* The engine reports what it is doing - downloading weights, running
            steps - and a long wait with no explanation reads as a hang. */}
        {running && (
          <div className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              Working
            </div>
            <ul className="mt-2 space-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              {(job.messages || []).slice(-6).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
            <p className="mt-2 text-[11px] text-zinc-400 dark:text-zinc-500">
              A hosted model answers in seconds. On this computer, the first run of a model
              downloads its weights, which can take a while.
            </p>
          </div>
        )}

        {finishedId && (
          <div className={`${card} overflow-hidden`}>
            <img
              src={`${API_BASE}/api/image/file/${finishedId}`}
              alt={prompt}
              className="w-full bg-zinc-100 object-contain dark:bg-zinc-950"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              {/* The seed is only shown when there is one. Asking for a random
                  picture leaves it unset, and "seed  ·" with a hole in it
                  reads as a value that failed to load. */}
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {[
                  `${latest.result?.width}×${latest.result?.height}`,
                  latest.result?.seed === null || latest.result?.seed === undefined
                    ? null : `seed ${latest.result.seed}`,
                  latest.result?.made_by || latest.result?.model,
                  latest.result?.seconds ? `${latest.result.seconds} s` : null,
                ].filter(Boolean).join(' · ')}
                {latest.result?.fallback_reason && (
                  <span className="mt-1 block text-amber-600 dark:text-amber-300">
                    Not the first choice: {latest.result.fallback_reason}
                  </span>
                )}
              </span>
              <a href={`${API_BASE}/api/image/file/${finishedId}`}
                 download={`smaran-${finishedId}.${String(latest.result?.path || '').toLowerCase().endsWith('.jpg') ? 'jpg' : 'png'}`}
                 className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-bold dark:border-zinc-700">
                <Download className="h-3.5 w-3.5" /> Save
              </a>
            </div>
          </div>
        )}

        {!running && (
          <ChangePicture
            sourceJob={finishedId}
            busy={running}
            onStart={(jobId, instruction) => {
              setError('');
              setPrompt(instruction);
              setJob({ status: 'running', messages: ['Queued…'], id: jobId });
              watch(jobId);
            }}
          />
        )}

        {gallery.length > 1 && (
          <div>
            <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-zinc-500">Earlier in this session</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {gallery.slice(1).map((item) => (
                <a key={item.id} href={`${API_BASE}/api/image/file/${item.id}`} target="_blank" rel="noreferrer"
                   title={item.prompt} className="block overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <img src={`${API_BASE}/api/image/file/${item.id}`} alt={item.prompt}
                       className="aspect-square w-full object-cover" />
                </a>
              ))}
            </div>
          </div>
        )}
        </>)}
      </div>
    </div>
  );
};

export default ImageStudio;
