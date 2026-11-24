import { prepareFramedHtml, sandboxFor } from '../utils/framedLinks';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HardDrive, Mic, Music, FileText, Download, Loader2, Trash2, FolderOpen, Users, Play, X, ExternalLink } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Drive (backend: app/drive.py, app/studio.py): what SMARAN makes and fetches
 * for you, in one folder on this computer - podcasts, music, research pages,
 * downloads, attachments. Each is made by a background job that keeps going
 * if you leave this screen; its progress streams in from /api/jobs.
 */

async function api(path, options = {}) {
  const res = await fetchWithAuth(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

/** Follow a job's NDJSON stream; calls onLine for each line, resolves at the end. */
export async function followJob(jobId, onLine) {
  const res = await fetchWithAuth(`${API_BASE}/api/jobs/${jobId}/stream?offset=0`);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 1);
      if (line) { try { onLine(JSON.parse(line)); } catch { /* a partial line */ } }
    }
  }
}

const KIND = {
  podcast: { label: 'Podcast', icon: Mic, tint: 'text-fuchsia-500' },
  music: { label: 'Music', icon: Music, tint: 'text-emerald-500' },
  page: { label: 'Research page', icon: FileText, tint: 'text-sky-500' },
  download: { label: 'Download', icon: Download, tint: 'text-amber-500' },
  team: { label: 'Team', icon: Users, tint: 'text-indigo-500' },
  file: { label: 'File', icon: HardDrive, tint: 'text-zinc-500' },
};

export const fileUrl = (id, download = false) => `${API_BASE}/api/drive/${encodeURIComponent(id)}/file${download ? '?download=true' : ''}`;
const size = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';

export function DrivePreview({ item, onClose }) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    setHtml('');
    if (item?.mime !== 'text/html') return undefined;
    if (typeof item?.html === 'string') {
      setHtml(item.html || '<p>This file is empty.</p>');
      return undefined;
    }
    // Shown from its text in a sandbox with nothing allowed - no scripts, no
    // origin of its own. Framed by address it rendered blank in the app.
    const controller = new AbortController();
    fetchWithAuth(fileUrl(item.id), { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      })
      .then((text) => setHtml(text || '<p>This file is empty.</p>'))
      .catch(() => { if (!controller.signal.aborted) setHtml('<p>Could not open it.</p>'); });
    return () => controller.abort();
  }, [item]);
  useEffect(() => {
    if (!item) return undefined;
    const close = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [item, onClose]);
  if (!item) return null;
  const url = item?.localUrl || fileUrl(item.id);
  const downloadHref = item?.localUrl || fileUrl(item.id, true);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-zinc-950" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
          <p className="truncate text-sm font-bold">{item.name}</p>
          <div className="flex gap-2">
            <a href={downloadHref} download={item.localUrl ? item.name : undefined} className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs dark:border-zinc-700">Save a copy</a>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1"><X className="h-4 w-4" /></button>
          </div>
        </div>
        {/* Shown, never run (no scripts). Its source links open in the browser - see utils/framedLinks.js. */}
        {item.mime === 'text/html' ? (html
          // Made once the text is here: a frame created empty and filled
          // in afterwards stayed blank.
          ? <iframe key={item.id} title={item.name} srcDoc={prepareFramedHtml(html)} sandbox={sandboxFor()} className="flex-1 bg-white dark:bg-zinc-950" />
          : <p className="m-auto flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Opening…</p>)
          : item.mime?.startsWith('image/') ? <img src={url} alt={item.name} className="m-auto max-h-full" />
          : item.mime === 'application/pdf' ? <iframe title={item.name} src={url} className="flex-1" />
          : <pre className="flex-1 overflow-auto whitespace-pre-wrap p-4 text-xs">{item.meta?.transcript || 'No preview for this kind of file - use Save a copy.'}</pre>}
      </div>
    </div>
  );
}

function Item({ item, onChange, onOpen }) {
  const meta = KIND[item.kind] || KIND.file;
  const Icon = meta.icon;
  const [busy, setBusy] = useState(false);
  const [showText, setShowText] = useState(false);
  const act = async (fn) => { setBusy(true); try { await fn(); onChange(); } catch (e) { window.alert(e.message); } finally { setBusy(false); } };
  const audio = item.mime?.startsWith('audio/');
  return (
    <div className="space-y-2 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${meta.tint}`} />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{item.name}</p>
            <p className="truncate text-[11px] text-zinc-600 dark:text-zinc-400">
              {meta.label} · {size(item.size)} · {new Date(item.created * 1000).toLocaleString()}
              {item.meta?.voice && ` · voices: ${item.meta.voice}`}{item.meta?.engine && ` · ${item.meta.engine}`}
              {item.shared && ' · shared with team'}
            </p>
            {item.kind === 'download' && item.source && <p className="truncate text-[11px] text-zinc-600 dark:text-zinc-400" title={item.source}>From {item.source}</p>}
            {item.meta?.sha256 && <p className="truncate font-mono text-[10px] text-zinc-600 dark:text-zinc-400" title="SHA-256: compare with the publisher's">SHA-256 {item.meta.sha256}</p>}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          {!audio && <button type="button" title="Open" onClick={() => onOpen(item)} className="rounded-lg border border-zinc-300 p-1.5 dark:border-zinc-700"><ExternalLink className="h-3.5 w-3.5" /></button>}
          <a title="Save a copy" href={fileUrl(item.id, true)} className="rounded-lg border border-zinc-300 p-1.5 dark:border-zinc-700"><Download className="h-3.5 w-3.5" /></a>
          <button type="button" title={item.shared ? 'Stop sharing with the team' : 'Share with the team'} disabled={busy}
                  onClick={() => act(() => api(`/api/drive/${item.id}`, { method: 'PATCH', body: JSON.stringify({ shared: !item.shared }) }))}
                  className={`rounded-lg border p-1.5 ${item.shared ? 'border-indigo-500 text-indigo-500' : 'border-zinc-300 dark:border-zinc-700'}`}><Users className="h-3.5 w-3.5" /></button>
          <button type="button" title="Delete" disabled={busy}
                  onClick={() => window.confirm(`Delete ${item.name}? It is removed from this computer.`) && act(() => api(`/api/drive/${item.id}`, { method: 'DELETE' }))}
                  className="rounded-lg border border-zinc-300 p-1.5 hover:text-rose-500 dark:border-zinc-700"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      {audio && <audio controls preload="none" src={fileUrl(item.id)} className="w-full" />}
      {item.meta?.transcript && (
        <button type="button" onClick={() => setShowText(!showText)} className="text-[11px] font-semibold text-indigo-600 underline dark:text-indigo-300">
          {showText ? 'Hide transcript' : 'Transcript and sources'}
        </button>
      )}
      {showText && (
        <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl bg-zinc-50 p-3 text-xs dark:bg-zinc-900/60">
          <pre className="whitespace-pre-wrap font-sans">{item.meta.transcript}</pre>
          {(item.meta.sources || []).map((s) => <p key={s.n} className="truncate">[{s.n}] <a href={s.url} className="underline">{s.title || s.url}</a></p>)}
        </div>
      )}
    </div>
  );
}

export default function DriveView() {
  const [items, setItems] = useState([]);
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [total, setTotal] = useState(0);
  const timer = useRef(null);

  const load = useCallback(() => api(`/api/drive?kind=${kind}&q=${encodeURIComponent(query)}`)
    .then((d) => { setItems(d.items || []); setTotal(d.total_bytes || 0); setError(''); })
    .catch((e) => setError(e.message)), [kind, query]);
  useEffect(() => { clearTimeout(timer.current); timer.current = setTimeout(load, 250); return () => clearTimeout(timer.current); }, [load]);
  useEffect(() => {
    const refresh = (event) => {
      if (event.detail?.view === 'drive') load();
    };
    window.addEventListener('smaran:navigate', refresh);
    return () => window.removeEventListener('smaran:navigate', refresh);
  }, [load]);

  return (
    <div className="h-full overflow-y-auto sm-cyber-grid">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-8">
        <div className="sm-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2.5 text-xl sm:text-2xl font-black text-zinc-900 dark:text-white"><HardDrive className="h-6 w-6 text-indigo-500" /> Workspace Drive</h2>
            <p className="mt-1 max-w-xl text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">Generate dual-host AI podcasts, studio music tracks, standalone research reports, and verified web downloads — stored locally on this computer.</p>
          </div>
          <button type="button" onClick={() => api('/api/drive/open-folder', { method: 'POST' }).catch((e) => setError(e.message))}
                  className="flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 px-3.5 py-2 text-xs font-black text-indigo-600 dark:text-indigo-300 cursor-pointer"><FolderOpen className="h-4 w-4" /> Open folder</button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input className={`${field} min-w-0 flex-1`} placeholder="Search names, sources, transcripts" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className={`${field} w-auto`} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Everything</option>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <span className="text-[11px] text-zinc-600 dark:text-zinc-400">{items.length} files · {size(total)}</span>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="space-y-2">
          {items.map((item) => <Item key={item.id} item={item} onChange={load} onOpen={setOpen} />)}
          {!items.length && !error && <p className="py-8 text-center text-sm text-zinc-600 dark:text-zinc-400"><Play className="mx-auto mb-2 h-6 w-6 opacity-40" />{query || kind ? 'No files match your filters.' : 'Files saved by your agents will appear here.'}</p>}
        </div>
      </div>
      <DrivePreview item={open} onClose={() => setOpen(null)} />
    </div>
  );
}
