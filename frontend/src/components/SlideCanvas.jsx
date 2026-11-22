import React from 'react';
import MediaBlock from './MediaBlock';
import PageInline from './PageInline';
import { clampPos, readMedia } from '../utils/mediaAttrs';
import MermaidDiagram from './MermaidDiagram';

/**
 * One slide, drawn the same way everywhere: the thumbnail strip, the editor
 * canvas and Present mode. It is laid out on a fixed 1600x900 stage and
 * scaled to fit, the way PowerPoint and Google Slides draw a slide, so a
 * thumbnail is the slide in miniature rather than a different layout.
 *
 * The layout is chosen from what the slide holds:
 *   cover    - the deck's title slide
 *   section  - a heading with nothing under it
 *   quote    - a single quotation
 *   media    - words on the left, the picture or clip on the right
 *   columns  - many points, in two columns
 *   bullets  - the usual title and points
 */
export const STAGE_W = 1600;
export const STAGE_H = 900;

export function layoutOf(slide) {
  if (slide.cover) return 'cover';
  const words = slide.blocks.filter((b) => b.type !== 'media');
  // A picture placed freely sits over the slide; the words keep their own layout.
  if (slide.blocks.some((b) => b.type === 'media' && !readMedia(b.text).attrs.pos)) return 'media';
  if (!words.length) return 'section';
  if (words.length === 1 && words[0].type === 'quote') return 'quote';
  if (words.filter((b) => b.type === 'bullet' || b.type === 'numbered').length > 5) return 'columns';
  return 'bullets';
}

const ANIM_CLASS = {
  rise: 'deck-anim-rise', pop: 'deck-anim-pop', stagger: 'deck-anim-stagger', fly: 'deck-anim-fly', zoomin: 'deck-anim-zoomin',
  typewriter: 'deck-anim-typewriter', bounce: 'deck-anim-bounce', fadein: 'deck-anim-fadein', none: '',
};

/** The slide's backdrop: the theme's colours drawn in one of six ways. */
export function backdrop(theme, style = 'gradient') {
  const a = theme.accent; const a2 = theme.accent2 || theme.accent; const bg = theme.bg; const bg2 = theme.bg2 || theme.bg;
  switch (style) {
    case 'solid': return { background: bg };
    case 'mesh': return { background: `radial-gradient(at 12% 18%, ${a}55 0, transparent 45%), radial-gradient(at 88% 12%, ${a2}55 0, transparent 40%), radial-gradient(at 70% 90%, ${a}44 0, transparent 45%), ${bg}` };
    case 'spotlight': return { background: `radial-gradient(ellipse at 50% 35%, ${bg2} 0%, ${bg} 70%)` };
    case 'grid': return { background: `linear-gradient(${a}1f 1px, transparent 1px) 0 0 / 64px 64px, linear-gradient(90deg, ${a}1f 1px, transparent 1px) 0 0 / 64px 64px, linear-gradient(135deg, ${bg}, ${bg2})` };
    case 'aurora': return { background: `linear-gradient(160deg, ${bg} 20%, ${bg2} 55%, ${a}66 80%, ${a2}55 100%)` };
    default: return { background: bg2 !== bg ? `linear-gradient(135deg, ${bg} 0%, ${bg2} 100%)` : bg };
  }
}

function Editable({ editable, value, onCommit, className, style, titles, accent, as = 'span' }) {
  const Tag = as;
  if (!editable) {
    return <Tag className={className} style={style}><PageInline text={value} titles={titles} accent={accent} /></Tag>;
  }
  return (
    <Tag className={`${className} outline-none focus:ring-2 focus:ring-white/40 rounded-md`} style={style}
         contentEditable suppressContentEditableWarning spellCheck
         onBlur={(e) => { const text = e.currentTarget.innerText.replace(/\n+/g, ' ').trim(); if (text !== value) onCommit(text); }}
         onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}>
      {value}
    </Tag>
  );
}

export default function SlideCanvas({
  slide, theme, index = 0, total = 1, width = 960, titles, animate = false, animation = 'rise',
  editable = false, onEditTitle, onEditBlock, background = 'gradient', onMoveMedia, onEditTable,
}) {
  const [livePos, setLivePos] = React.useState(null);
  const scale = width / STAGE_W;
  const layout = layoutOf(slide);
  const font = theme.font ? `${theme.font}, Inter, "Segoe UI", system-ui, sans-serif` : undefined;
  const media = slide.blocks.find((b) => b.type === 'media');
  const words = slide.blocks.filter((b) => b.type !== 'media');
  const itemClass = animate ? ANIM_CLASS[animation] || '' : '';
  const delay = (i) => (animate ? { animationDelay: `${220 + i * (animation === 'stagger' || animation === 'typewriter' ? 320 : animation === 'bounce' ? 160 : 110)}ms` } : {});

  let number = 0;
  const renderBlock = (block, i, size = 40) => {
    number = block.type === 'numbered' ? number + 1 : 0;
    if (block.type === 'table') {
      const rows = block.rows?.length ? block.rows : [['']];
      const cell = Math.max(20, Math.min(size * 0.72, 34 - rows.length));
      return (
        <div key={block.key} className={`${itemClass} overflow-hidden rounded-2xl`} style={{ border: `2px solid ${theme.accent}55`, ...delay(i) }}>
          <table className="w-full border-collapse" style={{ fontSize: cell, lineHeight: 1.25 }}>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r} style={{ background: r === 0 ? `${theme.accent}33` : r % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'transparent' }}>
                  {row.map((value, c) => (
                    <td key={c} style={{ padding: '0.45em 0.8em', borderTop: r ? `1px solid ${theme.accent}33` : 'none', fontWeight: r === 0 ? 800 : 500 }}>
                      {editable
                        ? <Editable editable value={value} titles={titles} accent={theme.accent}
                                    onCommit={(text) => onEditTable?.(block.key, r, c, text)} />
                        : value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (block.type === 'divider') return <hr key={block.key} className={itemClass} style={{ borderColor: theme.accent, opacity: 0.4, ...delay(i) }} />;
    if (block.type === 'code' && block.language === 'mermaid') {
      return (
        <div key={block.key} className={`${itemClass} rounded-2xl bg-white/95 p-6`} style={delay(i)}>
          <MermaidDiagram code={block.text} dark={false} className="[&_svg]:max-h-[520px]" />
        </div>
      );
    }
    if (block.type === 'code') {
      return <pre key={block.key} className={`${itemClass} overflow-hidden whitespace-pre-wrap rounded-2xl bg-black/25 p-6 font-mono`} style={{ fontSize: size * 0.6, ...delay(i) }}>{block.text}</pre>;
    }
    const marker = block.type === 'bullet' ? '' : block.type === 'numbered' ? `${number}` : block.type === 'todo' ? (block.checked ? '✓' : '') : '';
    const isPoint = block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo';
    return (
      <div key={block.key} className={`${itemClass} flex items-start gap-5`} style={{ fontSize: size, lineHeight: 1.3, ...delay(i) }}>
        {isPoint && (
          <span className="mt-[0.32em] flex shrink-0 items-center justify-center rounded-full font-bold"
                style={{ width: marker ? '1.25em' : '0.42em', height: marker ? '1.25em' : '0.42em', fontSize: marker ? '0.62em' : undefined,
                         background: marker ? theme.accent : `linear-gradient(135deg, ${theme.accent}, ${theme.accent2 || theme.accent})`,
                         color: theme.bg }}>
            {marker}
          </span>
        )}
        <Editable editable={editable} value={block.text} onCommit={(text) => onEditBlock?.(block.key, text)}
                  className={`min-w-0 flex-1 ${block.type === 'quote' ? 'italic' : ''} ${block.type === 'h2' || block.type === 'h3' ? 'font-bold' : ''}`}
                  style={block.type === 'quote' ? { borderLeft: `6px solid ${theme.accent}`, paddingLeft: 24 } : undefined}
                  titles={titles} accent={theme.accent} />
      </div>
    );
  };

  const title = (cls, style) => (
    <Editable editable={editable} value={slide.title} onCommit={(text) => onEditTitle?.(text)} as="h1"
              className={`${animate ? 'deck-anim-title' : ''} font-extrabold tracking-tight ${cls}`}
              style={{ fontFamily: font, ...style }} titles={titles} accent={theme.accent} />
  );

  let body;
  if (layout === 'cover') {
    body = (
      <div className="flex h-full flex-col items-center justify-center px-[140px] text-center">
        <div className={animate ? 'deck-anim-pop' : ''} style={{ width: 120, height: 10, borderRadius: 10, marginBottom: 48,
             background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2 || theme.accent})` }} />
        {title('', { fontSize: 104, lineHeight: 1.05, color: theme.fg })}
        <div className="mt-10 space-y-4 opacity-85">{words.slice(0, 3).map((b, i) => renderBlock(b, i, 38))}</div>
      </div>
    );
  } else if (layout === 'section') {
    body = (
      <div className="flex h-full flex-col justify-center px-[160px]">
        <span style={{ color: theme.accent, fontSize: 30, fontWeight: 800, letterSpacing: 6 }}>{String(index).padStart(2, '0')}</span>
        {title('mt-6', { fontSize: 96, lineHeight: 1.05 })}
      </div>
    );
  } else if (layout === 'quote') {
    body = (
      <div className="flex h-full flex-col items-center justify-center px-[180px] text-center">
        <span style={{ color: theme.accent, fontSize: 220, lineHeight: 0.6, fontFamily: 'Georgia, serif' }}>“</span>
        <Editable editable={editable} value={words[0].text} onCommit={(text) => onEditBlock?.(words[0].key, text)}
                  className={`${itemClass} italic`} style={{ fontSize: 58, lineHeight: 1.25, fontFamily: font }} titles={titles} accent={theme.accent} />
        <div className="mt-10 opacity-70" style={{ fontSize: 30 }}>{slide.title}</div>
      </div>
    );
  } else {
    const columns = layout === 'columns';
    const half = Math.ceil(words.length / 2);
    const size = columns ? 32 : words.length > 4 ? 36 : 42;
    body = (
      <div className="flex h-full flex-col px-[110px] pb-[90px] pt-[90px]">
        {title('', { fontSize: 72, lineHeight: 1.08 })}
        <div style={{ width: 90, height: 8, borderRadius: 8, margin: '28px 0 44px', background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2 || theme.accent})` }} />
        <div className={`flex min-h-0 flex-1 gap-[70px] ${media && readMedia(media.text).attrs.side === 'left' ? 'flex-row-reverse' : ''}`}>
          {columns ? (
            <>
              <div className="flex-1 space-y-6">{words.slice(0, half).map((b, i) => renderBlock(b, i, size))}</div>
              <div className="flex-1 space-y-6">{words.slice(half).map((b, i) => renderBlock(b, i + half, size))}</div>
            </>
          ) : (
            <div className={`${layout === 'media' ? 'w-[52%]' : 'flex-1'} space-y-6`}>{words.map((b, i) => renderBlock(b, i, size))}</div>
          )}
          {layout === 'media' && (
            <div className={`${animate ? 'deck-anim-media' : ''} relative min-w-0 flex-1 overflow-hidden rounded-[28px] shadow-2xl`}
                 style={{ boxShadow: `0 30px 80px -20px ${theme.accent}66` }}>
              <MediaBlock block={media} slide fill className="h-full w-full" />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden" style={{ width, height: STAGE_H * scale }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})`, ...backdrop(theme, background), color: theme.fg, fontFamily: font }}>
        {/* Decoration: two soft orbs and an accent bar, from the theme. */}
        <div className="pointer-events-none absolute rounded-full" style={{ width: 760, height: 760, right: -260, top: -300, background: theme.accent, opacity: 0.16, filter: 'blur(80px)' }} />
        <div className="pointer-events-none absolute rounded-full" style={{ width: 520, height: 520, left: -200, bottom: -260, background: theme.accent2 || theme.accent, opacity: 0.14, filter: 'blur(90px)' }} />
        <div className="pointer-events-none absolute bottom-0 left-0 right-0" style={{ height: 12, background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2 || theme.accent})` }} />
        {body}
        {media && readMedia(media.text).attrs.pos && (() => {
          const [x, y, w, h] = livePos || readMedia(media.text).attrs.pos;
          // Drag the picture to move it, the corner to resize; saved when let go.
          const drag = (mode) => (e) => {
            if (!editable || !onMoveMedia) return;
            e.preventDefault(); e.stopPropagation();
            const start = { px: e.clientX, py: e.clientY, pos: [x, y, w, h] };
            let last = start.pos;
            const move = (ev) => {
              const dx = ((ev.clientX - start.px) / width) * 100;
              const dy = ((ev.clientY - start.py) / (STAGE_H * scale)) * 100;
              const [sx, sy, sw, sh] = start.pos;
              last = clampPos(mode === 'move' ? [sx + dx, sy + dy, sw, sh] : [sx, sy, sw + dx, sh + dy]);
              setLivePos(last);
            };
            const up = () => {
              window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
              setLivePos(null); onMoveMedia(last);
            };
            window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
          };
          return (
            <div className={`${animate ? 'deck-anim-media' : ''} absolute overflow-hidden rounded-[28px] shadow-2xl ${editable && onMoveMedia ? 'cursor-move ring-4 ring-transparent hover:ring-indigo-400/70' : ''}`}
                 style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, boxShadow: `0 30px 80px -20px ${theme.accent}66`, zIndex: 5 }}
                 onPointerDown={drag('move')} title={editable && onMoveMedia ? 'Drag to move · drag the corner to resize' : undefined}>
              <MediaBlock block={media} slide fill className="pointer-events-none h-full w-full" />
              {editable && onMoveMedia && (
                <span onPointerDown={drag('size')} aria-label="Resize picture"
                      className="absolute bottom-3 right-3 h-10 w-10 cursor-nwse-resize rounded-lg border-4 border-white bg-indigo-600 shadow-lg" />
              )}
            </div>
          );
        })()}
        {!slide.cover && (
          <span className="absolute bottom-8 right-12 font-semibold opacity-80" style={{ fontSize: 22 }}>{index + 1} / {total}</span>
        )}
      </div>
    </div>
  );
}
