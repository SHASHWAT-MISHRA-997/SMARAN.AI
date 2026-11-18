import React, { useMemo, useState } from 'react';
import {
  CheckCircle2, Download, ExternalLink, FileSpreadsheet, FileText,
  Layers, Loader2, Presentation, Sparkles,
} from 'lucide-react';
import { exportPage, pagesApi } from '../utils/pagesApi';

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
    templates: [
      {
        name: 'Q4 Executive Roadmap',
        title: 'Q4 Product & Engineering Roadmap',
        content: [
          '# Q4 Product Strategy',
          '- Expand local-first workstation performance across Windows & Linux',
          '- Ship 2-Way WhatsApp Linked Device gateway & Deep Analytics',
          '- Maintain 100% local privacy with optional cloud BYOK keys',
          '',
          '# Core Engineering Milestones',
          '- Oct: Offline Voice Companions (English, Hindi, Hinglish)',
          '- Nov: Sandbox & Security controls + SMARAN Code checkpoints',
          '- Dec: Microsoft Store, Play Store & Linux Store rollouts',
          '',
          '# Expected Business Impact',
          '- 3.4x faster coding & research turnaround per team seat',
          '- Zero external telemetry or recurring SaaS seat cost',
        ].join('\n'),
      },
      {
        name: 'Investor / Client Pitch',
        title: 'SMARAN.AI Enterprise Overview',
        content: [
          '# The Privacy & Cost Bottleneck',
          '- Enterprise teams hesitate to paste code & CRM data into third-party clouds',
          '- Per-seat AI subscriptions scale linearly while data stays siloed',
          '',
          '# Our Solution: Local-First Neural OS',
          '- Runs offline via Ollama + connects to any BYOK cloud provider',
          '- Built-in Coding Agent, Document RAG, CRM, and Gateways',
          '',
          '# Next Steps',
          '- 14-day pilot on engineering & operations workstations',
          '- Custom MCP connectors for internal databases',
        ].join('\n'),
      },
    ],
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
    templates: [
      {
        name: 'SaaS Revenue Model',
        title: 'FY26 Quarterly Revenue Projection',
        content: [
          'Quarter,Active Accounts,Avg Deal (INR),Gross Revenue (INR),QoQ Growth',
          'Q1 FY26,18,165000,2970000,14%',
          'Q2 FY26,26,180000,4680000,58%',
          'Q3 FY26,35,210000,7350000,57%',
          'Q4 FY26,48,240000,11520000,56%',
        ].join('\n'),
      },
      {
        name: 'Department Budget Tracker',
        title: 'Operational Expense Ledger',
        content: [
          'Category,Monthly Budget,Actual Spend,Variance,Status',
          'Cloud GPU & Inference,42000,31500,+10500,Under Budget',
          'Dev Infrastructure,18000,17400,+600,On Track',
          'Security & Code Signing,25000,25000,0,Settled',
          'Marketing & Launches,30000,21000,+9000,Under Budget',
        ].join('\n'),
      },
    ],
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
    templates: [
      {
        name: 'Client Proposal Brief',
        title: 'AI Workstation Deployment Proposal',
        content: [
          '# Executive Summary',
          'This proposal outlines a local-first AI deployment running entirely on company hardware with encrypted credential storage and role-based Wi-Fi team collaboration.',
          '',
          '# Deliverables & Scope',
          '- Autonomous software engineering agent with undo checkpoints',
          '- Private document knowledge base (PDF, DOCX, XLSX, Markdown)',
          '- Official 2-Way WhatsApp, Telegram, and Slack operational gateway',
          '',
          '# Security & Governance',
          'All chats, files, and memory remain inside the workstation database with configurable STRICT sandbox command filtering.',
        ].join('\n'),
      },
      {
        name: 'SOP & Rollout Spec',
        title: 'Engineering Onboarding Standard Operating Procedure',
        content: [
          '# Purpose',
          'Standardize setup for new engineers joining the core workspace.',
          '',
          '# Setup Checklist',
          '- Install SMARAN.AI Desktop and verify local model routing',
          '- Pair SMARAN.AI Codex inside VS Code for sidebar repo mapping',
          '- Configure read/write approval rules under Sandbox & Security',
        ].join('\n'),
      },
    ],
  },
};

function parseSlides(raw, fallbackTitle) {
  const clean = (raw || '').trim();
  if (!clean) return [{ title: fallbackTitle || 'Untitled Slide', bullets: ['Add slide sections starting with # Title'] }];
  if (/^#\s+/m.test(clean)) {
    const blocks = clean.split(/\n(?=#\s+)/).map((b) => b.trim()).filter(Boolean);
    return blocks.map((blk) => {
      const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
      const title = (lines[0] || '').replace(/^#+\s*/, '') || 'Slide';
      const bullets = lines.slice(1).map((l) => l.replace(/^[-*]\s*/, ''));
      return { title, bullets };
    });
  }
  return clean.split(/\n{2,}/).filter(Boolean).map((blk) => {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    return { title: lines[0] || 'Slide', bullets: lines.slice(1).map((l) => l.replace(/^[-*]\s*/, '')) };
  });
}

function parseTable(raw) {
  const rows = (raw || '').split('\n').map((r) => r.trim()).filter(Boolean).map((r) => r.split(',').map((c) => c.trim()));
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
  setOfficeKind,
  officeTitle,
  setOfficeTitle,
  officeContent,
  setOfficeContent,
  officeOut,
  setOfficeOut,
  onNavigate,
  onError,
  onTitleChange,
}) {
  const [busy, setBusy] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [lastCreatedId, setLastCreatedId] = useState('');

  const meta = FORMAT_META[officeKind] || FORMAT_META.powerpoint;
  const ActiveIcon = meta.icon;

  // Provide an instant preview scaffold without overwriting deliberate user edits.
  const effectiveTitle = officeTitle.trim() || meta.templates[0].title;
  const effectiveContent = officeContent.trim() || meta.templates[0].content;

  const slides = useMemo(() => parseSlides(effectiveContent, effectiveTitle), [effectiveContent, effectiveTitle]);
  const table = useMemo(() => parseTable(effectiveContent), [effectiveContent]);
  const safeSlideIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeSlideIdx] || { title: effectiveTitle, bullets: [] };

  const applyTemplate = (tpl) => {
    setOfficeTitle(tpl.title);
    setOfficeContent(tpl.content);
    setOfficeOut('');
    onError?.('');
    setActiveSlideIdx(0);
  };

  const handleExport = async () => {
    setBusy(true);
    setOfficeOut('');
    onError?.('');
    try {
      const title = effectiveTitle;
      let kind = 'page';
      let content = '';
      if (officeKind === 'excel') {
        kind = 'sheet';
        const rows = effectiveContent.split('\n').filter(Boolean).map((r) => r.split(',').map((c) => c.trim()));
        const cells = {};
        rows.forEach((row, rIdx) => {
          row.forEach((val, cIdx) => {
            cells[`${colLetter(cIdx)}${rIdx + 1}`] = val;
          });
        });
        content = JSON.stringify({
          cells,
          values: cells,
          cols: Math.max(8, rows[0]?.length || 8),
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
      {/* Top Format Switcher + Quick Templates */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="inline-flex flex-wrap gap-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-900 p-1.5 border border-zinc-200 dark:border-zinc-800">
          {Object.values(FORMAT_META).map((item) => {
            const Icon = item.icon;
            const active = item.id === officeKind;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setOfficeKind(item.id);
                  setOfficeTitle(item.templates[0].title);
                  setOfficeContent(item.templates[0].content);
                  setOfficeOut('');
                  onError?.('');
                  onTitleChange?.(`${item.shortLabel === 'PowerPoint' ? 'PowerPoint Deck' : item.shortLabel === 'Excel' ? 'Excel Workbook' : 'Word Document'} Workbench (.${item.ext})`);
                  setActiveSlideIdx(0);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-black transition cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#22242e] text-zinc-900 dark:text-white shadow-sm border border-zinc-200/80 dark:border-zinc-700'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? item.accent : ''}`} />
                <span>{item.shortLabel}</span>
                <span className="text-[10px] font-mono opacity-75">.{item.ext}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-zinc-500 flex items-center gap-1 mr-1">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Sample Templates:
          </span>
          {meta.templates.map((tpl) => (
            <button
              key={tpl.name}
              type="button"
              onClick={() => applyTemplate(tpl)}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-[11px] font-bold hover:border-indigo-500/60 transition cursor-pointer"
            >
              {tpl.name}
            </button>
          ))}
        </div>
      </div>

      {/* Split Editor & Live Visual Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Structured Authoring */}
        <div className="lg:col-span-5 space-y-3 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${meta.badge}`}>
              <ActiveIcon className="w-3 h-3" /> {meta.label}
            </span>
            <button
              type="button"
              onClick={() => { setOfficeTitle(''); setOfficeContent(''); setOfficeOut(''); }}
              className="text-[11px] font-bold text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
            >
              Reset
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-zinc-500">Document / File Title</label>
            <input
              value={officeTitle}
              onChange={(e) => setOfficeTitle(e.target.value)}
              placeholder={meta.templates[0].title}
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1.5 flex-1 flex flex-col">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-zinc-500">
                {officeKind === 'excel' ? 'Spreadsheet Rows (CSV)' : officeKind === 'powerpoint' ? 'Slides & Bullet Content' : 'Sections & Paragraphs'}
              </label>
              <span className="text-[10px] font-mono text-zinc-400">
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
              placeholder={meta.templates[0].content}
              className="w-full flex-1 rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-3.5 text-xs font-mono leading-relaxed outline-none focus:border-indigo-500 resize-y"
            />
            <p className="text-[11px] text-zinc-500">{meta.hint}</p>
          </div>
        </div>

        {/* Right: Ultrarealistic Visual Document Preview */}
        <div className="lg:col-span-7 flex flex-col space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-400" /> Live {meta.shortLabel} Preview
            </span>
            {officeKind === 'powerpoint' && (
              <span className="text-[11px] font-mono text-zinc-400">
                Slide {safeSlideIdx + 1} of {slides.length}
              </span>
            )}
          </div>

          {/* 16:9 Slide Deck Canvas */}
          {officeKind === 'powerpoint' && (
            <div className="space-y-3">
              <div className="aspect-video w-full rounded-2xl border border-zinc-700/60 bg-gradient-to-br from-[#131728] via-[#181c33] to-[#0f1320] text-white p-6 sm:p-8 flex flex-col justify-between shadow-xl relative overflow-hidden">
                <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-orange-500/15 blur-2xl pointer-events-none" />
                <div className="absolute -left-12 -bottom-12 w-48 h-48 rounded-full bg-indigo-500/15 blur-2xl pointer-events-none" />
                <div className="relative space-y-4">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-orange-300/90 font-bold">
                    <span>{effectiveTitle}</span>
                    <span>0{safeSlideIdx + 1}</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                    {currentSlide.title}
                  </h3>
                  <ul className="space-y-2.5 pt-2">
                    {(currentSlide.bullets.length ? currentSlide.bullets : ['Executive insight & structured summary points']).map((b, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-zinc-200 leading-relaxed">
                        <span className="mt-1.5 w-2 h-2 rounded-full bg-orange-400 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="relative flex items-center justify-between border-t border-white/10 pt-3 text-[10px] text-zinc-400">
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
                    <p className="text-[10px] font-mono text-zinc-400">Slide {idx + 1}</p>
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
                <span className="font-mono text-zinc-500">Sheet1</span>
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-100 dark:bg-zinc-900 text-[10px] text-zinc-400 font-mono">
                      <th className="w-8 border-b border-r border-zinc-200 dark:border-zinc-800 p-1.5 text-center">#</th>
                      {table.headers.map((_, cIdx) => (
                        <th key={cIdx} className="border-b border-r border-zinc-200 dark:border-zinc-800 p-1.5 text-center">
                          {colLetter(cIdx)}
                        </th>
                      ))}
                    </tr>
                    <tr className="bg-emerald-500/10 font-black text-zinc-900 dark:text-white">
                      <td className="border-b border-r border-zinc-200 dark:border-zinc-800 p-2 text-center text-[10px] font-mono text-zinc-400">1</td>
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
                        <td className="border-b border-r border-zinc-200 dark:border-zinc-800 p-2 text-center text-[10px] font-mono text-zinc-400">{rIdx + 2}</td>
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
                  <span className="text-[10px] font-mono text-zinc-400 shrink-0">.docx</span>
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
            <div className="text-xs text-zinc-500">
              Saves locally into <strong>Pages &amp; Drive</strong> and exports a native <code>.{meta.ext}</code> file.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastCreatedId && (
                <button
                  type="button"
                  onClick={openInPages}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open in Pages
                </button>
              )}
              <button
                type="button"
                disabled={busy}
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
