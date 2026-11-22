import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Presentation, Sheet, Plus, Search, Upload, MoreVertical, Trash2, X, Loader2 } from 'lucide-react';

/**
 * The Office Suite's home, laid out the way the Google Docs / Slides / Sheets
 * and Word / PowerPoint / Excel apps are on a phone or tablet (owner,
 * 2026-11-22): search on top, All / Docs / Slides / Sheets, a row of blank
 * files and templates to start from, then recent files - a list on a phone,
 * cards on a tablet - and a round + button for a new file.
 */

export const FILE_KINDS = {
  doc: { label: 'Docs', one: 'Document', Icon: FileText, tint: 'bg-blue-600', soft: 'bg-blue-500/10 text-blue-700 dark:text-blue-300', ring: 'border-blue-500/30' },
  deck: { label: 'Slides', one: 'Presentation', Icon: Presentation, tint: 'bg-amber-500', soft: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', ring: 'border-amber-500/30' },
  sheet: { label: 'Sheets', one: 'Spreadsheet', Icon: Sheet, tint: 'bg-emerald-600', soft: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', ring: 'border-emerald-500/30' },
};

/** doc / deck / sheet, the way the editor opens the page. */
export function fileKind(page) {
  if (page?.kind === 'sheet') return 'sheet';
  if ((page?.slides || 0) >= 2 || /\b(deck|slides?|presentation|ppt)\b/i.test(page?.title || '')) return 'deck';
  return 'doc';
}

function when(seconds) {
  if (!seconds) return '';
  const date = new Date(seconds * 1000);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return `Edited ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return `Edited ${date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })}`;
}

function KindBadge({ kind, big = false }) {
  const { Icon, tint } = FILE_KINDS[kind];
  return <span className={`flex shrink-0 items-center justify-center rounded-lg text-white ${tint} ${big ? 'h-10 w-10' : 'h-9 w-9'}`}>
    <Icon className={big ? 'h-5 w-5' : 'h-4.5 w-4.5'} aria-hidden="true" />
  </span>;
}

function FileMenu({ page, onTrash, onClose }) {
  return <div role="menu" className="absolute right-1 top-10 z-20 w-44 rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
    <button type="button" role="menuitem" onClick={() => { onClose(); onTrash(page.id); }}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-rose-600 hover:bg-rose-500/10">
      <Trash2 className="h-4 w-4" /> Move to trash
    </button>
  </div>;
}

export default function OfficeHome({ pages, starters = [], onOpen, onNew, onImport, onTrash, onStarter = () => {} }) {
  const [tab, setTab] = useState(() => { try { return sessionStorage.getItem('sm_office_tab') || 'all'; } catch { return 'all'; } });
  const [find, setFind] = useState('');
  const [menu, setMenu] = useState('');
  const [fabOpen, setFabOpen] = useState(false);
  const fabRef = useRef(null);

  useEffect(() => { try { sessionStorage.setItem('sm_office_tab', tab); } catch { /* private mode */ } }, [tab]);
  useEffect(() => {
    if (!menu && !fabOpen) return undefined;
    const shut = (e) => { if (!e.target.closest?.('[data-office-menu]')) { setMenu(''); setFabOpen(false); } };
    const esc = (e) => { if (e.key === 'Escape') { setMenu(''); setFabOpen(false); } };
    document.addEventListener('pointerdown', shut);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', shut); document.removeEventListener('keydown', esc); };
  }, [menu, fabOpen]);

  const files = useMemo(() => {
    const words = find.trim().toLowerCase();
    return (pages || [])
      .map((p) => ({ ...p, fileKind: fileKind(p) }))
      .filter((p) => tab === 'all' || p.fileKind === tab)
      .filter((p) => !words || (p.title || 'Untitled').toLowerCase().includes(words))
      .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
  }, [pages, tab, find]);

  const counts = useMemo(() => {
    const c = { all: 0, doc: 0, deck: 0, sheet: 0 };
    (pages || []).forEach((p) => { c.all += 1; c[fileKind(p)] += 1; });
    return c;
  }, [pages]);

  const blanks = tab === 'all' ? ['doc', 'deck', 'sheet'] : [tab];
  const shownStarters = starters.filter((s) => tab === 'all' || s.kind === tab);
  const tabs = [['all', 'All'], ['doc', 'Docs'], ['deck', 'Slides'], ['sheet', 'Sheets']];

  return <div className="relative flex min-h-full w-full flex-col bg-zinc-50 pb-28 dark:bg-[#0e0f14] sm:pb-10">
    <div className="sticky top-0 z-10 border-b border-zinc-200/70 bg-zinc-50/95 px-4 pb-2 pt-3 backdrop-blur dark:border-zinc-800/70 dark:bg-[#0e0f14]/95 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h1 className="hidden text-lg font-bold text-zinc-900 dark:text-white sm:block sm:text-xl">Office Suite</h1>
          <span className="text-sm font-semibold text-zinc-600 dark:text-zinc-400 sm:hidden">Your files</span>
          {onImport && <button type="button" onClick={onImport} className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-zinc-800">
            <Upload className="h-4 w-4" /> <span>Open file</span>
          </button>}
        </div>
        <label className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search docs, slides and sheets"
                 aria-label="Search files" className="w-full bg-transparent text-sm outline-none" />
          {find && <button type="button" aria-label="Clear search" onClick={() => setFind('')} className="rounded-full p-1 hover:bg-zinc-200 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></button>}
        </label>
        <div role="tablist" aria-label="File type" className="mt-2 flex gap-1 overflow-x-auto">
          {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition ${tab === id
              ? 'bg-indigo-600 text-white' : 'text-zinc-700 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}>
            {label}{counts[id] ? <span className={`ml-1.5 text-xs ${tab === id ? 'text-white/80' : 'text-zinc-500'}`}>{counts[id]}</span> : null}
          </button>)}
        </div>
      </div>
    </div>

    <div className="mx-auto w-full max-w-5xl px-4 sm:px-8">
      <section aria-label="Start a new file" className="mt-4">
        <h2 className="mb-2 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Start new</h2>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {blanks.map((kind) => {
            const { Icon, one, tint, ring } = FILE_KINDS[kind];
            return <button key={kind} type="button" onClick={() => onNew(kind)} aria-label={`Blank ${one.toLowerCase()}`}
                           className="w-28 shrink-0 text-left sm:w-36">
              <span className={`flex aspect-[3/4] items-center justify-center rounded-xl border bg-white ${ring} shadow-sm hover:shadow-md dark:bg-zinc-900`}>
                <span className={`flex h-12 w-12 items-center justify-center rounded-full text-white ${tint}`}><Plus className="h-6 w-6" /></span>
              </span>
              <span className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-zinc-800 dark:text-zinc-200"><Icon className="h-3.5 w-3.5" /> Blank {one.toLowerCase()}</span>
            </button>;
          })}
          {shownStarters.map((s) => {
            const { soft, ring } = FILE_KINDS[s.kind];
            return <button key={s.title} type="button" onClick={() => onStarter(s)} className="w-28 shrink-0 text-left sm:w-36">
              <span className={`flex aspect-[3/4] flex-col justify-between rounded-xl border bg-white p-2.5 ${ring} shadow-sm hover:shadow-md dark:bg-zinc-900`}>
                <span className={`self-start rounded-full px-2 py-0.5 text-[10px] font-bold ${soft}`}>{s.badge}</span>
                <span className="line-clamp-3 text-[11px] leading-snug text-zinc-600 dark:text-zinc-400">{s.desc}</span>
              </span>
              <span className="mt-1.5 block truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">{s.title}</span>
            </button>;
          })}
        </div>
      </section>

      <section aria-label="Recent files" className="mt-4">
        <h2 className="mb-2 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{find ? 'Search results' : 'Recent'}</h2>
        {pages === null && <p className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
        {pages !== null && !files.length && <div className="rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          {find ? 'No file has that name.' : tab === 'all' ? 'No files yet. Start a blank one above.' : `No ${FILE_KINDS[tab].label.toLowerCase()} yet.`}
        </div>}
        {/* A list on a phone, cards from tablet width up - as the Google apps do. */}
        <ul className="divide-y divide-zinc-200 overflow-visible rounded-2xl bg-white ring-1 ring-zinc-200 dark:divide-zinc-800 dark:bg-zinc-900 dark:ring-zinc-800 sm:hidden">
          {files.map((p) => <li key={p.id} className="relative flex items-center gap-3 px-3 py-2" data-office-menu>
            <button type="button" onClick={() => onOpen(p.id)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
              <KindBadge kind={p.fileKind} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-white">{p.icon ? `${p.icon} ` : ''}{p.title || 'Untitled'}</span>
                <span className="block truncate text-xs text-zinc-600 dark:text-zinc-400">{FILE_KINDS[p.fileKind].one} · {when(p.updated_at)}</span>
              </span>
            </button>
            <button type="button" aria-label={`More for ${p.title || 'Untitled'}`} aria-expanded={menu === p.id} onClick={() => setMenu(menu === p.id ? '' : p.id)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <MoreVertical className="h-5 w-5" />
            </button>
            {menu === p.id && <FileMenu page={p} onTrash={onTrash} onClose={() => setMenu('')} />}
          </li>)}
        </ul>
        <div className="hidden grid-cols-2 gap-4 sm:grid md:grid-cols-3 lg:grid-cols-4">
          {files.map((p) => {
            const { Icon, soft, ring } = FILE_KINDS[p.fileKind];
            return <div key={p.id} className={`group relative overflow-visible rounded-2xl border bg-white shadow-sm hover:shadow-md dark:bg-zinc-900 ${ring}`} data-office-menu>
              <button type="button" onClick={() => onOpen(p.id)} className="block w-full text-left">
                <span className={`flex h-28 items-center justify-center rounded-t-2xl ${soft}`}>
                  <Icon className="h-10 w-10 opacity-80" aria-hidden="true" />
                </span>
                <span className="flex items-center gap-2 px-3 py-2.5">
                  <KindBadge kind={p.fileKind} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-white">{p.title || 'Untitled'}</span>
                    <span className="block truncate text-xs text-zinc-600 dark:text-zinc-400">{when(p.updated_at)}</span>
                  </span>
                </span>
              </button>
              <button type="button" aria-label={`More for ${p.title || 'Untitled'}`} onClick={() => setMenu(menu === p.id ? '' : p.id)}
                      className="absolute bottom-2.5 right-1 flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <MoreVertical className="h-4 w-4" />
              </button>
              {menu === p.id && <div className="absolute bottom-0 right-0"><FileMenu page={p} onTrash={onTrash} onClose={() => setMenu('')} /></div>}
            </div>;
          })}
        </div>
      </section>
    </div>

    {/* The round "new" button the phone apps have, bottom right. */}
    <div ref={fabRef} className="fixed bottom-40 right-4 z-30 flex flex-col items-end gap-2 sm:hidden" data-office-menu>
      {fabOpen && ['doc', 'deck', 'sheet'].map((kind) => {
        const { Icon, one, tint } = FILE_KINDS[kind];
        return <button key={kind} type="button" onClick={() => { setFabOpen(false); onNew(kind); }}
                       className="flex min-h-11 items-center gap-2 rounded-full bg-white py-1 pl-4 pr-1 text-sm font-semibold text-zinc-900 shadow-lg ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-white dark:ring-zinc-700">
          New {one.toLowerCase()}
          <span className={`flex h-9 w-9 items-center justify-center rounded-full text-white ${tint}`}><Icon className="h-4 w-4" /></span>
        </button>;
      })}
      <button type="button" aria-label={fabOpen ? 'Close' : 'New file'} aria-expanded={fabOpen} onClick={() => setFabOpen((v) => !v)}
              className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-xl hover:bg-indigo-500">
        {fabOpen ? <X className="h-6 w-6" /> : <Plus className="h-7 w-7" />}
      </button>
    </div>
  </div>;
}
