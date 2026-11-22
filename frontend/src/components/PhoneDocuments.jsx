import React, { useEffect, useRef, useState } from 'react';
import OfficeExporterStudio from './OfficeExporterStudio';
import './agentWorkspace.css';

const formats = [['word', 'Document'], ['excel', 'Spreadsheet'], ['powerpoint', 'Presentation']];
const blank = { id: '', title: '', content: '' };

export default function PhoneDocuments({ owner, request }) {
  const storageKey = `smaran_phone_documents:${owner || 'local'}`;
  const [drafts, setDrafts] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) || '[]'); return Array.isArray(saved) ? saved : []; }
    catch { return []; }
  });
  const savedRef = useRef(drafts);
  const [format, setFormat] = useState('word');
  const [editors, setEditors] = useState({});
  const [library, setLibrary] = useState(false);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!request) return;
    setFormat(request.format); setLibrary(false); setOutput(''); setError('');
  }, [request]);

  function store(next) {
    localStorage.setItem(storageKey, JSON.stringify(next));
    savedRef.current = next;
    setDrafts(next);
  }

  function save(item, currentDraft) {
    const id = currentDraft.id || crypto.randomUUID();
    store([{ ...item, id }, ...savedRef.current.filter(existing => existing.id !== id)]);
    setEditors(current => current[item.format] === currentDraft
      ? { ...current, [item.format]: { ...currentDraft, id } } : current);
  }

  function remove(id) {
    if (!window.confirm('Delete this saved draft from the phone?')) return;
    try {
      store(savedRef.current.filter(item => item.id !== id));
      setEditors(current => Object.fromEntries(Object.entries(current).map(([kind, item]) =>
        [kind, item.id === id ? { ...item, id: '' } : item])));
    } catch (problem) { setError(problem.message); }
  }

  return <main className="phone-document-workspace h-full overflow-y-auto bg-zinc-50 px-3 py-4 dark:bg-[#0e0f14] sm:p-6">
    <div className="mx-auto max-w-5xl space-y-4">
      <header className="agent-workspace-heading flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Office Suite</h1>
        <button type="button" className="min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold" onClick={() => setLibrary(open => !open)}>
          {library ? 'Back to editor' : 'Library'}
        </button>
      </header>
      {error && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
      {library ? <section aria-label="Document library" className="space-y-2">
        {!drafts.length && <p className="text-sm text-zinc-600 dark:text-zinc-400">No saved documents yet.</p>}
        {drafts.map(item => <article key={item.id} className="flex items-start justify-between gap-2 rounded-xl border p-3">
          <button type="button" className="min-w-0 break-words text-left text-sm font-semibold" onClick={() => {
            setEditors(current => ({ ...current, [item.format]: item }));
            setFormat(item.format); setLibrary(false); setOutput('');
          }}>{item.title}</button>
          <button type="button" className="text-xs text-rose-500" onClick={() => remove(item.id)}>Delete</button>
        </article>)}
      </section> : <nav aria-label="Document format" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {formats.map(([id, label]) => <button type="button" key={id} aria-pressed={id === format}
          className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold ${id === format ? 'bg-indigo-600 text-white' : 'border'}`}
          onClick={() => { setFormat(id); setOutput(''); setError(''); }}>{label}</button>)}
        <button type="button" className="rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => {
          const current = editors[format];
          if (current?.content && !savedRef.current.some(item => item.id === current.id && item.title === current.title && item.content === current.content)
            && !window.confirm('Discard changes and start a new draft?')) return;
          setEditors(previous => ({ ...previous, [format]: blank })); setOutput(''); setError('');
        }}>New draft</button>
      </nav>}
      {formats.map(([kind]) => (kind === format || editors[kind]) && <div key={kind} hidden={library || kind !== format}>
        <OfficeExporterStudio officeKind={kind} officeTitle={(editors[kind] || blank).title}
          officeContent={(editors[kind] || blank).content}
          setOfficeTitle={title => setEditors(current => ({ ...current, [kind]: { ...(current[kind] || blank), title } }))}
          setOfficeContent={content => setEditors(current => ({ ...current, [kind]: { ...(current[kind] || blank), content } }))}
          officeOut={kind === format ? output : ''} setOfficeOut={setOutput} onError={setError}
          onLocalSave={item => save(item, editors[kind] || blank)} />
      </div>)}
    </div>
  </main>;
}
