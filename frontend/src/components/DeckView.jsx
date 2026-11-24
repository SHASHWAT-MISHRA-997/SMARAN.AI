import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, ImagePlus, Table2, LayoutList, Loader2, Mic, Palette, Play, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import SlideCanvas, { isFigure, numberFigures } from './SlideCanvas';
import WorkingBar from './WorkingBar';
import { CROPS, clampPos, readMedia, writeMedia } from '../utils/mediaAttrs';
import { newBlock, newTable } from '../utils/pageBlocks';

/**
 * A deck edited as slides - the PowerPoint / Google Slides way: a strip of
 * thumbnails on the left, the slide itself in the middle, and a ribbon for
 * the look (theme, transition, animation). The words are still the page's
 * blocks underneath, so Outline view, Ask AI, export and Present all keep
 * working on the same deck.
 *
 * Slides are found the same way everywhere (splitSlides, pages.slides):
 * the title slide, then one for each "# " heading.
 */
export function groupSlides(title, blocks) {
  const groups = [{ title: title || 'Untitled', cover: true, headKey: null, blocks: [] }];
  for (const block of blocks) {
    if (block.type === 'h1') groups.push({ title: block.text, cover: false, headKey: block.key, blocks: [] });
    else if (block.type !== 'paragraph' || String(block.text).trim()) groups[groups.length - 1].blocks.push(block);
  }
  return groups;
}

// The blocks of slide i (its heading first), as positions in `blocks`.
function spanOf(blocks, headKey) {
  const start = blocks.findIndex((b) => b.key === headKey);
  if (start < 0) return [0, 0];
  let end = start + 1;
  while (end < blocks.length && blocks[end].type !== 'h1') end += 1;
  return [start, end];
}

const TRANSITION_LABELS = { fade: 'Fade', slide: 'Slide', zoom: 'Zoom', flip: 'Flip', push: 'Push', wipe: 'Wipe', cover: 'Cover',
  uncover: 'Uncover', rotate: 'Rotate', dissolve: 'Dissolve', morph: 'Morph', none: 'None' };
const ANIMATION_LABELS = { rise: 'Rise in', pop: 'Pop', stagger: 'One by one', fly: 'Fly in', zoomin: 'Zoom in', typewriter: 'Typewriter',
  bounce: 'Bounce', fadein: 'Fade in', none: 'None' };
const BACKGROUND_LABELS = { gradient: 'Gradient', solid: 'Solid', mesh: 'Mesh', spotlight: 'Spotlight', grid: 'Grid', aurora: 'Aurora' };

export default function DeckView({
  title, onTitle, blocks, commit, themes, theme, onTheme, transition, onTransition, animation, onAnimation,
  onPresent, onOutline, onAskAi: _onAskAi, titles, startWithCommand = '', background = 'gradient', onBackground = () => {}, onCommand, onUploadMedia,
}) {
  // Insert > Picture / Video / GIF from this computer, onto the current slide.
  const mediaInput = useRef(null);
  const [mediaNote, setMediaNote] = useState('');
  // "Ask SMARAN to change this deck" - typed or spoken (onCommand -> pages.deck_command).
  // One AI for a deck: this bar. It edits, deletes, moves and adds slides
  // (pages.deck_command); a second Ask AI panel that could only append slides
  // sat beside it (owner, 2026-11-22).
  const [command, setCommand] = useState(startWithCommand);
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandSaid, setCommandSaid] = useState('');
  const [selected, setSelected] = useState('');          // the figure clicked on this slide
  const replacing = useRef(false);
  const swipe = useRef(null);
  // On a phone the look (transition, animation, background, theme) folds
  // under one Design button, as in Google Slides, so the slide gets the room.
  const [designOpen, setDesignOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const runCommand = async (text) => {
    const words = (text ?? command).trim();
    if (!words || !onCommand || commandBusy) return;
    setCommandBusy(true); setCommandSaid('');
    try { setCommandSaid(await onCommand(words)); setCommand(''); setPreview((n) => n + 1); }
    catch (error) { setCommandSaid(error?.message || 'That could not be done.'); }
    finally { setCommandBusy(false); }
  };
  const listen = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { setCommandSaid('Voice input is not available here - type the change instead.'); return; }
    const rec = new Recognition();
    rec.lang = navigator.language || 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => { const said = e.results?.[0]?.[0]?.transcript || ''; setCommand(said); runCommand(said); };
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false); setCommandSaid('Did not catch that - try again or type it.'); };
    setListening(true);
    rec.start();
  };
  const slides = useMemo(() => groupSlides(title, blocks), [title, blocks]);
  const [at, setAt] = useState(0);
  useEffect(() => { setSelected(''); }, [at]);
  const figureNumbers = useMemo(() => numberFigures(blocks), [blocks]);
  const [preview, setPreview] = useState(0);         // bumps to replay the animation
  const stage = useRef(null);
  const [width, setWidth] = useState(900);
  const current = slides[Math.min(at, slides.length - 1)];
  const look = themes?.[theme] || themes?.midnight;

  useEffect(() => { if (at > slides.length - 1) setAt(slides.length - 1); }, [at, slides.length]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const fit = () => {
      // The stage's own padding is not room for the slide (a phone has ~330 px in all).
      const css = getComputedStyle(el);
      const padX = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
      const padY = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
      setWidth(Math.max(240, Math.min(el.clientWidth - padX - 4, (el.clientHeight - padY - 4) * 16 / 9)));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    // Up/Down move between slides when nothing is being typed.
    const keys = (e) => {
      if (e.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); setAt((i) => Math.min(slides.length - 1, i + 1)); }
      if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [slides.length]);

  if (!look) return null;

  const editTitle = (text) => {
    if (current.cover) { onTitle(text || 'Untitled'); return; }
    commit(blocks.map((b) => (b.key === current.headKey ? { ...b, text: text || 'Untitled slide' } : b)));
  };
  const editBlock = (key, text) => commit(blocks.map((b) => (b.key === key ? { ...b, text } : b)));

  const insertMedia = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadMedia) return;
    if (file.size > 25 * 1024 * 1024) { setMediaNote('Choose a file under 25 MB.'); return; }
    setMediaNote('Adding…');
    try {
      const asset = await onUploadMedia(file);
      const kind = asset.kind === 'video' ? 'video' : asset.kind === 'gif' ? 'gif' : 'photo';
      const label = file.name.replace(/\.[^.]+$/, '');
      const media = newBlock('media', `${kind}: ${label}`, { url: asset.url, kind });
      if (replacing.current && selectedFigure?.type === 'media') {
        // Replace: the chosen figure gets the new file and keeps its place and settings.
        const { attrs } = readMedia(selectedFigure.text);
        commit(blocks.map((b) => (b.key === selectedFigure.key ? { ...media, key: b.key, text: writeMedia(`${kind}: ${label}`, attrs) } : b)));
      } else if (current.cover) {
        const firstHead = blocks.findIndex((b) => b.type === 'h1');
        const end = firstHead < 0 ? blocks.length : firstHead;
        commit([...blocks.slice(0, end), media, ...blocks.slice(end)]);
      } else {
        // Several pictures, clips and diagrams a slide: a new one is added after the others.
        const [, end] = spanOf(blocks, current.headKey);
        commit([...blocks.slice(0, end), media, ...blocks.slice(end)]);
      }
      replacing.current = false;
      setSelected(media.key);
      setMediaNote(`Added to slide ${at + 1}`);
      setPreview((n) => n + 1);
    } catch (error) { setMediaNote(error?.message || 'Could not add the file.'); }
  };
  /** A table at the end of this slide; on the cover it gets a slide of its own. */
  const insertTable = () => {
    const table = newTable();
    if (current.cover) {
      const firstHead = blocks.findIndex((b) => b.type === 'h1');
      const at0 = firstHead < 0 ? blocks.length : firstHead;
      commit([...blocks.slice(0, at0), newBlock('h1', 'Table'), table, ...blocks.slice(at0)]);
      setAt(at + 1);
    } else {
      const [, end] = spanOf(blocks, current.headKey);
      commit([...blocks.slice(0, end), table, ...blocks.slice(end)]);
    }
    setMediaNote('Table added - click a cell on the slide to type in it');
    setPreview((n) => n + 1);
  };
  // The figure being worked on: the one clicked, else the slide's first.
  const slideFigures = current.blocks.filter(isFigure);
  const selectedFigure = slideFigures.find((b) => b.key === selected) || slideFigures[0];
  const slideMedia = selectedFigure?.type === 'media' ? selectedFigure : null;
  const hasMedia = Boolean(selectedFigure);
  /** Removes the chosen figure and its "Source:" credit line - not every picture on the slide. */
  const removeMedia = () => {
    if (!selectedFigure) return;
    const i = blocks.findIndex((b) => b.key === selectedFigure.key);
    const credit = blocks[i + 1] && blocks[i + 1].type === 'paragraph' && /^source:/i.test(blocks[i + 1].text || '') ? blocks[i + 1].key : '';
    commit(blocks.filter((b) => b.key !== selectedFigure.key && b.key !== credit));
    setSelected('');
  };
  const setMedia = (patch, key = slideMedia?.key) => {
    const target = blocks.find((b) => b.key === key && b.type === 'media');
    if (!target) return;
    const { caption, attrs } = readMedia(target.text);
    commit(blocks.map((b) => (b.key === key ? { ...b, text: writeMedia(caption, { ...attrs, ...patch }) } : b)));
  };
  /** A flowchart or block diagram to start from; its text is edited below the ribbon. */
  const insertDiagram = (kind) => {
    const code = kind === 'block'
      ? 'flowchart LR\n  subgraph Input\n    A["Sensor"]\n  end\n  subgraph Processing\n    B["Controller"]\n  end\n  subgraph Output\n    C["Motor"]\n  end\n  A --> B --> C'
      : 'flowchart LR\n  A["Start"] --> B["Step"] --> C["Result"]';
    const block = { ...newBlock('code', code), language: 'mermaid' };
    const [, end] = current.cover ? [0, Math.max(0, blocks.findIndex((b) => b.type === 'h1'))] : spanOf(blocks, current.headKey);
    commit([...blocks.slice(0, end), block, ...blocks.slice(end)]);
    setSelected(block.key);
    setMediaNote('Diagram added - change its text below the ribbon');
  };


  const addSlide = () => {
    const fresh = [newBlock('h1', 'New slide'), newBlock('bullet', 'A first point')];
    if (current.cover) {
      const first = blocks.findIndex((b) => b.type === 'h1');
      const at2 = first < 0 ? blocks.length : first;
      commit([...blocks.slice(0, at2), ...fresh, ...blocks.slice(at2)]);
      setAt(1);
      return;
    }
    const [, end] = spanOf(blocks, current.headKey);
    commit([...blocks.slice(0, end), ...fresh, ...blocks.slice(end)]);
    setAt(at + 1);
  };
  const duplicate = () => {
    if (current.cover) return;
    const [start, end] = spanOf(blocks, current.headKey);
    // Fresh keys for the copies; everything else (kind, url, checked) carried over.
    const copy = blocks.slice(start, end).map(({ key: _old, ...rest }) => newBlock(rest.type, rest.text, rest));
    commit([...blocks.slice(0, end), ...copy, ...blocks.slice(end)]);
    setAt(at + 1);
  };
  const remove = () => {
    if (current.cover) return;
    const [start, end] = spanOf(blocks, current.headKey);
    const next = [...blocks.slice(0, start), ...blocks.slice(end)];
    commit(next.length ? next : [newBlock()]);
    setAt(Math.max(0, at - 1));
  };
  const move = (step) => {
    if (current.cover) return;
    const target = slides[at + step];
    if (!target || target.cover) return;
    const [start, end] = spanOf(blocks, current.headKey);
    const mine = blocks.slice(start, end);
    const rest = [...blocks.slice(0, start), ...blocks.slice(end)];
    const [tStart, tEnd] = spanOf(rest, target.headKey);
    const insertAt = step > 0 ? tEnd : tStart;
    commit([...rest.slice(0, insertAt), ...mine, ...rest.slice(insertAt)]);
    setAt(at + step);
  };

  /* Drag a thumbnail to a new place, as in PowerPoint's slide sorter. The
     cover stays first; a slide dropped on a thumbnail goes in front of it,
     on the empty space below the last one it goes to the end. */
  const [dragFrom, setDragFrom] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  const moveTo = (from, to) => {
    const slide = slides[from];
    if (!slide || slide.cover || from === to || to === from + 1) return;
    const [start, end] = spanOf(blocks, slide.headKey);
    const mine = blocks.slice(start, end);
    const rest = [...blocks.slice(0, start), ...blocks.slice(end)];
    const target = slides[to];
    const insertAt = target && !target.cover ? spanOf(rest, target.headKey)[0] : rest.length;
    commit([...rest.slice(0, insertAt), ...mine, ...rest.slice(insertAt)]);
    setAt(to > from ? to - 1 : to);
  };

  const ribbonButton = 'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-40';
  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-100 dark:bg-[#0b0c10]">
      {/* Ribbon */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950 sm:flex-wrap sm:overflow-visible sm:px-3 sm:py-2 [&>*]:shrink-0">
        <button type="button" onClick={addSlide} className={`${ribbonButton} text-indigo-600 dark:text-indigo-300`}><Plus className="h-4 w-4" /> New slide</button>
        <button type="button" onClick={duplicate} disabled={current.cover} className={ribbonButton} title="Duplicate slide"><Copy className="h-4 w-4" /></button>
        <button type="button" onClick={() => move(-1)} disabled={current.cover || at <= 1} className={ribbonButton} title="Move up"><ArrowUp className="h-4 w-4" /></button>
        <button type="button" onClick={() => move(1)} disabled={current.cover || at >= slides.length - 1} className={ribbonButton} title="Move down"><ArrowDown className="h-4 w-4" /></button>
        <button type="button" onClick={remove} disabled={current.cover} className={`${ribbonButton} hover:text-rose-500`} title="Delete slide"><Trash2 className="h-4 w-4" /></button>
        {onUploadMedia && (
          <>
            <span className="mx-1 h-5 w-px bg-zinc-300 dark:bg-zinc-700" />
            <button type="button" onClick={() => mediaInput.current?.click()} className={ribbonButton} title="Insert a picture, GIF or video from this computer onto this slide">
              <ImagePlus className="h-4 w-4" /> Insert media
            </button>
            <button type="button" onClick={insertTable} className={ribbonButton} title="Add a table to this slide">
              <Table2 className="h-4 w-4" /> Insert table
            </button>
            <button type="button" onClick={() => insertDiagram('flow')} className={ribbonButton} title="Add a flowchart to this slide">Flowchart</button>
            <button type="button" onClick={() => insertDiagram('block')} className={ribbonButton} title="Add a block diagram to this slide">Block diagram</button>
            {hasMedia && (
              <>
                {slideMedia && <button type="button" onClick={() => { replacing.current = true; mediaInput.current?.click(); }} className={ribbonButton} title="Replace the chosen picture or clip with a file">Replace</button>}
                <button type="button" onClick={removeMedia} className={`${ribbonButton} hover:text-rose-500`} title="Remove this slide's picture or video">Remove</button>
                {slideMedia && <>
                <button type="button" onClick={() => setMedia({ pos: readMedia(slideMedia.text).attrs.pos ? undefined : [52, 22, 40, 60] })}
                        className={ribbonButton} title="Drag the picture anywhere on the slide and resize it from its corner">
                  {readMedia(slideMedia.text).attrs.pos ? 'Back to layout' : 'Free position'}
                </button>
                {!current.cover && !readMedia(slideMedia.text).attrs.pos && (
                  <button type="button" onClick={() => setMedia({ side: readMedia(slideMedia.text).attrs.side === 'left' ? 'right' : 'left' })}
                          className={ribbonButton} title="Put the picture on the other side">
                    Picture {readMedia(slideMedia.text).attrs.side === 'left' ? 'right' : 'left'}
                  </button>
                )}
                <label className="flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">Crop
                  <select value={readMedia(slideMedia.text).attrs.crop || 'original'} onChange={(e) => setMedia({ crop: e.target.value })}
                          className="rounded-md bg-transparent px-1 py-1 font-semibold text-zinc-800 outline-none hover:bg-zinc-200 dark:text-zinc-100 dark:hover:bg-zinc-800">
                    {CROPS.map((c) => <option key={c} value={c}>{c === 'original' ? 'Fill' : c}</option>)}
                  </select>
                </label>
                </>}
              </>
            )}
            <input ref={mediaInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" className="hidden" onChange={insertMedia} />
            {mediaNote && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{mediaNote}</span>}
          </>
        )}
        <span className="mx-1 h-5 w-px bg-zinc-300 dark:bg-zinc-700" />
        <button type="button" onClick={() => setDesignOpen((v) => !v)} aria-expanded={designOpen}
                className={`${ribbonButton} sm:hidden ${designOpen ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : ''}`}>
          <Palette className="h-4 w-4" /> Design
        </button>
        <label className={`${designOpen ? 'flex' : 'hidden'} items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 sm:flex`}><Wand2 className="h-3.5 w-3.5" /> Transition
          <select value={transition} onChange={(e) => { onTransition(e.target.value); setPreview((n) => n + 1); }}
                  className="rounded-md bg-transparent px-1 py-1 font-semibold text-zinc-800 outline-none hover:bg-zinc-200 dark:text-zinc-100 dark:hover:bg-zinc-800">
            {Object.entries(TRANSITION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className={`${designOpen ? 'flex' : 'hidden'} items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 sm:flex`}>Animation
          <select value={animation} onChange={(e) => { onAnimation(e.target.value); setPreview((n) => n + 1); }}
                  className="rounded-md bg-transparent px-1 py-1 font-semibold text-zinc-800 outline-none hover:bg-zinc-200 dark:text-zinc-100 dark:hover:bg-zinc-800">
            {Object.entries(ANIMATION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className={`${designOpen ? 'flex' : 'hidden'} items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 sm:flex`}>Background
          <select value={background} onChange={(e) => { onBackground(e.target.value); setPreview((n) => n + 1); }}
                  className="rounded-md bg-transparent px-1 py-1 font-semibold text-zinc-800 outline-none hover:bg-zinc-200 dark:text-zinc-100 dark:hover:bg-zinc-800">
            {Object.entries(BACKGROUND_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <span className="mx-1 h-5 w-px bg-zinc-300 dark:bg-zinc-700" />
        <button type="button" onClick={onOutline} className={ribbonButton} title="Edit as an outline"><LayoutList className="h-4 w-4" /> Outline</button>
        <button type="button" onClick={onPresent} className="flex items-center sm:ml-auto gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">
          <Play className="h-3.5 w-3.5" /> Present
        </button>
      </div>
      {selectedFigure?.type === 'code' && (
        <div className="flex shrink-0 items-start gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
          <label className="min-w-0 flex-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
            Diagram ({figureNumbers.get(selectedFigure.key) || 'figure'}) - one step per line, e.g. A["Order"] --&gt; B["Pick"]
            <textarea key={selectedFigure.key} defaultValue={selectedFigure.text} rows={4} spellCheck={false}
                      onBlur={(e) => { if (e.target.value !== selectedFigure.text) editBlock(selectedFigure.key, e.target.value); }}
                      className="mt-1 w-full rounded-lg border border-zinc-300 bg-transparent p-2 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:text-zinc-100" />
          </label>
          <button type="button" onClick={removeMedia} className={`${ribbonButton} mt-4 hover:text-rose-500`}>Remove</button>
        </div>
      )}
      {/* Theme gallery */}
      <div className={`${designOpen ? 'flex' : 'hidden'} shrink-0 items-center gap-2 overflow-x-auto border-b border-zinc-200 bg-white/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/70 sm:flex`}>
        <Palette className="h-4 w-4 shrink-0 text-zinc-600 dark:text-zinc-400" />
        {Object.entries(themes).map(([id, t]) => (
          <button key={id} type="button" onClick={() => { onTheme(id); setPreview((n) => n + 1); }} title={t.label}
                  className={`group shrink-0 rounded-lg p-0.5 ${theme === id ? 'ring-2 ring-indigo-500' : 'ring-1 ring-zinc-300 dark:ring-zinc-700'}`}>
            <span className="relative flex h-9 w-16 items-end overflow-hidden rounded-md px-1.5 pb-1"
                  style={{ background: t.bg2 ? `linear-gradient(135deg, ${t.bg}, ${t.bg2})` : t.bg }}>
              <span className="absolute -right-2 -top-2 h-6 w-6 rounded-full" style={{ background: t.accent, opacity: 0.6 }} />
              <span className="text-[9px] font-black" style={{ color: t.fg }}>{t.label}</span>
            </span>
          </button>
        ))}
      </div>
      {onCommand && (
        <form onSubmit={(e) => { e.preventDefault(); runCommand(); }}
              className="flex shrink-0 items-center gap-2 border-b border-zinc-200 bg-gradient-to-r from-indigo-500/5 to-fuchsia-500/5 px-3 py-2 dark:border-zinc-800">
          <Sparkles className="h-4 w-4 shrink-0 text-indigo-500" />
          <input value={command} onChange={(e) => setCommand(e.target.value)} disabled={commandBusy}
                 autoFocus={Boolean(startWithCommand)} aria-label="Tell SMARAN what to change in this deck"
                 placeholder="Tell SMARAN what to change - “dark professional look with flip transitions”, “add 2 slides about pricing”…"
                 className="min-w-0 flex-1 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-500 dark:text-zinc-100 dark:placeholder:text-zinc-400" />
          <button type="button" onClick={listen} disabled={commandBusy || listening} title="Say it"
                  className={`rounded-lg p-1.5 ${listening ? 'bg-rose-500 text-white' : 'text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}>
            <Mic className="h-4 w-4" />
          </button>
          <button type="submit" disabled={commandBusy || !command.trim()}
                  className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50">
            {commandBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} Apply
          </button>
          {commandSaid && <span className="max-w-[40%] truncate text-xs font-semibold text-emerald-700 dark:text-emerald-300" title={commandSaid}>{commandSaid}</span>}
        </form>
      )}
      {onCommand && <WorkingBar busy={commandBusy} label="Changing the slides, finding pictures and drawing diagrams" expectSeconds={120} className="shrink-0 border-b border-zinc-200 px-3 py-1.5 dark:border-zinc-800" />}
      <div className="flex min-h-0 flex-1 flex-col-reverse sm:flex-row">
        {/* Thumbnails: a strip under the slide on a phone, a column beside it from tablet width */}
        <div className="flex shrink-0 items-start gap-2 overflow-x-auto border-t border-zinc-200 bg-white/60 p-2 dark:border-zinc-800 dark:bg-zinc-950/60 sm:block sm:w-[176px] sm:space-y-3 sm:overflow-y-auto sm:border-r sm:border-t-0 sm:p-3">
          {slides.map((slide, i) => (
            <button key={slide.headKey || 'cover'} type="button" onClick={() => setAt(i)}
                    draggable={!slide.cover}
                    onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
                    onDragOver={(e) => { if (dragFrom === null) return; e.preventDefault(); setDropAt(Math.max(1, i)); }}
                    onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) moveTo(dragFrom, Math.max(1, i)); setDragFrom(null); setDropAt(null); }}
                    onDragEnd={() => { setDragFrom(null); setDropAt(null); }}
                    title={slide.cover ? 'Cover slide' : 'Drag to move this slide'}
                    className={`flex shrink-0 items-start gap-1.5 text-left sm:w-full ${slide.cover ? '' : 'cursor-grab active:cursor-grabbing'} ${dragFrom === i ? 'opacity-40' : i === at ? '' : 'opacity-80 hover:opacity-100'} ${dropAt === i && dragFrom !== null && dragFrom !== i ? 'border-t-4 border-indigo-500 pt-1' : ''}`}>
              <span className={`w-4 shrink-0 pt-1 text-right text-[10px] font-bold ${i === at ? 'text-indigo-700 dark:text-indigo-300' : 'text-zinc-700 dark:text-zinc-300'}`}>{i + 1}</span>
              <span className={`block overflow-hidden rounded-md ${i === at ? 'ring-2 ring-indigo-500' : 'ring-1 ring-zinc-300 dark:ring-zinc-700'}`}>
                <SlideCanvas slide={slide} theme={look} index={i} total={slides.length} width={136} titles={titles} background={background} />
              </span>
            </button>
          ))}
          {dragFrom !== null && (
            <div onDragOver={(e) => { e.preventDefault(); setDropAt(slides.length); }}
                 onDrop={(e) => { e.preventDefault(); moveTo(dragFrom, slides.length); setDragFrom(null); setDropAt(null); }}
                 className={`h-8 rounded-md border-2 border-dashed ${dropAt === slides.length ? 'border-indigo-500 bg-indigo-500/10' : 'border-zinc-300 dark:border-zinc-700'}`}
                 aria-label="Drop here to move the slide to the end" />
          )}
          <button type="button" onClick={addSlide}
                  className="flex h-[77px] w-[136px] shrink-0 items-center sm:translate-x-[22px] justify-center rounded-md border-2 border-dashed border-zinc-300 text-zinc-600 dark:text-zinc-400 hover:border-indigo-400 hover:text-indigo-500 dark:border-zinc-700">
            <Plus className="h-5 w-5" />
          </button>
        </div>
        {/* The slide */}
        <div ref={stage} className="flex min-h-0 min-w-0 flex-1 touch-pan-y items-center justify-center p-3 sm:p-6"
             onTouchStart={(e) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
             onTouchEnd={(e) => {
               // Swipe left / right to the next / previous slide, as in Google Slides.
               const start = swipe.current; swipe.current = null;
               if (!start || e.target?.isContentEditable) return;
               const dx = e.changedTouches[0].clientX - start.x; const dy = e.changedTouches[0].clientY - start.y;
               if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setAt((i) => Math.max(0, Math.min(slides.length - 1, i + (dx < 0 ? 1 : -1))));
             }}>
          <div key={`${at}-${preview}`} className={`deck-transition-${transition} overflow-hidden rounded-xl shadow-[0_30px_80px_-30px_rgba(0,0,0,0.6)]`}>
            <SlideCanvas slide={current} theme={look} index={at} total={slides.length} width={width} titles={titles}
                         onMoveMedia={(pos, key) => setMedia({ pos: clampPos(pos) }, key)}
                         numbers={figureNumbers} selected={selectedFigure?.key} onSelect={setSelected}
                         onEditTable={(key, r, c, text) => commit(blocks.map((b) => (b.key === key
                           ? { ...b, rows: b.rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? text : v)) : row)) } : b)))}
                         animate animation={animation} background={background} editable onEditTitle={editTitle} onEditBlock={editBlock} />
          </div>
        </div>
      </div>
      <p className="shrink-0 border-t border-zinc-200 bg-white px-4 py-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950">
        Slide {at + 1} of {slides.length}<span className="hidden sm:inline"> · click a title or point to edit · ↑ ↓ change slide · Outline for pictures and more</span><span className="sm:hidden"> · tap text to edit</span>
      </p>
    </div>
  );
}
