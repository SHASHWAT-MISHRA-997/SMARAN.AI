/* Smooth ambient backdrop for hero & page headers.
 * Replaces the old thin moving perspective lines & flashing sparks that caused
 * subpixel moire shimmer ("jilmil") on high-DPI displays. Renders only calm,
 * softly drifting radial light orbs over a static faint dot matrix.
 */
(() => {
  const canvases = document.querySelectorAll('canvas[data-neon-grid]');
  if (!canvases.length) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const still = reduce && !document.documentElement.classList.contains('motion-full');

  canvases.forEach((canvas) => {
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;
    const host = canvas.parentElement || document.body;
    const small = window.matchMedia('(max-width: 760px)').matches;
    const DPR = Math.min(window.devicePixelRatio || 1, 1.5);

    let width = 0, height = 0;
    let visible = true, raf = 0, start = performance.now();

    const orbs = [
      { bx: 0.22, by: 0.34, r: 0.42, ax: 0.04, ay: 0.03, sx: 0.14, sy: 0.11, p: 0.0, c: [239, 68, 68], a: 0.16 },
      { bx: 0.78, by: 0.40, r: 0.38, ax: 0.05, ay: 0.03, sx: 0.11, sy: 0.15, p: 2.1, c: [249, 115, 22], a: 0.12 },
      { bx: 0.50, by: 0.72, r: 0.46, ax: 0.03, ay: 0.02, sx: 0.09, sy: 0.12, p: 4.2, c: [185, 28, 28], a: 0.10 },
    ];

    const resize = () => {
      const r = host.getBoundingClientRect();
      width = Math.max(1, r.width);
      height = Math.max(1, r.height);
      canvas.width = Math.round(width * DPR);
      canvas.height = Math.round(height * DPR);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    };

    const frame = (now) => {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, width, height);

      // Soft ambient drifting orbs (zero thin lines, zero jitter)
      const base = Math.max(width, height);
      for (const o of orbs) {
        const x = width * (o.bx + Math.sin(t * o.sx + o.p) * o.ax);
        const y = height * (o.by + Math.cos(t * o.sy + o.p) * o.ay);
        const rad = base * o.r;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `rgba(${o.c[0]},${o.c[1]},${o.c[2]},${o.a})`);
        g.addColorStop(0.55, `rgba(${o.c[0]},${o.c[1]},${o.c[2]},${o.a * 0.28})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }

      // Subtle static dot texture (integer coordinates = crisp, zero shimmer)
      if (!small) {
        const step = 36;
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let y = 18; y < height - 40; y += step) {
          for (let x = 18; x < width; x += step) {
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }

      // Smooth fade into background at the bottom edge
      const fade = ctx.createLinearGradient(0, height * 0.72, 0, height);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(1, 'rgba(5,5,7,0.92)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, height * 0.72, width, height * 0.28);

      if (!still && visible && !document.hidden) raf = requestAnimationFrame(frame);
      else raf = 0;
    };

    const kick = () => {
      if (!still && !raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    };

    resize();
    window.addEventListener('resize', () => { resize(); if (still) frame(performance.now()); });
    document.addEventListener('visibilitychange', kick);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; kick(); }).observe(canvas);
    }
    frame(performance.now());
  });
})();
