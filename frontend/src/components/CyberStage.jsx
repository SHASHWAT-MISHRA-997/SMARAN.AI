import React, { useEffect, useRef } from 'react';
import { normalizeLevel } from '../utils/coreSignal';

/**
 * The Energy Core's room: a lab of glowing traces and rings around the core,
 * on one 2D canvas with a single clock. (Amarya and Myra have their own
 * worlds - CharacterScene.jsx.)
 *
 * It reacts to what the assistant is doing. Idle is dim and slow; listening
 * brightens and quickens; speaking drives the light from the voice level, so
 * the room pulses on the voice rather than on a timer.
 */

// Palette. Cyan is the primary and magenta the accent, matching the rest of
// the interface, with violet between them for depth.
const CYAN = [34, 226, 255];
const MAGENTA = [255, 64, 160];
const VIOLET = [130, 80, 255];

const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;

/** Per-state look. Intensity scales brightness; speed scales every motion. */
const MOODS = {
  idle: { intensity: 0.9, speed: 0.6, accent: VIOLET },
  listening: { intensity: 1.25, speed: 1.0, accent: CYAN },
  thinking: { intensity: 1.1, speed: 1.5, accent: VIOLET },
  speaking: { intensity: 1.5, speed: 1.2, accent: MAGENTA },
};

/** dim pulls the whole room back without switching it off, so the core in
 *  front of it stays the subject. */
const CyberStage = ({ voiceState = 'idle', micVolume = 0, dim = 1, className = '' }) => {
  const canvasRef = useRef(null);
  // The render loop reads these every frame, so they are refs rather than
  // props closed over at mount.
  const stateRef = useRef(voiceState);
  const volumeRef = useRef(0);
  const dimRef = useRef(dim);

  useEffect(() => { stateRef.current = voiceState; }, [voiceState]);
  useEffect(() => { volumeRef.current = micVolume; }, [micVolume]);
  useEffect(() => { dimRef.current = dim; }, [dim]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    // Someone who has asked their system for less motion gets the room and
    // the colour without anything that moves.
    const stillness = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let still = Boolean(stillness?.matches);
    const onStillnessChange = (e) => { still = e.matches; };
    stillness?.addEventListener?.('change', onStillnessChange);

    let width = 0;
    let height = 0;
    let ratio = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Half resolution is enough for a soft, glowing backdrop and costs a
      // quarter of the fill. Detail here would be wasted behind a character.
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      buildLab();
    };

    // ── The reactor's room ──────────────────────────────────────────────
    // With no character on stage the Energy Core is the subject, and the
    // neon floor's lines all ran to the centre under it - a bright cone
    // pointing at the core that people took for an arrow. This room has no
    // vanishing point: a hexagonal grid drawn once to its own canvas, light
    // waves that travel out through it from the core, and circuit traces
    // with packets of light running along them.
    const grid = document.createElement('canvas');
    let traces = [];
    const coreAt = () => ({ x: width / 2, y: height * 0.42 });
    function buildLab() {
      grid.width = Math.max(1, Math.round(width * ratio));
      grid.height = Math.max(1, Math.round(height * ratio));
      const g = grid.getContext('2d');
      if (!g) return;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      const size = 26;
      const w = Math.sqrt(3) * size;
      const h = size * 1.5;
      g.strokeStyle = 'rgba(120,220,255,1)';
      g.lineWidth = 1;
      g.beginPath();
      for (let row = -1; row * h < height + h; row += 1) {
        for (let col = -1; col * w < width + w; col += 1) {
          const x = col * w + (row % 2 ? w / 2 : 0);
          const y = row * h;
          for (let k = 0; k < 6; k += 1) {
            const a = Math.PI / 6 + (k * Math.PI) / 3;
            const px = x + Math.cos(a) * size * 0.92;
            const py = y + Math.sin(a) * size * 0.92;
            if (k) g.lineTo(px, py); else g.moveTo(px, py);
          }
          g.closePath();
        }
      }
      g.stroke();

      // Traces leave the core sideways and step out in 45-degree turns, the
      // way a board is routed. Never toward the core from below.
      const { x: ox, y: oy } = coreAt();
      const reach = Math.min(width, height) * 0.42;
      traces = Array.from({ length: 14 }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        const lane = (Math.floor(i / 2) - 3) * 0.06 * height;
        const pts = [{ x: ox + side * reach, y: oy + lane * 0.6 }];
        let { x, y } = pts[0];
        while (x > -20 && x < width + 20) {
          const run = 40 + Math.random() * 120;
          x += side * run;
          pts.push({ x, y });
          if (Math.random() < 0.6) {
            const step = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 30);
            x += side * Math.abs(step);
            y += step;
            pts.push({ x, y });
          }
        }
        let length = 0;
        for (let k = 1; k < pts.length; k += 1) length += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
        return { pts, length, offset: Math.random(), speed: 0.08 + Math.random() * 0.12 };
      });
    }
    const pointAlong = (trace, t) => {
      let left = t * trace.length;
      for (let k = 1; k < trace.pts.length; k += 1) {
        const a = trace.pts[k - 1];
        const b = trace.pts[k];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (left <= d) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
        left -= d;
      }
      return trace.pts[trace.pts.length - 1];
    };

    const drawLab = (mood, lift) => {
      const { x: ox, y: oy } = coreAt();
      const far = Math.hypot(width, height) * 0.6;
      const bg = ctx.createRadialGradient(ox, oy, 0, ox, oy, far);
      bg.addColorStop(0, '#0b1a34');
      bg.addColorStop(0.45, '#060b1a');
      bg.addColorStop(1, '#020309');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // The grid, faint everywhere and lit where a wave is passing.
      ctx.save();
      ctx.globalAlpha = 0.05 * lift + 0.02;
      ctx.drawImage(grid, 0, 0, width, height);
      ctx.restore();
      for (let k = 0; k < 3; k += 1) {
        const r = ((clock * 0.18 + k / 3) % 1) * far;
        const band = 60 + level * 60;
        ctx.save();
        ctx.beginPath();
        ctx.arc(ox, oy, r + band, 0, Math.PI * 2);
        ctx.arc(ox, oy, Math.max(0, r - band), 0, Math.PI * 2, true);
        ctx.clip();
        ctx.globalAlpha = (1 - r / far) * 0.32 * lift;
        ctx.drawImage(grid, 0, 0, width, height);
        ctx.restore();
      }

      // Circuit traces, and the light running out along them.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      traces.forEach((trace, i) => {
        const colour = i % 3 ? CYAN : mood.accent;
        ctx.strokeStyle = rgba(colour, 0.13 * lift);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        trace.pts.forEach((pt, k) => (k ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.stroke();
        const t = (trace.offset + clock * trace.speed * (1 + level * 2)) % 1;
        const head = pointAlong(trace, t);
        const halo = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 16);
        halo.addColorStop(0, rgba(colour, 0.9 * lift));
        halo.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(head.x - 16, head.y - 16, 32, 32);
      });

      // Soft light the core throws on the room, and a cool rim at the base.
      const bloomR = Math.min(width, height) * (0.5 + level * 0.1);
      const bloom = ctx.createRadialGradient(ox, oy, 0, ox, oy, bloomR);
      bloom.addColorStop(0, rgba(mood.accent, 0.22 * lift));
      bloom.addColorStop(0.5, rgba(VIOLET, 0.08 * lift));
      bloom.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, width, height);
      const rim = ctx.createLinearGradient(0, height * 0.82, 0, height);
      rim.addColorStop(0, 'rgba(0,0,0,0)');
      rim.addColorStop(1, rgba(VIOLET, 0.14 * lift));
      ctx.fillStyle = rim;
      ctx.fillRect(0, height * 0.82, width, height * 0.18);
      ctx.restore();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let frame = null;
    let last = performance.now();
    let clock = 0;
    // Volume is eased rather than used raw: the analyser jumps frame to frame
    // and an unsmoothed value makes the whole room strobe.
    let level = 0;

    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!width || !height) return;

      const mood = MOODS[stateRef.current] || MOODS.idle;
      const speed = still ? 0 : mood.speed;
      clock += dt * speed;
      // The parent reports level on a 0..100 scale. Clamping it straight to 1
      // meant any sound at all pinned the room at full lift, so it glowed
      // identically for a whisper and for a shout.
      level += (normalizeLevel(volumeRef.current) - level) * Math.min(1, dt * 8);

      // Speaking lifts the whole scene on the voice's volume.
      const lift = mood.intensity * (1 + level * 0.5) * dimRef.current;

      ctx.clearRect(0, 0, width, height);

      drawLab(mood, Math.max(0.55, lift));

      // ── Scan sweep ───────────────────────────────────────────────────
      const sweepY = ((clock * 0.14) % 1) * height;
      const sweep = ctx.createLinearGradient(0, sweepY - 70, 0, sweepY + 70);
      sweep.addColorStop(0, rgba(CYAN, 0));
      sweep.addColorStop(0.5, rgba(CYAN, 0.09 * lift));
      sweep.addColorStop(1, rgba(CYAN, 0));
      ctx.fillStyle = sweep;
      ctx.fillRect(0, sweepY - 70, width, 140);

      // Fine scanlines over everything, which is most of the CRT feel.
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let y = 0; y < height; y += 3) ctx.fillRect(0, y, width, 1);

      // ── Vignette ─────────────────────────────────────────────────────
      const vig = ctx.createRadialGradient(
        width / 2, height / 2, Math.min(width, height) * 0.28,
        width / 2, height / 2, Math.max(width, height) * 0.75,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    };

    frame = requestAnimationFrame(draw);

    // A backdrop in a hidden tab is worth nothing and still costs a frame.
    const onVisibility = () => {
      if (document.hidden) {
        if (frame) cancelAnimationFrame(frame);
        frame = null;
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      stillness?.removeEventListener?.('change', onStillnessChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`absolute inset-0 h-full w-full pointer-events-none ${className}`}
    />
  );
};

export default CyberStage;
