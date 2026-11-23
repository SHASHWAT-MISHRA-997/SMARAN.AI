/**
 * Research → Tools: the jobs researchers use separate apps for, here.
 *  - Paper map      (Connected Papers / Litmaps): a paper's literature, drawn
 *  - Journal finder (Jane / Elsevier Journal Finder): where similar work is published
 *  - Text → diagram (Napkin / Eraser): checked to draw before it is shown
 *  - Chart from data (Julius): numbers computed here, never by the AI
 *  - Chat with PDFs (NotebookLM): answers cite file and page
 *  - Equation       (Mathpix, typed): LaTeX, drawn, copied for Word
 * Every number shown comes from a real source or from the person's own file.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  ArrowLeft, BarChart3, BookOpen, Camera, Check, ClipboardCheck, Copy, Download, ExternalLink, FileText, FileUp, GitFork, KeyRound, Loader2,
  MessageSquare, Network, Send, ShieldCheck, Sigma, Sparkles, UserRound, Workflow, X,
} from 'lucide-react';
import * as S from '../utils/scholar';
import MermaidDiagram, { mermaidPng } from './MermaidDiagram';
import ArtifactRenderer from './ArtifactRenderer';
import { pagesApi } from '../utils/pagesApi';
import { saveBlob } from '../utils/saveFile';

const card = 'rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70';
const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:opacity-50';
const primary = `${btn} bg-indigo-600 text-white hover:bg-indigo-500 shadow-sm shadow-indigo-600/20`;
const ghost = `${btn} border border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`;
const input = 'w-full min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';

export const TOOLS = [
  { id: 'map', label: 'Paper map', note: 'References, citing and similar papers, drawn with their citation links', icon: Network, tint: 'from-sky-500 to-indigo-600' },
  { id: 'journal', label: 'Journal finder', note: 'Where work like your abstract is published, with real journal figures', icon: BookOpen, tint: 'from-emerald-500 to-teal-600' },
  { id: 'diagram', label: 'Text → diagram', note: 'Flowcharts, block diagrams, timelines, mind maps from your text', icon: Workflow, tint: 'from-violet-500 to-fuchsia-600' },
  { id: 'chart', label: 'Chart from data', note: 'Excel or CSV to a chart - every number computed from your file', icon: BarChart3, tint: 'from-amber-500 to-orange-600' },
  { id: 'pdfs', label: 'Chat with PDFs', note: 'Ask across all your PDFs; answers cite file and page', icon: MessageSquare, tint: 'from-rose-500 to-pink-600' },
  { id: 'equation', label: 'Equation', note: 'Words, LaTeX or a photo to a drawn equation; copy for Word', icon: Sigma, tint: 'from-cyan-500 to-blue-600' },
  { id: 'refcheck', label: 'Reference check', note: 'Every reference checked: real, correct, or retracted', icon: ShieldCheck, tint: 'from-red-500 to-rose-600' },
  { id: 'author', label: 'Author profile', note: 'h-index, citations, affiliations and papers of any researcher', icon: UserRound, tint: 'from-slate-500 to-zinc-700' },
  { id: 'submit', label: 'Submission check', note: 'Is your paper ready to send: sections, limits, figures, citations', icon: ClipboardCheck, tint: 'from-lime-500 to-green-600' },
];

const LEVEL = {
  pass: ['bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', 'OK'],
  info: ['bg-zinc-500/15 text-zinc-700 dark:text-zinc-300', 'Info'],
  warn: ['bg-amber-500/15 text-amber-700 dark:text-amber-300', 'Check'],
  fail: ['bg-rose-500/15 text-rose-700 dark:text-rose-300', 'Fix'],
};
const REF_STATUS = {
  ok: ['bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', 'Verified'],
  retracted: ['bg-rose-600 text-white', 'RETRACTED'],
  mismatch: ['bg-amber-500/15 text-amber-700 dark:text-amber-300', 'Details differ'],
  'not-found': ['bg-rose-500/15 text-rose-700 dark:text-rose-300', 'Not found'],
};

const ROLE = {
  center: { fill: '#6366f1', label: 'This paper' },
  reference: { fill: '#0ea5e9', label: 'It cites' },
  citing: { fill: '#f59e0b', label: 'Cites it' },
  similar: { fill: '#10b981', label: 'Similar' },
};

function MapView({ map, onOpen }) {
  const [hover, setHover] = useState(null);
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const near = hover ? new Set([hover, ...map.edges.filter((e) => e.includes(hover)).flat()]) : null;
  return (
    <div className={`${card} overflow-hidden`}>
      <svg viewBox="0 0 1000 700" className="block h-auto w-full touch-pan-y" role="img" aria-label="Paper map">
        {map.edges.map(([a, b], i) => {
          const p = byId.get(a); const q = byId.get(b);
          const lit = !near || (near.has(a) && near.has(b));
          return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={lit ? '#94a3b8' : '#94a3b833'} strokeWidth={lit ? 1.4 : 0.8} />;
        })}
        {map.nodes.map((n) => (
          <g key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} onClick={() => onOpen(n)} className="cursor-pointer">
            <circle cx={n.x} cy={n.y} r={n.r} fill={ROLE[n.role].fill} opacity={!near || near.has(n.id) ? 0.9 : 0.2} stroke="white" strokeWidth="2" />
            {(n.role === 'center' || n.r > 14 || hover === n.id) && (
              <text x={n.x} y={n.y - n.r - 6} textAnchor="middle" className="fill-zinc-700 dark:fill-zinc-200" fontSize="15" fontWeight="600">
                {(n.authors[0] || '').split(' ').pop()} {n.year || ''}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap gap-3 border-t border-zinc-200 px-3 py-2 text-[11px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
        {Object.entries(ROLE).map(([k, v]) => <span key={k} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: v.fill }} />{v.label}</span>)}
        <span>· size = citations · lines = real citation links · tap a circle to open</span>
      </div>
    </div>
  );
}

export default function ResearchTools({ run, step, mapPaper, setMapPaper, onOpenPaper, onSent }) {
  const [tool, setTool] = useState(mapPaper ? 'map' : '');
  const [mapQuery, setMapQuery] = useState('');
  const [map, setMap] = useState(null);
  const [abstract, setAbstract] = useState('');
  const [venues, setVenues] = useState(null);
  const [text, setText] = useState('');
  const [kind, setKind] = useState('flowchart');
  const [diagram, setDiagram] = useState('');
  const [table, setTable] = useState(null);
  const [chartOpts, setChartOpts] = useState({ x: '', y: '', agg: 'count', type: 'bar' });
  const [docs, setDocs] = useState([]);
  const [question, setQuestion] = useState('');
  const [chat, setChat] = useState([]);
  const [math, setMath] = useState('');
  const [latex, setLatex] = useState('');
  const [copied, setCopied] = useState('');
  const [refResults, setRefResults] = useState(null);
  const [authorName, setAuthorName] = useState('');
  const [authors, setAuthors] = useState(null);
  const [profile, setProfile] = useState(null);
  const [pages, setPages] = useState(null);
  const [subPage, setSubPage] = useState('');
  const [subText, setSubText] = useState('');
  const [limits, setLimits] = useState({ words: '', abstract: '250' });
  const [paperType, setPaperType] = useState('article');
  const [subResult, setSubResult] = useState(null);
  const [oaKey, setOaKey] = useState(() => { try { return localStorage.getItem(S.OPENALEX_KEY) || ''; } catch { return ''; } });
  const photoRef = useRef(null);
  const fileRef = useRef(null);
  const pdfRef = useRef(null);

  const copy = (what, value) => { navigator.clipboard?.writeText(value); setCopied(what); setTimeout(() => setCopied(''), 1500); };
  const toDoc = (title, content) => run(async () => { await pagesApi('', { method: 'POST', body: JSON.stringify({ title, content }) }); onSent(title); }, 'Saving to the Office Suite');

  // A map of the paper chosen elsewhere (from a paper's page), drawn at once.
  useEffect(() => {
    if (mapPaper) { setTool('map'); setMap(null); run(async (onStep) => { setMap(await S.paperMap(mapPaper, { onStep })); }, 'Mapping the literature'); }
  }, [mapPaper]); // eslint-disable-line react-hooks/exhaustive-deps

  const chart = useMemo(() => {
    if (!table || !chartOpts.x) return null;
    try { return S.chartFrom(table, chartOpts); } catch { return null; }
  }, [table, chartOpts]);
  const numberCols = useMemo(() => (table ? table.columns.filter((c, i) => table.rows.some((r) => typeof r[i] === 'number')) : []), [table]);

  const latexHtml = useMemo(() => {
    if (!latex) return '';
    try { return katex.renderToString(latex, { displayMode: true, throwOnError: false, output: 'html' }); } catch { return ''; }
  }, [latex]);

  if (!tool) {
    return (
      <div className="grid gap-2.5 sm:grid-cols-2">
        {TOOLS.map(({ id, label, note, icon: Icon, tint }) => (
          <button key={id} type="button" onClick={() => setTool(id)} className={`${card} flex items-start gap-3 p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-md`}>
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${tint} text-white shadow-md`}><Icon className="h-5 w-5" /></span>
            <span className="min-w-0"><span className="block text-sm font-semibold text-zinc-900 dark:text-white">{label}</span>
              <span className="mt-0.5 block text-xs leading-snug text-zinc-600 dark:text-zinc-400">{note}</span></span>
          </button>
        ))}
        {/* A card that shows where to get the key, not a fold-out with a text
            link ("redirect clear visible ho", owner 2026-11-24). */}
        <section className="relative overflow-hidden rounded-2xl border border-indigo-400/40 bg-gradient-to-br from-indigo-600/15 via-violet-600/10 to-cyan-500/10 p-4 shadow-lg shadow-indigo-900/20 sm:col-span-2 dark:border-indigo-500/30">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-violet-500/20 blur-3xl" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-900/40"><KeyRound className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">Your own OpenAlex key
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Free</span>
                <span className="rounded-full border border-zinc-400/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Optional</span></p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">Without a key, paper searches share a small daily allowance with everyone on your connection. With one, the allowance is yours. The key stays on this device.</p>
            </div>
            <a href="https://openalex.org/settings/api" target="_blank" rel="noopener noreferrer"
              className="group inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-indigo-900/40 ring-1 ring-white/20 transition hover:-translate-y-0.5 hover:from-indigo-400 hover:to-violet-500">
              Get free key <ExternalLink className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </a>
          </div>
          <ol className="relative mt-3 grid gap-1.5 text-[11px] text-zinc-600 sm:grid-cols-3 dark:text-zinc-400">
            <li><b className="text-indigo-600 dark:text-indigo-300">1.</b> Open the page and sign in (free)</li>
            <li><b className="text-indigo-600 dark:text-indigo-300">2.</b> Copy the API key shown there</li>
            <li><b className="text-indigo-600 dark:text-indigo-300">3.</b> Paste it below and press Save</li>
          </ol>
          <div className="relative mt-3 flex gap-2"><input className={input} value={oaKey} onChange={(e) => setOaKey(e.target.value.trim())} placeholder="Paste your OpenAlex key" aria-label="OpenAlex key" />
            <button type="button" className={primary} onClick={() => { try { if (oaKey) localStorage.setItem(S.OPENALEX_KEY, oaKey); else localStorage.removeItem(S.OPENALEX_KEY); } catch { /* private */ } setCopied('key'); setTimeout(() => setCopied(''), 1500); }}>{copied === 'key' ? <><Check className="h-4 w-4" /> Saved</> : 'Save'}</button></div>
        </section>
      </div>
    );
  }

  const back = <button type="button" className={ghost} onClick={() => { setTool(''); setMapPaper(null); }}><ArrowLeft className="h-3.5 w-3.5" /> All tools</button>;

  return (
    <div className="space-y-3">
      {back}

      {tool === 'map' && <>
        {!mapPaper && <form className={`${card} flex gap-2 p-3`} onSubmit={(e) => { e.preventDefault(); if (mapQuery.trim()) run(async (onStep) => {
          const found = /^10\.\d{4,}\//.test(mapQuery.trim()) ? await S.byDoi(mapQuery.trim()) : (await S.search(mapQuery.trim(), { per: 1, sort: 'cited' })).papers[0];
          if (!found) throw new Error('No paper found. Try its exact title or DOI.');
          setMapPaper(found);
        }, 'Finding the paper'); }}>
          <input className={input} value={mapQuery} onChange={(e) => setMapQuery(e.target.value)} placeholder="A paper's title or DOI" aria-label="Paper to map" />
          <button type="submit" className={primary} disabled={!mapQuery.trim() || !!step}><Network className="h-4 w-4" /></button>
        </form>}
        {mapPaper && <p className="text-sm text-zinc-700 dark:text-zinc-300">Map of <b>{mapPaper.title}</b> ({mapPaper.year})</p>}
        {map && <>
          <MapView map={map} onOpen={onOpenPaper} />
          <p className="text-xs text-zinc-500">{map.nodes.length} papers · {map.edges.length} citation links between them, from OpenAlex.</p>
        </>}
      </>}

      {tool === 'journal' && <>
        <div className={`${card} space-y-2 p-3`}>
          <textarea className={`${input} min-h-[140px]`} value={abstract} onChange={(e) => setAbstract(e.target.value)} placeholder="Paste your title and abstract" aria-label="Abstract" />
          <button type="button" className={primary} disabled={abstract.trim().length < 80 || !!step} onClick={() => run(async (onStep) => setVenues(await S.journalFinder(abstract, { onStep })), 'Finding journals')}><BookOpen className="h-3.5 w-3.5" /> Find journals</button>
          {abstract.trim().length > 0 && abstract.trim().length < 80 && <p className="text-xs text-zinc-500">A few sentences more, so the match is meaningful.</p>}
        </div>
        {venues && <>
          <p className="text-xs text-zinc-500">From {venues.papersSearched} similar papers published in the last 8 years.</p>
          {!venues.venues.length && <p className={`${card} p-3 text-sm`}>No journals stood out. Try a fuller abstract.</p>}
          {venues.venues.map((v, i) => (
            <article key={v.id} className={`${card} p-3.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="text-[11px] text-zinc-500">#{i + 1} · {v.type === 'conference' ? 'Conference' : 'Journal'}{v.publisher ? ` · ${v.publisher}` : ''}</p>
                  <h3 className="text-[15px] font-semibold leading-snug text-zinc-900 dark:text-white">{v.name}</h3></div>
                <span className="shrink-0 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">{v.matches} similar</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[['h-index', v.hIndex ?? '—'], ['2-yr citations / paper', v.meanCitedness != null ? v.meanCitedness.toFixed(2) : '—'],
                  ['Open access', v.open ? (v.doaj ? 'Yes (DOAJ)' : 'Yes') : 'No'], ['Fee (APC)', v.apc != null ? `$${v.apc.toLocaleString()}` : 'not listed']].map(([k, val]) => (
                  <div key={k} className="min-w-0 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/60"><dt className="truncate text-[10px] text-zinc-500">{k}</dt><dd className="truncate text-sm font-semibold">{val}</dd></div>))}
              </dl>
              <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Similar papers there: {v.examples.map((e) => `“${e.title}” (${e.year})`).join('; ')}</p>
              {v.homepage && <a className={`${ghost} mt-2`} href={v.homepage} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Journal site</a>}
            </article>
          ))}
        </>}
      </>}

      {tool === 'diagram' && <>
        <div className={`${card} space-y-2 p-3`}>
          <textarea className={`${input} min-h-[140px]`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a method, a process or a system description" aria-label="Text for the diagram" />
          <div className="flex flex-wrap gap-1.5">{Object.entries(S.DIAGRAM_KINDS).map(([id, k]) => <button key={id} type="button" className={kind === id ? primary : ghost} onClick={() => setKind(id)}>{k.label}</button>)}</div>
          <button type="button" className={primary} disabled={!text.trim() || !!step} onClick={() => run(async (onStep) => setDiagram(await S.textToDiagram(text, kind, { onStep })), 'Drawing')}><Sparkles className="h-3.5 w-3.5" /> Make diagram</button>
        </div>
        {diagram && <div className={`${card} space-y-2 p-3`}>
          <div className="overflow-hidden rounded-xl bg-white p-2 dark:bg-zinc-950"><MermaidDiagram code={diagram} /></div>
          <details><summary className="cursor-pointer text-xs font-semibold text-indigo-600 dark:text-indigo-400">Edit the diagram code</summary>
            <textarea className={`${input} mt-2 min-h-[140px] font-mono text-xs`} value={diagram} onChange={(e) => setDiagram(e.target.value)} aria-label="Diagram code" /></details>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={ghost} onClick={() => run(async () => { const png = await mermaidPng(diagram); if (png) await saveBlob(png, 'SMARAN diagram.png'); }, 'Saving')}><Download className="h-3.5 w-3.5" /> PNG</button>
            <button type="button" className={ghost} onClick={() => copy('code', diagram)}>{copied === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy code</button>
            <button type="button" className={ghost} onClick={() => toDoc('Diagram', `Figure: ${S.DIAGRAM_KINDS[kind].label}\n\n\`\`\`mermaid\n${diagram}\n\`\`\``)}><FileText className="h-3.5 w-3.5" /> To document</button>
          </div>
        </div>}
      </>}

      {tool === 'chart' && <>
        <div className={`${card} space-y-2 p-3`}>
          <button type="button" className={primary} onClick={() => fileRef.current?.click()}><FileUp className="h-3.5 w-3.5" /> Choose Excel or CSV</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => {
            const t = await S.readTable(f); setTable({ ...t, name: f.name });
            const firstText = t.columns.find((c, i) => t.rows.some((r) => typeof r[i] === 'string')) || t.columns[0];
            setChartOpts({ x: firstText, y: '', agg: 'count', type: 'bar' });
          }, 'Reading the file'); }} />
          {table && <>
            <p className="text-xs text-zinc-500">{table.name} · sheet {table.sheet} · {table.rows.length.toLocaleString()} rows</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="text-[11px] text-zinc-500">Group by<select className={input} value={chartOpts.x} onChange={(e) => setChartOpts({ ...chartOpts, x: e.target.value })}>{table.columns.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="text-[11px] text-zinc-500">Measure<select className={input} value={chartOpts.agg} onChange={(e) => setChartOpts({ ...chartOpts, agg: e.target.value, y: e.target.value === 'count' ? '' : (chartOpts.y || numberCols[0] || '') })}>
                <option value="count">Count of rows</option><option value="sum">Total</option><option value="avg">Average</option><option value="min">Minimum</option><option value="max">Maximum</option></select></label>
              <label className="text-[11px] text-zinc-500">Of column<select className={input} value={chartOpts.y} disabled={chartOpts.agg === 'count'} onChange={(e) => setChartOpts({ ...chartOpts, y: e.target.value })}><option value="">—</option>{numberCols.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="text-[11px] text-zinc-500">Chart<select className={input} value={chartOpts.type} onChange={(e) => setChartOpts({ ...chartOpts, type: e.target.value })}><option value="bar">Bar</option><option value="line">Line</option><option value="pie">Pie</option></select></label>
            </div>
          </>}
        </div>
        {chart && <div className={`${card} p-2`}><ArtifactRenderer key={JSON.stringify(chartOpts)} data={chart} />
          <p className="px-2 pb-2 text-xs text-zinc-500">Computed from all {table.rows.length.toLocaleString()} rows of {table.name} - not estimated.</p>
          <div className="px-2 pb-2"><button type="button" className={ghost} onClick={() => toDoc(chart.title, `Table: ${chart.title}\n\n| ${chartOpts.x} | ${chart.datasets[0].label} |\n| --- | --- |\n${chart.labels.map((l, i) => `| ${l} | ${chart.datasets[0].data[i]} |`).join('\n')}`)}><FileText className="h-3.5 w-3.5" /> Table to document</button></div>
        </div>}
      </>}

      {tool === 'pdfs' && <>
        <div className={`${card} space-y-2 p-3`}>
          <button type="button" className={primary} disabled={!!step} onClick={() => pdfRef.current?.click()}><FileUp className="h-3.5 w-3.5" /> Add PDFs</button>
          <input ref={pdfRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) run(async (onStep) => {
            const added = [];
            for (const [i, f] of files.entries()) { onStep(`Reading ${f.name}`, Math.round((100 * i) / files.length)); added.push({ name: f.name, pages: await S.pdfPages({ file: f }) }); }
            setDocs((d) => [...d, ...added]);
          }, 'Reading PDFs'); }} />
          {!!docs.length && <div className="flex flex-wrap gap-1.5">{docs.map((d) => <span key={d.name} className="inline-flex max-w-full items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs dark:bg-zinc-800">
            <FileText className="h-3 w-3 shrink-0" /><span className="truncate">{d.name}</span><span className="text-zinc-500">{d.pages.length} p.</span>
            <button type="button" onClick={() => setDocs((all) => all.filter((x) => x !== d))} aria-label={`Remove ${d.name}`}><X className="h-3 w-3" /></button></span>)}</div>}
        </div>
        {chat.map((m, i) => <div key={i} className="space-y-1.5">
          <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3 py-2 text-sm text-white">{m.q}</div>
          <div className={`${card} whitespace-pre-wrap break-words p-3 text-sm leading-relaxed`}>{m.a || <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />}</div></div>)}
        {!!docs.length && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const q = question.trim(); if (!q) return; setQuestion(''); run(async () => {
          const history = chat.flatMap((m) => [{ role: 'user', content: m.q }, { role: 'assistant', content: m.a }]);
          setChat((c) => [...c, { q, a: '' }]);
          const a = await S.askLibrary(docs, q, history, { onToken: (t) => setChat((c) => c.map((m, k) => (k === c.length - 1 ? { ...m, a: String(t) } : m))) });
          setChat((c) => c.map((m, k) => (k === c.length - 1 ? { ...m, a } : m)));
        }, 'Reading your PDFs'); }}>
          <input className={input} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask across all these PDFs…" aria-label="Question" />
          <button type="submit" className={primary} disabled={!question.trim() || !!step} aria-label="Ask"><Send className="h-4 w-4" /></button>
        </form>}
      </>}

      {tool === 'equation' && <>
        <div className={`${card} space-y-2 p-3`}>
          <textarea className={`${input} min-h-[90px] font-mono`} value={math} onChange={(e) => setMath(e.target.value)} placeholder="e.g. integral of x squared from 0 to 1, or \frac{a}{b}" aria-label="Equation" />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={primary} disabled={!math.trim() || !!step} onClick={() => run(async () => setLatex(await S.toLatex(math)), 'Writing LaTeX')}><Sparkles className="h-3.5 w-3.5" /> Convert</button>
            <button type="button" className={ghost} disabled={!math.trim()} onClick={() => setLatex(math.trim())}>It is already LaTeX</button>
            <button type="button" className={ghost} disabled={!!step} onClick={() => photoRef.current?.click()}><Camera className="h-3.5 w-3.5" /> From a photo</button>
            <input ref={photoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => { const l = await S.latexFromImage(f); setLatex(l); setMath(l); }, 'Reading the equation'); }} />
          </div>
        </div>
        {latex && <div className={`${card} space-y-2 p-3`}>
          <div className="overflow-x-auto rounded-xl bg-zinc-50 px-3 py-4 dark:bg-zinc-800/60" dangerouslySetInnerHTML={{ __html: latexHtml }} />
          <input className={`${input} font-mono text-xs`} value={latex} onChange={(e) => setLatex(e.target.value)} aria-label="LaTeX" />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={ghost} onClick={() => copy('latex', latex)}>{copied === 'latex' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy LaTeX</button>
            <button type="button" className={ghost} onClick={() => {
              // MathML: Word pastes it as a real, editable equation.
              const mml = katex.renderToString(latex, { output: 'mathml', throwOnError: false }).replace(/^<span[^>]*>|<\/span>$/g, '');
              copy('word', mml.replace(/<annotation[\s\S]*?<\/annotation>/, ''));
            }}>{copied === 'word' ? <Check className="h-3.5 w-3.5" /> : <GitFork className="h-3.5 w-3.5" />} Copy for Word</button>
            <button type="button" className={ghost} onClick={() => toDoc('Equation', `$$${latex}$$`)}><FileText className="h-3.5 w-3.5" /> To document</button>
          </div>
        </div>}
      </>}

      {tool === 'refcheck' && <>
        <div className={`${card} space-y-2 p-3`}>
          <p className="text-sm text-zinc-700 dark:text-zinc-300">Checks every reference in your References library against the published record: does it exist, do the title and year match the DOI, and has it been retracted?</p>
          <button type="button" className={primary} disabled={!!step} onClick={() => run(async (onStep) => {
            const refs = await pagesApi('/references');
            const list = Array.isArray(refs) ? refs : refs.references || [];
            if (!list.length) throw new Error('Your References library is empty. Add references from Research (Save) or the document References tab.');
            setRefResults(await S.checkReferences(list, { onStep }));
          }, 'Checking references')}><ShieldCheck className="h-3.5 w-3.5" /> Check my references</button>
        </div>
        {refResults && <>
          <p className="text-xs text-zinc-500">{refResults.filter((r) => r.status === 'ok').length} of {refResults.length} verified · {refResults.filter((r) => r.status === 'retracted').length} retracted · {refResults.filter((r) => r.status === 'not-found').length} not found · {refResults.filter((r) => r.status === 'mismatch').length} with different details</p>
          {[...refResults].sort((a, b) => ['retracted', 'not-found', 'mismatch', 'ok'].indexOf(a.status) - ['retracted', 'not-found', 'mismatch', 'ok'].indexOf(b.status)).map((r, i) => (
            <article key={i} className={`${card} p-3`}>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${REF_STATUS[r.status][0]}`}>{REF_STATUS[r.status][1]}</span>
              <p className="mt-1.5 text-sm font-semibold leading-snug text-zinc-900 dark:text-white">{r.ref.title || '(no title)'}</p>
              <p className="text-xs text-zinc-500">{(r.ref.authors || []).slice(0, 3).map((a) => a.family).join(', ')} {r.ref.year ? `(${r.ref.year})` : ''} {r.ref.doi ? `· DOI ${r.ref.doi}` : ''}</p>
              {r.note && <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-300">{r.note}</p>}
              {r.found?.doi && <a className={`${ghost} mt-2`} href={`https://doi.org/${r.found.doi}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Published record</a>}
            </article>))}
        </>}
      </>}

      {tool === 'author' && <>
        <form className={`${card} flex gap-2 p-3`} onSubmit={(e) => { e.preventDefault(); if (authorName.trim()) run(async () => { setProfile(null); setAuthors(await S.findAuthors(authorName.trim())); }, 'Finding researchers'); }}>
          <input className={input} value={authorName} onChange={(e) => setAuthorName(e.target.value)} placeholder="A researcher's name" aria-label="Researcher's name" />
          <button type="submit" className={primary} disabled={!authorName.trim() || !!step}><UserRound className="h-4 w-4" /></button>
        </form>
        {authors && !profile && (authors.length ? authors.map((a) => (
          <button key={a.id} type="button" onClick={() => run(async () => setProfile(await S.authorProfile(a)), 'Reading the profile')} className={`${card} block w-full p-3 text-left hover:shadow-md`}>
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">{a.name}</p>
            <p className="truncate text-xs text-zinc-500">{a.institution || 'No affiliation recorded'}{a.country ? ` · ${a.country}` : ''}</p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">h-index {a.hIndex ?? '—'} · {(a.works || 0).toLocaleString()} works · {(a.cited || 0).toLocaleString()} citations{a.topics.length ? ` · ${a.topics.slice(0, 2).join(', ')}` : ''}</p>
          </button>)) : <p className={`${card} p-3 text-sm`}>No researcher found with that name.</p>)}
        {profile && <div className="space-y-2">
          <div className={`${card} p-4`}>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-white">{profile.name}</h3>
            <p className="text-xs text-zinc-500">{profile.institutions.slice(0, 3).join(' · ') || 'No affiliation recorded'}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[['h-index', profile.hIndex ?? '—'], ['i10-index', profile.i10 ?? '—'], ['Works', (profile.works || 0).toLocaleString()], ['Citations', (profile.cited || 0).toLocaleString()]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/60"><dt className="text-[10px] text-zinc-500">{k}</dt><dd className="text-base font-bold">{v}</dd></div>))}
            </dl>
            {!!profile.perYear.length && <div className="mt-3"><ArtifactRenderer data={{ type: 'bar', title: 'Citations per year', labels: profile.perYear.map((y) => String(y.year)), datasets: [{ label: 'Citations', data: profile.perYear.map((y) => y.cited) }] }} /></div>}
            {profile.orcid && <a className={`${ghost} mt-2`} href={profile.orcid} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5" /> ORCID</a>}
          </div>
          <h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">Most cited</h4>
          {profile.topCited.map((p) => <button key={p.id} type="button" onClick={() => onOpenPaper(p)} className={`${card} block w-full p-3 text-left`}><p className="text-sm font-semibold leading-snug">{p.title}</p><p className="text-xs text-zinc-500">{p.year} · {p.cited.toLocaleString()} citations · {p.venue}</p></button>)}
          <h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">Latest</h4>
          {profile.latest.map((p) => <button key={p.id} type="button" onClick={() => onOpenPaper(p)} className={`${card} block w-full p-3 text-left`}><p className="text-sm font-semibold leading-snug">{p.title}</p><p className="text-xs text-zinc-500">{p.year} · {p.venue}</p></button>)}
          <button type="button" className={ghost} onClick={() => setProfile(null)}><ArrowLeft className="h-3.5 w-3.5" /> Other people with this name</button>
        </div>}
      </>}

      {tool === 'submit' && <>
        <div className={`${card} space-y-2 p-3`}>
          <button type="button" className={ghost} onClick={() => run(async () => { const all = await pagesApi(''); setPages((Array.isArray(all) ? all : all.pages || []).filter((p) => p.kind !== 'sheet' && p.kind !== 'deck')); }, 'Loading your documents')}><FileText className="h-3.5 w-3.5" /> Pick a document from the Office Suite</button>
          {pages && <select className={input} value={subPage} onChange={(e) => { setSubPage(e.target.value); run(async () => { const p = await pagesApi(`/${e.target.value}`); setSubText(p.content || ''); }, 'Opening'); }} aria-label="Document">
            <option value="">Choose…</option>{pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select>}
          <textarea className={`${input} min-h-[120px] text-xs`} value={subText} onChange={(e) => setSubText(e.target.value)} placeholder="…or paste the paper (Markdown or plain text)" aria-label="Paper text" />
          <label className="block text-[11px] text-zinc-500">Paper type<select className={input} value={paperType} onChange={(e) => setPaperType(e.target.value)}>
            <option value="article">Research article (Abstract, Introduction, Methods, Results, Conclusion)</option>
            <option value="review">Review (Abstract, Introduction, Conclusion)</option>
            <option value="short">Short paper / letter (Abstract, Introduction, Conclusion)</option></select></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-zinc-500">Word limit (blank = none)<input className={input} inputMode="numeric" value={limits.words} onChange={(e) => setLimits({ ...limits, words: e.target.value.replace(/\D/g, '') })} /></label>
            <label className="text-[11px] text-zinc-500">Abstract limit<input className={input} inputMode="numeric" value={limits.abstract} onChange={(e) => setLimits({ ...limits, abstract: e.target.value.replace(/\D/g, '') })} /></label>
          </div>
          <button type="button" className={primary} disabled={!subText.trim() || !!step} onClick={() => run(async (onStep) => {
            const refsRaw = await pagesApi('/references').catch(() => []);
            const refs = Array.isArray(refsRaw) ? refsRaw : refsRaw.references || [];
            const items = S.submissionCheck(subText, { wordLimit: Number(limits.words) || 0, abstractLimit: Number(limits.abstract) || 0, refs, needs: paperType === 'article' ? ['abstract', 'introduction', 'methods', 'results', 'conclusion'] : ['abstract', 'introduction', 'conclusion'] });
            const citedKeys = new Set([...subText.matchAll(/\[@([\w:.-]+)/g)].map((m) => m[1]));
            const used = refs.filter((r) => citedKeys.has(r.key));
            if (used.length) {
              const checked = await S.checkReferences(used, { onStep });
              const bad = checked.filter((c) => c.status !== 'ok');
              items.push({ level: bad.some((b) => b.status === 'retracted' || b.status === 'not-found') ? 'fail' : bad.length ? 'warn' : 'pass', item: 'References verified',
                detail: bad.length ? bad.map((b) => `${REF_STATUS[b.status][1]}: ${b.ref.title}`).join('; ') : `All ${used.length} cited references exist and none is retracted.` });
            }
            setSubResult(items);
          }, 'Checking the paper')}><ClipboardCheck className="h-3.5 w-3.5" /> Check it</button>
        </div>
        {subResult && <>
          <p className="text-xs text-zinc-500">{subResult.filter((r) => r.level === 'fail').length} to fix · {subResult.filter((r) => r.level === 'warn').length} to check · {subResult.filter((r) => r.level === 'pass').length} fine</p>
          {[...subResult].sort((a, b) => ['fail', 'warn', 'info', 'pass'].indexOf(a.level) - ['fail', 'warn', 'info', 'pass'].indexOf(b.level)).map((r, i) => (
            <div key={i} className={`${card} flex items-start gap-2 p-3`}>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${LEVEL[r.level][0]}`}>{LEVEL[r.level][1]}</span>
              <div className="min-w-0"><p className="text-sm font-semibold text-zinc-900 dark:text-white">{r.item}</p><p className="break-words text-xs text-zinc-600 dark:text-zinc-400">{r.detail}</p></div>
            </div>))}
        </>}
      </>}
    </div>
  );
}
