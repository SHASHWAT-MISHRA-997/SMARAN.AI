import React, { useEffect, useRef } from 'react';
import { normalizeLevel } from '../utils/coreSignal';

/**
 * The world Amarya and Myra stand in.
 *
 * Each has a place of her own:
 *   Myra    - a moonlit skyline: a navy night that matches the backdrop of her
 *             clips, a haloed moon, stars, aurora ribbons, a city of lit
 *             windows and cool bokeh drifting past the lens.
 *   Amarya  - a sakura dusk: a rose and amber sunset, warm city lights,
 *             cherry-blossom petals on the wind and fireflies.
 * Both stand on a glossy floor that mirrors the skyline, under soft light
 * rays, with dust in the air.
 *
 * It answers the call: listening washes the room in cool light, thinking
 * slows it into violet shimmer, and speaking warms it and pulses on her own
 * voice. The layers shift with the pointer (parallax) for depth. Switching
 * character crossfades one world into the other.
 *
 * Performance: everything that does not move (sky, stars, moon or sun,
 * skyline, its reflection) is painted once per size into an off-screen
 * canvas per theme; a frame draws two cached images plus the moving light.
 * People who ask their system for less motion get the still world.
 */

const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

export const THEMES = {
  myra: {
    sky: ['#03040d', '#071030', '#13265a', '#2a4c8c'],
    glow: [120, 160, 255],
    backlight: [36, 56, 98],   // the navy of her clips' backdrop
    body: 'moon',
    stars: 260,
    aurora: [[70, 210, 255], [140, 110, 255]],
    windows: [[255, 214, 150], [160, 205, 255], [255, 240, 220]],
    bokeh: [[110, 165, 255], [190, 150, 255], [90, 220, 255], [255, 220, 170]],
    floor: ['#071029', '#02040b'],
    accent: [120, 170, 255],
    speak: [255, 150, 205],
    petals: false,
    fireflies: false,
  },
  amarya: {
    sky: ['#0c0418', '#2b0c36', '#7a2453', '#e3786d'],
    glow: [255, 150, 120],
    backlight: [92, 38, 78],
    body: 'sun',
    stars: 90,
    aurora: [[255, 120, 170], [255, 190, 120]],
    windows: [[255, 205, 140], [255, 170, 120], [255, 235, 200]],
    bokeh: [[255, 170, 130], [255, 120, 170], [255, 215, 150], [200, 140, 255]],
    floor: ['#1a0a1f', '#060208'],
    accent: [255, 150, 185],
    speak: [255, 190, 130],
    petals: true,
    fireflies: true,
  },
};

const MOODS = {
  idle: { light: null, energy: 0.85, speed: 0.6 },
  listening: { light: [80, 230, 220], energy: 1.05, speed: 1.0 },
  thinking: { light: [165, 125, 255], energy: 0.95, speed: 0.45 },
  speaking: { light: 'speak', energy: 1.25, speed: 1.15 },
};

/** Where the floor meets the city, as a share of the height. */
const HORIZON = 0.68;

/** A seeded random, so a theme's city is the same city every time. */
const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

/** Sky, stars, moon or sun, skyline and its reflection: painted once. */
function paintBackdrop(theme, w, h, ratio) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const horizon = h * HORIZON;
  const rand = seeded(theme.body === 'moon' ? 7 : 11);

  const sky = g.createLinearGradient(0, 0, 0, horizon);
  theme.sky.forEach((c, i) => sky.addColorStop(i / (theme.sky.length - 1), c));
  g.fillStyle = sky;
  g.fillRect(0, 0, w, horizon);

  for (let i = 0; i < theme.stars; i += 1) {
    const x = rand() * w;
    const y = rand() ** 1.6 * horizon * 0.8;
    const r = rand() * 1.1 + 0.2;
    g.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.6})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // The moon high and to the side; the sun low, sinking behind the city.
  const bx = theme.body === 'moon' ? w * 0.78 : w * 0.3;
  const by = theme.body === 'moon' ? h * 0.17 : horizon - h * 0.06;
  const br = Math.min(w, h) * (theme.body === 'moon' ? 0.045 : 0.11);
  const halo = g.createRadialGradient(bx, by, br * 0.6, bx, by, br * (theme.body === 'moon' ? 6 : 4.5));
  halo.addColorStop(0, rgba(theme.glow, 0.45));
  halo.addColorStop(1, rgba(theme.glow, 0));
  g.fillStyle = halo;
  g.fillRect(0, 0, w, horizon);
  const disc = g.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
  if (theme.body === 'moon') {
    disc.addColorStop(0, '#fbfdff'); disc.addColorStop(1, '#c9d6f2');
  } else {
    disc.addColorStop(0, '#fff3d6'); disc.addColorStop(1, '#ff9a6e');
  }
  g.fillStyle = disc;
  g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill();
  if (theme.body === 'moon') {
    // A few soft maria, so it reads as a moon and not a lamp.
    g.fillStyle = 'rgba(150,165,200,0.35)';
    [[-0.3, -0.1, 0.28], [0.25, 0.2, 0.2], [0.05, -0.35, 0.14]].forEach(([dx, dy, s]) => {
      g.beginPath(); g.arc(bx + dx * br, by + dy * br, s * br, 0, Math.PI * 2); g.fill();
    });
  }

  // Haze over the horizon, then two rows of buildings: far and pale, near and dark.
  const haze = g.createLinearGradient(0, horizon - h * 0.22, 0, horizon);
  haze.addColorStop(0, rgba(theme.glow, 0));
  haze.addColorStop(1, rgba(theme.glow, 0.32));
  g.fillStyle = haze;
  g.fillRect(0, horizon - h * 0.22, w, h * 0.22);

  const windows = [];
  [[0.16, 0.55, '0.55'], [0.26, 1, '1']].forEach(([tall, near]) => {
    let x = -20;
    while (x < w + 20) {
      const bw = 18 + rand() * 46 * (0.6 + near * 0.6);
      const bh = h * (0.04 + rand() * tall);
      const top = horizon - bh;
      g.fillStyle = near === 1 ? '#05060f' : '#0b1026';
      if (theme.body === 'sun') g.fillStyle = near === 1 ? '#12060f' : '#2a1022';
      g.fillRect(x, top, bw, bh);
      if (rand() < 0.25) g.fillRect(x + bw * 0.45, top - bh * 0.12, 2, bh * 0.12);   // a mast
      // Windows: a grid, most of them lit.
      for (let wy = top + 5; wy < horizon - 4; wy += 7) {
        for (let wx = x + 4; wx < x + bw - 4; wx += 6) {
          if (rand() < 0.42) {
            const colour = theme.windows[(rand() * theme.windows.length) | 0];
            const a = (0.25 + rand() * 0.55) * (near === 1 ? 1 : 0.6);
            g.fillStyle = rgba(colour, a);
            g.fillRect(wx, wy, 2.2, 3);
            if (near === 1 && rand() < 0.06) windows.push({ x: wx, y: wy, colour, phase: rand() * 6.28 });
          }
        }
      }
      x += bw + rand() * 6;
    }
  });

  // The floor: dark glass that mirrors the city, blurred and fading out.
  const floor = g.createLinearGradient(0, horizon, 0, h);
  floor.addColorStop(0, theme.floor[0]);
  floor.addColorStop(1, theme.floor[1]);
  g.fillStyle = floor;
  g.fillRect(0, horizon, w, h - horizon);
  g.save();
  g.globalAlpha = 0.28;
  g.filter = 'blur(3px)';
  g.translate(0, horizon * 2);
  g.scale(1, -1);
  // The source rectangle is in the canvas's own pixels, the target in CSS pixels.
  g.drawImage(canvas, 0, (horizon - h * 0.3) * ratio, w * ratio, h * 0.3 * ratio,
    0, horizon - h * 0.3, w, h * 0.3);
  g.restore();
  const fade = g.createLinearGradient(0, horizon, 0, h);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.55, rgba([0, 0, 0], 0.55));
  fade.addColorStop(1, rgba([0, 0, 0], 0.85));
  g.fillStyle = fade;
  g.fillRect(0, horizon, w, h - horizon);
  // The line where floor meets city catches the light.
  g.fillStyle = rgba(theme.glow, 0.35);
  g.fillRect(0, horizon - 1, w, 1.5);

  return { canvas, windows, sun: { x: bx, y: by } };
}

/** A soft round light, drawn once and stamped wherever a bokeh orb goes. */
function orbSprite(colour) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, rgba(colour, 0.55));
  grad.addColorStop(0.55, rgba(colour, 0.32));
  grad.addColorStop(0.8, rgba(colour, 0.14));
  grad.addColorStop(1, rgba(colour, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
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

    let w = 0; let h = 0; let ratio = 1;
    let backdrops = {};
    let orbs = []; let petals = []; let flies = []; let dust = [];
    const sprites = {};
    Object.entries(THEMES).forEach(([id, t]) => { sprites[id] = t.bokeh.map(orbSprite); });

    // Crossfade between worlds: the one shown and how far the newer has come.
    let shown = themeRef.current in THEMES ? themeRef.current : 'myra';
    let previous = null;
    let blend = 1;

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      w = rect.width; h = rect.height;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      backdrops = {};
      Object.entries(THEMES).forEach(([id, t]) => { backdrops[id] = paintBackdrop(t, w * 1.06, h * 1.04, ratio); });
      const rand = Math.random;
      orbs = Array.from({ length: 22 }, () => ({
        x: rand() * w, y: rand() * h * 0.75, r: 18 + rand() * 70, depth: 0.3 + rand() * 0.9,
        vx: (rand() - 0.5) * 6, vy: -2 - rand() * 5, kind: (rand() * 4) | 0, phase: rand() * 6.28,
      }));
      petals = Array.from({ length: 34 }, () => ({
        x: rand() * w, y: rand() * h, s: 4 + rand() * 6, spin: rand() * 6.28, vs: (rand() - 0.5) * 2,
        vx: 14 + rand() * 26, vy: 16 + rand() * 30, sway: rand() * 6.28,
      }));
      flies = Array.from({ length: 26 }, () => ({
        x: rand() * w, y: h * (0.35 + rand() * 0.55), phase: rand() * 6.28, speed: 0.4 + rand() * 0.8,
      }));
      dust = Array.from({ length: 60 }, () => ({
        x: rand() * w, y: rand() * h, r: 0.4 + rand() * 1.4, vy: -3 - rand() * 8, vx: (rand() - 0.5) * 4,
      }));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let frame = null;
    let last = performance.now();
    let clock = 0;
    let level = 0;
    let light = [120, 170, 255];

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

      ctx.clearRect(0, 0, w, h);

      // ── The world, crossfaded ───────────────────────────────────────────
      const stamp = (id, alpha) => {
        const b = backdrops[id];
        if (!b || alpha <= 0) return;
        ctx.globalAlpha = alpha;
        ctx.drawImage(b.canvas, -w * 0.03 - px * w * 0.012, -h * 0.02 - py * h * 0.008, w * 1.06, h * 1.04);
      };
      if (previous && ease < 1) stamp(previous, 1 - ease);
      stamp(shown, previous ? ease : 1);
      ctx.globalAlpha = 1;
      const horizon = h * HORIZON;

      // ── Backlight: a haze behind her in the tone of her own clip, so the
      // clip's feathered edge melts into the scene instead of showing a box.
      const back = theme.backlight;
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.scale(0.62, 1);
      const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, h * 0.62);
      haze.addColorStop(0, rgba(back, 0.85));
      haze.addColorStop(0.55, rgba(back, 0.45));
      haze.addColorStop(1, rgba(back, 0));
      ctx.fillStyle = haze;
      ctx.fillRect(-h * 0.7, -h * 0.7, h * 1.4, h * 1.4);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // ── Twinkling windows ───────────────────────────────────────────────
      (backdrops[shown]?.windows || []).forEach((win) => {
        const a = 0.35 + 0.35 * Math.sin(clock * 1.6 + win.phase);
        ctx.fillStyle = rgba(win.colour, a * ease);
        ctx.fillRect(win.x - w * 0.03 - px * w * 0.012, win.y - h * 0.02 - py * h * 0.008, 2.2, 3);
      });

      // ── Aurora ribbons ──────────────────────────────────────────────────
      theme.aurora.forEach((colour, k) => {
        const baseY = h * (0.14 + k * 0.1);
        const grad = ctx.createLinearGradient(0, baseY - 60, 0, baseY + 90);
        grad.addColorStop(0, rgba(colour, 0));
        grad.addColorStop(0.5, rgba(colour, (shown === 'myra' ? 0.13 : 0.08) * energy * ease));
        grad.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, baseY + 90);
        for (let x = 0; x <= w; x += 24) {
          const y = baseY + Math.sin(x * 0.006 + clock * (0.5 + k * 0.2)) * 26
            + Math.sin(x * 0.013 - clock * 0.7) * 12 - px * 12;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, baseY + 90);
        ctx.closePath();
        ctx.fill();
      });

      // ── Light rays from above, turning slowly ──────────────────────────
      const rayX = w * 0.5 + px * w * 0.03;
      for (let i = 0; i < 5; i += 1) {
        const angle = -0.55 + i * 0.27 + Math.sin(clock * 0.25 + i) * 0.05;
        const len = h * 1.1;
        const spread = 0.07 + 0.03 * Math.sin(clock * 0.4 + i * 2);
        const grad = ctx.createLinearGradient(rayX, -20, rayX + Math.sin(angle) * len, len);
        grad.addColorStop(0, rgba(light, 0.12 * energy));
        grad.addColorStop(1, rgba(light, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(rayX, -20);
        ctx.lineTo(rayX + Math.sin(angle - spread) * len, Math.cos(angle - spread) * len);
        ctx.lineTo(rayX + Math.sin(angle + spread) * len, Math.cos(angle + spread) * len);
        ctx.closePath();
        ctx.fill();
      }

      // ── Bokeh drifting past the lens ────────────────────────────────────
      const orbSet = sprites[shown];
      orbs.forEach((o) => {
        if (!still) {
          o.x += o.vx * dt * speed; o.y += o.vy * dt * speed;
          if (o.y < -o.r) { o.y = h * 0.8 + o.r; o.x = Math.random() * w; }
          if (o.x < -o.r) o.x = w + o.r; if (o.x > w + o.r) o.x = -o.r;
        }
        const pulse = 0.65 + 0.35 * Math.sin(clock * 1.2 + o.phase);
        const r = o.r * (1 + level * 0.25);
        ctx.globalAlpha = 0.55 * pulse * o.depth * ease * Math.min(1.3, energy);
        ctx.drawImage(orbSet[o.kind % orbSet.length], o.x - r - px * 18 * o.depth, o.y - r - py * 12 * o.depth, r * 2, r * 2);
      });
      ctx.globalAlpha = 1;

      // ── Fireflies (Amarya) ──────────────────────────────────────────────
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

      // ── Pool of light at her feet, and a ring that answers the call ────
      const poolY = horizon + (h - horizon) * 0.55;
      const poolR = Math.min(w, h) * (0.32 + level * 0.06);
      const pool = ctx.createRadialGradient(w / 2, poolY, 0, w / 2, poolY, poolR);
      pool.addColorStop(0, rgba(light, 0.32 * energy));
      pool.addColorStop(1, rgba(light, 0));
      ctx.save();
      ctx.translate(w / 2, poolY); ctx.scale(1, 0.28); ctx.translate(-w / 2, -poolY);
      ctx.fillStyle = pool;
      ctx.fillRect(w / 2 - poolR, poolY - poolR, poolR * 2, poolR * 2);
      if (stateRef.current !== 'idle') {
        const ring = ((clock * 0.6) % 1);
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
        const nearRays = 1 - Math.min(1, Math.abs(d.x - rayX) / (w * 0.4));
        ctx.fillStyle = rgba([255, 255, 255], (0.08 + 0.4 * nearRays) * ease);
        ctx.beginPath(); ctx.arc(d.x - px * 8, d.y, d.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();

      // ── Cherry blossom on the wind (Amarya) ────────────────────────────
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

      // ── Lens: a soft vignette and the mood's colour at the edges ───────
      const vig = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(0.7, rgba(light, 0.04 * energy));
      vig.addColorStop(1, 'rgba(0,0,0,0.6)');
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
