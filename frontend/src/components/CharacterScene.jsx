import React, { useEffect, useRef } from 'react';
import { normalizeLevel } from '../utils/coreSignal';

/**
 * The world Amarya and Myra stand in - a photograph, brought to life.
 *
 *   Myra    - a moonlit city seen from high above: clouds drift across the
 *             sky, the moon's halo breathes, the city's lights twinkle and a
 *             star shoots past now and then.
 *   Amarya  - a cherry-blossom garden at sunset: the pond shimmers, petals
 *             fall on the wind, fireflies drift and warm light rays fall from
 *             the sun.
 *
 * The photographs (public/scenes, made for SMARAN with FLUX) are the base; a
 * slow camera drift, pointer parallax and a soft depth of field make them a
 * place rather than a picture, and everything drawn on top moves. The two
 * worlds look nothing alike - the drawn skyline both used to share did.
 *
 * It answers the call: listening washes the room in cool light, thinking turns
 * it violet, speaking warms it and pulses on her voice. Switching character
 * crossfades one world into the other. Reduced motion holds it still.
 *
 * Performance: each photo is blurred once per size into an off-screen canvas;
 * a frame is one image draw plus the moving light.
 */

const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

/* Places are in shares of the photo: x across, y down. */
export const THEMES = {
  myra: {
    photos: { wide: '/scenes/myra-wide.jpg', tall: '/scenes/myra-tall.jpg' },
    fallback: ['#03040d', '#0b1636', '#1d3466'],
    backlight: [36, 56, 98],          // the navy of her clips' backdrop
    accent: [130, 175, 255],
    speak: [255, 160, 210],
    bokeh: [[110, 165, 255], [190, 150, 255], [90, 220, 255], [255, 220, 170]],
    moon: { wide: { x: 0.15, y: 0.15, r: 0.06 }, tall: { x: 0.76, y: 0.19, r: 0.06, draw: true } },
    city: { wide: [0.48, 1], tall: [0.5, 0.86] },
    clouds: true,
    stars: true,
  },
  amarya: {
    photos: { wide: '/scenes/amarya-wide.jpg', tall: '/scenes/amarya-tall.jpg' },
    fallback: ['#1a0820', '#5a1c48', '#d86c8a'],
    backlight: [96, 40, 82],
    accent: [255, 160, 195],
    speak: [255, 195, 140],
    bokeh: [[255, 170, 130], [255, 120, 170], [255, 215, 150], [200, 140, 255]],
    sun: { wide: { x: 0.6, y: 0.11 }, tall: { x: 0.5, y: 0.4 } },
    water: { wide: [0.6, 1], tall: [0.62, 1] },
    petals: true,
    fireflies: true,
  },
};

const MOODS = {
  idle: { light: null, energy: 0.85, speed: 0.7 },
  listening: { light: [80, 230, 220], energy: 1.05, speed: 1.0 },
  thinking: { light: [165, 125, 255], energy: 0.95, speed: 0.5 },
  speaking: { light: 'speak', energy: 1.25, speed: 1.15 },
};

const loadImage = (src) => new Promise((resolve) => {
  const image = new Image();
  image.decoding = 'async';
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

/** The photo, cover-fitted with room to drift, softened like a lens focused on her. */
function bakePhoto(image, w, h, ratio, blur) {
  const pad = 1.14;                                   // room for drift and parallax
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * pad * ratio);
  canvas.height = Math.round(h * pad * ratio);
  const g = canvas.getContext('2d');
  const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  g.filter = `blur(${blur * ratio}px) saturate(1.08)`;
  // Cropped from nearer the top than the bottom: the sky - the moon, the sun -
  // is what a wide stage would otherwise cut off.
  const left = (canvas.width - dw) / 2;
  const top = (canvas.height - dh) * 0.15;
  g.drawImage(image, left, top, dw, dh);
  return { canvas, pad, map: (x, y) => ({ x: (left + x * dw) / ratio, y: (top + y * dh) / ratio }) };
}

/** A soft round light, drawn once and stamped wherever one is needed. */
function glowSprite(colour, size = 128) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, rgba(colour, 0.55));
  grad.addColorStop(0.55, rgba(colour, 0.3));
  grad.addColorStop(0.8, rgba(colour, 0.12));
  grad.addColorStop(1, rgba(colour, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** A wisp of cloud: overlapping soft lights, squashed. */
function cloudSprite() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i += 1) {
    const x = 60 + Math.random() * 390;
    const y = 60 + Math.random() * 40;
    const r = 40 + Math.random() * 60;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(190,205,235,0.22)');
    grad.addColorStop(1, 'rgba(190,205,235,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return c;
}

const CharacterScene = ({ character = 'myra', voiceState = 'idle', voiceLevel = 0, className = '' }) => {
  const canvasRef = useRef(null);
  const stateRef = useRef(voiceState);
  const levelRef = useRef(0);
  const themeRef = useRef(character);
  useEffect(() => { stateRef.current = voiceState; }, [voiceState]);
  useEffect(() => { levelRef.current = voiceLevel; }, [voiceLevel]);
  useEffect(() => { themeRef.current = character; }, [character]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return undefined;
    const stillness = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let still = Boolean(stillness?.matches);
    const onStill = (e) => { still = e.matches; };
    stillness?.addEventListener?.('change', onStill);
    let alive = true;

    let w = 0; let h = 0; let ratio = 1; let shape = 'wide';
    const images = {};                 // theme -> { wide, tall } HTMLImageElement
    let baked = {};                    // theme -> baked photo for the current size
    const sprites = {};
    Object.entries(THEMES).forEach(([id, t]) => { sprites[id] = t.bokeh.map((c) => glowSprite(c)); });
    const moonGlow = glowSprite([215, 228, 255], 256);
    const sunGlow = glowSprite([255, 200, 150], 256);
    const clouds = [cloudSprite(), cloudSprite(), cloudSprite()];

    let orbs = []; let petals = []; let flies = []; let dust = []; let twinkles = []; let ripples = []; let drifts = [];
    let shooting = null; let shootIn = 4 + Math.random() * 6;

    let shown = themeRef.current in THEMES ? themeRef.current : 'myra';
    let previous = null;
    let blend = 1;

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const bake = (id) => {
      const img = images[id]?.[shape];
      if (img && w && h) baked[id] = bakePhoto(img, w, h, ratio, Math.max(0.6, Math.min(w, h) / 900));
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      w = rect.width; h = rect.height;
      shape = w / h >= 1 ? 'wide' : 'tall';
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      baked = {};
      Object.keys(THEMES).forEach(bake);
      const rand = Math.random;
      orbs = Array.from({ length: 18 }, () => ({
        x: rand() * w, y: rand() * h * 0.8, r: 16 + rand() * 60, depth: 0.3 + rand() * 0.9,
        vx: (rand() - 0.5) * 7, vy: -2 - rand() * 5, kind: (rand() * 4) | 0, phase: rand() * 6.28,
      }));
      petals = Array.from({ length: 38 }, () => ({
        x: rand() * w, y: rand() * h, s: 4 + rand() * 6, spin: rand() * 6.28, vs: (rand() - 0.5) * 2.4,
        vx: 14 + rand() * 26, vy: 18 + rand() * 32, sway: rand() * 6.28,
      }));
      flies = Array.from({ length: 24 }, () => ({
        x: rand() * w, y: h * (0.35 + rand() * 0.55), phase: rand() * 6.28, speed: 0.4 + rand() * 0.8,
      }));
      dust = Array.from({ length: 55 }, () => ({
        x: rand() * w, y: rand() * h, r: 0.4 + rand() * 1.3, vy: -3 - rand() * 8, vx: (rand() - 0.5) * 4,
      }));
      twinkles = Array.from({ length: 110 }, () => ({ x: rand(), y: rand(), phase: rand() * 6.28, speed: 1 + rand() * 3,
        colour: rand() < 0.6 ? [255, 214, 150] : [170, 210, 255] }));
      ripples = Array.from({ length: 34 }, () => ({ x: rand(), y: rand(), len: 20 + rand() * 70, speed: 4 + rand() * 10,
        phase: rand() * 6.28 }));
      drifts = clouds.map((sprite, i) => ({ sprite, x: rand() * w, y: h * (0.04 + i * 0.09), speed: 4 + rand() * 6,
        scale: 0.9 + rand() * 0.8 }));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    Object.entries(THEMES).forEach(([id, t]) => {
      Promise.all([loadImage(t.photos.wide), loadImage(t.photos.tall)]).then(([wide, tall]) => {
        if (!alive) return;
        images[id] = { wide: wide || tall, tall: tall || wide };
        bake(id);
      });
    });

    let frame = null;
    let last = performance.now();
    let clock = 0;
    let level = 0;
    let light = [130, 175, 255];

    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!w || !h) return;

      const wanted = themeRef.current in THEMES ? themeRef.current : 'myra';
      if (wanted !== shown) { previous = shown; shown = wanted; blend = 0; }
      if (blend < 1) blend = Math.min(1, blend + dt / 1.2);
      const ease = blend * blend * (3 - 2 * blend);
      const theme = THEMES[shown];

      const mood = MOODS[stateRef.current] || MOODS.idle;
      const speed = still ? 0 : mood.speed;
      clock += dt * speed;
      level += (normalizeLevel(levelRef.current) - level) * Math.min(1, dt * 7);
      const target = mood.light === 'speak' ? theme.speak : (mood.light || theme.accent);
      light = mix(light, target, Math.min(1, dt * 2.5));
      const energy = mood.energy * (1 + level * 0.6);

      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);
      const px = still ? 0 : pointer.x;
      const py = still ? 0 : pointer.y;

      // The camera: a slow push in and drift, as if it were breathing.
      const zoom = 1 + (still ? 0 : 0.035 + 0.035 * Math.sin(clock * 0.06));
      const camX = still ? 0 : Math.sin(clock * 0.045) * 0.022 + px * 0.012;
      const camY = still ? 0 : Math.cos(clock * 0.037) * 0.014 + py * 0.008;
      // Where a point of the photo lands on screen.
      const place = (id, pos) => {
        const b = baked[id];
        if (!b) return { x: pos.x * w, y: pos.y * h };
        const p = b.map(pos.x, pos.y);
        const ox = (w * b.pad - w) / 2; const oy = (h * b.pad - h) / 2;
        return {
          x: (p.x - ox - w / 2) * zoom + w / 2 - camX * w,
          y: (p.y - oy - h / 2) * zoom + h / 2 - camY * h,
        };
      };

      ctx.clearRect(0, 0, w, h);

      // ── The world, crossfaded ───────────────────────────────────────────
      const stamp = (id, alpha) => {
        if (alpha <= 0) return;
        ctx.globalAlpha = alpha;
        const b = baked[id];
        if (b) {
          const dw = w * b.pad * zoom; const dh = h * b.pad * zoom;
          ctx.drawImage(b.canvas, (w - dw) / 2 - camX * w, (h - dh) / 2 - camY * h, dw, dh);
        } else {
          const sky = ctx.createLinearGradient(0, 0, 0, h);
          THEMES[id].fallback.forEach((c, i, all) => sky.addColorStop(i / (all.length - 1), c));
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, w, h);
        }
      };
      if (previous && ease < 1) stamp(previous, 1 - ease);
      stamp(shown, previous ? ease : 1);
      ctx.globalAlpha = 1;

      // ── Backlight: a haze behind her in her own tone, so a clip's feathered
      // edge melts into the scene.
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.scale(0.6, 1);
      const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, h * 0.6);
      haze.addColorStop(0, rgba(theme.backlight, shown === 'myra' ? 0.62 : 0.32));
      haze.addColorStop(0.55, rgba(theme.backlight, shown === 'myra' ? 0.3 : 0.14));
      haze.addColorStop(1, rgba(theme.backlight, 0));
      ctx.fillStyle = haze;
      ctx.fillRect(-h * 0.7, -h * 0.7, h * 1.4, h * 1.4);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      if (theme.clouds) {
        // ── Clouds crossing the moon ─────────────────────────────────────
        drifts.forEach((d) => {
          if (!still) { d.x += d.speed * dt * speed; if (d.x > w + 300) d.x = -560 * d.scale; }
          ctx.globalAlpha = 0.55 * ease;
          ctx.drawImage(d.sprite, d.x - px * 10, d.y - py * 6, 512 * d.scale, 160 * d.scale);
        });
        ctx.globalAlpha = 1;
        // ── The moon's halo breathes; on the tall photo the moon is drawn ─
        const moon = theme.moon[shape];
        const m = place('myra', moon);
        const R = Math.min(w, h) * moon.r;
        const pulse = 0.85 + 0.15 * Math.sin(clock * 0.8);
        ctx.globalAlpha = 0.32 * pulse * ease;
        ctx.drawImage(moonGlow, m.x - R * 3.2, m.y - R * 3.2, R * 6.4, R * 6.4);
        ctx.globalAlpha = 1;
        if (moon.draw) {
          const disc = ctx.createRadialGradient(m.x - R * 0.3, m.y - R * 0.3, R * 0.1, m.x, m.y, R);
          disc.addColorStop(0, rgba([250, 252, 255], 0.95 * ease));
          disc.addColorStop(1, rgba([200, 214, 240], 0.85 * ease));
          ctx.fillStyle = disc;
          ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, Math.PI * 2); ctx.fill();
        }
        // Moonbeams, turning slowly.
        for (let i = 0; i < 4; i += 1) {
          const angle = 0.35 + i * 0.22 + Math.sin(clock * 0.2 + i) * 0.05;
          const len = h * 1.2;
          const spread = 0.05 + 0.02 * Math.sin(clock * 0.35 + i * 2);
          const grad = ctx.createLinearGradient(m.x, m.y, m.x + Math.sin(angle) * len * 0.4, m.y + len);
          grad.addColorStop(0, rgba(light, 0.1 * energy * ease));
          grad.addColorStop(1, rgba(light, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(m.x + Math.sin(angle - spread) * len - len * 0.5, m.y + Math.cos(angle - spread) * len);
          ctx.lineTo(m.x + Math.sin(angle + spread) * len - len * 0.5, m.y + Math.cos(angle + spread) * len);
          ctx.closePath();
          ctx.fill();
        }
        // ── The city's lights twinkle ────────────────────────────────────
        const [top, bottom] = theme.city[shape];
        twinkles.forEach((t) => {
          const p = place('myra', { x: t.x, y: top + t.y * (bottom - top) });
          const a = Math.max(0, Math.sin(clock * t.speed + t.phase)) ** 3;
          if (a < 0.05) return;
          ctx.fillStyle = rgba(t.colour, 0.9 * a * ease);
          ctx.beginPath(); ctx.arc(p.x, p.y, 1.1 + a * 1.2, 0, Math.PI * 2); ctx.fill();
        });
        // ── A shooting star now and then ─────────────────────────────────
        if (!still) {
          shootIn -= dt;
          if (shootIn <= 0 && !shooting) {
            shooting = { x: w * (0.15 + Math.random() * 0.6), y: h * (0.04 + Math.random() * 0.18), life: 0 };
            shootIn = 7 + Math.random() * 10;
          }
        }
        if (shooting) {
          shooting.life += dt;
          const t = shooting.life / 0.9;
          if (t >= 1) shooting = null;
          else {
            const x = shooting.x + t * w * 0.25; const y = shooting.y + t * h * 0.1;
            const grad = ctx.createLinearGradient(x, y, x - w * 0.08, y - h * 0.032);
            grad.addColorStop(0, rgba([255, 255, 255], 0.9 * (1 - t) * ease));
            grad.addColorStop(1, rgba([255, 255, 255], 0));
            ctx.strokeStyle = grad; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - w * 0.08, y - h * 0.032); ctx.stroke();
          }
        }
      }

      if (theme.water) {
        // ── Warm rays from the setting sun ───────────────────────────────
        const s = place('amarya', theme.sun[shape]);
        const pulse = 0.85 + 0.15 * Math.sin(clock * 0.6);
        const R = Math.min(w, h) * 0.22;
        ctx.globalAlpha = 0.55 * pulse * ease;
        ctx.drawImage(sunGlow, s.x - R, s.y - R, R * 2, R * 2);
        ctx.globalAlpha = 1;
        for (let i = 0; i < 6; i += 1) {
          const angle = -0.9 + i * 0.36 + Math.sin(clock * 0.18 + i) * 0.06;
          const len = h * 1.3;
          const spread = 0.045 + 0.02 * Math.sin(clock * 0.3 + i * 2);
          const grad = ctx.createLinearGradient(s.x, s.y, s.x + Math.sin(angle) * len, s.y + Math.cos(angle) * len);
          grad.addColorStop(0, rgba([255, 205, 160], 0.13 * energy * ease));
          grad.addColorStop(1, rgba([255, 205, 160], 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x + Math.sin(angle - spread) * len, s.y + Math.cos(angle - spread) * len);
          ctx.lineTo(s.x + Math.sin(angle + spread) * len, s.y + Math.cos(angle + spread) * len);
          ctx.closePath();
          ctx.fill();
        }
        // ── The pond shimmers ────────────────────────────────────────────
        const [top, bottom] = theme.water[shape];
        ripples.forEach((r) => {
          const p = place('amarya', { x: r.x, y: top + r.y * (bottom - top) });
          const drift = still ? 0 : ((clock * r.speed) % (w * 0.2)) - w * 0.1;
          const a = 0.5 + 0.5 * Math.sin(clock * 1.7 + r.phase);
          const len = r.len * (0.6 + r.y);
          const grad = ctx.createLinearGradient(p.x + drift - len / 2, 0, p.x + drift + len / 2, 0);
          grad.addColorStop(0, 'rgba(255,220,235,0)');
          grad.addColorStop(0.5, rgba([255, 220, 235], 0.32 * a * ease));
          grad.addColorStop(1, 'rgba(255,220,235,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(p.x + drift - len / 2, p.y, len, 1.2 + r.y * 1.4);
        });
      }

      // ── Bokeh drifting past the lens ────────────────────────────────────
      const orbSet = sprites[shown];
      orbs.forEach((o) => {
        if (!still) {
          o.x += o.vx * dt * speed; o.y += o.vy * dt * speed;
          if (o.y < -o.r) { o.y = h * 0.85 + o.r; o.x = Math.random() * w; }
          if (o.x < -o.r) o.x = w + o.r;
          if (o.x > w + o.r) o.x = -o.r;
        }
        const pulse = 0.65 + 0.35 * Math.sin(clock * 1.2 + o.phase);
        const r = o.r * (1 + level * 0.25);
        ctx.globalAlpha = 0.42 * pulse * o.depth * ease * Math.min(1.3, energy);
        ctx.drawImage(orbSet[o.kind % orbSet.length], o.x - r - px * 18 * o.depth, o.y - r - py * 12 * o.depth, r * 2, r * 2);
      });
      ctx.globalAlpha = 1;

      if (theme.fireflies) {
        flies.forEach((f) => {
          const x = f.x + Math.sin(clock * f.speed + f.phase) * 30 - px * 20;
          const y = f.y + Math.cos(clock * f.speed * 1.3 + f.phase) * 18 - py * 10;
          const a = (0.4 + 0.6 * Math.max(0, Math.sin(clock * 2.2 + f.phase))) * ease;
          const grad = ctx.createRadialGradient(x, y, 0, x, y, 9);
          grad.addColorStop(0, rgba([255, 235, 160], 0.9 * a));
          grad.addColorStop(1, rgba([255, 200, 120], 0));
          ctx.fillStyle = grad;
          ctx.fillRect(x - 9, y - 9, 18, 18);
        });
      }

      // ── Light at her feet, and a ring that answers the call ─────────────
      const poolY = h * 0.86;
      const poolR = Math.min(w, h) * (0.32 + level * 0.06);
      ctx.save();
      ctx.translate(w / 2, poolY); ctx.scale(1, 0.26); ctx.translate(-w / 2, -poolY);
      const pool = ctx.createRadialGradient(w / 2, poolY, 0, w / 2, poolY, poolR);
      pool.addColorStop(0, rgba(light, 0.16 * energy));
      pool.addColorStop(1, rgba(light, 0));
      ctx.fillStyle = pool;
      ctx.fillRect(w / 2 - poolR, poolY - poolR, poolR * 2, poolR * 2);
      if (stateRef.current !== 'idle') {
        const ring = (clock * 0.6) % 1;
        ctx.strokeStyle = rgba(light, 0.5 * (1 - ring) * energy);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w / 2, poolY, poolR * (0.35 + ring * 0.7), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // ── Dust in the light ───────────────────────────────────────────────
      dust.forEach((d) => {
        if (!still) {
          d.y += d.vy * dt * speed; d.x += d.vx * dt * speed;
          if (d.y < -4) { d.y = h + 4; d.x = Math.random() * w; }
        }
        const near = 1 - Math.min(1, Math.abs(d.x - w / 2) / (w * 0.45));
        ctx.fillStyle = rgba([255, 255, 255], (0.06 + 0.32 * near) * ease);
        ctx.beginPath(); ctx.arc(d.x - px * 8, d.y, d.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();

      // ── Cherry blossom on the wind ──────────────────────────────────────
      if (theme.petals) {
        petals.forEach((p) => {
          if (!still) {
            const wind = 1 + (stateRef.current === 'speaking' ? 0.6 + level : 0);
            p.x += p.vx * dt * wind * speed + Math.sin(clock + p.sway) * 0.4;
            p.y += p.vy * dt * speed;
            p.spin += p.vs * dt;
            if (p.y > h + 10 || p.x > w + 10) { p.x = -10 + Math.random() * w * 0.6; p.y = -10; }
          }
          ctx.save();
          ctx.globalAlpha = 0.85 * ease;
          ctx.translate(p.x - px * 26, p.y - py * 14);
          ctx.rotate(p.spin);
          ctx.scale(1, Math.abs(Math.cos(p.spin * 1.7)) * 0.7 + 0.3);
          const grad = ctx.createLinearGradient(-p.s, 0, p.s, 0);
          grad.addColorStop(0, '#ffd3e2');
          grad.addColorStop(1, '#ff8fb5');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.s, p.s * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }

      // ── Lens: vignette with the mood's colour at the edges ─────────────
      const vig = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(0.7, rgba(light, 0.04 * energy));
      vig.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    };
    frame = requestAnimationFrame(draw);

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
      alive = false;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisibility);
      stillness?.removeEventListener?.('change', onStill);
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

export default CharacterScene;
