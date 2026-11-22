import React, { useCallback, useEffect, useState } from 'react';
import { device } from '../utils/devicePlugin';
import { formatBytes, listPhoneModels } from '../utils/phoneModels';
import * as standalone from '../utils/standalone';

/**
 * Settings → AI Provider → On this phone: the four on-device models, each
 * downloaded once and then used with no internet, no key and no quota.
 * Progress is the real byte count from the download; nothing is estimated.
 */
export default function PhoneModelsPanel({ onChosen }) {
  const [state, setState] = useState({ models: [], freeBytes: 0 });
  const [progress, setProgress] = useState({});
  const [errors, setErrors] = useState({});
  const [chosen, setChosen] = useState(() => (standalone.getProvider() === 'phone' ? standalone.getModel() : ''));

  const refresh = useCallback(async () => {
    const next = await listPhoneModels();
    setState(next);
    const active = {};
    const errs = {};
    (next.models || []).forEach((m) => {
      if (m.downloading) active[m.id] = { done: m.done || 0, total: m.total || m.bytes };
      if (m.error) errs[m.id] = m.error;
    });
    setProgress((prev) => ({ ...active, ...Object.fromEntries(Object.entries(prev).filter(([id]) => active[id])) }));
    if (Object.keys(errs).length) setErrors((prev) => ({ ...prev, ...errs }));
  }, []);

  useEffect(() => {
    refresh();
    let handle;
    device.addListener('localModelProgress', (e) => {
      if (e.finished || (e.error !== undefined && e.done === undefined)) {
        setProgress((p) => { const n = { ...p }; delete n[e.id]; return n; });
        if (e.error) setErrors((x) => ({ ...x, [e.id]: e.error }));
        refresh();
        return;
      }
      setProgress((p) => ({ ...p, [e.id]: { done: e.done, total: e.total } }));
    }).then((h) => { handle = h; }).catch(() => {});
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      handle?.remove?.();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Poll native download service every second while any download is active so
  // switching tabs or returning from another app immediately reflects real progress.
  const anyDownloading = Boolean((state.models || []).some((m) => m.downloading) || Object.keys(progress).length);
  useEffect(() => {
    if (!anyDownloading) return undefined;
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [anyDownloading, refresh]);

  /* Downloads that stopped for want of internet start again, from where they
     stopped, as soon as the phone is back online - nobody has to come back
     and press Download for each one. */
  useEffect(() => {
    const resume = () => {
      setErrors((current) => {
        Object.entries(current).forEach(([id, message]) => {
          if (/No internet connection/i.test(message || '')) {
            setProgress((p) => ({ ...p, [id]: p[id] || { done: 0, total: 0 } }));
            device.localModelDownload({ id }).catch(() => {});
          }
        });
        return Object.fromEntries(Object.entries(current).filter(([, m]) => !/No internet connection/i.test(m || '')));
      });
    };
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, []);

  if (state.unavailable) {
    return <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">On-device models need the SMARAN.AI Android app.</p>;
  }

  const use = (id) => {
    standalone.setProvider('phone');
    standalone.setModel(id);
    setChosen(id);
    onChosen?.('phone');
  };

  return (
    <div className="mt-3 space-y-2.5">
      <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
        Download one once (Wi-Fi recommended). Downloads continue in the background while you switch tabs or other apps, and are kept across app updates.
        Free space on this phone: <b>{formatBytes(state.freeBytes || 0)}</b>.
      </p>
      {state.models.map((m) => {
        const p = progress[m.id] || (m.downloading ? { done: m.done, total: m.total } : null);
        const pct = p && p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
        const partial = !m.downloaded && !p && m.partialBytes > 0;
        return (
          <div key={m.id} className={`rounded-xl border p-3 ${chosen === m.id ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30' : 'border-zinc-200 dark:border-zinc-800'}`}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-black text-zinc-900 dark:text-white">{m.name}</span>
              <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">{m.maker} · {formatBytes(m.bytes)}</span>
              {m.vision && <span className="rounded-full bg-sky-100 dark:bg-sky-900/40 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">Images</span>}
            </div>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{m.strengths}</p>
            {partial && (
              <p className="mt-1 text-[11px] font-semibold text-indigo-500">{formatBytes(m.partialBytes)} of {formatBytes(m.bytes)} saved — ready to resume</p>
            )}
            {p && (
              <div className="mt-2">
                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">{formatBytes(p.done)} of {formatBytes(p.total)} · {pct}%</p>
              </div>
            )}
            {errors[m.id] && <p className="mt-1 text-[11px] text-rose-500">{errors[m.id]}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {!m.downloaded && !p && (
                <button type="button" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                  onClick={() => { setErrors((x) => ({ ...x, [m.id]: '' })); setProgress((x) => ({ ...x, [m.id]: { done: m.partialBytes || 0, total: m.bytes } })); device.localModelDownload({ id: m.id }); }}>
                  {partial ? 'Resume' : 'Download'}
                </button>
              )}
              {p && (
                <button type="button" className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold"
                  onClick={() => device.localModelCancel({ id: m.id })}>
                  Pause
                </button>
              )}
              {m.downloaded && (
                <>
                  <button type="button" disabled={chosen === m.id}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                    onClick={() => use(m.id)}>
                    {chosen === m.id ? 'In use' : 'Use in chat'}
                  </button>
                  <button type="button" className="rounded-lg border border-rose-300 dark:border-rose-800 px-3 py-1.5 text-xs font-bold text-rose-600"
                    onClick={async () => { await device.localModelDelete({ id: m.id }); if (chosen === m.id) setChosen(''); refresh(); }}>
                    Delete
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
