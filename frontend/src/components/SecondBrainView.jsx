import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain, FileText, FolderOpen, Grid, Home, List, Loader2, Network,
  Paperclip, Plus, Search, Sparkles, Upload, UserRound,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { meetingsApi, pagesApi } from '../utils/pagesApi';

export default function SecondBrainView({ onNavigate, onOpenSettings, onSelectSession }) {
  const [section, setSection] = useState('home'); // home | about | map | drive | notes | history
  const [query, setQuery] = useState('');
  const [askMode, setAskMode] = useState('standard');
  const [answer, setAnswer] = useState(null);
  const [askBusy, setAskBusy] = useState(false);

  const [filterKind, setFilterKind] = useState('all'); // all | drive | notes | project | memory
  const [searchTerm, setSearchTerm] = useState('');
  const [layout, setLayout] = useState('grid');

  const [pages, setPages] = useState([]);
  const [driveItems, setDriveItems] = useState([]);
  const [memories, setMemories] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [personalization, setPersonalization] = useState(null);
  const [uploadNotice, setUploadNotice] = useState('');
  const uploadRef = useRef(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, dRes, mRes, sRes, persRes] = await Promise.all([
        pagesApi('').catch(() => ({ pages: [] })),
        fetchWithAuth(`${API_BASE}/api/drive`).then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] })),
        fetchWithAuth(`${API_BASE}/api/memory`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
        fetchWithAuth(`${API_BASE}/api/sessions`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
        fetchWithAuth(`${API_BASE}/api/personalization`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      setPages(Array.isArray(pRes?.pages) ? pRes.pages : []);
      setDriveItems(Array.isArray(dRes?.items) ? dRes.items : []);
      setMemories(Array.isArray(mRes) ? mRes : []);
      setSessions(Array.isArray(sRes) ? sRes : []);
      if (persRes?.personalization) setPersonalization(persRes.personalization);
    } catch { /* partial availability still renders cleanly */ }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onNav = (e) => {
      if (e.detail?.view === 'brain') loadAll();
    };
    window.addEventListener('smaran:navigate', onNav);
    return () => window.removeEventListener('smaran:navigate', onNav);
  }, [loadAll]);

  const askSecondBrain = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q || askBusy) return;
    setAskBusy(true);
    setAnswer(null);
    try {
      const [pageAns, memSearch] = await Promise.all([
        meetingsApi('/ask', { method: 'POST', body: JSON.stringify({ question: q, recall: askMode }) }).catch((err) => ({ error: err.message })),
        fetchWithAuth(`${API_BASE}/api/memory/search?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ]);
      const localMatches = memories.filter((m) => String(m.fact || '').toLowerCase().includes(q.toLowerCase()));
      const memHits = Array.isArray(memSearch) && memSearch.length ? memSearch : localMatches;
      setAnswer({
        text: pageAns?.answer || '',
        error: pageAns?.answer ? '' : pageAns?.error || '',
        notice: pageAns?.notice || '',
        sources: pageAns?.sources || [],
        model: pageAns?.model || '',
        memories: memHits.slice(0, 8),
        driveHits: driveItems.filter((d) => String(d.name || '').toLowerCase().includes(q.toLowerCase())).slice(0, 6),
      });
    } finally {
      setAskBusy(false);
    }
  };

  const createNewPage = async () => {
    try {
      const page = await pagesApi('', { method: 'POST', body: JSON.stringify({ title: 'Untitled Brain Note', content: '' }) });
      if (page?.id) sessionStorage.setItem('sm_pages_open_id', page.id);
      onNavigate?.('pages');
    } catch {
      onNavigate?.('pages');
    }
  };

  const handleUpload = async (file) => {
    if (!file) return;
    setUploadNotice('Uploading to Second Brain…');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetchWithAuth(`${API_BASE}/api/drive/upload`, { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || `Upload failed (${res.status})`);
      setUploadNotice(`Saved "${file.name}" into your workspace vault.`);
      loadAll();
    } catch (err) {
      setUploadNotice(err.message);
    }
  };

  const combinedItems = useMemo(() => {
    const out = [
      ...pages.map((p) => ({ id: `page-${p.id}`, rawId: p.id, title: p.title || 'Untitled Page', kind: 'notes', kindLabel: 'Private Notes', subtitle: 'Page / Document', view: 'pages' })),
      ...driveItems.map((d) => ({ id: `drive-${d.id}`, rawId: d.id, title: d.name, kind: 'drive', kindLabel: 'Drive', subtitle: d.kind || 'File', view: 'drive' })),
      ...sessions.slice(0, 20).map((s) => ({ id: `proj-${s.id}`, rawId: s.id, section: s.section || 'chat', title: s.title || 'Conversation', kind: 'project', kindLabel: 'SMARAN Project', subtitle: s.section === 'code' ? 'Code session' : 'Chat session', view: 'chat' })),
      ...memories.map((m) => ({ id: `mem-${m.id}`, rawId: m.id, title: m.fact, kind: 'memory', kindLabel: 'Memory', subtitle: m.category || 'durable_record', view: 'brain' })),
    ];
    return out.filter((item) => {
      if (filterKind !== 'all' && item.kind !== filterKind) return false;
      if (searchTerm.trim() && !String(item.title || '').toLowerCase().includes(searchTerm.toLowerCase())) return false;
      return true;
    });
  }, [pages, driveItems, sessions, memories, filterKind, searchTerm]);

  const navItems = [
    { id: 'home', label: 'Overview', icon: Home },
    { id: 'about', label: 'About Me', icon: UserRound },
    { id: 'map', label: 'Knowledge Graph', icon: Network },
    { id: 'notes', label: 'Private Notes', icon: FileText },
    { id: 'history', label: 'Project History', icon: FolderOpen },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-zinc-50 dark:bg-[#0e0f14] text-zinc-900 dark:text-zinc-100">
      <input
        ref={uploadRef}
        type="file"
        hidden
        aria-label="Upload file to Second Brain"
        onChange={(e) => {
          handleUpload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Unified Top Second Brain Bar (eliminates duplicate side-by-side sidebar) */}
      <header className="shrink-0 border-b border-zinc-200 dark:border-zinc-800/80 bg-white/80 dark:bg-[#12131a]/90 backdrop-blur px-4 sm:px-8 py-3">
        <div className="mx-auto max-w-4xl flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-black text-sm mr-2">
              <Brain className="w-4 h-4 text-indigo-400" />
              <span>Second Brain</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-400">{memories.length + pages.length}</span>
            </span>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    if (item.id === 'notes') setFilterKind('notes');
                    else if (item.id === 'history') setFilterKind('project');
                    else if (item.id === 'home') setFilterKind('all');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={createNewPage}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-bold hover:border-indigo-500 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-400" /> New Note
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              Second Brain remembers everything. And thinks with you.
            </h1>
            {uploadNotice && <p className="mt-1 text-xs text-indigo-400">{uploadNotice}</p>}
          </div>

          {/* Unified Search / Ask Box */}
          <form
            onSubmit={askSecondBrain}
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171820] p-4 shadow-sm space-y-3"
          >
            <textarea
              rows={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  askSecondBrain();
                }
              }}
              placeholder="Ask anything — notes, mail, meetings, ideas, next steps..."
              className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-zinc-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="rounded-xl p-2 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                  title="Upload file to Second Brain"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                </button>
                <select
                  value={askMode}
                  onChange={(e) => setAskMode(e.target.value)}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-bold outline-none"
                >
                  <option value="standard">Standard</option>
                  <option value="deep">Deep Recall</option>
                </select>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-600 dark:text-zinc-300">
                  <Brain className="w-3.5 h-3.5 text-indigo-400" /> Second Brain
                </span>
              </div>
              <button
                type="submit"
                disabled={askBusy || !query.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                {askBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Ask Brain
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3 py-2 text-xs">
              <span className="font-bold text-zinc-600 dark:text-zinc-400">Connectors</span>
              <div className="flex flex-wrap items-center gap-3 font-semibold text-indigo-500">
                <button type="button" onClick={() => onNavigate?.('mail')} className="hover:underline">Mail</button>
                <button type="button" onClick={() => onNavigate?.('drive')} className="hover:underline">Drive</button>
                <button type="button" onClick={() => setSection('map')} className="hover:underline">
                  Memory ({memories.length} facts · {pages.length} notes)
                </button>
              </div>
            </div>
          </form>

          {/* Answer Card */}
          {answer && (
            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-indigo-400">Second Brain Recall</h3>
              {answer.text && <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer.text}</p>}
              {!answer.text && answer.error && <p className="text-xs text-amber-500">{answer.error}</p>}
              {answer.notice && <p className="text-xs text-zinc-600 dark:text-zinc-400">{answer.notice}</p>}
              {answer.memories?.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Matching Memory Facts</p>
                  {answer.memories.map((m) => (
                    <p key={m.id} className="text-xs rounded-lg bg-white/70 dark:bg-zinc-900/70 px-2.5 py-1.5 border border-zinc-200 dark:border-zinc-800">
                      {m.fact}
                    </p>
                  ))}
                </div>
              )}
              {answer.sources?.length > 0 && (
                <div className="space-y-2">
                  {answer.sources.map((s) => (
                    <div key={s.id}>
                      <button type="button" onClick={() => {
                        sessionStorage.setItem('sm_pages_open_id', s.id);
                        onNavigate?.('pages');
                      }} className="text-xs font-bold text-indigo-400 hover:underline">
                        [{s.n}] {s.title}
                      </button>
                      {s.excerpt && <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{s.excerpt}</p>}
                    </div>
                  ))}
                </div>
              )}
              {answer.driveHits?.length > 0 && (
                <div className="space-y-1">
                  <button type="button" className="text-xs font-bold text-indigo-400 hover:underline" onClick={() => onNavigate?.('drive')}>
                    Matching Drive files
                  </button>
                  {answer.driveHits.map((item) => <p key={item.id} className="text-xs">{item.name}</p>)}
                </div>
              )}
            </div>
          )}

          {section === 'about' && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171820] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black">About Me (Personalization &amp; Memory)</h2>
                <button
                  type="button"
                  onClick={() => onOpenSettings?.('personalization')}
                  className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  Edit in Personalization
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
                  <span className="text-zinc-600 dark:text-zinc-400 block">Nickname</span>
                  <strong>{personalization?.nickname || 'Not set'}</strong>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
                  <span className="text-zinc-600 dark:text-zinc-400 block">Occupation</span>
                  <strong>{personalization?.occupation || 'Not set'}</strong>
                </div>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">{personalization?.profile || `${memories.length} long-term memory facts stored on this machine.`}</p>
            </div>
          )}

          {section === 'map' && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171820] p-5 space-y-4">
              <h2 className="text-sm font-black flex items-center gap-2">
                <Network className="w-4 h-4 text-indigo-400" /> Knowledge Graph Overview
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                {[
                  { label: 'Memories', count: memories.length, tint: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-400' },
                  { label: 'Private Notes', count: pages.length, tint: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' },
                  { label: 'Drive Files', count: driveItems.length, tint: 'border-sky-500/30 bg-sky-500/10 text-sky-400' },
                  { label: 'Projects', count: sessions.length, tint: 'border-violet-500/30 bg-violet-500/10 text-violet-400' },
                ].map((node) => (
                  <div key={node.label} className={`rounded-2xl border p-4 ${node.tint}`}>
                    <div className="text-2xl font-black">{node.count}</div>
                    <div className="text-xs font-bold mt-1">{node.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent filter bar & items */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-black mr-1">Recent</span>
                {[
                  ['all', 'All'],
                  ['drive', 'Drive'],
                  ['notes', 'Private Notes'],
                  ['project', 'SMARAN Project'],
                  ['memory', 'Memory'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilterKind(id)}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                      filterKind === id
                        ? 'bg-indigo-600 text-white'
                        : 'border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs">
                  <Search className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter by name or topic"
                    className="bg-transparent outline-none w-36 sm:w-44"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setLayout((l) => (l === 'grid' ? 'list' : 'grid'))}
                  aria-label="Toggle layout"
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                >
                  {layout === 'grid' ? <List className="w-3.5 h-3.5" /> : <Grid className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {combinedItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 p-8 text-center">
                <p className="text-sm font-bold">Your memory starts here</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">Ask a question above, create a page, or upload your first file to begin.</p>
              </div>
            ) : (
              <div className={layout === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5' : 'space-y-2'}>
                {combinedItems.slice(0, 30).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.kind === 'notes' && item.rawId) {
                        try { sessionStorage.setItem('sm_pages_open_id', item.rawId); } catch {}
                        onNavigate?.('pages');
                      } else if (item.kind === 'project' && item.rawId && onSelectSession) {
                        onSelectSession(item.rawId, item.section);
                      } else if (item.view !== 'brain') {
                        onNavigate?.(item.view);
                      }
                    }}
                    className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171820] p-3 text-left hover:border-indigo-500/40 transition cursor-pointer"
                  >
                    <p className="text-xs font-black truncate">{item.title}</p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 truncate">{item.kindLabel} · {item.subtitle}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
