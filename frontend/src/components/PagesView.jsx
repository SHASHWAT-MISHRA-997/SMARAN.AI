import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FileText, Plus, Trash2, Search, ChevronRight, ChevronDown, RotateCcw, Sparkles, Loader2, X, FilePlus2, Presentation,
  Sheet, Upload, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { exportPage, meetingsApi, pagesApi, usePageSave } from '../utils/pagesApi';
import PageExportMenu from './PageExportMenu';
import MeetingBar from './MeetingBar';
import { BLOCK_TYPES, DECK_TEMPLATE, mediaKind, newBlock, newDiagram, newTable, pageLink, parseBlocks, serializeBlocks, shortcutFor, splitSlides } from '../utils/pageBlocks';

/** Blocks that are one thing, not text: a key press removes or passes them whole. */
const WHOLE = new Set(['divider', 'media']);
import PageInline, { ReplyText } from './PageInline';
import SheetView from './SheetView';
import SlideShow from './SlideShow';
import DeckView from './DeckView';
import { figureCaption, numberFigures } from './SlideCanvas';
import DocRibbon from './DocRibbon';
import OfficeHome from './OfficeHome';
import WorkingBar from './WorkingBar';
import ReferencesDialog from './ReferencesDialog';
import { BIB_HEADING, bibliography, citationOrder, renderCitations } from '../utils/citations';
import { applyFormat, clearFormat, plainText } from '../utils/richText';
import { CROPS, readMedia, writeMedia } from '../utils/mediaAttrs';
import MermaidDiagram from './MermaidDiagram';

/** A drag on a picture's corner sets its width as a share of the page column. */
function resizeFrom(e, attrs, onWidth) {
  e.preventDefault(); e.stopPropagation();
  // The row is draggable (to reorder); hold the pointer so a resize is not taken for a move.
  e.currentTarget.setPointerCapture?.(e.pointerId);
  const row = e.currentTarget.closest('[draggable]');
  row?.setAttribute('draggable', 'false');
  const column = e.currentTarget.closest('[data-doc-column]') || document.body;
  const full = column.clientWidth || 1;
  const startX = e.clientX;
  const startW = attrs.w || (attrs.wrap ? 40 : 100);
  const flip = attrs.wrap === 'right' || (!attrs.wrap && attrs.align === 'right') ? -1 : 1;
  const centred = !attrs.wrap && (attrs.align || 'center') === 'center' ? 2 : 1;
  let last = startW;
  const move = (ev) => {
    last = Math.round(Math.min(100, Math.max(10, startW + ((ev.clientX - startX) * flip * centred / full) * 100)));
    onWidth(last, false);
  };
  const up = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
    row?.setAttribute('draggable', 'true');
    onWidth(last, true);
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}
import MediaBlock from './MediaBlock';

/**
 * Pages: documents written inside SMARAN (backend: app/pages.py).
 *
 * A page is a list of blocks - text, headings, lists, to-dos, quotes, code,
 * dividers - stored as Markdown on this computer. Type "/" in an empty block
 * for the block menu, or a Markdown prefix ("# ", "- ", "[] ") to turn a
 * block into that kind. Every change saves itself a moment later.
 */

const LIST_BLOCKS = new Set(['bullet', 'numbered', 'todo']);

// Sizes relative to the page (em), so the Layout tab's document size and line
// spacing reach every paragraph; the page itself defaults to 15px / 1.75.
const BLOCK_STYLE = {
  paragraph: 'text-[1em] leading-[inherit]',
  h1: 'text-[2em] font-extrabold leading-tight mt-4',
  h2: 'text-[1.6em] font-bold leading-tight mt-3',
  h3: 'text-[1.3em] font-bold leading-snug mt-2',
  bullet: 'text-[1em] leading-[inherit]',
  numbered: 'text-[1em] leading-[inherit]',
  todo: 'text-[1em] leading-[inherit]',
  quote: 'text-[1em] leading-[inherit] italic text-zinc-600 dark:text-zinc-400',
  code: 'font-mono text-[13px] leading-6',
};

/** One block: a text box while it has focus, its formatted words otherwise. */
/** A table in a document: type in the cells, Tab moves on, the bar adds or removes rows and columns. */
function TableBlock({ block, focused, onFocus, onChange, onRemove }) {
  const rows = block.rows?.length ? block.rows : [['']];
  const [at, setAt] = useState({ r: 0, c: 0 });
  const cells = useRef(new Map());
  const set = (next) => onChange({ rows: next });
  const edit = (r, c, v) => set(rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)));
  const addRow = (where) => { const blank = rows[0].map(() => ''); const i = where === 'above' ? at.r : at.r + 1; set([...rows.slice(0, i), blank, ...rows.slice(i)]); };
  const addCol = (where) => { const j = where === 'left' ? at.c : at.c + 1; set(rows.map((row) => [...row.slice(0, j), '', ...row.slice(j)])); };
  const delRow = () => { if (rows.length > 1) { set(rows.filter((_, i) => i !== at.r)); setAt({ r: Math.max(0, at.r - 1), c: at.c }); } };
  const delCol = () => { if (rows[0].length > 1) { set(rows.map((row) => row.filter((_, j) => j !== at.c))); setAt({ r: at.r, c: Math.max(0, at.c - 1) }); } };
  const go = (r, c) => { setAt({ r, c }); setTimeout(() => cells.current.get(`${r}:${c}`)?.focus(), 0); };
  const onKey = (r, c) => (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const width = rows[0].length;
      let n = r * width + c + (e.shiftKey ? -1 : 1);
      if (n >= rows.length * width) { set([...rows, rows[0].map(() => '')]); n = rows.length * width; }
      if (n >= 0) go(Math.floor(n / width), n % width);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (r + 1 < rows.length) go(r + 1, c);
    }
  };
  const btn = 'rounded-md px-2 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-200 dark:text-zinc-200 dark:hover:bg-zinc-800';
  return (
    <div className="my-2" onFocus={onFocus}>
      {focused && (
        <div className="mb-1 flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-white/95 p-1 text-xs shadow-sm dark:border-zinc-700 dark:bg-zinc-900/95"
             onMouseDown={(e) => e.preventDefault()}>
          <span className="px-1 font-bold text-zinc-600 dark:text-zinc-400">Table</span>
          <button type="button" className={btn} onClick={() => addRow('above')}>+ Row above</button>
          <button type="button" className={btn} onClick={() => addRow('below')}>+ Row below</button>
          <button type="button" className={btn} onClick={() => addCol('left')}>+ Column left</button>
          <button type="button" className={btn} onClick={() => addCol('right')}>+ Column right</button>
          <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
          <button type="button" className={btn} disabled={rows.length < 2} onClick={delRow}>Delete row</button>
          <button type="button" className={btn} disabled={rows[0].length < 2} onClick={delCol}>Delete column</button>
          <button type="button" className="rounded-md px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" onClick={onRemove}>Delete table</button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={r === 0 ? 'bg-indigo-500/10 font-bold' : r % 2 === 0 ? 'bg-zinc-500/5' : ''}>
                {row.map((value, c) => (
                  <td key={c} className={`border border-zinc-300 p-0 dark:border-zinc-700 ${focused && at.r === r && at.c === c ? 'outline outline-2 -outline-offset-2 outline-indigo-500' : ''}`}>
                    <input ref={(el) => { if (el) cells.current.set(`${r}:${c}`, el); else cells.current.delete(`${r}:${c}`); }}
                           value={value} aria-label={`Row ${r + 1}, column ${c + 1}`}
                           onFocus={() => setAt({ r, c })} onChange={(e) => edit(r, c, e.target.value)} onKeyDown={onKey(r, c)}
                           className={`w-full min-w-[6rem] bg-transparent px-2 py-1.5 text-zinc-900 outline-none dark:text-zinc-100 ${r === 0 ? 'font-bold' : ''}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What a selected picture can do: size, alignment, crop, focus, replace, move, delete. */
function ImageTools({ block, onChange, onRemove, onMove }) {
  const { caption, attrs } = readMedia(block.text);
  const set = (patch) => onChange({ text: writeMedia(caption, { ...attrs, ...patch }) });
  const btn = (active) => `rounded-md px-2 py-1 text-[11px] font-bold ${active ? 'bg-indigo-600 text-white' : 'text-zinc-700 hover:bg-zinc-200 dark:text-zinc-200 dark:hover:bg-zinc-800'}`;
  const width = attrs.w || 100;
  return (
    <div className={`flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-white/95 p-1.5 text-xs shadow-sm dark:border-zinc-700 dark:bg-zinc-900/95 ${
           attrs.wrap ? `absolute bottom-full z-30 mb-2 w-[min(34rem,80vw)] ${attrs.wrap === 'right' ? 'right-0' : 'left-0'}` : 'mb-2'}`}
         onClick={(e) => e.stopPropagation()}>
      <span className="px-1 font-bold text-zinc-600 dark:text-zinc-400">Size</span>
      {[25, 50, 75, 100].map((w) => <button key={w} type="button" className={btn(width === w)} onClick={() => set({ w })}>{w}%</button>)}
      <input type="range" min={10} max={100} value={width} aria-label="Picture width" onChange={(e) => set({ w: Number(e.target.value) })} className="w-20 accent-indigo-600" />
      <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
      {[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(([a, label]) => (
        <button key={a} type="button" className={btn(!attrs.wrap && (attrs.align || 'center') === a)} onClick={() => set({ align: a, wrap: undefined })}>{label}</button>
      ))}
      <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
      <span className="px-1 font-bold text-zinc-600 dark:text-zinc-400">Wrap text</span>
      {[['left', 'Picture left'], ['right', 'Picture right']].map(([a, label]) => (
        <button key={a} type="button" className={btn(attrs.wrap === a)} onClick={() => set({ wrap: attrs.wrap === a ? undefined : a, w: attrs.wrap ? attrs.w : Math.min(attrs.w || 40, 60) })}>{label}</button>
      ))}
      <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
      <label className="flex items-center gap-1 font-bold text-zinc-600 dark:text-zinc-400">Crop
        <select value={attrs.crop || 'original'} onChange={(e) => set({ crop: e.target.value, focus: attrs.focus })}
                className="rounded-md border border-zinc-300 bg-white px-1 py-0.5 text-[11px] text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
          {CROPS.map((c) => <option key={c} value={c}>{c === 'original' ? 'Original' : c}</option>)}
        </select>
      </label>
      {attrs.crop && <span className="text-[10px] text-zinc-600 dark:text-zinc-400">click the picture to choose what stays in view</span>}
      <span className="mx-1 h-4 w-px bg-zinc-300 dark:bg-zinc-700" />
      <button type="button" className={btn(false)} onClick={() => onMove?.(-1)} title="Move up">↑</button>
      <button type="button" className={btn(false)} onClick={() => onMove?.(1)} title="Move down">↓</button>
      <button type="button" className={btn(false)} onClick={() => set({ w: 100, align: 'center', crop: 'original', focus: [50, 50] })} title="Reset size and crop">Reset</button>
      <button type="button" className="rounded-md px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" onClick={onRemove}>Delete</button>
    </div>
  );
}

const AUTOCOMPLETE = 'sm_autocomplete';
const autocompleteOn = () => { try { return localStorage.getItem(AUTOCOMPLETE) !== 'off'; } catch { return true; } };
const PROSE = new Set(['paragraph', 'bullet', 'numbered', 'quote']);

/* Writing help as you type (as Jenni AI does): after a pause at the end of a
   paragraph, the next few words in grey; Tab takes them, typing or Esc drops
   them. Written from the person's own text - never new facts or citations. */
function useAutocomplete(block, focused) {
  const [ghost, setGhost] = useState('');
  const [thinking, setThinking] = useState(false);
  const latest = useRef(block.text);
  latest.current = block.text;
  useEffect(() => {
    setGhost('');
    const text = block.text || '';
    if (!focused || !PROSE.has(block.type) || !autocompleteOn()) return undefined;
    if (text.trim().split(/\s+/).length < 6 || /\n\s*$/.test(text)) return undefined;
    const el = document.activeElement;
    if (!el || el.tagName !== 'TEXTAREA' || el.selectionStart !== text.length) return undefined;
    let live = true;
    const timer = setTimeout(async () => {
      setThinking(true);
      try {
        const { ask } = await import('../utils/scholar');
        const reply = await ask([
          { role: 'system', content: "Continue the person's text with the next few words - at most one sentence, under 20 words - in the same language, tone and topic. Never add facts, numbers, names or citations the text does not already support. Reply with only the continuation, no quotes." },
          { role: 'user', content: text.slice(-1500) },
        ]);
        const next = String(reply || '').replace(/^["“'\s]+|["”'\s]+$/g, '').replace(/\s+/g, ' ').slice(0, 220);
        if (live && latest.current === text && next && !text.trim().endsWith(next)) setGhost(next);
      } catch { /* no suggestion */ } finally { if (live) setThinking(false); }
    }, 1500);
    return () => { live = false; clearTimeout(timer); setThinking(false); };
  }, [block.text, block.type, focused]);
  return { ghost, thinking, clear: () => setGhost('') };
}

function Block({ block, number, figureLabel, cite, headingNo, focused, onFocus, onActivate, onChange, onKeyDown, onOpenPage, registerInput, titles, onRemove, onMove, onResize }) {
  const suggest = useAutocomplete(block, focused);
  const [liveW, setLiveW] = useState(null);
  const node = useRef(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const uploadMedia = async event => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (file.size > 25*1024*1024) { setMediaError('Choose a file under 25 MB.'); return; }
    setMediaBusy(true); setMediaError('');
    try {
      const form = new FormData(); form.append('file', file);
      const asset = await pagesApi('/assets', { method: 'POST', body: form });
      onChange({ url: asset.url, kind: asset.kind, text: block.text || asset.name });
    } catch (error) { setMediaError(error.message); }
    finally { setMediaBusy(false); }
  };
  const editing = focused || !block.text;
  // A ref callback, not an effect: it runs before the editor's layout effect
  // that puts the caret in this block. Registered from an effect, a new
  // block was not there yet and the caret was lost (found testing).
  const ref = useCallback((el) => {
    node.current = el;
    registerInput(block.key, el);
  }, [registerInput, block.key]);

  useEffect(() => {
    const el = node.current;
    if (!el || el.tagName !== 'TEXTAREA') return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  });

  if (block.type === 'table') {
    return (
      <div>
        {figureLabel && <p className="mb-1 text-sm"><b>{figureLabel}:</b> {block.caption || 'Table'}</p>}
        <TableBlock block={block} focused={focused} onFocus={onFocus} onChange={onChange} onRemove={onRemove} />
      </div>
    );
  }

  if (block.type === 'divider') {
    return (
      <div tabIndex={0} ref={ref} onFocus={onFocus} onClick={onFocus} onKeyDown={onKeyDown}
           className={`my-3 rounded py-2 outline-none ${focused ? 'bg-indigo-500/10' : ''}`}>
        <hr className="border-zinc-300 dark:border-zinc-700" />
      </div>
    );
  }

  if (block.type === 'media') {
    return (
      <div tabIndex={0} ref={ref} onFocus={onFocus} onClick={onFocus} onKeyDown={onKeyDown}
           className={`my-2 rounded-xl outline-none ${focused ? 'ring-2 ring-indigo-500/40' : ''}`}>
        {block.url && focused && <ImageTools block={block} onChange={onChange} onRemove={onRemove} onMove={onMove} />}
        {block.url ? (
          <div className={(() => { const a = readMedia(block.text).attrs; return a.crop && focused ? 'cursor-crosshair' : ''; })()}
               title={readMedia(block.text).attrs.crop && focused ? 'Click the part of the picture that should stay in view' : undefined}
               onClick={(e) => {
                 const { caption, attrs } = readMedia(block.text);
                 if (!focused || !attrs.crop) return;
                 const box = e.currentTarget.getBoundingClientRect();
                 const x = Math.round(((e.clientX - box.left) / box.width) * 100);
                 const y = Math.round(((e.clientY - box.top) / box.height) * 100);
                 onChange({ text: writeMedia(caption, { ...attrs, focus: [Math.min(100, Math.max(0, x)), Math.min(100, Math.max(0, y))] }) });
               }}>
            <div className="relative">
              <MediaBlock label={figureLabel} block={liveW ? { ...block, text: writeMedia(readMedia(block.text).caption, { ...readMedia(block.text).attrs, w: liveW }) } : block} />
              {focused && (
                <span aria-label="Resize picture" title="Drag to resize" draggable={false}
                      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        const { caption, attrs } = readMedia(block.text);
                        resizeFrom(e, attrs, (w, done) => {
                          if (!done) { setLiveW(w); onResize?.(w); return; }
                          setLiveW(null); onResize?.(null);
                          onChange({ text: writeMedia(caption, { ...attrs, w }) });
                        });
                      }}
                      className="absolute -bottom-1.5 -right-1.5 z-10 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-white bg-indigo-600 shadow" />
              )}
            </div>
          </div>
        ) : (
          <input autoFocus placeholder="Paste a link to a picture, GIF or video, then press Enter"
                 onKeyDown={(e) => {
                   e.stopPropagation();
                   if (e.key !== 'Enter') return;
                   e.preventDefault();
                   const url = e.currentTarget.value.trim();
                   if (/^https?:\/\//.test(url)) onChange({ url, kind: mediaKind('', url) });
                 }}
                 className="w-full rounded-xl border border-dashed border-zinc-400/60 bg-transparent px-3 py-3 text-sm outline-none" />
        )}
        {(!block.url || focused) && <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-400/30 px-3 py-2 text-xs">
          <Upload className="h-3.5 w-3.5" /> {mediaBusy ? 'Saving media…' : block.url ? 'Replace media file' : 'Upload image, GIF or video'}
          <input type="file" className="sr-only" aria-label="Upload page media" disabled={mediaBusy} accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={uploadMedia} />
        </label>}
        {mediaError && <p role="alert" className="mt-1 text-xs text-rose-500">{mediaError}</p>}
      </div>
    );
  }

  const marker = block.type === 'bullet' ? <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" />
    : block.type === 'numbered' ? <span className="w-5 shrink-0 text-right leading-7 text-zinc-600 dark:text-zinc-400">{number}.</span>
    : block.type === 'todo' ? (
      <input type="checkbox" checked={Boolean(block.checked)} aria-label="Done"
             onChange={(e) => onChange({ checked: e.target.checked })} className="mt-2 h-4 w-4 shrink-0 accent-indigo-500" />)
    : null;

  const style = `${BLOCK_STYLE[block.type] || BLOCK_STYLE.paragraph} ${block.type === 'todo' && block.checked ? 'line-through text-zinc-500' : ''}`;
  const frame = block.type === 'quote' ? 'border-l-4 border-zinc-300 pl-3 dark:border-zinc-700'
    // Long lines of code or pseudo-code wrap rather than scroll sideways on a phone.
    : block.type === 'code' ? 'rounded-lg bg-zinc-100 p-3 dark:bg-zinc-900 whitespace-pre-wrap break-words [overflow-wrap:anywhere]' : '';

  return (
    <div className={`relative flex items-start gap-2 ${frame}`}>
      {marker}
      {editing && (suggest.ghost || suggest.thinking) && (
        <div className="absolute left-0 right-0 top-full z-10 mt-1 rounded-lg border border-indigo-400/30 bg-white/95 px-2.5 py-1.5 text-sm shadow-sm dark:bg-zinc-900/95" aria-live="polite">
          {suggest.ghost
            ? <><span className="text-zinc-400 dark:text-zinc-500">{suggest.ghost}</span>
                <span className="ml-2 whitespace-nowrap text-[11px] text-zinc-500"><kbd className="rounded border border-zinc-300 px-1 dark:border-zinc-600">Tab</kbd> accept · <kbd className="rounded border border-zinc-300 px-1 dark:border-zinc-600">Esc</kbd> dismiss ·{' '}
                  <button type="button" className="underline" onMouseDown={(e) => { e.preventDefault(); try { localStorage.setItem(AUTOCOMPLETE, 'off'); } catch { /* private */ } suggest.clear(); }}>turn off</button>
                  {' '}<button type="button" className="ml-1 rounded bg-indigo-600 px-1.5 text-white sm:hidden" onMouseDown={(e) => { e.preventDefault(); const text = block.text || ''; onChange({ text: `${text}${/\s$/.test(text) ? '' : ' '}${suggest.ghost}` }); suggest.clear(); }}>Accept</button></span></>
            : <span className="text-[11px] text-zinc-500">Suggesting…</span>}
        </div>
      )}
      {editing ? (
        <textarea ref={ref} rows={1} value={block.text} spellCheck={block.type !== 'code'}
                  placeholder={focused ? (block.type === 'paragraph' ? "Type '/' for blocks" : BLOCK_TYPES.find((t) => t.type === block.type)?.label) : ''}
                  onFocus={onFocus} onChange={(e) => onChange({ text: e.target.value })}
                  onKeyDown={(e) => {
                    if (suggest.ghost && e.key === 'Tab') {
                      e.preventDefault();
                      const text = block.text || '';
                      onChange({ text: `${text}${/\s$/.test(text) ? '' : ' '}${suggest.ghost}` });
                      suggest.clear();
                      return;
                    }
                    if (suggest.ghost && e.key === 'Escape') { e.preventDefault(); suggest.clear(); return; }
                    onKeyDown?.(e);
                  }}
                  style={block.align ? { textAlign: block.align } : undefined}
                  className={`w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-zinc-400 ${style}`} />
      ) : (
        <div ref={ref} tabIndex={0}
             // A click starts editing - unless words were just selected, so the
             // ribbon can format them as shown. Enter starts editing from the keyboard.
             onClick={() => { if (!window.getSelection?.()?.toString()) onActivate(); }}
             onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onActivate(); } }}
             style={block.align ? { textAlign: block.align } : undefined}
             className={`w-full cursor-text whitespace-pre-wrap break-words outline-none ${style}`}>
          {block.type === 'code' && block.language === 'mermaid'
            ? <figure><MermaidDiagram code={block.text} className="whitespace-normal py-2" />
                {figureLabel && <figcaption className="text-center text-xs text-zinc-600 dark:text-zinc-400"><b>{figureLabel}:</b> {figureCaption(block)}</figcaption>}</figure>
            : block.type === 'code' ? block.text
              : cite?.special(block) || <>{headingNo && <span className="mr-2 opacity-70">{headingNo}</span>}<PageInline text={cite ? cite.text(block.text) : block.text} onOpenPage={onOpenPage} titles={titles} /></>}
        </div>
      )}
    </div>
  );
}

function SlashMenu({ query, onPick, onClose, active, setActive }) {
  const items = useMemo(() => [
    ...BLOCK_TYPES,
    { type: 'subpage', label: 'Sub-page', hint: 'A new page inside this one' },
    { type: 'ai', label: 'Ask AI', hint: 'Write or rewrite with AI' },
  ].filter((i) => i.label.toLowerCase().includes(query.toLowerCase())), [query]);

  useEffect(() => { if (active >= items.length) setActive(0); }, [items.length, active, setActive]);
  useEffect(() => {
    const keys = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % Math.max(1, items.length)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + items.length) % Math.max(1, items.length)); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (items[active]) onPick(items[active].type); }
      else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, [items, active, onPick, onClose, setActive]);

  if (!items.length) return null;
  return (
    <div role="listbox" className="absolute z-20 mt-1 w-64 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
      {items.map((item, i) => (
        <button key={item.type} type="button" role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); onPick(item.type); }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${i === active ? 'bg-indigo-500/15' : ''}`}>
          <span className="font-semibold">{item.label}</span><span className="text-xs text-zinc-600 dark:text-zinc-400">{item.hint}</span>
        </button>
      ))}
    </div>
  );
}

function Editor({ page, onSaved, onOpenPage, onCreateChild, onTitle, titles, themes, startWithAi }) {
  const [blocks, setBlocks] = useState(() => parseBlocks(page.content));
  const [title, setTitle] = useState(page.title === 'Untitled' ? '' : page.title);
  const [focus, setFocus] = useState(null);           // { key, at } - where the caret goes next
  const [focusedKey, setFocusedKey] = useState(null);
  const [slash, setSlash] = useState(null);           // { key }
  const [slashActive, setSlashActive] = useState(0);
  const [ai, setAi] = useState(null);                 // { blockKey, selection, instruction, busy, result, model, error }
  const [recipes, setRecipes] = useState([]);         // saved Ask AI requests (pages.py /recipes)
  useEffect(() => { pagesApi('/recipes').then((r) => setRecipes(r.recipes)).catch(() => {}); }, []);
  const saveRecipe = async (instruction) => {
    const name = window.prompt('Name this recipe (it is offered on every page):', instruction.trim().slice(0, 40));
    if (!name || !name.trim()) return;
    try {
      const made = await pagesApi('/recipes', { method: 'POST', body: JSON.stringify({ name: name.trim(), instruction: instruction.trim() }) });
      setRecipes((list) => [...list.filter((r) => r.name.toLowerCase() !== made.name.toLowerCase()), made]);
    } catch (err) {
      setAi((a) => ({ ...a, error: err.message }));
    }
  };
  const removeRecipe = async (id) => {
    await pagesApi(`/recipes/${id}`, { method: 'DELETE' }).catch(() => {});
    setRecipes((list) => list.filter((r) => r.id !== id));
  };
  const [exporting, setExporting] = useState('');
  const [theme, setTheme] = useState(page.theme || 'midnight');
  const [transition, setTransition] = useState(page.transition || 'fade');
  const [animation, setAnimation] = useState(page.animation || 'rise');
  const [background, setBackground] = useState(page.background || 'gradient');
  const [presenting, setPresenting] = useState(false);
  // A deck opens as slides (DeckView), PowerPoint-style; Outline is the
  // text editor below. It used to open only as a long document.
  const [view, setView] = useState(() => {
    const headings = String(page.content || '').split('\n').filter((line) => /^# /.test(line)).length;
    return startWithAi || headings >= 2 || /\b(deck|slides?|presentation|ppt)\b/i.test(page.title || '') ? 'slides' : 'outline';
  });
  const inputs = useRef(new Map());

  const registerInput = useCallback((key, el) => {
    if (el) inputs.current.set(key, el); else inputs.current.delete(key);
  }, []);

  const { status, setStatus, conflict, save, queue } = usePageSave(page, onSaved);

  // Undo / Redo for the ribbon: a step per change, typing grouped by pauses.
  const history = useRef({ past: [], future: [], at: 0 });
  const blocksNow = useRef(blocks);
  blocksNow.current = blocks;
  const commit = useCallback((next, { record = true } = {}) => {
    if (record) {
      const h = history.current;
      const now = Date.now();
      if (now - h.at > 800 || !h.past.length) h.past.push(blocksNow.current);
      if (h.past.length > 200) h.past.shift();
      h.future = [];
      h.at = now;
    }
    setBlocks(next);
    queue({ content: serializeBlocks(next) });
  }, [queue]);
  const [, setHistoryTick] = useState(0);
  const undo = () => {
    const h = history.current;
    if (!h.past.length) return;
    h.future.push(blocksNow.current);
    commit(h.past.pop(), { record: false });
    h.at = 0;
    setHistoryTick((n) => n + 1);
  };
  const redo = () => {
    const h = history.current;
    if (!h.future.length) return;
    h.past.push(blocksNow.current);
    commit(h.future.pop(), { record: false });
    h.at = 0;
    setHistoryTick((n) => n + 1);
  };
  // Ctrl+Z / Ctrl+Y / Ctrl+S anywhere in the editor (slides, ribbon, title),
  // not only inside a text block - a block's own handler runs first.
  const keysRef = useRef({});
  keysRef.current = { undo, redo, save };
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); keysRef.current.undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); keysRef.current.redo(); }
      else if (k === 's') { e.preventDefault(); keysRef.current.save?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Document layout (Layout tab): font, size, line spacing, page size, margins.
  const [docStyle, setDocStyle] = useState(() => page.doc_style || {});
  // The meeting recorder shows on a meeting page, or once started from Insert.
  const [meetingOpen, setMeetingOpen] = useState(() => /meeting/i.test(page.title || ''));
  // The reference library (Mendeley-style citing, owner 2026-11-23).
  const [refs, setRefs] = useState([]);
  const [refsTab, setRefsTab] = useState('');
  useEffect(() => { pagesApi('/references').then((r) => setRefs(r.references || [])).catch(() => {}); }, []);

  // Where the caret goes next. The block is made the editing one first: a
  // block that is not being edited is drawn as text, and focusing that text
  // and then swapping it for a text box lost the focus - typing went into
  // the block before (found testing, 2026-11-02).
  const moveTo = useCallback((target) => {
    setFocusedKey(target.key);
    setFocus(target);
  }, []);

  // Before paint, so fast typing cannot get ahead of it.
  useLayoutEffect(() => {
    if (!focus) return;
    const el = inputs.current.get(focus.key);
    if (!el) return;
    el.focus();
    if (typeof el.setSelectionRange === 'function') {
      const at = focus.at === 'end' ? el.value.length : Math.min(focus.at ?? 0, el.value.length);
      el.setSelectionRange(at, at);
    }
    setFocus(null);
  }, [focus, blocks, focusedKey]);

  const indexOf = (key) => blocks.findIndex((b) => b.key === key);

  const change = (key, patch) => {
    const next = blocks.map((b) => {
      if (b.key !== key) return b;
      let updated = { ...b, ...patch };
      if (patch.text !== undefined && b.type === 'paragraph') {
        const turned = shortcutFor(patch.text);
        if (turned) { updated = { ...updated, ...turned }; moveTo({ key, at: 'end' }); }
      }
      return updated;
    });
    const current = next.find((b) => b.key === key);
    setSlash(current && current.type === 'paragraph' && current.text.startsWith('/') && !current.text.includes(' ') ? { key } : null);
    commit(next);
  };

  // After a ribbon action the paragraph shows how it looks (`rendered`), as
  // Word does, and the words just formatted stay selected (`lastSel`) so the
  // next button - colour, size, italic - applies to them too.
  const [rendered, setRendered] = useState(null);
  const [dragKey, setDragKey] = useState(null);
  const [liveWidths, setLiveWidths] = useState({});
  const [dragOver, setDragOver] = useState(null);
  const lastSel = useRef(null);
  const editingBox = () => {
    const el = focusedKey && inputs.current.get(focusedKey);
    return el && el.tagName === 'TEXTAREA' ? el : null;
  };
  const currentSelection = () => {
    const el = editingBox();
    if (el && el.selectionEnd > el.selectionStart) return { key: focusedKey, start: el.selectionStart, end: el.selectionEnd };
    // Words selected in a paragraph that is showing its formatting: found in
    // its text by what was selected.
    const picked = window.getSelection?.();
    const words = picked?.toString() || '';
    if (words.trim()) {
      const hit = blocks.find((b) => {
        const node = inputs.current.get(b.key);
        return node && picked.anchorNode && node.contains(picked.anchorNode);
      });
      if (hit) {
        const at = hit.text.indexOf(words);
        if (at >= 0) return { key: hit.key, start: at, end: at + words.length };
        setStatus('That selection crosses differently formatted text - select within one part, or click in to edit.');
        return null;
      }
    }
    if (lastSel.current && lastSel.current.key === focusedKey) return lastSel.current;
    return null;
  };
  const onSelection = (fn) => {
    const sel = currentSelection();
    if (!sel) { setStatus('Select the words to format first.'); return; }
    const block = blocks.find((b) => b.key === sel.key);
    if (!block) return;
    const result = fn(block.text, sel.start, sel.end);
    lastSel.current = { key: sel.key, start: result.start, end: result.end };
    setFocusedKey(sel.key);
    change(sel.key, { text: result.text });
    setRendered(sel.key);
  };
  const formatSelection = (kind) => onSelection((text, start, end) => applyFormat(text, start, end, kind));
  const focusedBlock = blocks.find((b) => b.key === focusedKey);
  const setBlockType = (type) => {
    if (!focusedBlock) { setStatus('Click into a paragraph first.'); return; }
    change(focusedBlock.key, { type, ...(type === 'todo' ? { checked: false } : {}) });
  };
  const setAlign = (align) => {
    if (!focusedBlock) { setStatus('Click into a paragraph first.'); return; }
    change(focusedBlock.key, { align: align === 'left' ? undefined : align });
  };
  const insertText = (words, ownLine = false) => {
    const el = editingBox();
    if (!el || ownLine) { insertAfter(focusedKey || blocks[blocks.length - 1].key, newBlock('paragraph', words)); return; }
    const at = el.selectionStart;
    change(focusedKey, { text: el.value.slice(0, at) + words + el.value.slice(el.selectionEnd) });
  };
  const insertLink = () => {
    const url = (window.prompt('Link address (https://…)') || '').trim();
    if (!/^https?:\/\/\S+$/.test(url)) { if (url) setStatus('Use a full address that starts with https://'); return; }
    const el = editingBox();
    if (el && el.selectionEnd > el.selectionStart) onSelection((text, start, end) => {
      const label = text.slice(start, end).replace(/[[\]]/g, '');
      const link = `[${label}](${url})`;
      return { text: text.slice(0, start) + link + text.slice(end), start, end: start + link.length };
    });
    else insertText(`[${url}](${url})`);
  };
  const replaceAll = (find, replacement) => {
    if (!find) return 0;
    let count = 0;
    const next = blocks.map((b) => {
      if (b.type === 'media' || !b.text.includes(find)) return b;
      count += b.text.split(find).length - 1;
      return { ...b, text: b.text.split(find).join(replacement) };
    });
    if (count) commit(next);
    return count;
  };
  const saveAsCopy = async () => {
    await save();
    const copy = await pagesApi('', { method: 'POST', body: JSON.stringify({ title: `${title || 'Untitled'} (copy)`, content: serializeBlocks(blocks) }) });
    setStatus(copy?.id ? `Saved a copy: ${copy.title}` : 'Could not make a copy.');
    if (copy?.id) onOpenPage?.(copy.id);
  };
  const plainWords = blocks.filter((b) => b.type !== 'media').map((b) => plainText(b.text)).join(' ');
  const wordCount = (plainWords.match(/\S+/g) || []).length;

  const insertAfter = (key, block) => {
    const i = indexOf(key);
    const next = [...blocks.slice(0, i + 1), block, ...blocks.slice(i + 1)];
    commit(next);
    moveTo({ key: block.key, at: 0 });
  };

  const onKeyDown = (block) => (e) => {
    if (slash) return;                                  // the menu has the keys
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      formatSelection({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    const el = e.currentTarget;
    const caret = typeof el.selectionStart === 'number' ? el.selectionStart : 0;
    const atEnd = typeof el.selectionEnd === 'number' ? el.selectionEnd === el.value.length : true;
    const i = indexOf(block.key);

    if (block.type === 'code' && e.key === 'Tab') {
      e.preventDefault();
      change(block.key, { text: `${block.text.slice(0, caret)}  ${block.text.slice(caret)}` });
      moveTo({ key: block.key, at: caret + 2 });
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code') {
      e.preventDefault();
      if (LIST_BLOCKS.has(block.type) && !block.text) {     // empty list item: end the list
        change(block.key, { type: 'paragraph' });
        return;
      }
      const before = WHOLE.has(block.type) ? '' : block.text.slice(0, caret);
      const after = WHOLE.has(block.type) ? '' : block.text.slice(caret);
      const added = newBlock(LIST_BLOCKS.has(block.type) ? block.type : 'paragraph', after);
      const next = [...blocks];
      if (!WHOLE.has(block.type)) next[i] = { ...block, text: before };
      next.splice(i + 1, 0, added);
      commit(next);
      moveTo({ key: added.key, at: 0 });
      return;
    }
    if (e.key === 'Enter' && e.shiftKey && block.type === 'code') return;
    if (e.key === 'Backspace') {
      const prev = blocks[i - 1];
      const next = [...blocks];
      if (WHOLE.has(block.type)) {                        // a divider or a picture goes in one press
        e.preventDefault();
        next.splice(i, 1);
        if (!next.length) next.push(newBlock());
        commit(next);
        moveTo({ key: (prev || next[0]).key, at: 'end' });
      } else if (caret === 0 && el.selectionEnd === 0) {
        if (block.type !== 'paragraph') {                 // first press: back to plain text
          e.preventDefault();
          change(block.key, { type: 'paragraph' });
        } else if (WHOLE.has(prev?.type)) {
          e.preventDefault();
          next.splice(i - 1, 1);
          commit(next);
          moveTo({ key: block.key, at: 0 });
        } else if (prev && prev.type !== 'code') {        // join with the block above
          e.preventDefault();
          next[i - 1] = { ...prev, text: prev.text + block.text };
          next.splice(i, 1);
          commit(next);
          moveTo({ key: prev.key, at: prev.text.length });
        }
      }
      return;
    }
    if (e.key === 'ArrowUp' && caret === 0 && i > 0) { e.preventDefault(); moveTo({ key: blocks[i - 1].key, at: 'end' }); }
    if (e.key === 'ArrowDown' && atEnd && i < blocks.length - 1) { e.preventDefault(); moveTo({ key: blocks[i + 1].key, at: 0 }); }
  };

  const pickFromSlash = async (type) => {
    const key = slash.key;
    setSlash(null);
    if (type === 'subpage') {
      change(key, { text: '' });
      const child = await onCreateChild(page.id);
      if (child) {
        const next = blocks.map((b) => (b.key === key ? { ...b, type: 'paragraph', text: pageLink(child.id, child.title) } : b));
        commit(next);
        await save();
        onOpenPage(child.id);         // straight into the new page, as a sub-page is made to be written in
      }
      return;
    }
    if (type === 'ai') {
      change(key, { text: '' });
      setAi({ blockKey: key, selection: '', instruction: '', busy: false });
      return;
    }
    if (type === 'diagram') {
      const diagram = newDiagram();
      commit(blocks.map((b) => (b.key === key ? { ...diagram, key } : b)));
      moveTo({ key, at: diagram.text.length });
      return;
    }
    if (type === 'table') {
      const table = newTable();
      commit(blocks.map((b) => (b.key === key ? { ...table, key } : b)));
      return;
    }
    change(key, { type, text: '', checked: false });
    moveTo({ key, at: 0 });
  };

  const openAi = () => {
    const el = focusedKey && inputs.current.get(focusedKey);
    const selection = el && typeof el.selectionStart === 'number' && el.selectionEnd > el.selectionStart
      ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
    setAi({ blockKey: focusedKey || blocks[blocks.length - 1].key, selection, instruction: '', busy: false });
  };

  const runAi = async () => {
    await save();
    setAi((a) => ({ ...a, busy: true, error: '', result: '' }));
    try {
      const res = await pagesApi(`/${page.id}/ask`, { method: 'POST', body: JSON.stringify({ instruction: ai.instruction, selection: ai.selection }) });
      // A model-written diagram that will not draw is left out, not shown as a syntax error.
      const text = await (await import('../utils/officeMedia')).keepDrawable(res.text || '');
      setAi((a) => ({ ...a, busy: false, result: text, model: res.model, style: res.style, docStyle: res.doc_style, research: res.research }));
      // The researched work's references were added to the library: show them.
      if (res.research) pagesApi('/references').then((r) => setRefs(r.references || [])).catch(() => {});
    } catch (err) {
      setAi((a) => ({ ...a, busy: false, error: err.message }));
    }
  };

  const useAi = (replace) => {
    const added = parseBlocks(ai.result);
    const i = Math.max(0, indexOf(ai.blockKey));
    const next = [...blocks];
    if (replace && ai.selection) {
      const target = next[i];
      if (target && target.text.includes(ai.selection) && added.length === 1) next[i] = { ...target, text: target.text.replace(ai.selection, added[0].text) };
      else next.splice(i, 1, ...added);
    } else if (next[i] && !next[i].text && next[i].type === 'paragraph') next.splice(i, 1, ...added);
    else next.splice(i + 1, 0, ...added);
    commit(next);
    // A deck drafted by AI gets a look that suits its topic (pages.deck_style)
    // - the theme, transition and animation are chosen, not left for later.
    if (ai.style && themes?.[ai.style.theme]) {
      setTheme(ai.style.theme); setTransition(ai.style.transition); setAnimation(ai.style.animation);
      queue({ theme: ai.style.theme, transition: ai.style.transition, animation: ai.style.animation });
      setView('slides');
    }
    // A researched resume or paper gets the layout its research found:
    // ATS-safe for a resume; the journal's columns and citation style for a paper.
    if (ai.docStyle) { const next = { ...docStyle, ...ai.docStyle }; setDocStyle(next); queue({ doc_style: next }); }
    setAi(null);
  };

  const exportAs = async (format) => {
    setExporting(format);
    try {
      if (await save() === false) throw new Error('Save your current edits successfully before exporting. They remain open in the editor.');
      if (format.startsWith('send-')) {
        // To whoever paired the Telegram or Slack bot (Settings -> Gateway & Bots).
        const to = format.slice(5);
        await pagesApi(`/${page.id}/send`, { method: 'POST', body: JSON.stringify({ to }) });
        setStatus(`Sent to ${to === 'slack' ? 'Slack' : 'Telegram'}`);
        return;
      }
      setStatus(await exportPage(page.id, format));
    } catch (err) {
      setStatus(`${format.startsWith('send-') ? 'Not sent' : 'Export failed'}: ${err.message}`);
    } finally {
      setExporting('');
    }
  };

  // A new deck opens with Ask AI ready, so it can be drafted in one line.
  useEffect(() => {
    // A deck gets its one AI bar ready instead (DeckView startWithCommand).
    if (startWithAi && view !== 'slides') setAi({ blockKey: blocks[0].key, selection: '', instruction: 'Write a 6-slide deck about ', busy: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const EXPORTS = [['pdf', 'PDF document'], ['docx', 'Word'], ['md', 'Markdown'], ['pptx', 'PowerPoint slides'], ['slides', 'PDF slides'],
    ['send-slack', 'Send to Slack'], ['send-telegram', 'Send to Telegram']];
  const aiPanel = ai && (

        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto w-[min(640px,calc(100%-2rem))] rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-600 dark:text-zinc-400">
            <span className="flex items-center gap-1"><Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              {ai.selection ? `About the selected text (${ai.selection.length} characters)` : 'Writes below the current block'}</span>
            <button type="button" aria-label="Close" onClick={() => {
              // A new deck closed without asking AI starts from the outline instead.
              if (startWithAi && blocks.length === 1 && !blocks[0].text) commit(parseBlocks(DECK_TEMPLATE));
              setAi(null);
            }}><X className="h-4 w-4" /></button>
          </div>
          {!ai.result && (recipes.length > 0 || ai.instruction.trim()) && (
            /* Recipes: requests saved to run again on any page. */
            <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
              {recipes.map((r) => (
                <span key={r.id} className="inline-flex items-center rounded-full border border-indigo-500/40 bg-indigo-500/10">
                  <button type="button" disabled={ai.busy} onClick={() => setAi({ ...ai, instruction: r.instruction })}
                          title={r.instruction} className="px-2 py-0.5 font-semibold text-indigo-700 dark:text-indigo-300">{r.name}</button>
                  <button type="button" aria-label={`Remove ${r.name}`} onClick={() => removeRecipe(r.id)}
                          className="pr-1.5 text-zinc-600 dark:text-zinc-400 hover:text-rose-500">×</button>
                </span>
              ))}
              {ai.instruction.trim() && !recipes.some((r) => r.instruction === ai.instruction.trim()) && (
                <button type="button" onClick={() => saveRecipe(ai.instruction)} className="px-1 font-bold text-indigo-600 dark:text-indigo-300">
                  + Save as recipe
                </button>
              )}
            </div>
          )}
          {!ai.result && (
            <form onSubmit={(e) => { e.preventDefault(); if (ai.instruction.trim()) runAi(); }} className="flex gap-2">
              <input autoFocus value={ai.instruction} disabled={ai.busy} onChange={(e) => setAi({ ...ai, instruction: e.target.value })}
                     placeholder={ai.selection ? 'Make it shorter, fix grammar, translate to Hindi…' : 'Write an outline for…, summarise this page, list next steps…'}
                     className="flex-1 rounded-xl border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700" />
              <button type="submit" disabled={ai.busy || !ai.instruction.trim()} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
                {ai.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Ask'}
              </button>
            </form>
          )}
          <WorkingBar busy={Boolean(ai.busy)} expectSeconds={/\b(resume|résumé|cv|paper|thesis|dissertation|manuscript|review)\b/i.test(ai.instruction || '') ? 200 : 90} className="mt-2"
                      label={/\b(resume|résumé|cv)\b/i.test(ai.instruction || '') ? 'Researching the company, the role and ATS rules on the web, then writing'
                        : /\b(paper|thesis|dissertation|manuscript|review)\b/i.test(ai.instruction || '') ? 'Researching the journal guidelines and published works, then writing'
                          : 'Writing with AI, finding pictures and drawing diagrams'} />
          {ai.error && <p className="mt-2 text-sm text-rose-500">{ai.error}</p>}
          {ai.result && (
            <>
              {ai.research && (
                <details className="mb-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-2 text-xs" open>
                  <summary className="cursor-pointer font-bold">Researched first: {ai.research.sources.length} sources read{ai.docStyle ? ` · layout: ${ai.docStyle.columns === 2 ? 'two columns' : 'one column'}${ai.docStyle.citation_style ? `, ${ai.docStyle.citation_style.toUpperCase()} citations` : ''}` : ''}</summary>
                  <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                    {ai.research.sources.map((src, i) => <li key={i} className="truncate"><span className="text-zinc-500">{src.domain}</span> · {src.title}</li>)}
                  </ul>
                </details>
              )}
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl bg-zinc-100 p-3 text-sm dark:bg-zinc-800">{ai.result}</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-zinc-600 dark:text-zinc-400">{ai.model}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setAi({ ...ai, result: '' })} className="rounded-lg px-2 py-1 text-xs font-bold">Try again</button>
                  {ai.selection && <button type="button" onClick={() => useAi(true)} className="rounded-lg border border-indigo-500 px-2 py-1 text-xs font-bold text-indigo-600 dark:text-indigo-300">Replace selection</button>}
                  <button type="button" onClick={() => useAi(false)} className="rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white">Insert</button>
                </div>
              </div>
            </>
          )}
        </div>
  );
  let number = 0;
  const figureNumbers = numberFigures(blocks);
  // Citations in the chosen style; the bibliography, table of contents and
  // page breaks drawn where they are; numbered headings (Word's Layout tab).
  const citeStyle = docStyle.citation_style || 'apa';
  const allText = blocks.map((b) => b.text || '').join('\n');
  const citeOrder = citationOrder(allText);
  const headingNumbers = new Map();
  if (docStyle.heading_numbers) {
    const n = [0, 0, 0];
    for (const b of blocks) {
      const level = { h1: 0, h2: 1, h3: 2 }[b.type];
      if (level === undefined) continue;
      n[level] += 1;
      for (let d = level + 1; d < 3; d += 1) n[d] = 0;
      headingNumbers.set(b.key, n.slice(0, level + 1).join('.') + (level === 0 ? '.' : ''));
    }
  }
  const cite = {
    text: (t) => (String(t || '').includes('[@') ? renderCitations(t, refs, citeStyle, citeOrder) : t),
    special: (b) => {
      const marker = String(b.text || '').trim().toLowerCase();
      if (b.type !== 'paragraph') return null;
      if (marker === '[[pagebreak]]') return <div className="my-2 border-t-2 border-dashed border-zinc-300 pt-1 text-center text-[11px] text-zinc-500 dark:border-zinc-700">Page break</div>;
      if (marker === '[[toc]]') {
        return (
          <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
            <p className="mb-1 font-bold">Contents</p>
            {blocks.filter((h) => ['h1', 'h2', 'h3'].includes(h.type)).map((h) => (
              <p key={h.key} className="text-sm" style={{ paddingLeft: { h1: 0, h2: 16, h3: 32 }[h.type] }}>{headingNumbers.get(h.key) ? `${headingNumbers.get(h.key)} ` : ''}{plainText(h.text)}</p>
            ))}
          </div>
        );
      }
      if (marker === '[[bibliography]]') {
        const list = bibliography(allText, refs, citeStyle);
        return (
          <div>
            <p className="mb-2 text-xl font-bold">{BIB_HEADING[citeStyle] || 'References'}</p>
            {!list.length && <p className="text-sm text-zinc-500">No references yet - References tab → Insert citation.</p>}
            {list.map((entry, i) => <p key={i} className="mb-1.5 text-sm" style={citeStyle === 'apa' || citeStyle === 'mla' || citeStyle === 'chicago' || citeStyle === 'harvard' ? { paddingLeft: 24, textIndent: -24 } : undefined}>{entry}</p>)}
          </div>
        );
      }
      return null;
    },
  };
  const presentNow = async () => { await save(); setPresenting(true); };
  const deckOverlays = (
    <>
      {presenting && themes && (
        <SlideShow slides={splitSlides(title, blocks)} theme={themes[theme] || themes.midnight} titles={titles}
                   transition={transition} animation={animation} background={background} onClose={() => setPresenting(false)} />
      )}
    </>
  );
  if (view === 'slides' && themes) {
    return (
      <div className="h-full min-h-[560px]">
        <DeckView title={title} onTitle={(text) => { setTitle(text); onTitle(text); queue({ title: text }); }}
                  blocks={blocks} commit={commit} themes={themes} theme={theme} titles={titles}
                  onTheme={(id) => { setTheme(id); queue({ theme: id }); }}
                  transition={transition} onTransition={(id) => { setTransition(id); queue({ transition: id }); }}
                  animation={animation} onAnimation={(id) => { setAnimation(id); queue({ animation: id }); }}
                  background={background} onBackground={(id) => { setBackground(id); queue({ background: id }); }}
                  onUploadMedia={async (file) => {
                    const form = new FormData(); form.append('file', file);
                    return pagesApi('/assets', { method: 'POST', body: form });
                  }}
                  onCommand={async (words) => {
                    // The look is applied at once; new slides go at the end of the deck.
                    await save();
                    const res = await pagesApi(`/${page.id}/deck-command`, { method: 'POST', body: JSON.stringify({ command: words }) });
                    const look = res.look || {};
                    const patch = {};
                    if (look.theme && themes?.[look.theme]) { setTheme(look.theme); patch.theme = look.theme; }
                    if (look.transition) { setTransition(look.transition); patch.transition = look.transition; }
                    if (look.animation) { setAnimation(look.animation); patch.animation = look.animation; }
                    if (look.background) { setBackground(look.background); patch.background = look.background; }
                    // The whole deck as edited (slides changed, deleted or moved in
                    // place; added only when asked) - one undo step. Older servers
                    // could only append, which is what "add" is.
                    if (res.deck) commit(parseBlocks(await (await import('../utils/officeMedia')).keepDrawable(res.deck)));
                    else if (res.add) commit([...blocks, ...parseBlocks(res.add)]);
                    if (Object.keys(patch).length) queue(patch);
                    return res.say || 'Done.';
                  }}
                  onPresent={presentNow} onOutline={() => setView('outline')}
                  startWithCommand={startWithAi && blocks.length <= 1 && !blocks[0]?.text ? 'Make a 6-slide deck about ' : ''}
                  onAskAi={() => setAi({ blockKey: blocks[blocks.length - 1].key, selection: '', instruction: '', busy: false })} />
        {deckOverlays}
        {ai && aiPanel}
      </div>
    );
  }
  return (
    <div className="min-h-full bg-zinc-100 px-2 pb-40 pt-4 sm:px-6 sm:pt-6 dark:bg-[#0b0c10]">
    <div className="mx-auto max-w-[1100px]">
      <DocRibbon status={status} blockType={focusedBlock?.type} align={focusedBlock?.align} docStyle={docStyle}
                 onDocStyle={(patch) => { const next = { ...docStyle, ...patch }; setDocStyle(next); queue({ doc_style: next }); }}
                 onFormat={formatSelection} onClear={() => onSelection(clearFormat)} onBlockType={setBlockType} onAlign={setAlign}
                 onUndo={undo} onRedo={redo} canUndo={history.current.past.length > 0} canRedo={history.current.future.length > 0}
                 onInsertMedia={(kind) => insertAfter(focusedKey || blocks[blocks.length - 1].key, newBlock('media', `${kind}: `))}
                 onInsertLink={insertLink} onInsertText={insertText}
                 onInsertBlock={(type) => insertAfter(focusedKey || blocks[blocks.length - 1].key, type === 'table' ? newTable() : type === 'diagram' ? newDiagram() : newBlock(type, ''))}
                 onSave={async () => { const ok = await save(); setStatus(ok === false ? 'Not saved - see the message above.' : 'Saved'); }}
                 onSaveAs={saveAsCopy} onExport={exportAs} exporting={exporting}
                 words={wordCount} chars={plainWords.length} onReplaceAll={replaceAll}
                 onAskAi={(instruction) => setAi({ blockKey: blocks[blocks.length - 1].key, selection: '', instruction, busy: false })}
                 onReferences={(tab) => setRefsTab(tab)} onOpenAi={openAi} onPresent={presentNow}
                 onSlides={themes ? () => setView('slides') : undefined} onMeeting={() => setMeetingOpen(true)} />
      {refsTab && <ReferencesDialog refs={refs} style={docStyle.citation_style || 'apa'} startTab={refsTab} onClose={() => setRefsTab('')}
                                    onChange={setRefs} onCite={(keys) => insertText(`[${keys.map((k) => `@${k}`).join('; ')}]`)} />}
    </div>
    <div style={{
           maxWidth: { a4: 794, letter: 816, wide: 1100 }[docStyle.page_size || 'a4'],
           fontFamily: docStyle.font ? `${docStyle.font}, Inter, system-ui, sans-serif` : undefined,
           fontSize: docStyle.font_size ? `${docStyle.font_size / 0.75}px` : '15px',
           lineHeight: docStyle.line_spacing ? String(docStyle.line_spacing * 1.15) : '1.75',
           paddingLeft: { narrow: 36, normal: 72, wide: 108 }[docStyle.margins || 'normal'],
           paddingRight: { narrow: 36, normal: 72, wide: 108 }[docStyle.margins || 'normal'],
           maxWidth: docStyle.orientation === 'landscape' ? 1123 : { a4: 794, letter: 816, wide: 1100 }[docStyle.page_size || 'a4'],
         }}
         className="doc-paper mx-auto rounded-md bg-white pb-24 pt-5 shadow-[0_1px_3px_rgba(0,0,0,0.08),0_12px_40px_-12px_rgba(0,0,0,0.18)] ring-1 ring-zinc-200 sm:min-h-[1056px] sm:pt-8 dark:bg-zinc-900 dark:ring-zinc-800">
      {/* No bar above the page: Ask AI, Slides, Present and Download live in the ribbon (owner, 2026-11-23). */}
      {conflict && (
        <div className="mb-4 flex items-center justify-between rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          This page was changed in another window. Your last edits here were not saved.
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-white">Reload</button>
        </div>
      )}
      {meetingOpen && <MeetingBar pageId={page.id} save={save} onEnhanced={(text) => {
        // The notes go on top; what was typed during the meeting stays below them.
        const typed = blocks.some((b) => b.text.trim());
        commit([...parseBlocks(text), ...(typed ? parseBlocks('## My notes') : []), ...(typed ? blocks : [])]);
      }} />}
      <input value={title} placeholder="Untitled" aria-label="Page title"
             onChange={(e) => { setTitle(e.target.value); onTitle(e.target.value); queue({ title: e.target.value }); }}
             onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); moveTo({ key: blocks[0].key, at: 0 }); } }}
             className="mb-4 w-full bg-transparent text-4xl font-extrabold outline-none placeholder:text-zinc-300 dark:placeholder:text-zinc-500" />
      {docStyle.header && <p className="-mt-2 mb-4 border-b border-zinc-100 pb-1 text-center text-xs text-zinc-500 dark:border-zinc-800">{docStyle.header}</p>}
      <div className="space-y-1 flow-root" data-doc-column
           style={docStyle.columns === 2 ? { columnCount: 2, columnGap: 32 } : undefined}>
        {blocks.map((block, index) => {
          // "Table: AGV and AMR compared" right above a table is that table's
          // caption: shown once, as "Table 1: ..." (2026-11-23).
          const tableLabel = /^\s*\**\s*table\s*\d*\s*[:.\-–]\s*(.+?)\**\s*$/i;
          if (block.type === 'paragraph' && blocks[index + 1]?.type === 'table' && tableLabel.test(block.text || '') && focusedKey !== block.key) return null;
          if (block.type === 'table' && blocks[index - 1]?.type === 'paragraph' && tableLabel.test(blocks[index - 1].text || '')) {
            block = { ...block, caption: tableLabel.exec(blocks[index - 1].text)[1] };
          }
          number = block.type === 'numbered' ? number + 1 : 0;
          return (
            <div key={block.key}
                 style={(() => {
                   if (block.type !== 'media' || !block.url) return undefined;
                   const a = readMedia(block.text).attrs;
                   if (!a.wrap) return undefined;
                   const w = liveWidths[block.key] || a.w || 40;
                   return a.wrap === 'left' ? { float: 'left', width: `${w}%`, marginRight: 20 } : { float: 'right', width: `${w}%`, marginLeft: 20 };
                 })()}
                 className={`group/blk relative ${dragOver === block.key ? 'border-t-2 border-indigo-500' : ''}`}
                 draggable={block.type === 'media'}
                 onDragStart={(e) => { if (block.type !== 'media') return; setDragKey(block.key); e.dataTransfer.effectAllowed = 'move'; }}
                 onDragOver={(e) => { if (!dragKey) return; e.preventDefault(); setDragOver(block.key); }}
                 onDragLeave={() => setDragOver((k) => (k === block.key ? null : k))}
                 onDrop={(e) => {
                   if (!dragKey) return;
                   e.preventDefault();
                   const moving = blocks.find((b) => b.key === dragKey);
                   const rest = blocks.filter((b) => b.key !== dragKey);
                   const at = rest.findIndex((b) => b.key === block.key);
                   if (moving && at >= 0) commit([...rest.slice(0, at), moving, ...rest.slice(at)]);
                   setDragKey(null); setDragOver(null);
                 }}
                 onDragEnd={() => { setDragKey(null); setDragOver(null); }}>
              {block.type === 'media' && block.url && (
                <span className="absolute -left-6 top-2 hidden cursor-grab select-none text-zinc-500 group-hover/blk:block dark:text-zinc-400" title="Drag to move this picture">⠿</span>
              )}
              <Block block={block} number={number} figureLabel={figureNumbers.get(block.key)} cite={cite} headingNo={headingNumbers.get(block.key)} focused={focusedKey === block.key && rendered !== block.key}
                     onRemove={() => { const next = blocks.filter((b) => b.key !== block.key); commit(next.length ? next : [newBlock()]); }}
                     onResize={(w) => setLiveWidths((m) => ({ ...m, [block.key]: w }))}
                     onMove={(step) => {
                       const i = indexOf(block.key); const j = i + step;
                       if (j < 0 || j >= blocks.length) return;
                       const next = [...blocks]; [next[i], next[j]] = [next[j], next[i]]; commit(next);
                     }}
                     onFocus={() => { setFocusedKey(block.key); if (rendered === block.key) setRendered(null); }}
                     onActivate={() => { setRendered(null); lastSel.current = null; moveTo({ key: block.key, at: 'end' }); }}
                     onChange={(patch) => change(block.key, patch)}
                     onKeyDown={onKeyDown(block)} onOpenPage={onOpenPage} registerInput={registerInput} titles={titles} />
              {slash?.key === block.key && (
                <SlashMenu query={block.text.slice(1)} onPick={pickFromSlash} active={slashActive} setActive={setSlashActive}
                           onClose={() => { setSlash(null); change(block.key, { text: '' }); }} />
              )}
            </div>
          );
        })}
      </div>
      <button type="button" aria-label="Add a block" onClick={() => insertAfter(blocks[blocks.length - 1].key, newBlock())}
              className="mt-2 h-24 w-full cursor-text" />

      {deckOverlays}
      {ai && aiPanel}
    </div>
    </div>
  );
}

function Tree({ pages, parentId, depth, activeId, open, toggle, onOpen, onAdd, onTrash }) {
  const children = pages.filter((p) => (p.parent_id || null) === parentId);
  return children.map((p) => {
    const hasKids = pages.some((c) => c.parent_id === p.id);
    return (
      <div key={p.id}>
        <div className={`group flex items-center gap-1 rounded-lg pr-1 text-sm ${activeId === p.id ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'}`}
             style={{ paddingLeft: 4 + depth * 14 }}>
          <button type="button" aria-label={open.has(p.id) ? 'Collapse' : 'Expand'} onClick={() => toggle(p.id)}
                  className={`rounded p-0.5 ${hasKids ? '' : 'invisible'}`}>
            {open.has(p.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          <button type="button" onClick={() => onOpen(p.id)} className="min-w-0 flex-1 truncate py-1.5 text-left">
            {p.icon || (p.kind === 'sheet' ? '📊' : '📄')} {p.title || 'Untitled'}
          </button>
          <button type="button" title="Add a page inside" onClick={() => onAdd(p.id)} className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"><Plus className="h-3.5 w-3.5" /></button>
          <button type="button" title="Move to trash" onClick={() => onTrash(p.id)} className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
        {open.has(p.id) && <Tree pages={pages} parentId={p.id} depth={depth + 1} activeId={activeId} open={open} toggle={toggle} onOpen={onOpen} onAdd={onAdd} onTrash={onTrash} />}
      </div>
    );
  });
}

/** Templates on the Office Suite home, beside the blank files. */
export default function PagesView() {
  const [pages, setPages] = useState(null);
  const [trash, setTrash] = useState([]);
  const [current, setCurrent] = useState(null);
  const [open, setOpen] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState(null);        // { busy, text, sources, model, error } - Ask across pages

  const load = useCallback(async () => {
    try {
      const data = await pagesApi('');
      setPages(data.pages);
      setTrash(data.trash);
    } catch (err) {
      setError(err.message);
      setPages([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // The slide themes, from the backend that also uses them for PowerPoint and PDF.
  const [themes, setThemes] = useState(null);
  useEffect(() => { pagesApi('/themes').then((t) => setThemes(t.themes)).catch(() => {}); }, []);

  const openPage = useCallback(async (id) => {
    setError('');
    try {
      const page = await pagesApi(`/${id}`);
      setCurrent(page);
      setOpen((o) => {   // show where it is in the tree
        const next = new Set(o);
        let parent = page.parent_id;
        while (parent) { next.add(parent); parent = (pages || []).find((p) => p.id === parent)?.parent_id; }
        return next;
      });
    } catch (err) {
      setError(err.message);
    }
  }, [pages]);

  const create = useCallback(async (parentId = null, start = {}) => {
    try {
      const page = await pagesApi('', { method: 'POST', body: JSON.stringify({ parent_id: parentId, ...start }) });
      await load();
      if (parentId) setOpen((o) => new Set(o).add(parentId));
      return page;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, [load]);

  const add = useCallback(async (parentId) => { const page = await create(parentId); if (page) setCurrent(page); }, [create]);
  const addDeck = useCallback(async () => {
    const page = await create(null, { title: 'New deck' });
    if (page) setCurrent({ ...page, startWithAi: true });
  }, [create]);
  const addSheet = useCallback(async () => {
    const page = await create(null, { title: 'New sheet', kind: 'sheet' });
    if (page) setCurrent(page);
  }, [create]);
  const addMeeting = useCallback(async () => {
    const page = await create(null, { title: 'Meeting Notes', content: '# Meeting Notes\n\n## Attendees\n\n## Summary & Decisions\n\n## Action Items\n- [ ] ' });
    if (page) setCurrent(page);
  }, [create]);

  useEffect(() => {
    const checkAction = () => {
      try {
        const openId = sessionStorage.getItem('sm_pages_open_id');
        if (openId) {
          sessionStorage.removeItem('sm_pages_open_id');
          load();
          openPage(openId);
          return;
        }
        const action = sessionStorage.getItem('sm_pages_initial_action');
        if (!action) return;
        sessionStorage.removeItem('sm_pages_initial_action');
        if (action === 'deck') addDeck();
        else if (action === 'sheet') addSheet();
        else if (action === 'meeting') addMeeting();
        else if (action === 'doc') add(null);
      } catch {}
    };
    checkAction();
    window.addEventListener('smaran:navigate', checkAction);
    return () => window.removeEventListener('smaran:navigate', checkAction);
  }, [add, addDeck, addSheet, addMeeting, load, openPage]);
  const importInput = useRef(null);
  const importFile = async (file) => {
    if (!file) return;
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const page = await pagesApi('/import', { method: 'POST', body: form });
      await load();
      setCurrent(page);
    } catch (err) {
      setError(`Could not open ${file.name}: ${err.message}`);
    }
  };

  const toTrash = async (id) => {
    await pagesApi(`/${id}`, { method: 'DELETE' });
    if (current && (current.id === id)) setCurrent(null);
    load();
  };

  useEffect(() => {
    if (!query.trim()) { setResults(null); return undefined; }
    const t = setTimeout(async () => {
      try { setResults((await pagesApi(`/search?q=${encodeURIComponent(query)}`)).results); } catch { setResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const askPages = async () => {
    setAnswer({ busy: true });
    try {
      const res = await meetingsApi('/ask', { method: 'POST', body: JSON.stringify({ question: query.trim() }) });
      setAnswer({ text: res.answer, sources: res.sources, model: res.model });
    } catch (err) {
      setAnswer({ error: err.message });
    }
  };

  const onSaved = useCallback((saved) => {
    setPages((list) => (list || []).map((p) => (p.id === saved.id ? { ...p, ...saved } : p)));
  }, []);
  const onTitle = useCallback((title) => {
    setPages((list) => (list || []).map((p) => (p.id === current?.id ? { ...p, title: title || 'Untitled' } : p)));
  }, [current?.id]);

  // Links to other pages show the page's current title, not the one it had when linked.
  const titles = useMemo(() => new Map((pages || []).map((p) => [p.id, p.title])), [pages]);

  // The page list folds away for more room (Ctrl+\ too); remembered.
  const [listShut, setListShut] = useState(() => { try { return localStorage.getItem('smaran.pages.listShut') === '1'; } catch { return false; } });
  const shutList = (v) => { setListShut(v); try { localStorage.setItem('smaran.pages.listShut', v ? '1' : '0'); } catch { /* private mode */ } };
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); setListShut((v) => { try { localStorage.setItem('smaran.pages.listShut', v ? '0' : '1'); } catch { /* */ } return !v; }); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggle = (id) => setOpen((o) => { const next = new Set(o); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 sm-cyber-grid">
      {listShut && current && (
        <button type="button" onClick={() => shutList(false)} title="Show page list (Ctrl+\)" aria-label="Show page list"
                className="hidden w-9 shrink-0 items-start justify-center border-r border-indigo-500/15 bg-white/85 pt-4 text-zinc-700 hover:text-indigo-600 sm:flex dark:border-indigo-500/20 dark:bg-[#0d0e15]/90 dark:text-zinc-300">
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      )}
      <aside className={`${current && listShut ? 'hidden' : current ? 'hidden sm:flex' : 'hidden lg:flex'} w-full shrink-0 flex-col border-r sm:w-68 border-indigo-500/15 bg-white/85 dark:border-indigo-500/20 dark:bg-[#0d0e15]/90 backdrop-blur-xl`}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 pb-3 pt-4 border-b border-zinc-200/60 dark:border-zinc-800/60">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <FileText className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Office Suite</h2>
              <p className="text-[10px] font-semibold text-zinc-600 dark:text-zinc-400">Docs · Slide Decks · Sheets</p>
            </div>
            {current && (
              <button type="button" onClick={() => shutList(true)} title="Hide page list (Ctrl+\)" aria-label="Hide page list"
                      className="ml-auto hidden rounded-lg p-1.5 text-zinc-700 hover:bg-zinc-200 sm:block dark:text-zinc-300 dark:hover:bg-zinc-800">
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:gap-1">
            <button type="button" title="Import Word, PowerPoint, Excel or CSV" aria-label="Import Word, PowerPoint, Excel or CSV" onClick={() => importInput.current?.click()} className="flex min-h-11 items-center gap-2 rounded-lg bg-indigo-500/10 px-2 text-xs font-semibold hover:bg-indigo-500/15 sm:min-h-0 sm:bg-transparent sm:p-1.5"><Upload className="h-4 w-4" /><span className="sm:hidden">Import</span></button>
            <input ref={importInput} type="file" accept=".docx,.pptx,.xlsx,.xlsm,.csv" hidden aria-label="Import Office document"
                   onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" title="New sheet" onClick={addSheet} className="flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500/10 px-2 text-xs font-semibold hover:bg-emerald-500/15 sm:min-h-0 sm:bg-transparent sm:p-1.5"><Sheet className="h-4 w-4" /><span className="sm:hidden">Spreadsheet</span></button>
            <button type="button" title="New deck (slides)" onClick={addDeck} className="flex min-h-11 items-center gap-2 rounded-lg bg-violet-500/10 px-2 text-xs font-semibold hover:bg-violet-500/15 sm:min-h-0 sm:bg-transparent sm:p-1.5"><Presentation className="h-4 w-4" /><span className="sm:hidden">Presentation</span></button>
            <button type="button" title="New page" onClick={() => add(null)} className="flex min-h-11 items-center gap-2 rounded-lg bg-indigo-500/10 px-2 text-xs font-semibold hover:bg-indigo-500/15 sm:min-h-0 sm:bg-transparent sm:p-1.5"><FilePlus2 className="h-4 w-4" /><span className="sm:hidden">New document</span></button>
          </div>
        </div>
        <label className="mx-3 my-2.5 flex items-center gap-2 rounded-xl border border-indigo-500/20 bg-zinc-50/80 dark:bg-zinc-900/80 px-2.5 py-2 text-xs shadow-inner">
          <Search className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setAnswer(null); }} placeholder="Search or ask AI across pages…" aria-label="Search pages"
                 onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) askPages(); }} className="w-full bg-transparent outline-none font-medium" />
          <button type="button" title="Ask AI across all pages and meetings (Enter)" disabled={!query.trim() || answer?.busy} onClick={askPages}
                  className="rounded-lg p-1 text-indigo-500 hover:bg-indigo-500/15 disabled:opacity-40">
            {answer?.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          </button>
        </label>
        {!current && error && <p role="alert" className="mx-3 mb-2 text-sm text-rose-500 sm:hidden">{error}</p>}
        {answer && !answer.busy && (
          <div className="mx-3 mb-2 max-h-72 overflow-y-auto rounded-lg border border-indigo-500/40 bg-indigo-500/5 p-2 text-xs">
            {answer.error ? <p className="text-rose-500">{answer.error}</p> : <ReplyText text={answer.text} />}
            {answer.sources?.map((s) => (
              <button key={s.id} type="button" onClick={() => openPage(s.id)} className="mt-1 block truncate font-semibold text-indigo-600 hover:underline dark:text-indigo-300">[{s.n}] {s.title}</button>
            ))}
            {answer.model && <p className="mt-1 truncate text-[10px] text-zinc-600 dark:text-zinc-400">{answer.model}</p>}
          </div>
        )}
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {pages === null && <p className="flex items-center gap-2 px-2 text-xs text-zinc-600 dark:text-zinc-400"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…</p>}
          {results ? (
            results.length ? results.map((r) => (
              <button key={r.id} type="button" onClick={() => openPage(r.id)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70">
                <span className="block truncate text-sm font-semibold">{r.title}</span>
                <span className="line-clamp-2 text-[11px] text-zinc-600 dark:text-zinc-400">{r.snippet}</span>
              </button>
            )) : !answer && <p className="px-2 text-xs text-zinc-600 dark:text-zinc-400">Nothing found. Press Enter to ask AI across your pages instead.</p>
          ) : (
            <Tree pages={pages || []} parentId={null} depth={0} activeId={current?.id} open={open} toggle={toggle} onOpen={openPage} onAdd={add} onTrash={toTrash} />
          )}
          {pages?.length === 0 && !results && <p className="px-2 text-xs text-zinc-600 dark:text-zinc-400">No pages yet.</p>}
        </nav>
        <div className="border-t border-zinc-200 p-2 dark:border-zinc-800">
          <button type="button" onClick={() => setShowTrash((s) => !s)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70">
            <Trash2 className="h-3.5 w-3.5" /> Trash ({trash.length})
          </button>
          {showTrash && (
            <div className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
              {trash.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-1 px-2 text-xs">
                  <span className="truncate">{p.title}</span>
                  <button type="button" title="Restore" onClick={async () => { await pagesApi(`/${p.id}/restore`, { method: 'POST' }); load(); }}><RotateCcw className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {trash.length > 0 && (
                <button type="button" onClick={async () => {
                  if (!window.confirm(`Delete ${trash.length} page(s) for good? This cannot be undone.`)) return;
                  await pagesApi('', { method: 'DELETE' }); load();
                }} className="mt-1 w-full rounded-lg px-2 py-1 text-left text-xs font-bold text-rose-500 hover:bg-rose-500/10">Empty trash</button>
              )}
            </div>
          )}
        </div>
      </aside>
      <main className={`flex min-w-0 flex-1 flex-col ${current?.kind === 'sheet' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        {current && (
          <button type="button" onClick={() => { setCurrent(null); load(); }} className="m-2 min-h-11 self-start rounded-lg px-3 text-sm font-bold text-indigo-600 sm:hidden dark:text-indigo-300">← Office Suite</button>
        )}
        {error && <p className="mx-6 mt-4 text-sm text-rose-500">{error}</p>}
        {current?.import_warnings?.length>0&&<div role="status" className="mx-6 mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">{current.import_warnings.map((warning,index)=><p key={index}>{warning}</p>)}</div>}
        {current?.kind === 'sheet' ? (
          <SheetView key={current.id} page={current} onSaved={onSaved} onTitle={onTitle} />
        ) : current ? (
          <Editor key={current.id} page={current} onSaved={onSaved} onOpenPage={openPage} onTitle={onTitle} titles={titles}
                  themes={themes} startWithAi={Boolean(current.startWithAi)}
                  onCreateChild={async (parentId) => { const child = await create(parentId); return child; }} />
        ) : (
          <OfficeHome pages={pages} onOpen={openPage} onTrash={toTrash}
                      onImport={() => importInput.current?.click()}
                      onNew={(kind) => (kind === 'deck' ? addDeck() : kind === 'sheet' ? addSheet() : add(null))} />
        )}
      </main>
    </div>
  );
}
