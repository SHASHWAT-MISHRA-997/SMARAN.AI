import React, { useEffect, useRef, useState } from 'react';

/**
 * A frame for a page that keeps changing while it is being written.
 *
 * The design preview made a brand-new frame for every token the model wrote
 * (a frame whose srcDoc changes stays blank in the desktop webview, so each
 * version needs its own). Dozens of frames a second, each starting white:
 * the preview flickered the whole time it was generating (2026-11-10).
 *
 * Here the next version is drawn in a hidden frame underneath and swapped in
 * only once it has loaded, so the visible page goes from one finished
 * drawing to the next. While text is still streaming, versions are taken at
 * most every `everyMs`.
 */
export default function SmoothFrame({ doc, live = false, everyMs = 900, title, sandbox, className = '' }) {
  const [taken, setTaken] = useState(doc);
  const lastAt = useRef(0);

  useEffect(() => {
    if (!live) { setTaken(doc); return undefined; }
    const wait = Math.max(0, everyMs - (Date.now() - lastAt.current));
    const timer = setTimeout(() => { lastAt.current = Date.now(); setTaken(doc); }, wait);
    return () => clearTimeout(timer);
  }, [doc, live, everyMs]);

  const [frames, setFrames] = useState(() => [{ id: 0, doc: taken, ready: false }]);
  const nextId = useRef(1);
  useEffect(() => {
    setFrames((list) => (list[list.length - 1]?.doc === taken ? list
      : [...list.filter((frame) => frame.ready).slice(-1), { id: nextId.current++, doc: taken, ready: false }]));
  }, [taken]);

  const loaded = (id) => setFrames((list) => {
    const index = list.findIndex((frame) => frame.id === id);
    if (index < 0) return list;
    // This one is drawn: it replaces everything older.
    return list.slice(index).map((frame, i) => (i === 0 ? { ...frame, ready: true } : frame));
  });

  const shown = frames.find((frame) => frame.ready)?.id ?? frames[0]?.id;
  return (
    <div className={`relative ${className}`}>
      {frames.map((frame) => (
        <iframe
          key={frame.id}
          title={title}
          sandbox={sandbox}
          srcDoc={frame.doc}
          onLoad={() => loaded(frame.id)}
          className="absolute inset-0 w-full h-full bg-white"
          style={{ opacity: frame.id === shown ? 1 : 0, pointerEvents: frame.id === shown ? 'auto' : 'none' }}
        />
      ))}
    </div>
  );
}
