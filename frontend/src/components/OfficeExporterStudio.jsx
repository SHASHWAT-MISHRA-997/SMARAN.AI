import React, { useEffect, useMemo, useState } from 'react';
import { MEDIA_LINE, cleanText } from '../utils/officeMedia';
import MermaidDiagram from './MermaidDiagram';
import { isVisualNote } from '../utils/deckTidy';
import {
  CheckCircle2, Download, ExternalLink, FileSpreadsheet, FileText,
  Layers, Loader2, Presentation, Sparkles,
} from 'lucide-react';
import { exportPage, pagesApi } from '../utils/pagesApi';
import { isNativeApp, loadLink } from '../utils/hostLink';

const FORMAT_META = {
  powerpoint: {
    id: 'powerpoint',
    ext: 'pptx',
    label: 'PowerPoint Deck (.pptx)',
    shortLabel: 'PowerPoint',
    accent: 'text-orange-500 dark:text-orange-400',
    badge: 'bg-orange-500/15 text-orange-600 dark:text-orange-300 border-orange-500/30',
    btn: 'bg-orange-600 hover:bg-orange-500',
    icon: Presentation,
    hint: 'Start each slide with "# Slide Title" and list points with "- Bullet". Live widescreen preview updates as you type.',
  },
  excel: {
    id: 'excel',
    ext: 'xlsx',
    label: 'Excel Workbook (.xlsx)',
    shortLabel: 'Excel',
    accent: 'text-emerald-600 dark:text-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    btn: 'bg-emerald-600 hover:bg-emerald-500',
    icon: FileSpreadsheet,
    hint: 'Enter comma-separated rows. The first row becomes styled bold column headers inside the exported .xlsx sheet.',
  },
  word: {
    id: 'word',
    ext: 'docx',
    label: 'Word Brief (.docx)',
    shortLabel: 'Word',
    accent: 'text-sky-600 dark:text-sky-400',
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    btn: 'bg-sky-600 hover:bg-sky-500',
    icon: FileText,
    hint: 'Use "# Section Title" for formatted Word headings and plain lines or "- Bullets" for crisp paragraphs.',
  },
};

/* A slide's picture/GIF/video line and its credit are not bullet points:
   they are shown beside the words and embedded in the .pptx (utils/officeMedia.js). */
function slideFrom(title, lines) {
  let media = null;
  let credit = '';
  let diagram = '';
  let fence = null;
  const bullets = [];
  for (const line of lines) {
    if (fence) { if (line.startsWith('```')) { if (/mermaid/i.test(fence.lang) && !diagram) diagram = fence.lines.join('\n'); fence = null; } else fence.lines.push(line); continue; }
    if (line.startsWith('```')) { fence = { lang: line.slice(3).trim(), lines: [] }; continue; }
    const m = MEDIA_LINE.exec(line);
    if (m) { if (!media && /^https?:/.test(m[3].trim())) media = { kind: m[1].toLowerCase(), what: m[2].trim(), url: m[3].trim() }; continue; }
    if (/^source:/i.test(line)) { credit = line.replace(/^source:\s*/i, ''); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line) || /^\|?\s*:?-{3,}/.test(line)) continue;
    if (isVisualNote(line)) continue;
    const text = cleanText(line);
    if (text) bullets.push(text);
  }
  return { title: cleanText(title) || 'Slide', bullets, media: diagram ? null : media, credit, diagram };
}

function parseSlides(raw, fallbackTitle) {
  const clean = (raw || '').trim();
  if (!clean) return [{ title: fallbackTitle || 'Untitled Slide', bullets: [] }];
  if (/^#\s+/m.test(clean)) {
    const blocks = clean.split(/\n(?=#\s+)/).map((b) => b.trim()).filter(Boolean);
    return blocks.map((blk) => {
      // Diagram lines keep their indentation; everything else is trimmed.
      const lines = blk.split('\n').map((l) => (l.trim().startsWith('```') ? l.trim() : l.replace(/\s+$/, ''))).filter((l) => l.trim());
      return slideFrom((lines[0] || '').replace(/^#+\s*/, '').trim(), lines.slice(1).map((l) => (/^\s/.test(l) ? l : l.trim())));
    });
  }
  return clean.split(/\n{2,}/).filter(Boolean).map((blk) => {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    return slideFrom(lines[0] || 'Slide', lines.slice(1));
  });
}

function parseTable(raw) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const input = (raw || '').replace(/\r\n?/g, '\n') + '\n';
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === '"' && quoted && input[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (char === '"' && (quoted || !field.trim())) {
      quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\n')) {
      row.push(field.trim());
      field = '';
      if (char === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else {
      field += char;
    }
  }
  if (!rows.length) return { headers: ['Column A', 'Column B'], body: [] };
  return { headers: rows[0], body: rows.slice(1) };
}

function colLetter(idx) {
  let n = idx + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

/** Interactive split-pane workbench for local .pptx, .xlsx, and .docx generation with live visual preview. */
export default function OfficeExporterStudio({
  officeKind,
  officeTitle,
  setOfficeTitle,
  officeContent,
  setOfficeContent,
  officeOut,
  setOfficeOut,
  onNavigate,
  onError,
  onLocalSave,
}) {
  const [busy, setBusy] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [pane, setPane] = useState(() => (String(officeContent || '').trim() ? 'preview' : 'edit'));   // phone only
  const [lastCreatedId, setLastCreatedId] = useState('');

  const meta = FORMAT_META[officeKind] || FORMAT_META.powerpoint;
  const ActiveIcon = meta.icon;

  const effectiveTitle = officeTitle.trim() || 'Untitled';
  const effectiveContent = officeContent.trim();

  const slides = useMemo(() => parseSlides(effectiveContent, effectiveTitle), [effectiveContent, effectiveTitle]);
  const table = useMemo(() => parseTable(effectiveContent), [effectiveContent]);
  const safeSlideIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeSlideIdx] || { title: effectiveTitle, bullets: [] };

  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(null);      // { stage, percent, started }
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!generating) return undefined;
    const timer = setInterval(() => {
      setTick((n) => n + 1);
      // The computer's draft has no word count to follow: an estimate that
      // creeps toward 90 % over about a minute, then waits for the answer.
      setProgress((p) => (p && p.estimated ? { ...p, percent: Math.min(90, Math.round(90 * (1 - Math.exp(-(Date.now() - p.started) / 45000)))) } : p));
    }, 1000);
    return () => clearInterval(timer);
  }, [generating]);
  const phoneOnly = isNativeApp() && !loadLink()?.url;

  const generate = async () => {
    if (effectiveContent && !window.confirm('Replace the current draft with a new AI draft?')) return;
    setGenerating(true);
    setProgress(phoneOnly ? { stage: 'Starting', percent: 0, started: Date.now() }
      : { stage: 'Writing with AI', percent: 2, started: Date.now(), estimated: true });
    onError?.('');
    try {
      const { content } = phoneOnly ? { content: await (await import('../utils/phoneOffice')).draftOnPhone(officeKind, prompt.trim(),
        (next) => setProgress((p) => ({ ...p, ...next, percent: Math.max(p?.percent || 0, next.percent) }))) }
        : await pagesApi('/studio-draft', {
        method: 'POST',
        body: JSON.stringify({ format: officeKind, prompt: prompt.trim() }),
      });
      setOfficeContent(content);
      // The file's name is what it is about, not the request typed for it.
      if (!officeTitle.trim()) {
        const { subjectOf } = await import('../utils/officeMedia');
        setOfficeTitle((subjectOf(prompt) || prompt).trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 80));
      }
      setOfficeOut('');
      setActiveSlideIdx(0);
      setPane('preview');
    } catch (error) {
      onError?.(error.message);
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setOfficeOut('');
    onError?.('');
    try {
      const title = effectiveTitle;
      if (phoneOnly) {
        const result = await (await import('../utils/phoneOffice')).exportOnPhone(officeKind, title, effectiveContent, slides, table);
        if (result?.saved === false) throw new Error('The phone could not save the export.');
        onLocalSave?.({ title, content: effectiveContent, format: officeKind });
        setOfficeOut(`Exported ${title}.${meta.ext} to Downloads`);
        return;
      }
      let kind = 'page';
      let content = '';
      if (officeKind === 'excel') {
        kind = 'sheet';
        const rows = [table.headers, ...table.body];
        const cells = {};
        rows.forEach((row, rIdx) => {
          row.forEach((val, cIdx) => {
            cells[`${colLetter(cIdx)}${rIdx + 1}`] = val;
          });
        });
        content = JSON.stringify({
          cells,
          values: cells,
          cols: rows.reduce((width, row) => Math.max(width, row.length), 8),
          rows: Math.max(50, rows.length + 5),
          charts: [],
        });
      } else if (officeKind === 'powerpoint') {
        content = slides.map((s) => `# ${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}`.trim()).join('\n\n');
      } else {
        content = effectiveContent;
      }
      const created = await pagesApi('', {
        method: 'POST',
        body: JSON.stringify({ title, kind, content }),
      });
      setLastCreatedId(created.id);
      const dlMsg = await exportPage(created.id, meta.ext);
      setOfficeOut(`Exported ${title}.${meta.ext} (${dlMsg})`);
    } catch (err) {
      onError?.(err.message || `Could not export .${meta.ext} file.`);
    } finally {
      setBusy(false);
    }
  };

  const openInPages = async () => {
    if (lastCreatedId) {
      try { sessionStorage.setItem('sm_pages_open_id', lastCreatedId); } catch {}
    }
    onNavigate?.('pages');
  };

  return (
    <div className="space-y-5">
      {/* On a phone the editor and the preview take turns, as in the Google
          Docs / Slides apps: the preview sat under the prompt, the title and a
          tall text box, so it took a long scroll to see (owner, 2026-11-22). */}
      <div role="tablist" aria-label="Show" className="flex gap-1 rounded-full bg-zinc-200/70 p-1 dark:bg-zinc-800/70 lg:hidden">
        {[['preview', 'Preview'], ['edit', 'Edit']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pane === id} onClick={() => setPane(id)}
            className={`min-h-10 flex-1 rounded-full text-sm font-bold ${pane === id ? 'bg-white text-zinc-900 shadow dark:bg-zinc-950 dark:text-white' : 'text-zinc-600 dark:text-zinc-300'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className={`${pane === 'edit' ? 'block' : 'hidden'} space-y-3 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 lg:block`}>
        <label className="block font-semibold" htmlFor={`office-prompt-${officeKind}`}>Describe what to create</label>
        <textarea id={`office-prompt-${officeKind}`} rows={3} maxLength={4000}
          className="w-full rounded-xl border border-zinc-500/40 bg-transparent p-3"
          placeholder="Include the purpose, audience, and details to use."
          value={prompt} onChange={event => setPrompt(event.target.value)} />
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={generate} disabled={!prompt.trim() || generating || busy}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
            {generating ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {generating ? `Generating… ${progress?.percent ?? 0}%` : 'Generate with AI'}
          </button>
          {onNavigate && <button type="button" className="rounded-xl border border-zinc-500/40 px-4 py-2"
            onClick={() => onNavigate('pages')}>Open document library</button>}
        </div>
        {generating && progress && (
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} aria-label="Making the draft" className="space-y-1.5">
            <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all duration-500" style={{ width: `${Math.max(3, progress.percent)}%` }} />
            </div>
            <p className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
              <span>{progress.stage}…{progress.estimated ? ' (about)' : ''}</span>
              <span>{progress.percent}% · {Math.round((Date.now() - progress.started) / 1000)} s</span>
            </p>
          </div>
        )}
      </div>

      {/* Split Editor & Live Visual Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Structured Authoring */}
        <div className={`${pane === 'edit' ? 'flex' : 'hidden'} min-w-0 lg:col-span-5 space-y-3 flex-col lg:flex`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${meta.badge}`}>
              <ActiveIcon className="w-3 h-3" /> {meta.label}
            </span>
            <button
              type="button"
              onClick={() => { setOfficeTitle(''); setOfficeContent(''); setOfficeOut(''); }}
              className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
            >
              Reset
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Document / File Title</label>
            <input
              value={officeTitle}
              onChange={(e) => setOfficeTitle(e.target.value)}
              placeholder="Enter a title"
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1.5 flex-1 flex flex-col">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                {officeKind === 'excel' ? 'Spreadsheet Rows (CSV)' : officeKind === 'powerpoint' ? 'Slides & Bullet Content' : 'Sections & Paragraphs'}
              </label>
              <span className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400">
                {officeKind === 'excel'
                  ? `${table.body.length + 1} rows × ${table.headers.length} cols`
                  : officeKind === 'powerpoint'
                    ? `${slides.length} slide${slides.length === 1 ? '' : 's'}`
                    : `${effectiveContent.split(/\s+/).filter(Boolean).length} words`}
              </span>
            </div>
            <textarea
              rows={11}
              value={officeContent}
              onChange={(e) => setOfficeContent(e.target.value)}
              placeholder={meta.hint}
              className="w-full flex-1 rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-3.5 text-xs font-mono leading-relaxed outline-none focus:border-indigo-500 resize-y"
            />
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{meta.hint}</p>
          </div>
        </div>

        {/* Right: Ultrarealistic Visual Document Preview */}
        <div className={`${pane === 'preview' ? 'flex' : 'hidden'} lg:col-span-7 flex-col space-y-3 lg:flex`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-400" /> Live {meta.shortLabel} Preview
            </span>
            {officeKind === 'powerpoint' && (
              <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                Slide {safeSlideIdx + 1} of {slides.length}
              </span>
            )}
          </div>

          {/* 16:9 Slide Deck Canvas */}
          {officeKind === 'powerpoint' && (
            <div className="space-y-3">
              <div className="min-h-[13rem] sm:min-h-0 sm:aspect-video w-full rounded-2xl border border-zinc-700/60 bg-gradient-to-br from-[#131728] via-[#181c33] to-[#0f1320] text-white p-4 sm:p-8 flex flex-col justify-between gap-3 shadow-xl relative overflow-hidden">
                <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-orange-500/15 blur-2xl pointer-events-none" />
                <div className="absolute -left-12 -bottom-12 w-48 h-48 rounded-full bg-indigo-500/15 blur-2xl pointer-events-none" />
                <div className="relative space-y-4">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-orange-300/90 font-bold">
                    <span>{effectiveTitle}</span>
                    <span>0{safeSlideIdx + 1}</span>
                  </div>
                  <h3 className="text-lg sm:text-2xl font-black tracking-tight text-white break-words">
                    {currentSlide.title}
                  </h3>
                  <div className={currentSlide.media || currentSlide.diagram ? 'grid gap-3 sm:grid-cols-5' : ''}>
                    <ul className={`space-y-2.5 pt-2 ${currentSlide.media || currentSlide.diagram ? 'sm:col-span-3' : ''}`}>
                      {(currentSlide.bullets.length ? currentSlide.bullets : ['Executive insight & structured summary points']).map((b, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-zinc-200 leading-relaxed">
                          <span className="mt-1.5 w-2 h-2 rounded-full bg-orange-400 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                    {currentSlide.diagram && (
                      <div className="sm:col-span-2 overflow-hidden rounded-xl bg-white p-2">
                        <MermaidDiagram code={currentSlide.diagram} dark={false} className="[&_svg]:max-h-56 [&_svg]:w-full" />
                      </div>
                    )}
                    {currentSlide.media && (
                      <figure className="sm:col-span-2 overflow-hidden rounded-xl bg-black/30">
                        {currentSlide.media.kind === 'video'
                          ? <video src={currentSlide.media.url} muted loop autoPlay playsInline className="h-40 w-full object-cover sm:h-full" />
                          : <img src={currentSlide.media.url} alt={currentSlide.media.what} loading="lazy" className="h-40 w-full object-cover sm:h-full" />}
                        {currentSlide.credit && <figcaption className="truncate px-2 py-1 text-[9px] text-zinc-400">{currentSlide.credit}</figcaption>}
                      </figure>
                    )}
                  </div>
                </div>
                <div className="relative flex items-center justify-between border-t border-white/10 pt-3 text-[10px] text-zinc-600 dark:text-zinc-400">
                  <span>Generated by SMARAN.AI Studio</span>
                  <span>16:9 Widescreen · .pptx</span>
                </div>
              </div>

              {/* Thumbnail Strip */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {slides.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveSlideIdx(idx)}
                    className={`min-w-36 rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      idx === safeSlideIdx
                        ? 'border-orange-500 bg-orange-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 hover:border-zinc-400'
                    }`}
                  >
                    <p className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400">Slide {idx + 1}</p>
                    <p className="text-[11px] font-bold truncate mt-0.5">{s.title}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Spreadsheet Grid Canvas */}
          {officeKind === 'excel' && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11131a] overflow-hidden shadow-lg flex-1">
              <div className="flex items-center justify-between px-4 py-2 bg-emerald-600/10 border-b border-zinc-200 dark:border-zinc-800 text-[11px]">
                <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">{effectiveTitle}.xlsx</span>
                <span className="font-mono text-zinc-600 dark:text-zinc-400">Sheet1</span>
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-100 dark:bg-zinc-900 text-[10px] text-zinc-600 dark:text-zinc-400 font-mono">
                      <th className="w-8 border-b border-r border-zinc-200 dark:border-zinc-800 p-1.5 text-center">#</th>
                      {table.headers.map((_, cIdx) => (
                        <th key={cIdx} className="border-b border-r border-zinc-200 dark:border-zinc-800 p-1.5 text-center">
                          {colLetter(cIdx)}
                        </th>
                      ))}
                    </tr>
                    <tr className="bg-emerald-500/10 font-black text-zinc-900 dark:text-white">
                      <td className="border-b border-r border-zinc-200 dark:border-zinc-800 p-2 text-center text-[10px] font-mono text-zinc-600 dark:text-zinc-400">1</td>
                      {table.headers.map((h, idx) => (
                        <th key={idx} className="border-b border-r border-zinc-200 dark:border-zinc-800 px-3 py-2 whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.body.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                        <td className="border-b border-r border-zinc-200 dark:border-zinc-800 p-2 text-center text-[10px] font-mono text-zinc-600 dark:text-zinc-400">{rIdx + 2}</td>
                        {table.headers.map((_, cIdx) => {
                          const cell = row[cIdx] ?? '';
                          const isNumeric = /^[\d,+-.%₹$]+$/.test(cell);
                          return (
                            <td
                              key={cIdx}
                              className={`border-b border-r border-zinc-200 dark:border-zinc-800 px-3 py-2 whitespace-nowrap ${
                                isNumeric ? 'font-mono text-right text-emerald-600 dark:text-emerald-400' : ''
                              }`}
                            >
                              {cell}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Crisp A4 Paper Preview for Word */}
          {officeKind === 'word' && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#11131a] p-4 sm:p-6 shadow-inner flex-1">
              <div className="mx-auto max-w-xl rounded-xl bg-white text-zinc-900 p-6 sm:p-8 shadow-lg space-y-3 border border-zinc-200 min-h-64">
                <div className="border-b border-zinc-200 pb-3 flex items-baseline justify-between gap-2">
                  <h3 className="text-lg font-black tracking-tight text-zinc-900">{effectiveTitle}</h3>
                  <span className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 shrink-0">.docx</span>
                </div>
                <div className="space-y-2.5 text-xs leading-relaxed text-zinc-700 max-h-64 overflow-y-auto pr-1">
                  {effectiveContent.split('\n').map((line, i) => {
                    const trimmed = line.trim();
                    if (!trimmed) return <div key={i} className="h-1" />;
                    if (trimmed.startsWith('#')) {
                      return (
                        <h4 key={i} className="text-sm font-black text-sky-900 pt-1">
                          {trimmed.replace(/^#+\s*/, '')}
                        </h4>
                      );
                    }
                    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                      return (
                        <div key={i} className="flex items-start gap-2 pl-2">
                          <span className="text-sky-600 font-bold">•</span>
                          <span>{trimmed.slice(2)}</span>
                        </div>
                      );
                    }
                    return <p key={i}>{trimmed}</p>;
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3.5">
            <div className="text-xs text-zinc-600 dark:text-zinc-400">
              {phoneOnly ? <>Exports a <code>.{meta.ext}</code> file to this phone’s Downloads.</>
                : <>Saves locally into <strong>Pages &amp; Drive</strong> and exports a native <code>.{meta.ext}</code> file.</>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {phoneOnly && onLocalSave && <button type="button" disabled={busy || generating || !effectiveContent}
                onClick={() => { try { onLocalSave({ title: effectiveTitle, content: effectiveContent, format: officeKind }); setOfficeOut('Saved to the document library.'); } catch (error) { onError?.(error.message); } }}
                className="rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50">Save draft</button>}
              {lastCreatedId && (
                <button
                  type="button"
                  onClick={openInPages}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open in Office Suite
                </button>
              )}
              <button
                type="button"
                disabled={busy || generating || !effectiveContent}
                onClick={handleExport}
                className={`inline-flex items-center gap-2 rounded-xl ${meta.btn} px-4 py-2 text-xs font-black text-white shadow-sm disabled:opacity-50 cursor-pointer transition`}
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>{busy ? `Building .${meta.ext}…` : `Export ${meta.shortLabel} (.${meta.ext})`}</span>
              </button>
            </div>
          </div>

          {officeOut && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{officeOut}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
