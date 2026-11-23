import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  Pause,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { useAuthedSrc } from '../utils/authedSrc';
import { device } from '../utils/devicePlugin';
import { saveLocalMedia } from '../utils/localMediaLibrary';
import { saveMediaFile } from '../utils/saveMedia';
import {
  addCustomLocalImageModel,
  cancelLocalImageDownload,
  deleteLocalImageModel,
  downloadLocalImageModel,
  fetchLocalImageState,
  formatModelBytes,
  installPcLocalEngine,
  startLocalImageGeneration,
  stopLocalImageGeneration,
} from '../utils/localImageModels';
import StudioJobProgress from './StudioJobProgress';

const card = 'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60';
const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white outline-none focus:border-indigo-500';

function AuthedImg({ url, alt }) {
  const src = useAuthedSrc(url);
  if (!src) return <div className="aspect-square w-full animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />;
  return <img src={src} alt={alt} className="w-full rounded-xl bg-black object-contain" />;
}

export default function LocalDreamPanel({ mode = 'pc', onSaved }) {
  const phoneMode = mode === 'phone';
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [subTab, setSubTab] = useState(() => (phoneMode ? 'cpu' : 'sd15'));
  const [selectedId, setSelectedId] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [engineBusy, setEngineBusy] = useState(false);

  // + Add Custom Model inline form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customCat, setCustomCat] = useState('sd15');
  const [customBackend, setCustomBackend] = useState('cpu');
  const [customSource, setCustomSource] = useState('');
  const [customRes, setCustomRes] = useState('');
  const [customError, setCustomError] = useState('');
  const [customBusy, setCustomBusy] = useState(false);

  // Generation state
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('blurry, low quality, distorted anatomy, watermark, extra limbs');
  const [dims, setDims] = useState('512x512');
  const [steps, setSteps] = useState(20);
  const [cfgScale, setCfgScale] = useState(7.0);
  const [seed, setSeed] = useState(-1);
  const [imageSize, setImageSize] = useState('1K');
  const [dpi, setDpi] = useState(0);
  const [enhancePrompt, setEnhancePrompt] = useState(false);
  const [job, setJob] = useState(null);
  const [stopping, setStopping] = useState(false);
  const [genError, setGenError] = useState('');
  const [phoneResultUrl, setPhoneResultUrl] = useState('');
  const pollRef = useRef(null);
  const aliveRef = useRef(true);
  const subTabTouchedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const next = await fetchLocalImageState(mode);
      if (!aliveRef.current) return;
      setState(next);
      setLoadError('');
      if (!phoneMode && !subTabTouchedRef.current && next?.engine?.onnx_ready && !next?.engine?.sd_cli_installed) {
        setSubTab('onnx');
      }
      setSelectedId((cur) => {
        const list = next.models || [];
        if (cur && list.some((m) => m.id === cur && m.downloaded)) return cur;
        const firstReady = list.find((m) => m.downloaded);
        return firstReady?.id || cur || '';
      });
    } catch (err) {
      if (aliveRef.current) setLoadError(err.message || 'Could not load offline models.');
    }
  }, [mode]);

  useEffect(() => {
    aliveRef.current = true;
    refresh();
    return () => {
      aliveRef.current = false;
      window.clearTimeout(pollRef.current);
    };
  }, [refresh]);

  // Auto-poll while downloads or engine installation are active
  const anyDownloading = Boolean(
    state?.engine?.downloading || (state?.models || []).some((m) => m.downloading),
  );
  useEffect(() => {
    if (!anyDownloading) return undefined;
    const t = window.setInterval(refresh, 1000);
    return () => window.clearInterval(t);
  }, [anyDownloading, refresh]);

  // Capacitor listeners when on Android phone
  useEffect(() => {
    if (!phoneMode) return undefined;
    let dlHandle;
    let genHandle;
    device.addListener('localImageModelProgress', (ev) => {
      if (!aliveRef.current) return;
      if (ev.finished !== undefined) refresh();
      else {
        setState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            models: (prev.models || []).map((m) =>
              m.id === ev.id ? { ...m, downloading: true, done: ev.done, total: ev.total || m.bytes } : m),
          };
        });
      }
    }).then((h) => { dlHandle = h; }).catch(() => {});

    device.addListener('localImageGenProgress', async (ev) => {
      if (!aliveRef.current) return;
      if (ev.status === 'running') {
        setJob((prev) => prev ? {
          ...prev,
          status: 'running',
          progress: ev.progress ?? prev.progress,
          stage: 'On-Device Diffusion',
          stage_detail: ev.detail || prev.stage_detail,
          updated: Date.now() / 1000,
        } : prev);
      } else if (ev.status === 'completed') {
        setPhoneResultUrl(ev.data_url || '');
        if (ev.data_url) {
          try {
            await saveLocalMedia('image', ev.data_url, prompt.trim() || 'Offline model image');
            onSaved?.();
          } catch {
            // Best-effort library save
          }
        }
        setJob((prev) => prev ? {
          ...prev,
          status: 'completed',
          progress: 100,
          stage: 'Complete',
          stage_detail: 'Saved offline creation on phone',
          stages: (prev.stages || []).map((s) => ({ ...s, status: 'done' })),
          updated: Date.now() / 1000,
        } : prev);
        setStopping(false);
      } else if (ev.status === 'failed') {
        setGenError(ev.error || 'On-device image generation failed.');
        setJob((prev) => prev ? {
          ...prev,
          status: 'failed',
          error: ev.error,
          stages: (prev.stages || []).map((s) => ({ ...s, status: 'failed' })),
          updated: Date.now() / 1000,
        } : prev);
        setStopping(false);
      }
    }).then((h) => { genHandle = h; }).catch(() => {});

    return () => {
      dlHandle?.remove?.();
      genHandle?.remove?.();
    };
  }, [phoneMode, refresh, prompt, onSaved]);

  const models = useMemo(() => state?.models || [], [state]);
  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedId) || null,
    [models, selectedId],
  );

  const selectModel = useCallback((m) => {
    setSelectedId(m.id);
    setDims(m.category === 'sdxl' ? '1024x1024' : '512x512');
    setSteps(m.default_steps || (m.dmd2 ? 6 : 20));
    setCfgScale(m.default_cfg ?? (m.dmd2 ? 1.2 : 7.0));
    setGenError('');
  }, []);

  useEffect(() => {
    if (selectedModel) {
      setDims(selectedModel.category === 'sdxl' ? '1024x1024' : '512x512');
      setSteps(selectedModel.default_steps || (selectedModel.dmd2 ? 6 : 20));
      setCfgScale(selectedModel.default_cfg ?? (selectedModel.dmd2 ? 1.2 : 7.0));
    }
  }, [selectedModel?.id]);

  const visibleModels = useMemo(() => {
    if (phoneMode) {
      return models.filter((m) => (m.backend || 'cpu') === subTab);
    }
    if (subTab === 'custom') return models.filter((m) => m.custom);
    return models.filter((m) => !m.custom && m.category === subTab);
  }, [models, phoneMode, subTab]);

  const handleInstallEngine = async () => {
    setEngineBusy(true);
    setGenError('');
    try {
      await installPcLocalEngine('auto');
      await refresh();
    } catch (err) {
      setGenError(err.message);
    } finally {
      setEngineBusy(false);
    }
  };

  const handleDownload = async (id) => {
    setActionBusy(id);
    setGenError('');
    try {
      await downloadLocalImageModel(mode, id);
      await refresh();
    } catch (err) {
      setGenError(err.message);
    } finally {
      setActionBusy('');
    }
  };

  const handleCancelDownload = async (id) => {
    await cancelLocalImageDownload(mode, id);
    await refresh();
  };

  const handleDeleteModel = async (id) => {
    setActionBusy(id);
    try {
      await deleteLocalImageModel(mode, id);
      if (selectedId === id) setSelectedId('');
      await refresh();
    } catch (err) {
      setGenError(err.message);
    } finally {
      setActionBusy('');
    }
  };

  const handleAddCustom = async (e) => {
    e.preventDefault();
    setCustomError('');
    setCustomBusy(true);
    try {
      await addCustomLocalImageModel(mode, {
        name: customName,
        description: customDesc,
        category: customCat,
        ...(phoneMode ? { backend: customBackend } : {}),
        source: customSource,
        resolution: customRes,
      });
      setCustomName('');
      setCustomDesc('');
      setCustomSource('');
      setCustomRes('');
      setShowCustomForm(false);
      if (!phoneMode) setSubTab('custom');
      await refresh();
    } catch (err) {
      setCustomError(err.message || 'Could not add model.');
    } finally {
      setCustomBusy(false);
    }
  };

  const pollPcJob = useCallback((jobId) => {
    window.clearTimeout(pollRef.current);
    const tick = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/image/job/${jobId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rec = await res.json();
        if (!aliveRef.current) return;
        setJob(rec);
        if (rec.status === 'running') {
          pollRef.current = window.setTimeout(tick, 900);
        } else {
          setStopping(false);
          if (rec.status === 'completed') onSaved?.();
          if (rec.status === 'failed') setGenError(rec.error || 'Offline generation failed.');
        }
      } catch {
        if (aliveRef.current) pollRef.current = window.setTimeout(tick, 1800);
      }
    };
    tick();
  }, [onSaved]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!selectedModel || !selectedModel.downloaded || !prompt.trim()) return;
    setGenError('');
    setPhoneResultUrl('');
    setStopping(false);
    const [w, h] = dims.split('x').map((n) => Number(n) || 512);
    const jobId = `mob_${Date.now()}`;
    setJob({
      id: phoneMode ? jobId : '',
      status: 'running',
      started: Date.now() / 1000,
      progress: 4,
      stage: 'Starting Offline Model',
      stage_detail: `Loading ${selectedModel.name}…`,
      stages: [
        { id: 'generate', label: `Offline Diffusion (${selectedModel.name})`, status: 'active' },
      ],
      messages: [],
    });

    try {
      const started = await startLocalImageGeneration(mode, {
        ...(phoneMode ? { job_id: jobId } : {}),
        model_id: selectedModel.id,
        prompt: prompt.trim(),
        negative_prompt: negativePrompt.trim(),
        width: w,
        height: h,
        steps: Number(steps) || 20,
        cfg_scale: Number(cfgScale) || 7.0,
        seed: Number(seed),
        ...(phoneMode ? {} : { image_size: imageSize, dpi: Number(dpi) || 0, enhance_prompt: enhancePrompt }),
      });
      if (!phoneMode && started?.job_id) {
        setJob((prev) => prev ? { ...prev, id: started.job_id } : prev);
        pollPcJob(started.job_id);
      }
    } catch (err) {
      setJob(null);
      setGenError(err.message || 'Offline generation could not start.');
    }
  };

  const handleStopGen = async () => {
    setStopping(true);
    window.clearTimeout(pollRef.current);
    await stopLocalImageGeneration(mode, job?.id);
    if (phoneMode) {
      setJob((prev) => prev ? { ...prev, status: 'stopped' } : prev);
      setStopping(false);
    } else if (job?.id) {
      pollPcJob(job.id);
    }
  };

  const eng = state?.engine || {};
  const running = job?.status === 'running';

  return (
    <div className="space-y-4">
      <div className={`${card} p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-black text-zinc-900 dark:text-white flex items-center gap-2">
                <Cpu className="h-4 w-4 text-violet-500" />
                Local Dream Models · Offline
              </h2>
              {!phoneMode && eng.onnx_ready ? (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  Signed ONNX Engine Ready
                </span>
              ) : eng.installed ? (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  {phoneMode ? `Ready (${eng.active_backend || 'device'})` : `Engine Ready (${(eng.active_backend || 'cpu').toUpperCase()})`}
                </span>
              ) : null}
              {!phoneMode && eng.blocked_by_app_control && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">
                  sd-cli Blocked by Smart App Control
                </span>
              )}
              {!eng.installed && !eng.blocked_by_app_control && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-300">
                  {phoneMode ? 'Runtime Check' : 'Engine Needed (~30 MB)'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              {phoneMode
                ? `CPU Models (SD 1.5 MNN) & Snapdragon NPU Models (QNN SD 1.5 / SDXL) run 100% offline. Chip: ${eng.soc || 'Android'} · Free space: ${formatModelBytes(state?.free_bytes || 0)}`
                : `Signed ONNX models run directly inside Python with zero unsigned executables; SD 1.5/SDXL checkpoints use Vulkan GPU / CPU. Free disk: ${formatModelBytes(state?.free_bytes || 0)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!phoneMode && !eng.sd_cli_installed && subTab !== 'onnx' && (
              <button
                type="button"
                disabled={engineBusy || eng.downloading}
                onClick={handleInstallEngine}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {(engineBusy || eng.downloading) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {eng.downloading ? `Installing ${formatModelBytes(eng.done)}…` : 'Install Local Engine (~30 MB)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => { setShowCustomForm((v) => !v); setCustomError(''); }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-bold text-zinc-800 hover:border-indigo-400 dark:border-zinc-700 dark:text-zinc-200"
            >
              <Plus className="h-3.5 w-3.5" /> Add Custom Model
            </button>
          </div>
        </div>

        {eng.error && (
          <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {eng.error}
          </p>
        )}
        {phoneMode && eng.note && !eng.installed && (
          <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            {eng.note}
          </p>
        )}
        {loadError && <p className="text-xs text-rose-500">{loadError}</p>}

        {showCustomForm && (
          <form onSubmit={handleAddCustom} className="rounded-xl border border-indigo-500/40 bg-indigo-500/5 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-zinc-900 dark:text-white">+ Add Custom Model (.safetensors, .ckpt, .gguf, or QNN/MNN zip URL)</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Model name (e.g., DreamShaper 8)" className={`${field} text-xs`} required />
              <input value={customDesc} onChange={(e) => setCustomDesc(e.target.value)} placeholder="Short description (optional)" className={`${field} text-xs`} />
              <select value={customCat} onChange={(e) => setCustomCat(e.target.value)} className={`${field} text-xs`}>
                <option value="sd15">SD 1.5 (512×512)</option>
                <option value="sdxl">SDXL (1024×1024)</option>
              </select>
              {phoneMode ? (
                <select value={customBackend} onChange={(e) => setCustomBackend(e.target.value)} className={`${field} text-xs`}>
                  <option value="cpu">CPU Model</option>
                  <option value="npu">NPU Model (Snapdragon QNN)</option>
                </select>
              ) : (
                <input value={customRes} onChange={(e) => setCustomRes(e.target.value)} placeholder="Resolution label (e.g., 1024×1024)" className={`${field} text-xs`} />
              )}
            </div>
            <input value={customSource} onChange={(e) => setCustomSource(e.target.value)} placeholder={phoneMode ? 'https://huggingface.co/.../model.zip' : 'D:\\models\\my_model.safetensors or https://huggingface.co/.../model.safetensors'} className={`${field} text-xs font-mono`} required />
            {customError && <p className="text-xs text-rose-500">{customError}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={customBusy} className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">
                {customBusy ? 'Adding…' : 'Save Model'}
              </button>
              <button type="button" onClick={() => setShowCustomForm(false)} className="rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-bold dark:border-zinc-700">
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Sub-tabs mirroring Local Dream */}
        <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800" role="tablist">
          {(phoneMode
            ? [['cpu', 'CPU Models'], ['npu', 'NPU Models']]
            : [
                ['onnx', 'Signed ONNX (Works on This PC)'],
                ['sd15', 'Fast SD 1.5 (5 Models)'],
                ['sdxl', 'HD SDXL / DMD2 (4 Models)'],
                ['custom', 'Custom Models'],
              ]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => { subTabTouchedRef.current = true; setSubTab(id); }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                subTab === id
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Model cards */}
        {visibleModels.length === 0 ? (
          <p className="py-4 text-center text-xs text-zinc-500">
            {subTab === 'custom' ? 'No custom models added yet. Click "+ Add Custom Model" above.' : 'Loading models…'}
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {visibleModels.map((m) => {
              const pct = m.total > 0 ? Math.min(100, Math.round((m.done / m.total) * 100)) : 0;
              const selected = selectedId === m.id;
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border p-3.5 transition ${
                    selected
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-black text-zinc-900 dark:text-white truncate">{m.name}</h3>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">{m.description}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      m.backend === 'npu' || m.dmd2
                        ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300'
                        : 'bg-violet-500/20 text-violet-600 dark:text-violet-300'
                    }`}>
                      {phoneMode ? (m.backend || 'cpu') : (m.runtime === 'onnx' ? 'Signed ONNX' : m.dmd2 ? 'SDXL · DMD2' : m.category === 'sdxl' ? 'SDXL' : 'SD 1.5')}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1"><HardDrive className="h-3 w-3" /> {formatModelBytes(m.bytes) || 'Custom'}</span>
                    <span>{m.resolution}</span>
                    {m.dmd2 && <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold"><Zap className="h-3 w-3" /> 4–6 steps</span>}
                  </div>

                  {m.downloading && (
                    <div className="mt-2.5 space-y-1">
                      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div className="h-full bg-violet-500 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {formatModelBytes(m.done)} / {formatModelBytes(m.total)} · {pct}%
                      </p>
                    </div>
                  )}

                  {m.error && !m.downloading && (
                    <p className="mt-1.5 text-[11px] text-rose-500">{m.error}</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {m.downloaded ? (
                      <>
                        <button
                          type="button"
                          onClick={() => selectModel(m)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                            selected
                              ? 'bg-violet-600 text-white'
                              : 'bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/25 dark:text-emerald-300'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" /> {selected ? 'Selected' : 'Use Model'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteModel(m.id)}
                          disabled={actionBusy === m.id}
                          aria-label={`Delete ${m.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-xs text-zinc-600 hover:border-rose-400 hover:text-rose-500 dark:border-zinc-700 dark:text-zinc-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      </>
                    ) : m.downloading ? (
                      <button
                        type="button"
                        onClick={() => handleCancelDownload(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300"
                      >
                        <Pause className="h-3.5 w-3.5" /> Pause
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownload(m.id)}
                          disabled={actionBusy === m.id}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          {actionBusy === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                          {m.partial_bytes > 0 ? `Resume (${formatModelBytes(m.partial_bytes)})` : 'Download'}
                        </button>
                        {(m.partial_bytes > 0 || m.custom) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteModel(m.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-xs text-zinc-500 hover:text-rose-500 dark:border-zinc-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Offline image generator form */}
      <form onSubmit={handleGenerate} className={`${card} p-4 sm:p-5 space-y-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-zinc-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-violet-500" />
            {selectedModel && selectedModel.downloaded ? `Generate with ${selectedModel.name}` : 'Select a downloaded model above to generate offline'}
          </h3>
          {selectedModel?.downloaded && (
            <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-bold text-violet-600 dark:text-violet-300">
              {selectedModel.dmd2 ? 'DMD2 Fast Mode' : selectedModel.category.toUpperCase()} · Offline
            </span>
          )}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          disabled={running}
          placeholder="Describe your image: subject, style, lighting, details…"
          className={`${field} resize-y`}
        />

        <input
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          disabled={running}
          placeholder="Negative prompt (what to avoid)"
          className={`${field} text-xs`}
        />

        <div className="grid gap-2.5 sm:grid-cols-4">
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Size
            <select value={dims} onChange={(e) => setDims(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`}>
              {selectedModel?.category === 'sdxl' ? (
                <>
                  <option value="1024x1024">1024×1024 Square</option>
                  <option value="1152x896">1152×896 Landscape</option>
                  <option value="896x1152">896×1152 Portrait</option>
                </>
              ) : (
                <>
                  <option value="512x512">512×512 Square</option>
                  <option value="768x512">768×512 Wide</option>
                  <option value="512x768">512×768 Portrait</option>
                </>
              )}
            </select>
          </label>
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Steps
            <input type="number" min={1} max={50} value={steps} onChange={(e) => setSteps(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`} />
          </label>
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">CFG Scale
            <input type="number" step="0.1" min={0.5} max={20} value={cfgScale} onChange={(e) => setCfgScale(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`} />
          </label>
          <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Seed (-1 random)
            <input type="number" min={-1} max={2147483647} value={seed} onChange={(e) => setSeed(e.target.value)} disabled={running} className={`${field} mt-1 text-xs`} />
          </label>
        </div>

        {!phoneMode && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="font-bold text-zinc-600 dark:text-zinc-400">Upscale
              <select value={imageSize} onChange={(e) => setImageSize(e.target.value)} disabled={running} className="ml-2 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                <option value="1K">Native</option>
                <option value="2K">2K Crisp HD</option>
                <option value="4K">4K Ultra HD</option>
              </select>
            </label>
            <label className="font-bold text-zinc-600 dark:text-zinc-400">DPI
              <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} disabled={running} className="ml-2 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                <option value={0}>Standard</option>
                <option value={300}>300 DPI</option>
                <option value={600}>600 DPI</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
              <input type="checkbox" checked={enhancePrompt} disabled={running} onChange={(e) => setEnhancePrompt(e.target.checked)} />
              <span>Enhance prompt before generation</span>
            </label>
          </div>
        )}

        <div className="flex gap-2">
          {running ? (
            <button type="button" onClick={handleStopGen} disabled={stopping} className="inline-flex items-center gap-2 rounded-xl border border-rose-500/50 px-4 py-2.5 text-sm font-bold text-rose-500 disabled:opacity-50">
              {stopping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4" />} Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!selectedModel?.downloaded || !prompt.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" /> Generate Offline Image
            </button>
          )}
        </div>

        {genError && (
          <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {genError}
          </p>
        )}

        {job && (
          <div className="studio-job-card space-y-3" role="status" aria-live="polite">
            <StudioJobProgress job={job} kind="image" providerLabel={selectedModel?.name || 'Local Model'} stopping={stopping} />
            {job.status === 'completed' && !phoneMode && job.id && (
              <div className="space-y-2">
                <AuthedImg url={`${API_BASE}/api/image/file/${job.id}`} alt={prompt} />
                <a href={`${API_BASE}/api/image/file/${job.id}`} download={`smaran-${job.id}.png`} className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500">
                  <Download className="h-3.5 w-3.5" /> Download PNG
                </a>
              </div>
            )}
            {job.status === 'completed' && phoneMode && phoneResultUrl && (
              <div className="space-y-2">
                <img src={phoneResultUrl} alt={prompt} className="w-full rounded-xl bg-black" />
                <button
                  type="button"
                  onClick={() => saveMediaFile(phoneResultUrl, `smaran-local-${Date.now()}.png`, 'image/png')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" /> Save to Downloads
                </button>
              </div>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
