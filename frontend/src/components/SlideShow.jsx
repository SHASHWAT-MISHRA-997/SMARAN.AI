import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import PageInline from './PageInline';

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
  let number = 0;
  // Into <body>, above everything: inside the app a parent's stacking made
  // "fixed" cover only part of the window, and the header and Smaru's bubble
  // showed over the slide (found testing).
  return createPortal(
    <div ref={root} role="dialog" aria-label="Presentation" style={{ background: theme.bg, color: theme.fg }}
         className="fixed inset-0 z-[2147483000] flex select-none flex-col"
         onClick={(e) => go(e.clientX > window.innerWidth / 3 ? 1 : -1)}>
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto px-[7vw] ${slide.cover ? 'items-center justify-center text-center' : 'justify-start pt-[8vh]'}`}>
        <h1 style={{ color: slide.cover ? theme.accent : theme.fg }}
            className={`font-extrabold leading-tight ${slide.cover ? 'text-[clamp(2rem,6vw,5rem)]' : 'mb-[4vh] text-[clamp(1.6rem,4vw,3.4rem)]'}`}>
          <PageInline text={slide.title} titles={titles} accent={theme.accent} />
        </h1>
        <div className={`space-y-[1.6vh] text-[clamp(1rem,2.3vw,2rem)] leading-snug ${slide.cover ? 'mt-[3vh] opacity-90' : ''}`}>
          {slide.blocks.map((block) => {
            number = block.type === 'numbered' ? number + 1 : 0;
            if (block.type === 'divider') return <hr key={block.key} style={{ borderColor: theme.accent }} className="opacity-40" />;
            if (block.type === 'code') {
              return <pre key={block.key} className="overflow-hidden whitespace-pre-wrap rounded-xl bg-black/25 p-4 font-mono text-[0.7em]">{block.text}</pre>;
            }
            const marker = block.type === 'bullet' ? '•' : block.type === 'numbered' ? `${number}.`
              : block.type === 'todo' ? (block.checked ? '☑' : '☐') : '';
            return (
              <div key={block.key} className={`flex gap-[0.6em] ${block.type === 'quote' ? 'border-l-4 pl-[0.8em] italic opacity-90' : ''} ${block.type === 'h2' || block.type === 'h3' ? 'font-bold' : ''}`}
                   style={block.type === 'quote' ? { borderColor: theme.accent } : undefined}>
                {marker && <span style={{ color: theme.accent }} className="shrink-0">{marker}</span>}
                <span><PageInline text={block.text} titles={titles} accent={theme.accent} /></span>
              </div>
            );
          })}
        </div>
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
