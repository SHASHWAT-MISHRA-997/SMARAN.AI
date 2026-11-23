import React, { useState } from 'react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, CalendarDays, CheckSquare, Code2, Copy,
  Eraser, FileDown, Film, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Printer, Quote, Redo2,
  Replace, Save, Search, SpellCheck, Table2, Workflow, Strikethrough, Subscript, Superscript, Underline, Undo2, Wand2,
  BookOpen, ListTree, SeparatorHorizontal, Library, BookMarked, Sparkles, Presentation, Mic,
} from 'lucide-react';
import { FONTS, SIZES } from '../utils/richText';
import { STYLES as CITATION_STYLES } from '../utils/citations';

/**
 * The document ribbon, laid out the way Word and Google Docs lay theirs out:
 * File / Home / Insert / Layout / Review. Buttons keep the text selection
 * (onMouseDown prevents the focus change), so "select, then click Bold"
 * works as it does there. Every action is a prop: the editor owns the page.
 */
const TEXT_COLORS = ['#000000', '#374151', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#ffffff'];
const HIGHLIGHTS = ['#fef08a', '#bbf7d0', '#bae6fd', '#fbcfe8', '#fed7aa', '#e9d5ff'];
const STYLES = [['paragraph', 'Normal text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'],
  ['quote', 'Quote'], ['code', 'Code'], ['bullet', 'Bulleted list'], ['numbered', 'Numbered list'], ['todo', 'Checklist']];

const keep = (e) => e.preventDefault();          // the selection stays in the text

function Tool({ icon: Icon, label, onClick, active, disabled, wide }) {
  return (
    <button type="button" onMouseDown={keep} onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={active || undefined}
            className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold transition disabled:opacity-40 ${active
              ? 'bg-indigo-600/15 text-indigo-800 dark:text-indigo-200' : 'text-zinc-700 hover:bg-zinc-200 dark:text-zinc-200 dark:hover:bg-zinc-800'}`}>
      <Icon className="h-4 w-4" />{wide && <span>{label}</span>}
    </button>
  );
}

const Group = ({ label, children }) => (
  <div className="flex flex-col items-center border-r border-zinc-200 px-2 last:border-r-0 dark:border-zinc-800">
    <div className="flex flex-wrap items-center gap-0.5">{children}</div>
    <span className="mt-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-400">{label}</span>
  </div>
);

const selectCls = 'rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

export default function DocRibbon({
  status, blockType, align, docStyle, onDocStyle, onFormat, onClear, onBlockType, onAlign, onUndo, onRedo, canUndo, canRedo,
  onInsertMedia, onInsertLink, onInsertText, onInsertBlock, onSave, onSaveAs, onExport, exporting, words, chars,
  onReplaceAll, onAskAi, selectionStyle, onReferences, onOpenAi, onPresent, onSlides, onMeeting,
}) {
  const [tab, setTab] = useState('home');
  const [find, setFind] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [found, setFound] = useState('');

  const tabs = [['file', 'File'], ['home', 'Home'], ['insert', 'Insert'], ['layout', 'Layout'], ['references', 'References'], ['review', 'Review']];
  return (
    <div className="sticky top-0 z-20 mb-6 rounded-xl border border-zinc-200 bg-white/95 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
      <div className="flex items-center gap-1 border-b border-zinc-200 px-2 pt-1 dark:border-zinc-800">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onMouseDown={keep} onClick={() => setTab(id)}
                  className={`rounded-t-md px-3 py-1.5 text-xs font-bold ${tab === id ? 'border-b-2 border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'}`}>
            {label}
          </button>
        ))}
        <span className="ml-auto pr-2 text-[11px] text-zinc-600 dark:text-zinc-400" aria-live="polite">{status}</span>
      </div>

      <div className="flex min-h-[62px] flex-wrap items-stretch gap-y-1 px-1 py-1.5">
        {tab === 'file' && (
          <>
            <Group label="Save">
              <Tool icon={Save} label="Save" wide onClick={onSave} />
              <Tool icon={Copy} label="Save as copy" wide onClick={onSaveAs} />
            </Group>
            <Group label="Download / Export">
              {[['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['html', 'Web page'], ['md', 'Markdown']].map(([format, label]) => (
                <Tool key={format} icon={FileDown} label={label} wide disabled={Boolean(exporting)} onClick={() => onExport(format)} />
              ))}
            </Group>
            <Group label="Print">
              <Tool icon={Printer} label="Print (PDF)" wide disabled={Boolean(exporting)} onClick={() => onExport('pdf')} />
            </Group>
            <Group label="Show">
              {onSlides && <Tool icon={Presentation} label="Edit as slides" wide onClick={onSlides} />}
              {onPresent && <Tool icon={Presentation} label="Present" wide onClick={onPresent} />}
            </Group>
          </>
        )}

        {tab === 'home' && (
          <>
            <Group label="Undo">
              <Tool icon={Undo2} label="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo} />
              <Tool icon={Redo2} label="Redo (Ctrl+Y)" onClick={onRedo} disabled={!canRedo} />
            </Group>
            {onOpenAi && (
              <Group label="AI">
                <Tool icon={Sparkles} label="Ask AI" wide onClick={onOpenAi} />
              </Group>
            )}
            <Group label="Font">
              <select aria-label="Font" className={`${selectCls} w-32`} value={selectionStyle?.font || ''}
                      onMouseDown={(e) => e.stopPropagation()}
                      onChange={(e) => onFormat({ font: e.target.value || null })}>
                <option value="">Default font</option>
                {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
              </select>
              <select aria-label="Font size" className={`${selectCls} w-16`} value={selectionStyle?.size ? String(Math.round(selectionStyle.size * 0.75 * 2) / 2) : ''}
                      onChange={(e) => onFormat({ size: e.target.value ? Number(e.target.value) / 0.75 : null })}>
                <option value="">Size</option>
                {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <Tool icon={Bold} label="Bold (Ctrl+B)" onClick={() => onFormat('bold')} />
              <Tool icon={Italic} label="Italic (Ctrl+I)" onClick={() => onFormat('italic')} />
              <Tool icon={Underline} label="Underline (Ctrl+U)" onClick={() => onFormat('underline')} />
              <Tool icon={Strikethrough} label="Strikethrough" onClick={() => onFormat('strike')} />
              <Tool icon={Superscript} label="Superscript" onClick={() => onFormat('sup')} />
              <Tool icon={Subscript} label="Subscript" onClick={() => onFormat('sub')} />
              <Tool icon={Code2} label="Inline code" onClick={() => onFormat('code')} />
              <Tool icon={Eraser} label="Clear formatting" onClick={onClear} />
            </Group>
            <Group label="Colour">
              <span className="flex items-center gap-0.5" title="Text colour">
                <Baseline className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
                {TEXT_COLORS.map((c) => (
                  <button key={c} type="button" onMouseDown={keep} onClick={() => onFormat({ color: c })} aria-label={`Text colour ${c}`}
                          className="h-4 w-4 rounded-sm ring-1 ring-zinc-400/60" style={{ background: c }} />
                ))}
              </span>
              <span className="flex items-center gap-0.5" title="Highlight">
                <Highlighter className="ml-1 h-4 w-4 text-zinc-700 dark:text-zinc-200" />
                {HIGHLIGHTS.map((c) => (
                  <button key={c} type="button" onMouseDown={keep} onClick={() => onFormat({ background: c })} aria-label={`Highlight ${c}`}
                          className="h-4 w-4 rounded-sm ring-1 ring-zinc-400/60" style={{ background: c }} />
                ))}
              </span>
            </Group>
            <Group label="Paragraph">
              <select aria-label="Style" className={`${selectCls} w-32`} value={blockType || 'paragraph'} onChange={(e) => onBlockType(e.target.value)}>
                {STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <Tool icon={List} label="Bulleted list" active={blockType === 'bullet'} onClick={() => onBlockType(blockType === 'bullet' ? 'paragraph' : 'bullet')} />
              <Tool icon={ListOrdered} label="Numbered list" active={blockType === 'numbered'} onClick={() => onBlockType(blockType === 'numbered' ? 'paragraph' : 'numbered')} />
              <Tool icon={CheckSquare} label="Checklist" active={blockType === 'todo'} onClick={() => onBlockType(blockType === 'todo' ? 'paragraph' : 'todo')} />
              <Tool icon={AlignLeft} label="Align left" active={!align || align === 'left'} onClick={() => onAlign('left')} />
              <Tool icon={AlignCenter} label="Centre" active={align === 'center'} onClick={() => onAlign('center')} />
              <Tool icon={AlignRight} label="Align right" active={align === 'right'} onClick={() => onAlign('right')} />
              <Tool icon={AlignJustify} label="Justify" active={align === 'justify'} onClick={() => onAlign('justify')} />
            </Group>
          </>
        )}

        {tab === 'insert' && (
          <>
            <Group label="Media">
              <Tool icon={ImagePlus} label="Picture or GIF" wide onClick={() => onInsertMedia('photo')} />
              <Tool icon={Film} label="Video" wide onClick={() => onInsertMedia('video')} />
            </Group>
            <Group label="Text">
              <Tool icon={Link2} label="Link" wide onClick={onInsertLink} />
              <Tool icon={CalendarDays} label="Date" wide onClick={() => onInsertText(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))} />
              <Tool icon={Quote} label="Quote" wide onClick={() => onInsertBlock('quote')} />
              <Tool icon={Code2} label="Code block" wide onClick={() => onInsertBlock('code')} />
              <Tool icon={Minus} label="Divider" wide onClick={() => onInsertBlock('divider')} />
              <Tool icon={Table2} label="Table" wide onClick={() => onInsertBlock('table')} />
              <Tool icon={Workflow} label="Diagram" wide onClick={() => onInsertBlock('diagram')} />
            </Group>
            {onMeeting && (
              <Group label="Meeting">
                <Tool icon={Mic} label="Record meeting" wide onClick={onMeeting} />
              </Group>
            )}
            <Group label="Pages">
              <Tool icon={ListTree} label="Table of contents" wide onClick={() => onInsertText('[[toc]]', true)} />
              <Tool icon={SeparatorHorizontal} label="Page break" wide onClick={() => onInsertText('[[pagebreak]]', true)} />
            </Group>
          </>
        )}

        {tab === 'layout' && (
          <>
            <Group label="Document font">
              <select aria-label="Document font" className={`${selectCls} w-36`} value={docStyle.font || 'Inter'} onChange={(e) => onDocStyle({ font: e.target.value })}>
                {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
              </select>
              <select aria-label="Document text size" className={`${selectCls} w-16`} value={String(docStyle.font_size || 11)} onChange={(e) => onDocStyle({ font_size: Number(e.target.value) })}>
                {SIZES.filter((s) => s >= 9 && s <= 20).map((s) => <option key={s} value={s}>{s} pt</option>)}
              </select>
            </Group>
            <Group label="Spacing">
              <select aria-label="Line spacing" className={`${selectCls} w-24`} value={String(docStyle.line_spacing || 1.5)} onChange={(e) => onDocStyle({ line_spacing: Number(e.target.value) })}>
                {[1, 1.15, 1.5, 2].map((s) => <option key={s} value={s}>{s} lines</option>)}
              </select>
            </Group>
            <Group label="Page">
              <select aria-label="Page size" className={`${selectCls} w-28`} value={docStyle.page_size || 'a4'} onChange={(e) => onDocStyle({ page_size: e.target.value })}>
                <option value="a4">A4</option><option value="letter">Letter</option><option value="wide">Wide (web)</option>
              </select>
              <select aria-label="Margins" className={`${selectCls} w-28`} value={docStyle.margins || 'normal'} onChange={(e) => onDocStyle({ margins: e.target.value })}>
                <option value="narrow">Narrow margins</option><option value="normal">Normal margins</option><option value="wide">Wide margins</option>
              </select>
              <select aria-label="Orientation" className={`${selectCls} w-28`} value={docStyle.orientation || 'portrait'} onChange={(e) => onDocStyle({ orientation: e.target.value })}>
                <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
              </select>
              <select aria-label="Columns" className={`${selectCls} w-28`} value={String(docStyle.columns || 1)} onChange={(e) => onDocStyle({ columns: Number(e.target.value) })}>
                <option value="1">One column</option><option value="2">Two columns</option>
              </select>
            </Group>
            <Group label="Paragraph spacing">
              <select aria-label="Space after paragraphs" className={`${selectCls} w-28`} value={String(docStyle.para_spacing ?? 8)} onChange={(e) => onDocStyle({ para_spacing: Number(e.target.value) })}>
                {[0, 4, 6, 8, 12, 18].map((n) => <option key={n} value={n}>{n} pt after</option>)}
              </select>
              <label className="flex items-center gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                <input type="checkbox" checked={Boolean(docStyle.heading_numbers)} onChange={(e) => onDocStyle({ heading_numbers: e.target.checked })} /> Number headings
              </label>
            </Group>
            <Group label="Header & footer">
              <input aria-label="Header" placeholder="Header text" defaultValue={docStyle.header || ''} onBlur={(e) => onDocStyle({ header: e.target.value })} className={`${selectCls} w-36`} />
              <input aria-label="Footer" placeholder="Footer text" defaultValue={docStyle.footer || ''} onBlur={(e) => onDocStyle({ footer: e.target.value })} className={`${selectCls} w-36`} />
              <select aria-label="Page numbers" className={`${selectCls} w-32`} value={docStyle.page_numbers || 'none'} onChange={(e) => onDocStyle({ page_numbers: e.target.value })}>
                <option value="none">No page numbers</option><option value="bottom-center">Page no. bottom centre</option>
                <option value="bottom-right">Page no. bottom right</option><option value="top-right">Page no. top right</option>
              </select>
            </Group>
          </>
        )}

        {tab === 'references' && (
          <>
            <Group label="Citations">
              <select aria-label="Citation style" className={`${selectCls} w-40`} value={docStyle.citation_style || 'apa'} onChange={(e) => onDocStyle({ citation_style: e.target.value })}>
                {CITATION_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <Tool icon={BookMarked} label="Insert citation" wide onClick={() => onReferences?.('library')} />
            </Group>
            <Group label="Library">
              <Tool icon={Search} label="Find by DOI / title" wide onClick={() => onReferences?.('find')} />
              <Tool icon={BookOpen} label="Add reference" wide onClick={() => onReferences?.('add')} />
              <Tool icon={Library} label="Import Mendeley / Zotero" wide onClick={() => onReferences?.('import')} />
            </Group>
            <Group label="Bibliography">
              <Tool icon={ListTree} label="Insert bibliography" wide onClick={() => onInsertText('[[bibliography]]', true)} />
            </Group>
          </>
        )}

        {tab === 'review' && (
          <>
            <Group label="Proofing">
              <Tool icon={SpellCheck} label="Fix spelling & grammar (AI)" wide onClick={() => onAskAi('Fix the spelling and grammar of this page. Keep its meaning, structure and formatting.')} />
              <Tool icon={Wand2} label="Make it more professional (AI)" wide onClick={() => onAskAi('Rewrite this page to sound clear and professional. Keep the structure and every fact.')} />
            </Group>
            <Group label="Find and replace">
              <Search className="h-4 w-4 text-zinc-600 dark:text-zinc-400" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find" className={`${selectCls} w-28`} />
              <Replace className="h-4 w-4 text-zinc-600 dark:text-zinc-400" />
              <input value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder="Replace with" aria-label="Replace with" className={`${selectCls} w-28`} />
              <button type="button" disabled={!find} onClick={() => setFound(`${onReplaceAll(find, replaceWith)} replaced`)}
                      className="rounded-md bg-indigo-600 px-2 py-1 text-xs font-bold text-white disabled:opacity-40">Replace all</button>
              {found && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{found}</span>}
            </Group>
            <Group label="Word count">
              <span className="px-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">{words} words · {chars} characters</span>
            </Group>
          </>
        )}
      </div>
    </div>
  );
}

