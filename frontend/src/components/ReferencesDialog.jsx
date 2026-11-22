import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, FileUp, Loader2, Plus, Quote, Search, Trash2, X } from 'lucide-react';
import { formatReference, makeKey, parseReferences } from '../utils/citations';
import { pagesApi } from '../utils/pagesApi';

/**
 * The reference manager of a document - Mendeley / Zotero in Word, built in
 * (owner, 2026-11-23): the person's library, a search by DOI or title
 * (Crossref), adding a reference by hand, importing what Mendeley, Zotero,
 * EndNote or Google Scholar export (BibTeX, RIS), and citing at the cursor.
 */
const TYPES = [['article', 'Journal article'], ['book', 'Book'], ['chapter', 'Book chapter'], ['conference', 'Conference paper'],
  ['report', 'Report'], ['thesis', 'Thesis'], ['web', 'Web page']];
const empty = { type: 'article', title: '', authorsText: '', year: '', container: '', volume: '', issue: '', pages: '', publisher: '', doi: '', url: '' };
const field = 'w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

/** "Smith, John; Lee, Mina" or "John Smith and Mina Lee" -> authors. */
const authorsFrom = (text) => String(text || '').split(/\s*;\s*|\s+and\s+/i).map((t) => t.trim()).filter(Boolean).map((t) => {
  if (t.includes(',')) { const [family, given] = t.split(/,\s*/); return { family, given: given || '' }; }
  const parts = t.split(/\s+/); return { family: parts.pop(), given: parts.join(' ') };
});

export default function ReferencesDialog({ refs, style, onClose, onChange, onCite, startTab = 'library' }) {
  const [tab, setTab] = useState(startTab);
  const [chosen, setChosen] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [form, setForm] = useState(empty);
  const [paste, setPaste] = useState('');
  const file = useRef(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (refs || []).filter((r) => !q || tab !== 'library' || `${r.title} ${r.year} ${(r.authors || []).map((a) => a.family).join(' ')} ${r.container}`.toLowerCase().includes(q));
  }, [refs, query, tab]);

  const add = async (ref) => {
    const saved = await pagesApi('/references', { method: 'POST', body: JSON.stringify({ reference: ref }) });
    onChange([...(refs || []), saved]);
    return saved;
  };
  const run = async (work) => { setBusy(true); setNote(''); try { await work(); } catch (e) { setNote(e.message); } finally { setBusy(false); } };

  const importText = (text) => run(async () => {
    const parsed = parseReferences(text, new Set((refs || []).map((r) => r.key)));
    if (!parsed.length) throw new Error('No references found - choose a BibTeX (.bib) or RIS (.ris) file.');
    const res = await pagesApi('/references/import', { method: 'POST', body: JSON.stringify({ text: JSON.stringify(parsed) }) });
    onChange(res.references);
    setNote(`Added ${res.added} reference${res.added === 1 ? '' : 's'}${parsed.length > res.added ? ` (${parsed.length - res.added} already in your library)` : ''}.`);
    setTab('library');
  });

  const tabs = [['library', 'Library'], ['find', 'Find (DOI / title)'], ['add', 'Add by hand'], ['import', 'Import']];
  // Drawn over the whole screen, not inside the editor (a sticky ribbon kept it there).
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="References">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl dark:bg-zinc-950">
        <div className="flex items-center gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <BookOpen className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-bold">References</h2>
          <span className="text-xs text-zinc-600 dark:text-zinc-400">{(refs || []).length} in your library</span>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto rounded-lg p-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-800"><X className="h-5 w-5" /></button>
        </div>
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-3 pt-2 dark:border-zinc-800">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setNote(''); }}
                    className={`shrink-0 rounded-t-lg px-3 py-2 text-sm font-semibold ${tab === id ? 'border-b-2 border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {note && <p role="status" className="mb-3 rounded-lg bg-indigo-500/10 p-2 text-sm text-indigo-800 dark:text-indigo-200">{note}</p>}

          {tab === 'library' && (
            <>
              <label className="mb-3 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 dark:border-zinc-700">
                <Search className="h-4 w-4 text-zinc-500" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your library" className="w-full bg-transparent py-2 text-sm outline-none" />
              </label>
              {!shown.length && <p className="py-8 text-center text-sm text-zinc-600 dark:text-zinc-400">No references yet. Find one by DOI or title, add one by hand, or import from Mendeley / Zotero (BibTeX or RIS).</p>}
              <ul className="space-y-2">
                {shown.map((r) => (
                  <li key={r.key} className={`flex items-start gap-2 rounded-xl border p-2.5 ${chosen.has(r.key) ? 'border-indigo-500 bg-indigo-500/5' : 'border-zinc-200 dark:border-zinc-800'}`}>
                    <input type="checkbox" aria-label={`Choose ${r.title}`} className="mt-1 h-4 w-4" checked={chosen.has(r.key)}
                           onChange={() => setChosen((c) => { const n = new Set(c); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="break-words">{formatReference(r, style || 'apa', 1).replace(/^\[1\]\s*|^1\.\s*/, '')}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">@{r.key}</p>
                    </div>
                    <button type="button" aria-label={`Delete ${r.title}`} title="Remove from library"
                            onClick={() => run(async () => { await pagesApi(`/references/${encodeURIComponent(r.key)}`, { method: 'DELETE' }); onChange(refs.filter((x) => x.key !== r.key)); })}
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === 'find' && (
            <form onSubmit={(e) => { e.preventDefault(); run(async () => { const res = await pagesApi('/references/lookup', { method: 'POST', body: JSON.stringify({ query }) }); setFound(res.results || []); }); }}>
              <div className="flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Paste a DOI (10.1000/xyz) or type a title" className={field} />
                <button type="submit" disabled={busy || query.trim().length < 2} className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 text-sm font-bold text-white disabled:opacity-50">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Find
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {(found || []).map((r, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-xl border border-zinc-200 p-2.5 text-sm dark:border-zinc-800">
                    <p className="min-w-0 flex-1 break-words">{formatReference(r, 'apa')}</p>
                    <button type="button" onClick={() => run(async () => { const saved = await add(r); setNote(`Added @${saved.key}.`); })}
                            className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> Add</button>
                  </li>
                ))}
                {found && !found.length && <p className="text-sm text-zinc-600">Nothing found. Check the DOI, or add it by hand.</p>}
              </ul>
            </form>
          )}

          {tab === 'add' && (
            <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const ref = { ...form, authors: authorsFrom(form.authorsText) };
                delete ref.authorsText;
                ref.key = makeKey(ref, new Set((refs || []).map((r) => r.key)));
                const saved = await add(ref);
                setForm(empty); setNote(`Added @${saved.key}.`); setTab('library');
              });
            }}>
              <label className="text-xs font-semibold sm:col-span-2">Type
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={field}>{TYPES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
              </label>
              <label className="text-xs font-semibold sm:col-span-2">Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} /></label>
              <label className="text-xs font-semibold sm:col-span-2">Authors - "Smith, John; Lee, Mina"<input value={form.authorsText} onChange={(e) => setForm({ ...form, authorsText: e.target.value })} className={field} /></label>
              {[['year', 'Year'], ['container', form.type === 'book' ? 'Series' : form.type === 'web' ? 'Website' : 'Journal / book / conference'], ['volume', 'Volume'], ['issue', 'Issue'],
                ['pages', 'Pages'], ['publisher', 'Publisher'], ['doi', 'DOI'], ['url', 'Web address']].map(([k, l]) => (
                <label key={k} className="text-xs font-semibold">{l}<input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={field} /></label>
              ))}
              <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 py-2.5 text-sm font-bold text-white sm:col-span-2">Add to library</button>
            </form>
          )}

          {tab === 'import' && (
            <div className="space-y-3 text-sm">
              <p>In Mendeley: select references → <b>File → Export</b> → BibTeX (.bib) or RIS. Zotero, EndNote and Google Scholar export the same files.</p>
              <button type="button" onClick={() => file.current?.click()} className="flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 font-semibold dark:border-zinc-700">
                <FileUp className="h-4 w-4" /> Choose a .bib or .ris file
              </button>
              <input ref={file} type="file" accept=".bib,.ris,.txt,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importText(await f.text()); }} />
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} placeholder="…or paste BibTeX / RIS here" className={`${field} font-mono text-xs`} />
              <button type="button" disabled={!paste.trim() || busy} onClick={() => importText(paste)} className="rounded-lg bg-indigo-600 px-3 py-2 font-bold text-white disabled:opacity-50">Import</button>
            </div>
          )}
        </div>
        {tab === 'library' && onCite && (
          <div className="flex items-center gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
            <span className="text-xs text-zinc-600 dark:text-zinc-400">{chosen.size} chosen</span>
            <button type="button" disabled={!chosen.size} onClick={() => { onCite([...chosen]); onClose(); }}
                    className="ml-auto flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
              <Quote className="h-4 w-4" /> Cite at the cursor
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
