/**
 * Research: SMARAN's research assistant (the engine is utils/scholar.js).
 *
 * Ask     - a question answered from papers: consensus meter, summary with
 *           [n] marks, each paper's finding, design and sample.
 * Search  - papers with filters; open one for its summary, chat with it,
 *           smart citations, cited-by / references / related, cite, save.
 * Review  - a literature-review table of chosen papers, any columns; into
 *           the Office Suite as a table or a written, cited review.
 * Write   - paraphrase, academic tone, grammar, language check, translate...
 * Library - saved papers and followed searches.
 * Same layout on a phone: one column, cards in place of wide tables.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BookmarkPlus, BookOpen, Check, Copy, ExternalLink, FileText, Filter, Library, Loader2, MessageSquare,
  Network, PenLine, Plus, Quote, Search, Send, Sparkles, Table2, Trash2, Upload, Wrench, X,
} from 'lucide-react';
import ResearchTools from './ResearchTools';
import * as S from '../utils/scholar';
import { formatReference } from '../utils/citations';
import { pagesApi } from '../utils/pagesApi';

const SAVED = 'smaran-scholar-saved';
const FOLLOW = 'smaran-scholar-follow';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };

const TABS = [
  { id: 'ask', label: 'Ask', icon: Sparkles },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'review', label: 'Review table', icon: Table2 },
  { id: 'write', label: 'Write', icon: PenLine },
  { id: 'tools', label: 'Tools', icon: Wrench },
  { id: 'library', label: 'Library', icon: Library },
];

const STANCE = {
  yes: { label: 'Yes', bar: 'bg-emerald-500', chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  possibly: { label: 'Possibly', bar: 'bg-amber-400', chip: 'bg-amber-400/15 text-amber-700 dark:text-amber-300' },
  no: { label: 'No', bar: 'bg-rose-500', chip: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
  supporting: { label: 'Supporting', bar: 'bg-emerald-500', chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  contrasting: { label: 'Contrasting', bar: 'bg-rose-500', chip: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
  mentioning: { label: 'Mentioning', bar: 'bg-zinc-400', chip: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300' },
};

const card = 'rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70';
const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:opacity-50';
const primary = `${btn} bg-indigo-600 text-white hover:bg-indigo-500 shadow-sm shadow-indigo-600/20`;
const ghost = `${btn} border border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`;
const input = 'w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';

function authorsLine(p) {
  if (!p.authors?.length) return 'Unknown authors';
  return p.authors.length > 3 ? `${p.authors.slice(0, 3).join(', ')} et al.` : p.authors.join(', ');
}

function Progress({ step }) {
  if (!step) return null;
  return (
    <div className={`${card} p-3`} role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-600 dark:text-zinc-300">
        <span className="flex min-w-0 items-center gap-2"><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-500" /><span className="truncate">{step.label}…</span></span>
        <span className="tabular-nums">{Math.floor(step.pct)}%</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500" style={{ width: `${step.pct}%` }} />
      </div>
    </div>
  );
}

function Problem({ text, onClose }) {
  if (!text) return null;
  return <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-300/60 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
    <span className="min-w-0 break-words">{text}</span><button type="button" onClick={onClose} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button></div>;
}

/** [n] marks as small chips that open the paper. */
function Cited({ text, papers, onOpen }) {
  const parts = String(text || '').split(/(\[\d+(?:\s*[,–-]\s*\d+)*\])/g);
  return <p className="text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">{parts.map((part, i) => {
    const m = /^\[(.+)\]$/.exec(part);
    if (!m) return <span key={i}>{part}</span>;
    return <span key={i}>{m[1].split(/\s*[,–-]\s*/).map((n) => (
      <button key={n} type="button" onClick={() => papers[Number(n) - 1] && onOpen(papers[Number(n) - 1])}
              className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-indigo-500/15 px-1 align-text-top text-[10px] font-bold text-indigo-700 hover:bg-indigo-500/30 dark:text-indigo-300">{n}</button>))}</span>;
  })}</p>;
}

function Meter({ meter, kinds = ['yes', 'possibly', 'no'], title = 'Consensus' }) {
  const total = kinds.reduce((a, k) => a + (meter[k] || 0), 0);
  if (!total) return null;
  return (
    <div className={`${card} p-4`}>
      <div className="flex items-baseline justify-between"><h3 className="text-sm font-bold text-zinc-900 dark:text-white">{title}</h3><span className="text-xs text-zinc-500">{total} papers</span></div>
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        {kinds.map((k) => meter[k] ? <div key={k} className={STANCE[k].bar} style={{ width: `${(100 * meter[k]) / total}%` }} /> : null)}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {kinds.map((k) => <div key={k} className="min-w-0 rounded-xl bg-zinc-50 p-2 text-center dark:bg-zinc-800/60">
          <div className="text-lg font-bold tabular-nums text-zinc-900 dark:text-white">{Math.round((100 * (meter[k] || 0)) / total)}%</div>
          <div className="truncate text-[11px] text-zinc-500">{STANCE[k].label} · {meter[k] || 0}</div>
        </div>)}
      </div>
    </div>
  );
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** A link to where the paper is published, opened in the browser. */
function SourceLink({ url, label = 'View source' }) {
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer" className={ghost} title={url}>
    <ExternalLink className="h-3.5 w-3.5" /> {label}<span className="max-w-[9rem] truncate font-normal text-zinc-500">{hostOf(url)}</span></a>;
}

function PaperCard({ p, n, onOpen, picked, onPick, saved, onSave }) {
  return (
    <article className={`${card} p-3.5 sm:p-4`}>
      <div className="flex items-start gap-3">
        {onPick && <input type="checkbox" checked={!!picked} onChange={() => onPick(p)} aria-label="Choose for the review table" className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {n && <span className="rounded bg-indigo-500/15 px-1.5 font-bold text-indigo-700 dark:text-indigo-300">{n}</span>}
            {p.answer && STANCE[p.answer] && <span className={`rounded-full px-2 py-0.5 font-semibold ${STANCE[p.answer].chip}`}>{STANCE[p.answer].label}</span>}
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{p.design || p.type}</span>
            {p.open && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">Open access</span>}
            <span className="text-zinc-500">{p.year || 'n.d.'} · {p.cited.toLocaleString()} citations</span>
          </div>
          <button type="button" onClick={() => onOpen(p)} className="mt-1.5 block text-left text-[15px] font-semibold leading-snug text-zinc-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400">{p.title}</button>
          <p className="mt-0.5 truncate text-xs text-zinc-500">{authorsLine(p)}{p.venue ? ` · ${p.venue}` : ''}</p>
          {p.finding ? <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">{p.finding}</p>
            : p.abstract && <p className="mt-2 line-clamp-3 text-sm text-zinc-600 dark:text-zinc-400">{p.abstract}</p>}
          {p.sample && <p className="mt-1 text-xs text-zinc-500">Sample: {p.sample}</p>}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" className={ghost} onClick={() => onOpen(p)}><BookOpen className="h-3.5 w-3.5" /> Open</button>
            <SourceLink url={p.url} />
            {onSave && <button type="button" className={ghost} onClick={() => onSave(p)}>{saved ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <BookmarkPlus className="h-3.5 w-3.5" />} {saved ? 'Saved' : 'Save'}</button>}
          </div>
        </div>
      </div>
    </article>
  );
}

/* ── one paper ── */

function PaperView({ paper, onBack, onOpen, saved, onSave, run, step, onMap }) {
  const [pane, setPane] = useState('chat');
  const [tldr, setTldr] = useState('');
  useEffect(() => { let live = true; setTldr(''); S.tldrOf(paper).then((t) => live && setTldr(t)); return () => { live = false; }; }, [paper]);
  const [pages, setPages] = useState(null);
  const [chat, setChat] = useState([]);
  const [question, setQuestion] = useState('');
  const [stances, setStances] = useState(null);
  const [list, setList] = useState({ how: '', papers: [] });
  const [style, setStyle] = useState('apa');
  const [copied, setCopied] = useState(false);
  const file = useRef(null);

  const askIt = (q) => run(async () => {
    const history = chat.flatMap((m) => [{ role: 'user', content: m.q }, { role: 'assistant', content: m.a }]);
    setChat((c) => [...c, { q, a: '' }]);
    setQuestion('');
    const a = await S.askPaper(paper, pages, q, history, { onToken: (t) => setChat((c) => c.map((m, i) => (i === c.length - 1 ? { ...m, a: String(t) } : m))) });
    setChat((c) => c.map((m, i) => (i === c.length - 1 ? { ...m, a } : m)));
  }, 'Reading the paper');

  const cite = formatReference({ ...S.asReference(paper), key: 'x' }, style);
  const PANES = [['chat', 'Chat', MessageSquare], ['cites', 'Smart citations', Quote], ['links', 'Related', BookOpen], ['cite', 'Cite', FileText]];

  return (
    <div className="space-y-3">
      <button type="button" className={ghost} onClick={onBack}><ArrowLeft className="h-3.5 w-3.5" /> Back</button>
      <div className={`${card} p-4`}>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{paper.type}</span>
          <span>{paper.year || 'n.d.'} · {paper.cited.toLocaleString()} citations</span>
        </div>
        <h2 className="mt-1.5 text-lg font-bold leading-snug text-zinc-900 dark:text-white">{paper.title}</h2>
        <p className="mt-1 text-xs text-zinc-500">{authorsLine(paper)}{paper.venue ? ` · ${paper.venue}` : ''}</p>
        {tldr && <p className="mt-2 rounded-xl bg-indigo-500/5 px-3 py-2 text-sm text-zinc-800 dark:text-zinc-200"><span className="mr-1.5 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">TL;DR</span>{tldr} <span className="text-[11px] text-zinc-500">(Semantic Scholar)</span></p>}
        {paper.abstract && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-indigo-600 dark:text-indigo-400">Abstract</summary><p className="mt-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{paper.abstract}</p></details>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button type="button" className={ghost} onClick={() => onSave(paper)}>{saved ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <BookmarkPlus className="h-3.5 w-3.5" />} {saved ? 'In library' : 'Save to library'}</button>
          {paper.pdf && !pages && <button type="button" className={ghost} onClick={() => run(async () => setPages(await S.pdfPages({ url: paper.pdf })), 'Opening the full text')}><FileText className="h-3.5 w-3.5" /> Read full text</button>}
          <button type="button" className={ghost} onClick={() => file.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload PDF</button>
          <button type="button" className={ghost} onClick={() => onMap(paper)}><Network className="h-3.5 w-3.5" /> Map</button>
          <input ref={file} type="file" accept="application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => setPages(await S.pdfPages({ file: f })), 'Reading the PDF'); }} />
          <SourceLink url={paper.url} label="Published at" />
          {paper.pdf && <SourceLink url={paper.pdf} label="Free PDF" />}
        </div>
        {pages && <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">Full text loaded: {pages.length} pages. Answers cite pages.</p>}
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/60" role="tablist">
        {PANES.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={pane === id} onClick={() => setPane(id)}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${pane === id ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-400'}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
      </div>
      <Progress step={step} />

      {pane === 'chat' && <div className="space-y-2">
        {!chat.length && <div className="flex flex-wrap gap-1.5">{['Summarise this paper', 'What method did they use?', 'What are the main results?', 'What are the limitations?', 'Explain it simply'].map((q) =>
          <button key={q} type="button" className={ghost} onClick={() => askIt(q)}>{q}</button>)}</div>}
        {chat.map((m, i) => <div key={i} className="space-y-1.5">
          <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3 py-2 text-sm text-white">{m.q}</div>
          <div className={`${card} whitespace-pre-wrap break-words p-3 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200`}>{m.a || <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />}</div>
        </div>)}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim()) askIt(question.trim()); }}>
          <input className={input} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about this paper…" aria-label="Question about the paper" />
          <button type="submit" className={primary} disabled={!question.trim() || !!step} aria-label="Ask"><Send className="h-4 w-4" /></button>
        </form>
      </div>}

      {pane === 'cites' && <div className="space-y-2">
        {!stances && <button type="button" className={primary} disabled={!!step} onClick={() => run(async () => setStances(await S.citationStances(paper, { onStep: () => {} })), 'Reading citing sentences')}><Quote className="h-3.5 w-3.5" /> Show how others cite it</button>}
        {stances && <><Meter meter={stances} kinds={['supporting', 'contrasting', 'mentioning']} title="How later papers cite it" />
          {stances.items.map((it, i) => <div key={i} className={`${card} p-3`}>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STANCE[it.stance].chip}`}>{STANCE[it.stance].label}</span>
            <p className="mt-1.5 text-sm italic text-zinc-700 dark:text-zinc-300">“{it.text}”</p>
            <p className="mt-1 text-xs text-zinc-500">{it.title} {it.year ? `(${it.year})` : ''}</p>
            {it.url && <div className="mt-2"><SourceLink url={it.url} /></div>}
          </div>)}</>}
      </div>}

      {pane === 'links' && <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">{[['citedBy', 'Cited by'], ['references', 'References'], ['related', 'Similar papers']].map(([how, label]) =>
          <button key={how} type="button" className={list.how === how ? primary : ghost} onClick={() => run(async () => setList({ how, papers: (await S.linked(paper, how)).papers }), 'Finding papers')}>{label}</button>)}</div>
        {list.how && !list.papers.length && !step && <p className="text-sm text-zinc-500">None found.</p>}
        {list.papers.map((p) => <PaperCard key={p.id} p={p} onOpen={onOpen} />)}
      </div>}

      {pane === 'cite' && <div className={`${card} space-y-2 p-3`}>
        <select className={input} value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Citation style">
          {['apa', 'ieee', 'harvard', 'mla', 'vancouver', 'chicago'].map((s) => <option key={s} value={s}>{s.toUpperCase()}</option>)}
        </select>
        <p className="break-words rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-200">{cite}</p>
        <button type="button" className={ghost} onClick={() => { navigator.clipboard?.writeText(cite); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}</button>
      </div>}
    </div>
  );
}

/* ── the view ── */

export default function ScholarView({ onNavigate = () => {} }) {
  const [tab, setTab] = useState('ask');
  const [step, setStep] = useState(null);
  const [problem, setProblem] = useState('');
  const [paper, setPaper] = useState(null);
  const [saved, setSaved] = useState(() => load(SAVED));
  const [follow, setFollow] = useState(() => load(FOLLOW));
  const [picked, setPicked] = useState([]);
  const [mapPaper, setMapPaper] = useState(null);

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ from: '', to: '', open: false, type: '', sort: 'relevance' });
  const [showFilters, setShowFilters] = useState(false);
  const [results, setResults] = useState(null);
  const [page, setPage] = useState(1);
  const [columns, setColumns] = useState(S.DEFAULT_COLUMNS);
  const [newColumn, setNewColumn] = useState('');
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [tool, setTool] = useState('paraphrase');
  const [language, setLanguage] = useState('Hindi');
  const [written, setWritten] = useState(null);
  const [sent, setSent] = useState('');

  const run = useCallback(async (job, label = 'Working') => {
    setProblem('');
    setStep({ label, pct: 8 });
    // Real steps set the floor; between them the bar creeps slowly, never past 95.
    const timer = setInterval(() => setStep((s) => (s ? { ...s, pct: Math.min(95, s.pct + (s.pct < 60 ? 1 : 0.4)) } : s)), 1500);
    try { await job((label2, pct) => setStep((s) => ({ label: label2, pct: Math.max(pct, Math.floor(s?.pct || 0)) }))); } catch (e) { setProblem(e?.message || String(e)); } finally { clearInterval(timer); setStep(null); }
  }, []);

  useEffect(() => store(SAVED, saved), [saved]);
  useEffect(() => store(FOLLOW, follow), [follow]);
  const savedIds = useMemo(() => new Set(saved.map((p) => p.id)), [saved]);
  const pickedIds = useMemo(() => new Set(picked.map((p) => p.id)), [picked]);

  const toggleSave = (p) => {
    if (savedIds.has(p.id)) { setSaved((s) => s.filter((x) => x.id !== p.id)); return; }
    setSaved((s) => [{ ...p, savedAt: Date.now() }, ...s]);
    // Into the Office Suite's References too, ready to cite.
    pagesApi('/references', { method: 'POST', body: JSON.stringify({ reference: S.asReference(p) }) }).catch(() => {});
  };
  const togglePick = (p) => setPicked((s) => (s.some((x) => x.id === p.id) ? s.filter((x) => x.id !== p.id) : [...s, p]));
  const open = (p) => { setPaper(p); window.scrollTo?.({ top: 0 }); };

  const doAsk = (q) => run(async (onStep) => { setAnswer(await S.consensus(q, { onStep: (l, pct) => onStep(l, pct) })); }, 'Searching papers');
  const doSearch = (q, pg = 1) => run(async () => {
    const opts = { ...filters, from: Number(filters.from) || undefined, to: Number(filters.to) || undefined, page: pg };
    const found = await S.search(q, opts);
    setResults((r) => (pg > 1 && r ? { ...found, papers: [...r.papers, ...found.papers] } : found));
    setPage(pg);
  }, 'Searching 250 million papers');

  const toOffice = (title, content) => run(async () => {
    await pagesApi('', { method: 'POST', body: JSON.stringify({ title, content }) });
    setSent(title);
  }, 'Saving to the Office Suite');

  const reviewIntoOffice = () => run(async (onStep) => {
    const refs = [];
    for (const p of picked) {
      const res = await pagesApi('/references', { method: 'POST', body: JSON.stringify({ reference: S.asReference(p) }) }).catch(() => null);
      refs.push(res?.reference?.key || res?.key || '');
    }
    const papers = picked.map((p, i) => ({ ...p, finding: rows?.[i]?.cells?.join('; ') || p.finding }));
    const body = await S.literatureReview(question || query || picked[0]?.title || 'the topic', papers, refs, { onStep: (l, pct) => onStep(l, pct) });
    await pagesApi('', { method: 'POST', body: JSON.stringify({ title: `Literature review - ${(question || query || 'papers').slice(0, 60)}`, content: body }) });
    setSent('Literature review');
  }, 'Writing the literature review');

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden bg-gradient-to-b from-indigo-50/60 via-white to-white dark:from-zinc-950 dark:via-zinc-950 dark:to-zinc-950">
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 sm:px-6">
        <header className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30"><BookOpen className="h-5 w-5" /></span>
          <div className="min-w-0"><h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-white">Research</h1>
            <p className="truncate text-xs text-zinc-500">Answers from 250M+ papers, cited. Nothing invented.</p></div>
        </header>

        <nav className="grid grid-cols-6 gap-1 rounded-2xl border border-zinc-200/80 bg-white/80 p-1 dark:border-zinc-800 dark:bg-zinc-900/60" role="tablist">
          {TABS.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id && !paper} onClick={() => { setTab(id); setPaper(null); }}
            className={`flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition sm:flex-row sm:justify-center sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs ${tab === id && !paper ? 'bg-indigo-600 text-white shadow-sm' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}>
            <Icon className="h-4 w-4 sm:h-3.5 sm:w-3.5" /><span className="max-w-full truncate">{id === 'review' ? <><span className="sm:hidden">Review</span><span className="hidden sm:inline">Review table</span></> : label}</span>{id === 'review' && picked.length ? <span className="rounded-full bg-white/25 px-1.5 text-[10px]">{picked.length}</span> : null}</button>)}
        </nav>

        <Problem text={problem} onClose={() => setProblem('')} />
        {sent && <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300/60 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>“{sent}” is in the Office Suite.</span>
          <span className="flex gap-2"><button type="button" className="font-semibold underline" onClick={() => onNavigate('pages')}>Open</button><button type="button" onClick={() => setSent('')} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button></span></div>}

        {paper ? <PaperView paper={paper} onBack={() => setPaper(null)} onOpen={open} saved={savedIds.has(paper.id)} onSave={toggleSave} run={run} step={step} onMap={(p) => { setPaper(null); setTab('tools'); setMapPaper(p); }} /> : <>

          {tab === 'ask' && <section className="space-y-3">
            <form className={`${card} p-3`} onSubmit={(e) => { e.preventDefault(); if (question.trim()) doAsk(question.trim()); }}>
              <label htmlFor="scholar-q" className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Ask a research question</label>
              <div className="mt-1.5 flex gap-2">
                <input id="scholar-q" className={input} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Do AMRs improve warehouse picking productivity?" />
                <button type="submit" className={primary} disabled={!question.trim() || !!step}><Sparkles className="h-4 w-4" /><span className="hidden sm:inline">Ask</span></button>
              </div>
            </form>
            <Progress step={step} />
            {answer && <>
              <Meter meter={answer.meter} />
              <div className={`${card} p-4`}><h3 className="mb-2 text-sm font-bold text-zinc-900 dark:text-white">What the research says</h3><Cited text={answer.summary} papers={answer.papers} onOpen={open} /></div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={ghost} onClick={() => { answer.papers.filter((p) => p.answer && p.answer !== 'unrelated').forEach((p) => !pickedIds.has(p.id) && togglePick(p)); setTab('review'); }}><Table2 className="h-3.5 w-3.5" /> Review table of these</button>
                <button type="button" className={ghost} onClick={() => toOffice(`Research: ${question.slice(0, 60)}`, `# ${question}\n\n${answer.summary.replace(/\[(\d+)\]/g, (m, n) => `[${n}]`)}\n\n## Papers\n${answer.papers.map((p, i) => `${i + 1}. ${authorsLine(p)} (${p.year || 'n.d.'}). ${p.title}. ${p.venue}${p.finding ? ` - ${p.finding}` : ''}`).join('\n')}`)}><FileText className="h-3.5 w-3.5" /> Save as document</button>
              </div>
              {answer.papers.filter((p) => p.answer && p.answer !== 'unrelated').map((p) => <PaperCard key={p.id} p={p} n={answer.papers.indexOf(p) + 1} onOpen={open} picked={pickedIds.has(p.id)} onPick={togglePick} saved={savedIds.has(p.id)} onSave={toggleSave} />)}
            </>}
            {!answer && !step && <div className="flex flex-wrap gap-1.5">{['Does intermittent fasting help weight loss?', 'Is remote work good for productivity?', 'Do AMRs outperform AGVs in warehouses?'].map((q) =>
              <button key={q} type="button" className={ghost} onClick={() => { setQuestion(q); doAsk(q); }}>{q}</button>)}</div>}
          </section>}

          {tab === 'search' && <section className="space-y-3">
            <form className={`${card} space-y-2 p-3`} onSubmit={(e) => { e.preventDefault(); if (query.trim()) doSearch(query.trim()); }}>
              <div className="flex gap-2">
                <input className={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search papers, authors, topics" aria-label="Search papers" />
                <button type="button" className={ghost} onClick={() => setShowFilters((v) => !v)} aria-label="Filters"><Filter className="h-4 w-4" /></button>
                <button type="submit" className={primary} disabled={!query.trim() || !!step} aria-label="Search"><Search className="h-4 w-4" /></button>
              </div>
              {showFilters && <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <input className={input} inputMode="numeric" placeholder="From year" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label="From year" />
                <input className={input} inputMode="numeric" placeholder="To year" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label="To year" />
                <select className={input} value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })} aria-label="Type"><option value="">All types</option><option value="article">Articles</option><option value="review">Reviews</option><option value="preprint">Preprints</option><option value="book-chapter">Book chapters</option><option value="dissertation">Theses</option></select>
                <select className={input} value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })} aria-label="Sort"><option value="relevance">Most relevant</option><option value="cited">Most cited</option><option value="new">Newest</option></select>
                <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300"><input type="checkbox" className="accent-indigo-600" checked={filters.open} onChange={(e) => setFilters({ ...filters, open: e.target.checked })} /> Open access</label>
              </div>}
            </form>
            <Progress step={step} />
            {results && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
              <span>{results.total.toLocaleString()} papers</span>
              <button type="button" className={ghost} onClick={() => setFollow((f) => (f.some((x) => x.q === query) ? f : [{ q: query, at: Date.now() }, ...f]))}><Plus className="h-3.5 w-3.5" /> Follow this search</button>
            </div>}
            {results?.papers.map((p) => <PaperCard key={p.id} p={p} onOpen={open} picked={pickedIds.has(p.id)} onPick={togglePick} saved={savedIds.has(p.id)} onSave={toggleSave} />)}
            {results && results.papers.length < results.total && <button type="button" className={`${ghost} w-full`} disabled={!!step} onClick={() => doSearch(query, page + 1)}>More papers</button>}
          </section>}

          {tab === 'review' && <section className="space-y-3">
            {!picked.length && <p className={`${card} p-4 text-sm text-zinc-600 dark:text-zinc-400`}>Tick papers in Ask or Search, then build a table of their methods, samples and findings here.</p>}
            {!!picked.length && <>
              <div className={`${card} space-y-2 p-3`}>
                <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Columns</p>
                <div className="flex flex-wrap gap-1.5">{columns.map((c) => <span key={c} className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-700 dark:text-indigo-300">{c}
                  <button type="button" onClick={() => setColumns((cs) => cs.filter((x) => x !== c))} aria-label={`Remove ${c}`}><X className="h-3 w-3" /></button></span>)}</div>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const c = newColumn.trim(); if (c && !columns.includes(c)) setColumns([...columns, c]); setNewColumn(''); }}>
                  <input className={input} value={newColumn} onChange={(e) => setNewColumn(e.target.value)} placeholder="Add a column, e.g. Country, Dataset, Accuracy" aria-label="New column" />
                  <button type="submit" className={ghost} aria-label="Add column"><Plus className="h-4 w-4" /></button>
                </form>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={primary} disabled={!!step || !columns.length} onClick={() => run(async (onStep) => setRows(await S.reviewTable(picked, columns, { onStep: (l, pct) => onStep(l, pct) })), 'Reading papers')}><Table2 className="h-3.5 w-3.5" /> Build table ({picked.length})</button>
                  {rows && <button type="button" className={ghost} onClick={() => toOffice('Literature review table', S.tableMarkdown(rows, columns))}><FileText className="h-3.5 w-3.5" /> Table to document</button>}
                  <button type="button" className={ghost} disabled={!!step} onClick={reviewIntoOffice}><PenLine className="h-3.5 w-3.5" /> Write cited review</button>
                  <button type="button" className={ghost} onClick={() => { setPicked([]); setRows(null); }}><Trash2 className="h-3.5 w-3.5" /> Clear</button>
                </div>
              </div>
              <Progress step={step} />
              {(rows || picked.map((p) => ({ paper: p, cells: [] }))).map((r) => <article key={r.paper.id} className={`${card} p-3.5`}>
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => open(r.paper)} className="min-w-0 text-left text-sm font-semibold leading-snug text-zinc-900 hover:text-indigo-600 dark:text-white">{r.paper.title}</button>
                  <button type="button" onClick={() => togglePick(r.paper)} aria-label="Remove from table" className="shrink-0 text-zinc-400 hover:text-rose-500"><X className="h-4 w-4" /></button>
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">{authorsLine(r.paper)} · {r.paper.year || 'n.d.'}</p>
                {!!r.cells.length && <dl className="mt-2 grid gap-2 sm:grid-cols-2">{columns.map((c, i) => <div key={c} className="min-w-0 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/60">
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">{c}</dt><dd className="mt-0.5 break-words text-sm text-zinc-800 dark:text-zinc-200">{r.cells[i]}</dd></div>)}</dl>}
              </article>)}
            </>}
          </section>}

          {tab === 'write' && <section className="space-y-3">
            <div className={`${card} space-y-2 p-3`}>
              <textarea className={`${input} min-h-[160px] resize-y`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste or write your text…" aria-label="Your text" />
              <div className="flex flex-wrap gap-1.5">{Object.entries(S.WRITING_TOOLS).map(([id, t]) => <button key={id} type="button" onClick={() => setTool(id)} className={tool === id ? primary : ghost}>{t.label}</button>)}</div>
              {tool === 'translate' && <select className={input} value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
                {['Hindi', 'English', 'Gujarati', 'Marathi', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Urdu', 'Spanish', 'French', 'German', 'Chinese', 'Japanese', 'Arabic', 'Portuguese', 'Russian'].map((l) => <option key={l}>{l}</option>)}</select>}
              <button type="button" className={`${primary} w-full sm:w-auto`} disabled={!text.trim() || !!step} onClick={() => run(async () => { setWritten({ tool, value: '' }); setWritten({ tool, value: await S.write(tool, text, { language, onToken: (t) => tool !== 'check' && setWritten({ tool, value: String(t) }) }) }); }, S.WRITING_TOOLS[tool].label)}><Sparkles className="h-3.5 w-3.5" /> {S.WRITING_TOOLS[tool].label}</button>
            </div>
            <Progress step={step} />
            {written && (Array.isArray(written.value)
              ? <div className="space-y-2">{!written.value.length && <p className={`${card} p-3 text-sm text-emerald-700 dark:text-emerald-300`}>No problems found.</p>}
                {written.value.map((it, i) => <div key={i} className={`${card} p-3 text-sm`}>
                  <p className="break-words"><span className="text-rose-600 line-through dark:text-rose-400">{it.original}</span> → <span className="font-semibold text-emerald-700 dark:text-emerald-300">{it.suggestion}</span></p>
                  <p className="mt-0.5 text-xs text-zinc-500">{it.why}</p>
                  <button type="button" className={`${ghost} mt-2`} onClick={() => { setText((t) => t.replace(it.original, it.suggestion)); setWritten((w) => ({ ...w, value: w.value.filter((_, k) => k !== i) })); }}><Check className="h-3.5 w-3.5" /> Accept</button>
                </div>)}</div>
              : written.value && <div className={`${card} space-y-2 p-3`}>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">{written.value}</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={ghost} onClick={() => setText(written.tool === 'continue' ? `${text.trimEnd()} ${written.value}` : written.value)}><Check className="h-3.5 w-3.5" /> Use this</button>
                  <button type="button" className={ghost} onClick={() => navigator.clipboard?.writeText(written.value)}><Copy className="h-3.5 w-3.5" /> Copy</button>
                  <button type="button" className={ghost} onClick={() => toOffice('Writing', written.value)}><FileText className="h-3.5 w-3.5" /> To document</button>
                </div></div>)}
          </section>}

          {tab === 'tools' && <section className="space-y-3"><Progress step={step} />
            <ResearchTools run={run} step={step} mapPaper={mapPaper} setMapPaper={setMapPaper} onOpenPaper={open} onSent={setSent} /></section>}

          {tab === 'library' && <section className="space-y-3">
            {!!follow.length && <div className={`${card} p-3`}>
              <p className="mb-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">Followed searches</p>
              <div className="flex flex-wrap gap-1.5">{follow.map((f) => <span key={f.q} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs dark:bg-zinc-800">
                <button type="button" className="font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => { setTab('search'); setQuery(f.q); setFilters((x) => ({ ...x, sort: 'new' })); doSearch(f.q); }}>{f.q}</button>
                <button type="button" onClick={() => setFollow((x) => x.filter((y) => y.q !== f.q))} aria-label={`Stop following ${f.q}`}><X className="h-3 w-3" /></button></span>)}</div>
            </div>}
            {!saved.length && <p className={`${card} p-4 text-sm text-zinc-600 dark:text-zinc-400`}>Saved papers appear here, and in the Office Suite's References, ready to cite.</p>}
            {saved.map((p) => <PaperCard key={p.id} p={p} onOpen={open} picked={pickedIds.has(p.id)} onPick={togglePick} saved onSave={toggleSave} />)}
          </section>}
        </>}
      </div>
    </div>
  );
}
