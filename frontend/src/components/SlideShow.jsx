import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import SlideCanvas, { STAGE_H, STAGE_W } from './SlideCanvas';

/**
 * Present mode: a page shown as slides, full screen. Each "# " heading is a
 * slide (splitSlides). Arrow keys, Space or a click move on; Esc leaves.
 *
 * Drawn by SlideCanvas, the same renderer as the slide editor and its
 * thumbnails, so what was designed is what is shown. Colours come from the
 * page's theme, the same ones PowerPoint and the slide PDF use (THEMES in
 * backend/app/pages.py); the deck's transition and animation play here.
 */
export default function SlideShow({ slides, theme, titles, onClose, transition = 'fade', animation = 'rise', background = 'gradient' }) {
  const [at, setAt] = useState(0);
  const [size, setSize] = useState(() => fit());
  const root = useRef(null);
  const last = slides.length - 1;
  const go = useCallback((step) => setAt((i) => Math.min(last, Math.max(0, i + step))), [last]);

  function fit() {
    if (typeof window === 'undefined') return 960;
    const w = window.innerWidth;
    const h = window.innerHeight - 64;          // the controls underneath
    return Math.max(320, Math.min(w, h * STAGE_W / STAGE_H));
  }

  useEffect(() => {
    const onResize = () => setSize(fit());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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
  // Into <body>, above everything: inside the app a parent's stacking made
  // "fixed" cover only part of the window, and the header and Smaru's bubble
  // showed over the slide (found testing).
  return createPortal(
    <div ref={root} role="dialog" aria-label="Presentation" style={{ background: theme.bg, color: theme.fg }}
         className="fixed inset-0 z-[2147483000] flex select-none flex-col"
         onClick={(e) => go(e.clientX > window.innerWidth / 3 ? 1 : -1)}>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {/* Keyed by the slide: each one enters with the deck's transition,
            and its points arrive with the deck's animation. */}
        <div key={at} className={`deck-transition-${transition}`}>
          <SlideCanvas slide={slide} theme={theme} index={at} total={slides.length} width={size} titles={titles}
                       animate animation={animation} background={background} />
        </div>
      </div>
      <div className="flex h-16 items-center justify-between px-6 text-sm opacity-70" onClick={(e) => e.stopPropagation()}>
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
