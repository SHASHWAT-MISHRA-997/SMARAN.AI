import React, { useState } from 'react';
import { Check, Download, ExternalLink, Film, Image as ImageIcon, Loader2, Search } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import ApiKeyPortalCard from './ApiKeyPortalCard';

const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white outline-none focus:border-indigo-500';

/**
 * Optional Royalty-Free Stock Photos & B-Roll browser (Wikimedia Commons, Openverse,
 * plus optional Pexels / Pixabay free API keys).
 *
 * Always displays real creator & license attribution; never mislabeled as AI-generated.
 */
export default function StockMediaPanel({ kind = 'image', onSaved }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState([]);
  const [meta, setMeta] = useState(null);
  const [importingId, setImportingId] = useState('');
  const [savedIds, setSavedIds] = useState({});
  const [keyDrafts, setKeyDrafts] = useState({ pexels: '', pixabay: '' });
  const [keyBusy, setKeyBusy] = useState('');
  const [keyNote, setKeyNote] = useState('');

  const search = async (event) => {
    event?.preventDefault();
    const q = query.trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetchWithAuth(
        `${API_BASE}/api/media/stock/search?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(q)}&limit=12`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not search stock media.');
      setResults(Array.isArray(data.items) ? data.items : []);
      setMeta({
        providers: data.providers_used || [],
        hasPexels: Boolean(data.has_pexels),
        hasPixabay: Boolean(data.has_pixabay),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const importItem = async (item) => {
    if (importingId) return;
    setImportingId(item.id);
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/media/stock/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          download_url: item.download_url,
          title: item.title,
          source: item.source,
          creator: item.creator,
          license: item.license,
          page_url: item.page_url,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not import stock item.');
      setSavedIds((prev) => ({ ...prev, [item.id]: data.id }));
      onSaved?.(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setImportingId('');
    }
  };

  const saveStockKey = async (provider) => {
    const value = (keyDrafts[provider] || '').trim();
    if (!value) return;
    setKeyBusy(provider);
    setKeyNote('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, api_key: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Key could not be saved.');
      setKeyDrafts((prev) => ({ ...prev, [provider]: '' }));
      setKeyNote(`${provider} key saved on this computer.`);
      if (query.trim()) {
        void search();
      }
    } catch (err) {
      setKeyNote(err.message);
    } finally {
      setKeyBusy('');
    }
  };

  return (
    <div className="studio-composer space-y-4 p-5 sm:p-6">
      <div className="studio-composer-heading">
        <h2>
          {kind === 'video'
            ? <Film className="mr-2 inline h-4 w-4 text-emerald-500" />
            : <ImageIcon className="mr-2 inline h-4 w-4 text-emerald-500" />}
          Optional Royalty-Free Stock {kind === 'video' ? 'B-Roll' : 'Photos'}
        </h2>
        <span className="studio-eyebrow">OPEN LICENSE · NO WATERMARK</span>
      </div>

      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        Searches Wikimedia Commons{kind === 'image' ? ', Openverse' : ''}, plus optional free Pexels &amp; Pixabay keys.
        Every saved item keeps its real creator and license credit.
      </p>

      <form onSubmit={search} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={kind === 'video' ? 'Search royalty-free B-roll (e.g. ocean waves, mountain sunrise, city traffic)' : 'Search royalty-free photos (e.g. varanasi ghat, laboratory microscope, solar panels)'}
          className={`${field} flex-1`}
        />
        <button
          type="submit"
          disabled={busy || !query.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {busy ? 'Searching…' : 'Search Stock'}
        </button>
      </form>

      {error && (
        <div role="alert" className="media-library-error">
          {error}
        </div>
      )}

      {meta && results.length === 0 && !busy && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          No safe stock {kind === 'video' ? 'clips' : 'photos'} matched that query. Try broader English keywords.
        </p>
      )}

      {results.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((item) => {
            const saved = Boolean(savedIds[item.id]);
            const loadingThis = importingId === item.id;
            return (
              <article key={item.id} className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                  {item.preview_url ? (
                    <img src={item.preview_url} alt={item.title} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
                      {kind === 'video' ? 'Video clip' : 'Image'}
                    </div>
                  )}
                  <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                    {item.source}
                  </span>
                  {item.duration && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-mono text-white">
                      {item.duration}s
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 p-3">
                  <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100" title={item.title}>
                    {item.title}
                  </p>
                  <p className="truncate text-[11px] text-zinc-600 dark:text-zinc-400">
                    {item.creator || item.source} · {item.license}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={loadingThis || saved}
                      onClick={() => importItem(item)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-70 ${
                        saved ? 'bg-emerald-600' : 'bg-indigo-600 hover:bg-indigo-500'
                      }`}
                    >
                      {loadingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : saved ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {loadingThis ? 'Saving…' : saved ? 'Saved to Library' : 'Save to Library'}
                    </button>
                    {item.page_url && (
                      <a
                        href={item.page_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-600 hover:text-indigo-500 dark:text-zinc-400"
                      >
                        Source <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { id: 'pexels', theme: 'emerald', label: 'Pexels API Key', url: 'https://www.pexels.com/api/', where: 'pexels.com/api', sub: 'Unlock 4K stock photos & curated B-roll.' },
          { id: 'pixabay', theme: 'sky', label: 'Pixabay API Key', url: 'https://pixabay.com/api/docs/', where: 'pixabay.com/api/docs', sub: 'Key appears in docs right after free login.' },
        ].map((entry) => (
          <ApiKeyPortalCard
            key={entry.id}
            theme={entry.theme}
            title={entry.label}
            subtitle={entry.sub}
            badges={[
              { label: 'Free', tone: 'free' },
              { label: 'Optional', tone: 'optional' },
            ]}
            ctaLabel="Get free key"
            ctaHost={entry.where}
            url={entry.url}
            value={keyDrafts[entry.id] || ''}
            onChange={(val) => setKeyDrafts((prev) => ({ ...prev, [entry.id]: val }))}
            onSave={() => saveStockKey(entry.id)}
            placeholder={`Paste ${entry.label}`}
            ariaLabel={entry.label}
            busy={keyBusy === entry.id}
            note={keyNote}
          />
        ))}
      </div>
    </div>
  );
}
