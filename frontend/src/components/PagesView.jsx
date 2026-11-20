import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FileText, Plus, Trash2, Search, ChevronRight, ChevronDown, RotateCcw, Sparkles, Loader2, X, FilePlus2, Presentation,
  Sheet, Upload,
} from 'lucide-react';
import { exportPage, meetingsApi, pagesApi, usePageSave } from '../utils/pagesApi';
import PageExportMenu from './PageExportMenu';
import MeetingBar from './MeetingBar';
import { BLOCK_TYPES, DECK_TEMPLATE, mediaKind, newBlock, pageLink, parseBlocks, serializeBlocks, shortcutFor, splitSlides } from '../utils/pageBlocks';

/** Blocks that are one thing, not text: a key press removes or passes them whole. */
const WHOLE = new Set(['divider', 'media']);
import PageInline, { ReplyText } from './PageInline';
import SheetView from './SheetView';
import SlideShow from './SlideShow';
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

const BLOCK_STYLE = {
  paragraph: 'text-[15px] leading-7',
  h1: 'text-3xl font-extrabold leading-tight mt-4',
  h2: 'text-2xl font-bold leading-tight mt-3',
  h3: 'text-xl font-bold leading-snug mt-2',
  bullet: 'text-[15px] leading-7',
  numbered: 'text-[15px] leading-7',
  todo: 'text-[15px] leading-7',
  quote: 'text-[15px] leading-7 italic text-zinc-600 dark:text-zinc-400',
  code: 'font-mono text-[13px] leading-6',
};

/** One block: a text box while it has focus, its formatted words otherwise. */
function Block({ block, number, focused, onFocus, onActivate, onChange, onKeyDown, onOpenPage, registerInput, titles }) {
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
        {block.url ? <MediaBlock block={block} /> : (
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
    : block.type === 'numbered' ? <span className="w-5 shrink-0 text-right leading-7 text-zinc-500">{number}.</span>
    : block.type === 'todo' ? (
      <input type="checkbox" checked={Boolean(block.checked)} aria-label="Done"
             onChange={(e) => onChange({ checked: e.target.checked })} className="mt-2 h-4 w-4 shrink-0 accent-indigo-500" />)
    : null;

  const style = `${BLOCK_STYLE[block.type] || BLOCK_STYLE.paragraph} ${block.type === 'todo' && block.checked ? 'line-through text-zinc-500' : ''}`;
  const frame = block.type === 'quote' ? 'border-l-4 border-zinc-300 pl-3 dark:border-zinc-700'
    : block.type === 'code' ? 'rounded-lg bg-zinc-100 p-3 dark:bg-zinc-900' : '';

  return (
    <div className={`flex items-start gap-2 ${frame}`}>
      {marker}
      {editing ? (
        <textarea ref={ref} rows={1} value={block.text} spellCheck={block.type !== 'code'}
                  placeholder={focused ? (block.type === 'paragraph' ? "Type '/' for blocks" : BLOCK_TYPES.find((t) => t.type === block.type)?.label) : ''}
                  onFocus={onFocus} onChange={(e) => onChange({ text: e.target.value })} onKeyDown={onKeyDown}
                  className={`w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-zinc-400 ${style}`} />
      ) : (
        <div ref={ref} tabIndex={0} onFocus={onActivate} onClick={onActivate}
             className={`w-full cursor-text whitespace-pre-wrap break-words outline-none ${style}`}>
          {block.type === 'code' ? block.text : <PageInline text={block.text} onOpenPage={onOpenPage} titles={titles} />}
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
          <span className="font-semibold">{item.label}</span><span className="text-xs text-zinc-500">{item.hint}</span>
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
  const [presenting, setPresenting] = useState(false);
  const inputs = useRef(new Map());

  const registerInput = useCallback((key, el) => {
    if (el) inputs.current.set(key, el); else inputs.current.delete(key);
  }, []);

  const { status, setStatus, conflict, save, queue } = usePageSave(page, onSaved);

  const commit = useCallback((next) => {
    setBlocks(next);
    queue({ content: serializeBlocks(next) });
  }, [queue]);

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

  const insertAfter = (key, block) => {
    const i = indexOf(key);
    const next = [...blocks.slice(0, i + 1), block, ...blocks.slice(i + 1)];
    commit(next);
    moveTo({ key: block.key, at: 0 });
  };

  const onKeyDown = (block) => (e) => {
    if (slash) return;                                  // the menu has the keys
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
      setAi((a) => ({ ...a, busy: false, result: res.text, model: res.model }));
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
    if (startWithAi) setAi({ blockKey: blocks[0].key, selection: '', instruction: 'Write a 6-slide deck about ', busy: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const EXPORTS = [['pdf', 'PDF document'], ['docx', 'Word'], ['md', 'Markdown'], ['pptx', 'PowerPoint slides'], ['slides', 'PDF slides'],
    ['send-slack', 'Send to Slack'], ['send-telegram', 'Send to Telegram']];
  let number = 0;
  return (
    <div className="mx-auto max-w-3xl px-6 pb-40 pt-8 sm:px-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <span aria-live="polite">{status}</span>
        <div className="flex items-center gap-1">
          <button type="button" onClick={openAi} className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> Ask AI
          </button>
          <button type="button" onClick={async () => { await save(); setPresenting(true); }} title="Present: each # heading is a slide"
                  className="flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
            <Presentation className="h-3.5 w-3.5 text-indigo-500" /> Present
          </button>
          {themes && (
            <select value={theme} aria-label="Slide theme" title="Slide theme"
                    onChange={(e) => { setTheme(e.target.value); queue({ theme: e.target.value }); }}
                    className="rounded-lg bg-transparent px-1 py-1 font-semibold outline-none hover:bg-zinc-200 dark:hover:bg-zinc-800">
              {Object.entries(themes).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
            </select>
          )}
          <PageExportMenu choices={EXPORTS} busy={Boolean(exporting)} onPick={exportAs} />
        </div>
      </div>
      {conflict && (
        <div className="mb-4 flex items-center justify-between rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          This page was changed in another window. Your last edits here were not saved.
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-white">Reload</button>
        </div>
      )}
      <MeetingBar pageId={page.id} save={save} onEnhanced={(text) => {
        // The notes go on top; what was typed during the meeting stays below them.
        const typed = blocks.some((b) => b.text.trim());
        commit([...parseBlocks(text), ...(typed ? parseBlocks('## My notes') : []), ...(typed ? blocks : [])]);
      }} />
      <input value={title} placeholder="Untitled" aria-label="Page title"
             onChange={(e) => { setTitle(e.target.value); onTitle(e.target.value); queue({ title: e.target.value }); }}
             onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); moveTo({ key: blocks[0].key, at: 0 }); } }}
             className="mb-4 w-full bg-transparent text-4xl font-extrabold outline-none placeholder:text-zinc-300 dark:placeholder:text-zinc-700" />
      <div className="space-y-1">
        {blocks.map((block) => {
          number = block.type === 'numbered' ? number + 1 : 0;
          return (
            <div key={block.key} className="relative">
              <Block block={block} number={number} focused={focusedKey === block.key}
                     onFocus={() => setFocusedKey(block.key)}
                     onActivate={() => moveTo({ key: block.key, at: 'end' })}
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

      {presenting && themes && (
        <SlideShow slides={splitSlides(title, blocks)} theme={themes[theme] || themes.midnight} titles={titles}
                   onClose={() => setPresenting(false)} />
      )}
      {ai && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto w-[min(640px,calc(100%-2rem))] rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-500">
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
                          className="pr-1.5 text-zinc-400 hover:text-rose-500">×</button>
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
          {ai.error && <p className="mt-2 text-sm text-rose-500">{ai.error}</p>}
          {ai.result && (
            <>
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl bg-zinc-100 p-3 text-sm dark:bg-zinc-800">{ai.result}</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-zinc-500">{ai.model}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setAi({ ...ai, result: '' })} className="rounded-lg px-2 py-1 text-xs font-bold">Try again</button>
                  {ai.selection && <button type="button" onClick={() => useAi(true)} className="rounded-lg border border-indigo-500 px-2 py-1 text-xs font-bold text-indigo-600 dark:text-indigo-300">Replace selection</button>}
                  <button type="button" onClick={() => useAi(false)} className="rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white">Insert</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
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

  const toggle = (id) => setOpen((o) => { const next = new Set(o); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <div className="flex h-full min-h-0 sm-cyber-grid">
      <aside className={`${current ? 'hidden sm:flex' : 'flex'} w-full shrink-0 flex-col border-r sm:w-68 border-indigo-500/15 bg-white/85 dark:border-indigo-500/20 dark:bg-[#0d0e15]/90 backdrop-blur-xl`}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 pb-3 pt-4 border-b border-zinc-200/60 dark:border-zinc-800/60">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <FileText className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Documents</h2>
              <p className="text-[10px] font-semibold text-zinc-500">Docs · Slide Decks · Sheets</p>
            </div>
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
            {answer.model && <p className="mt-1 truncate text-[10px] text-zinc-500">{answer.model}</p>}
          </div>
        )}
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {pages === null && <p className="flex items-center gap-2 px-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…</p>}
          {results ? (
            results.length ? results.map((r) => (
              <button key={r.id} type="button" onClick={() => openPage(r.id)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70">
                <span className="block truncate text-sm font-semibold">{r.title}</span>
                <span className="line-clamp-2 text-[11px] text-zinc-500">{r.snippet}</span>
              </button>
            )) : !answer && <p className="px-2 text-xs text-zinc-500">Nothing found. Press Enter to ask AI across your pages instead.</p>
          ) : (
            <Tree pages={pages || []} parentId={null} depth={0} activeId={current?.id} open={open} toggle={toggle} onOpen={openPage} onAdd={add} onTrash={toTrash} />
          )}
          {pages?.length === 0 && !results && <p className="px-2 text-xs text-zinc-500">No pages yet.</p>}
        </nav>
        <div className="border-t border-zinc-200 p-2 dark:border-zinc-800">
          <button type="button" onClick={() => setShowTrash((s) => !s)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70">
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
      <main className={`${current ? 'flex' : 'hidden sm:flex'} min-w-0 flex-1 flex-col ${current?.kind === 'sheet' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        {current && (
          <button type="button" onClick={() => setCurrent(null)} className="m-3 rounded-lg px-2 py-1 text-xs font-bold text-indigo-600 sm:hidden dark:text-indigo-300">← All pages</button>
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
          <div className="flex h-full flex-col items-center justify-center gap-6 p-6 sm:p-10 text-center max-w-3xl mx-auto">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full sm-neon-badge text-[10px] font-black uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
              <Sparkles className="h-3 w-3" /> Neural Document · Slide · Spreadsheet Studio
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl sm:text-4xl font-black tracking-tight bg-gradient-to-r from-zinc-900 via-indigo-600 to-violet-600 dark:from-white dark:via-indigo-200 dark:to-violet-300 bg-clip-text text-transparent">
                Build Docs, Slide Decks &amp; Live Sheets
              </h1>
              <p className="max-w-xl mx-auto text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Write notes, plans and documents here. Type <b>/</b> for headings, lists, to-dos and code, or ask AI to draft. Each <code>#</code> heading becomes a live slide you can Present or export to PowerPoint, Word, or PDF.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button type="button" onClick={() => add(null)} className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-4 py-2.5 text-xs sm:text-sm font-black text-white shadow-[0_0_24px_rgba(99,102,241,0.35)] cursor-pointer"><Plus className="h-4 w-4" /> New page</button>
              <button type="button" onClick={addDeck} className="flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 px-4 py-2.5 text-xs sm:text-sm font-black text-indigo-600 dark:text-indigo-300 cursor-pointer"><Presentation className="h-4 w-4" /> New deck</button>
              <button type="button" onClick={addSheet} className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2.5 text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-300 cursor-pointer"><Sheet className="h-4 w-4" /> New sheet</button>
            </div>

            {/* 1-Click Real Working Starter Blueprints */}
            <div className="w-full pt-2 text-left">
              <p className="mb-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400 text-center">1-Click Instant Starter Blueprints</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    title: '📊 Executive Strategy Deck',
                    badge: 'SLIDE DECK',
                    desc: '6-slide executive pitch with problem, architecture, traction & roadmap',
                    action: async () => {
                      const page = await create(null, {
                        title: 'Executive AI Strategy Deck',
                        content: '# Executive AI Strategy 2026\n- Vision: Autonomous workflows with verified grounding\n- 10x faster execution across code, research & operations\n\n# Core Problem & Opportunity\n- Fragmented tools slow down engineering and research teams\n- Unified local + cloud neural workspace eliminates context switching\n\n# Architecture & Security\n- Local-first SQLite vault + encrypted credential store\n- Multi-model routing across Ollama, Gemini, Claude & OpenAI\n\n# 90-Day Execution Roadmap\n- [ ] Phase 1: Core workspace & autonomous agents\n- [ ] Phase 2: Team Wi-Fi mesh & mobile companion dispatch\n- [ ] Phase 3: Enterprise KPI telemetry & automated reporting',
                      });
                      if (page) setCurrent(page);
                    },
                  },
                  {
                    title: '🧠 System Architecture RFC',
                    badge: 'TECH SPEC',
                    desc: 'Engineering specification with API contracts, diagrams & checklist',
                    action: async () => {
                      const page = await create(null, {
                        title: 'System Architecture RFC',
                        content: '# System Architecture RFC\n> Status: Draft · Owner: Engineering Team\n\n## 1. Objective & Scope\nDefine a high-reliability, low-latency autonomous service architecture with strict verification gates.\n\n## 2. Core Components\n- **API Gateway**: FastAPI async streaming endpoints\n- **Agent Loop**: Tool-calling state machine with Smart approval mode\n- **Storage Layer**: Local SQLite + vector hybrid retrieval\n\n## 3. Readiness Checklist\n- [ ] Unit & integration tests passing\n- [ ] Latency benchmarked under p95 target\n- [ ] Security & auth boundary audit complete',
                      });
                      if (page) setCurrent(page);
                    },
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.title}
                    type="button"
                    onClick={tpl.action}
                    className="sm-portal-card rounded-2xl p-4 text-left cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs sm:text-sm font-black text-zinc-900 dark:text-white group-hover:text-indigo-400 transition">{tpl.title}</span>
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 border border-indigo-500/30">{tpl.badge}</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{tpl.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
