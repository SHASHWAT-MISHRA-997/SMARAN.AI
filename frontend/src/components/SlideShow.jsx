import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import PageInline from './PageInline';
import MediaBlock from './MediaBlock';

/**
 * Present mode: a page shown as slides, full screen. Each "# " heading is a
 * slide (splitSlides). Arrow keys, Space or a click move on; Esc leaves.
 * Colours come from the page's theme, the same ones PowerPoint and the slide
 * PDF use (THEMES in backend/app/pages.py).
 */
export default function SlideShow({ slides, theme, titles, onClose }) {
  const [at, setAt] = useState(0);
  const root = useRef(null);
  const last = slides.length - 1;
  const go = useCallback((step) => setAt((i) => Math.min(last, Math.max(0, i + step))), [last]);

  useEffect(() => {
    const keys = (e) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(-1); }
      else if (e.key === 'Home') setAt(0);
      else if (e.key === 'End') setAt(last);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [go, last, onClose]);

  useEffect(() => {
    const el = root.current;
    // Full screen where the window allows it; a frame (or a refusal) still
    // shows the slides filling the app.
    el?.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) onClose(); };
    document.addEventListener('fullscreenchange', left);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [onClose]);

  const slide = slides[at];
  // A picture, GIF or clip sits beside the words; the first one on a slide.
  const media = slide.blocks.find((block) => block.type === 'media');
  const words = slide.blocks.filter((block) => block.type !== 'media');
  let number = 0;
  // Into <body>, above everything: inside the app a parent's stacking made
  // "fixed" cover only part of the window, and the header and Smaru's bubble
  // showed over the slide (found testing).
  return createPortal(
    <div ref={root} role="dialog" aria-label="Presentation" style={{ background: theme.bg, color: theme.fg }}
         className="fixed inset-0 z-[2147483000] flex select-none flex-col"
         onClick={(e) => go(e.clientX > window.innerWidth / 3 ? 1 : -1)}>
      {/* Keyed by the slide: each one enters with its own transition, and its
          points follow one after another. */}
      <div key={at} className={`slide-enter flex min-h-0 flex-1 gap-[4vw] overflow-y-auto px-[7vw] ${media && !slide.cover ? 'flex-row items-center' : 'flex-col'} ${slide.cover ? 'items-center justify-center text-center' : 'justify-start pt-[8vh]'}`}>
        <div className={media && !slide.cover ? 'min-w-0 flex-1' : ''}>
        <h1 style={{ color: slide.cover ? theme.accent : theme.fg }}
            className={`font-extrabold leading-tight ${slide.cover ? 'text-[clamp(2rem,6vw,5rem)]' : 'mb-[4vh] text-[clamp(1.6rem,4vw,3.4rem)]'}`}>
          <PageInline text={slide.title} titles={titles} accent={theme.accent} />
        </h1>
        <div className={`space-y-[1.6vh] text-[clamp(1rem,2.3vw,2rem)] leading-snug ${slide.cover ? 'mt-[3vh] opacity-90' : ''}`}>
          {words.map((block, index) => {
            number = block.type === 'numbered' ? number + 1 : 0;
            const enter = { animationDelay: `${180 + index * 140}ms` };
            if (block.type === 'divider') return <hr key={block.key} style={{ borderColor: theme.accent, ...enter }} className="slide-item opacity-40" />;
            if (block.type === 'code') {
              return <pre key={block.key} style={enter} className="slide-item overflow-hidden whitespace-pre-wrap rounded-xl bg-black/25 p-4 font-mono text-[0.7em]">{block.text}</pre>;
            }
            const marker = block.type === 'bullet' ? '•' : block.type === 'numbered' ? `${number}.`
              : block.type === 'todo' ? (block.checked ? '☑' : '☐') : '';
            return (
              <div key={block.key} className={`slide-item flex gap-[0.6em] ${block.type === 'quote' ? 'border-l-4 pl-[0.8em] italic opacity-90' : ''} ${block.type === 'h2' || block.type === 'h3' ? 'font-bold' : ''}`}
                   style={block.type === 'quote' ? { borderColor: theme.accent, ...enter } : enter}>
                {marker && <span style={{ color: theme.accent }} className="shrink-0">{marker}</span>}
                <span><PageInline text={block.text} titles={titles} accent={theme.accent} /></span>
              </div>
            );
          })}
        </div>
        </div>
        {media && (
          <MediaBlock block={media} slide
                      className={`slide-media shrink-0 ${slide.cover ? 'mt-[4vh] h-[38vh] w-[min(60vw,900px)]' : 'h-[62vh] w-[42vw]'}`} />
        )}
      </div>
      <div className="flex items-center justify-between px-6 py-4 text-sm opacity-70" onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Leave presentation" onClick={onClose} className="rounded-lg p-2 hover:bg-white/10"><X className="h-5 w-5" /></button>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous slide" disabled={at === 0} onClick={() => go(-1)} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
          <span aria-live="polite">{at + 1} / {slides.length}</span>
          <button type="button" aria-label="Next slide" disabled={at === last} onClick={() => go(1)} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
