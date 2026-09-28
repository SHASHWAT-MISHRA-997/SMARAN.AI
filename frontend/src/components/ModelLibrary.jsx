import React, { useState } from 'react';
import { ChevronDown, Cloud, Cpu, Loader2, Workflow } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

const FIT = {
  yes: ['Fits this PC', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  no: ['Too big for this PC', 'bg-rose-500/15 text-rose-700 dark:text-rose-300'],
  'not now': ['Not right now', 'bg-amber-500/15 text-amber-700 dark:text-amber-300'],
  unknown: ['Size not published', 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'],
};

/* The models, as things to use - not a list of links.

   Each entry carried "Project" and "Weights" links to GitHub and Hugging
   Face, and the report was plain: I want to use them, not read their repos.
   So every model now offers only what it can actually do from here - run on
   this PC, run in the ComfyUI on this PC, or be made in the cloud - and the
   button takes you to that tab. A model this PC cannot run and no provider
   here offers is not listed as if it were usable. */
const ModelLibrary = ({ kind, onUse, hasComfy = false }) => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || data) return;
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/${kind}/catalog`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || 'The model library could not be loaded.');
      setData(body);
    } catch (err) {
      setError(err.message);
    }
  };

  const actionsFor = (m) => {
    const where = m.where || [];
    const out = [];
    if (where.includes('smaran') && m.fits === 'yes') out.push(['local', 'Use on this PC', Cpu]);
    if (hasComfy && where.includes('comfyui') && m.fits !== 'no') out.push(['comfy', 'Use in ComfyUI', Workflow]);
    if (where.includes('nvidia')) out.push(['cloud', 'Make it in the cloud (free)', Cloud]);
    else if (where.includes('replicate')) out.push(['cloud', 'Make it in the cloud', Cloud]);
    return out;
  };

  const button = (engine, label, Icon, key) => (
    <button key={key} type="button" onClick={() => onUse?.(engine)}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-500 active:scale-[.98]">
      <Icon className="h-3 w-3" /> {label}
    </button>
  );

  return (
    <div className="mt-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
      <button type="button" onClick={toggle} aria-expanded={open}
              className="flex w-full items-center justify-between gap-2 p-3 text-left">
        <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
          {kind === 'video' ? 'Video' : 'Image'} models you can use
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-zinc-200 p-3 text-[11px] dark:border-zinc-800">
          {error && <p className="text-rose-600 dark:text-rose-300">{error}</p>}
          {!data && !error && (
            <p className="flex items-center gap-2 text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking this PC…</p>
          )}
          {data && (
            <>
              <p className="text-zinc-600 dark:text-zinc-300">
                {data.hardware?.gpu}: {data.vram_gb} GB of graphics memory. {data.summary}
              </p>
              <ul className="space-y-2">
                {data.models.map((m) => {
                  const [fitLabel, fitClass] = FIT[m.fits] || FIT.unknown;
                  const actions = actionsFor(m);
                  return (
                    <li key={m.id} className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-zinc-800 dark:text-zinc-100">{m.name}</span>
                        <span className="text-zinc-500">{m.maker} · {m.params}</span>
                        <span className={`rounded-full px-2 py-0.5 font-bold ${fitClass}`} title={m.why}>{fitLabel}</span>
                      </div>
                      <p className="mt-1 text-zinc-600 dark:text-zinc-400">{m.note}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {actions.length
                          ? actions.map(([engine, label, Icon], i) => button(engine, label, Icon, `${m.id}-${i}`))
                          : <span className="text-zinc-500">Needs a bigger graphics card than this PC has, and no cloud provider here offers it yet.</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {data.closed?.length > 0 && (
                <div>
                  <p className="font-bold text-zinc-700 dark:text-zinc-200">Hosted-only models</p>
                  <ul className="mt-1 space-y-1.5 text-zinc-600 dark:text-zinc-400">
                    {data.closed.map((c) => (
                      <li key={c.name} className="flex flex-wrap items-center gap-2">
                        <span>{c.name} ({c.maker})</span>
                        {c.route === 'replicate' && button('cloud', 'Make it in the cloud', Cloud, c.name)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ModelLibrary;
