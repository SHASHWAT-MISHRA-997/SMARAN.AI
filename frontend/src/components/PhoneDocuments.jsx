import React, { useEffect, useMemo, useRef, useState } from 'react';
import OfficeExporterStudio from './OfficeExporterStudio';
import OfficeHome from './OfficeHome';
import './agentWorkspace.css';

/*
 * Office Suite on a phone with no computer paired: documents, presentations
 * and spreadsheets kept on the phone. It opens on the same home as the
 * computer's Office Suite - search, Docs / Slides / Sheets, blank files,
 * recent files and a + button, as the Google Docs / Slides / Sheets apps do
 * (owner, 2026-11-22) - and a file opens in its editor.
 */

const blank = { id: '', title: '', content: '' };
const FORMAT_OF = { doc: 'word', deck: 'powerpoint', sheet: 'excel' };
const ONE = { word: 'Document', powerpoint: 'Presentation', excel: 'Spreadsheet' };

/** A saved draft as the home lists it (OfficeHome's page shape). */
const asPage = (item) => ({
  id: item.id,
  title: item.title || 'Untitled',
  kind: item.format === 'excel' ? 'sheet' : 'page',
  slides: item.format === 'powerpoint' ? 2 : 0,
  updated_at: item.updated_at || 0,
});

export default function PhoneDocuments({ owner, request }) {
  const storageKey = `smaran_phone_documents:${owner || 'local'}`;
  const [drafts, setDrafts] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) || '[]'); return Array.isArray(saved) ? saved : []; }
    catch { return []; }
  });
  const savedRef = useRef(drafts);
  const [format, setFormat] = useState('');          // '' = the home
  const [editors, setEditors] = useState({});
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');

  // "New Doc / Slide Deck / Sheet" from elsewhere opens a blank one.
  useEffect(() => {
    if (!request) return;
    setEditors((current) => ({ ...current, [request.format]: blank }));
    setFormat(request.format); setOutput(''); setError('');
  }, [request]);

  function store(next) {
    localStorage.setItem(storageKey, JSON.stringify(next));
    savedRef.current = next;
    setDrafts(next);
  }

  function save(item, currentDraft) {
    const id = currentDraft.id || crypto.randomUUID();
    store([{ ...item, id, updated_at: Date.now() / 1000 }, ...savedRef.current.filter((existing) => existing.id !== id)]);
    setEditors((current) => (current[item.format] === currentDraft
      ? { ...current, [item.format]: { ...currentDraft, id } } : current));
  }

  function remove(id) {
    if (!window.confirm('Delete this saved file from the phone?')) return;
    try {
      store(savedRef.current.filter((item) => item.id !== id));
      setEditors((current) => Object.fromEntries(Object.entries(current).map(([kind, item]) =>
        [kind, item.id === id ? { ...item, id: '' } : item])));
    } catch (problem) { setError(problem.message); }
  }

  const pages = useMemo(() => drafts.map(asPage), [drafts]);

  if (!format) {
    return <main className="phone-document-workspace h-full overflow-y-auto">
      {error && <p role="alert" className="m-3 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
      <OfficeHome pages={pages}
        onOpen={(id) => {
          const item = savedRef.current.find((d) => d.id === id);
          if (!item) return;
          setEditors((current) => ({ ...current, [item.format]: item }));
          setFormat(item.format); setOutput(''); setError('');
        }}
        onNew={(kind) => {
          const next = FORMAT_OF[kind] || 'word';
          setEditors((current) => ({ ...current, [next]: blank }));
          setFormat(next); setOutput(''); setError('');
        }}
        onImport={null}
        onTrash={remove} />
    </main>;
  }

  const current = editors[format] || blank;
  return <main className="phone-document-workspace h-full overflow-y-auto bg-zinc-50 px-3 py-3 dark:bg-[#0e0f14] sm:p-6">
    <div className="mx-auto max-w-5xl space-y-3">
      <header className="flex items-center justify-between gap-2">
        <button type="button" className="min-h-11 rounded-lg px-2 text-sm font-bold text-indigo-600 dark:text-indigo-300"
          onClick={() => {
            if (current.content && !savedRef.current.some((item) => item.id === current.id && item.title === current.title && item.content === current.content)
              && !window.confirm('Leave without saving this file?')) return;
            setFormat(''); setOutput(''); setError('');
          }}>← Office Suite</button>
        <span className="text-sm font-semibold text-zinc-600 dark:text-zinc-400">{ONE[format]}</span>
      </header>
      {error && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
      <OfficeExporterStudio officeKind={format} officeTitle={current.title}
        officeContent={current.content}
        setOfficeTitle={(title) => setEditors((all) => ({ ...all, [format]: { ...(all[format] || blank), title } }))}
        setOfficeContent={(content) => setEditors((all) => ({ ...all, [format]: { ...(all[format] || blank), content } }))}
        officeOut={output} setOfficeOut={setOutput} onError={setError}
        onLocalSave={(item) => save(item, editors[format] || blank)} />
    </div>
  </main>;
}
