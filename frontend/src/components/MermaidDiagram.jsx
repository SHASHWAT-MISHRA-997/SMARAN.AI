import React, { useEffect, useState } from 'react';

/**
 * A ```mermaid block drawn as a diagram: flowcharts, sequence diagrams,
 * timelines, mind maps, Gantt charts and the rest.
 *
 * Mermaid is loaded only when the first diagram appears (it is large), and runs
 * in its "strict" security mode: no scripts, no click handlers, labels escaped -
 * a diagram written by a model or pasted from a page cannot run code here.
 * A diagram that does not parse shows its text and why, never a blank box.
 */
let loading;
let renders = 0;
const loadMermaid = () => {
  loading = loading || import('mermaid').then((m) => m.default);
  return loading;
};

const isDark = () => document.documentElement.classList.contains('dark')
  || (!document.documentElement.classList.contains('light') && window.matchMedia?.('(prefers-color-scheme: dark)').matches);

/** The diagram as SVG text, for showing and for downloads. Throws on a bad diagram. */
export async function renderMermaid(code, { dark = isDark() } = {}) {
  const mermaid = await loadMermaid();
  // Labels as plain SVG text, not HTML inside <foreignObject>: the diagram then
  // downloads as SVG and converts to PNG (a canvas will not draw foreignObject).
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default',
    fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
    htmlLabels: false, flowchart: { htmlLabels: false }, class: { htmlLabels: false },
  });
  renders += 1;
  // A diagram that does not parse must fail here: render() drew a "Syntax
  // error in text" picture for "C --> ----" instead of refusing, and that
  // picture went onto a slide (phone, 2026-11-23).
  await mermaid.parse(String(code || '').trim());
  const { svg } = await mermaid.render(`smaran-mermaid-${renders}`, String(code || '').trim());
  if (/Syntax error in text|Parse error on line/i.test(svg)) throw new Error('The diagram has a syntax error.');
  // Never shrunk below 60% of its drawn size, where labels stop being
  // readable: a wide diagram in a narrow column scrolls sideways instead.
  const width = Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+)/.exec(svg)?.[1]);
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
  return width > 0 && !narrow ? svg.replace(/style="max-width:\s*([\d.]+)px;?"/, (m, max) => `style="max-width: ${max}px; min-width: ${Math.round(width * 0.6)}px;"`) : svg;
}

/** Whether a diagram's text is valid Mermaid - checked without drawing it. */
export async function mermaidParses(code) {
  try {
    const mermaid = await loadMermaid();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    await mermaid.parse(String(code || '').trim());
    return true;
  } catch { return false; }
}

/** A diagram as a PNG picture, drawn light at twice its size - for exports. */
export async function mermaidPng(code) {
  const svg = await renderMermaid(code, { dark: false });
  const box = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const width = Math.max(1, Math.round(Number(box?.[1]) || 800));
  const height = Math.max(1, Math.round(Number(box?.[2]) || 600));
  const sized = svg.replace(/<svg([^>]*?)\swidth="[^"]*"/, '<svg$1').replace(/style="[^"]*"/, '')
    .replace('<svg', `<svg width="${width}" height="${height}"`);
  const url = URL.createObjectURL(new Blob([sized.includes('xmlns=') ? sized : sized.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')], { type: 'image/svg+xml' }));
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('The diagram could not be turned into a picture.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width * 2; canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No picture'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

export default function MermaidDiagram({ code, className = '', onSvg, dark }) {
  const [state, setState] = useState({ svg: '', error: '', busy: true });

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, busy: true }));
    // On a phone a long left-to-right flowchart is drawn top to bottom, so it
    // fits the screen instead of scrolling sideways (owner, 2026-11-23).
    const narrow = window.innerWidth < 640 && (String(code).match(/-->/g) || []).length >= 3;
    const shown = narrow ? String(code).replace(/^(\s*(?:flowchart|graph))\s+(LR|RL)(?=\s|$)/im, '$1 TD') : code;
    renderMermaid(shown, dark === undefined ? {} : { dark })
      .then((svg) => { if (live) { setState({ svg, error: '', busy: false }); onSvg?.(svg); } })
      .catch((err) => { if (live) setState({ svg: '', error: String(err?.message || err).split('\n')[0].slice(0, 200), busy: false }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, dark]);

  if (state.error) {
    return (
      <div className={`rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs ${className}`} role="note">
        <p className="mb-1 font-bold text-amber-700 dark:text-amber-300">This diagram could not be drawn: {state.error}</p>
        <pre className="whitespace-pre-wrap font-mono text-zinc-800 dark:text-zinc-200">{code}</pre>
      </div>
    );
  }
  if (!state.svg) {
    return <div className={`p-6 text-center text-xs text-zinc-600 dark:text-zinc-400 ${className}`} role="status">Drawing the diagram…</div>;
  }
  return (
    <div className={`mermaid-diagram block w-full overflow-hidden [&_svg]:mx-auto [&_svg]:block [&_svg]:h-auto [&_svg]:max-w-full ${className}`}
         role="img" aria-label="Diagram"
         // Mermaid's own output, rendered with securityLevel "strict".
         dangerouslySetInnerHTML={{ __html: state.svg }} />
  );
}
