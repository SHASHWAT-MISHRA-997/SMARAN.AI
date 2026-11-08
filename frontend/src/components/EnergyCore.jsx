import { useEffect, useRef } from 'react';
import { analyseTone, normalizeLevel } from '../utils/coreSignal';
import { STATE_TINT, coreStateLabel } from '../utils/coreStates';

/**
 * SMARAN.AI — Energy Core, drawn as an arc reactor.
 *
 * Everything is drawn in code each frame, so it answers to the call's state
 * rather than playing a clip: a machined bezel, ten coils whose light chases
 * round the ring, rotating HUD scales, a level arc, shockwaves on the
 * assistant's voice, sparks in orbit, and a white-hot nucleus with an
 * anamorphic flare. Glow is additive light, stroked twice (a wide faint pass
 * under a thin bright one), which is far cheaper than canvas shadowBlur.
 *
 * Three things it deliberately does not do.
 *
 * It does not claim a system state it has not been told about. An earlier
 * version printed "secure channel established" beside the core with nothing
 * checking any channel; that text is gone rather than reworded.
 *
 * It does not show the microphone while the assistant is talking. Speaking is
 * driven by an analyser on the assistant's own output when one is available;
 * when it is not, the core breathes on an internal envelope.
 *
 * It does not present invented frequency content. The spectrum ring appears
 * only when there is a real AnalyserNode behind it.
 *
 * No pointed shapes. The previous core threw zig-zag "electric arcs" out of
 * the nucleus, and in the Store app people read them as an arrow on the core.
 */

const TAU = Math.PI * 2;
const COILS = 10;

const EnergyCore = ({
  voiceState = 'idle',
  micVolume = 0,
  speechSource = null,
  speechContext = null,
  toneText = '',
}) => {
  const canvasRef = useRef(null);
  const stateRef = useRef(voiceState);
  const volumeRef = useRef(micVolume);
  const toneRef = useRef({ hue: 0, energy: 0, label: 'neutral' });
  const analyserRef = useRef(null);
  const specRef = useRef(null);

  useEffect(() => { stateRef.current = voiceState; }, [voiceState]);
  useEffect(() => { volumeRef.current = micVolume; }, [micVolume]);
  useEffect(() => { toneRef.current = analyseTone(toneText); }, [toneText]);

  // The assistant's own voice, when the live session exposes it. Same shape as
  // the avatar's listener, so both read the identical signal.
  useEffect(() => {
    if (!speechSource || !speechContext) return undefined;
    let analyser;
    try {
      analyser = speechContext.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      speechSource.connect(analyser);
    } catch {
      return undefined;    // a closed or foreign context is not worth a crash
    }
    analyserRef.current = analyser;
    specRef.current = new Uint8Array(analyser.frequencyBinCount);
    return () => {
      try { speechSource.disconnect(analyser); } catch { /* already gone */ }
      analyserRef.current = null;
      specRef.current = null;
    };
  }, [speechSource, speechContext]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    const reduceQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    // Coarse pointers are phones and tablets. They get fewer pixels and fewer
    // particles, because a core that drops frames looks worse than a simpler
    // one that does not.
    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;

    let raf = 0;
    let disposed = false;
    let width = 0;
    let height = 0;
    let unit = 0;

    let time = 0;             // seconds, not frames
    let last = performance.now();
    let level = 0;            // smoothed drive, 0..1
    let spin = 0;             // rotation of the scales and coils
    let chase = 0;            // the light running round the coils
    let flash = 0;            // brief lift on a state change
    let lastState = voiceState;
    let hue = 0;              // smoothed tone nudge
    const tint = [...(STATE_TINT[voiceState] || STATE_TINT.idle)];

    // ---------------------------------------------------------------- dust
    // Three depth bands. The far band barely moves, the near band drifts
    // noticeably, and that difference alone reads as space.
    let dust = [];
    const buildDust = () => {
      const area = (width * height) / (1080 * 720);
      const count = Math.round((coarse ? 70 : 130) * Math.max(0.35, Math.min(1.6, area)));
      dust = Array.from({ length: count }, () => {
        const band = Math.random();
        const depth = band < 0.5 ? 0.25 : band < 0.82 ? 0.6 : 1;
        return {
          x: Math.random(),
          y: Math.random(),
          depth,
          r: 0.35 + depth * 1.35,
          a: 0.08 + depth * 0.3,
          drift: (Math.random() - 0.5) * 0.012 * depth,
          rise: (Math.random() - 0.5) * 0.012 * depth,
          twinkle: Math.random() * Math.PI * 2,
        };
      });
    };

    // ------------------------------------------------------ shockwaves
    // Rings of light thrown off the reactor: on a change of state, and on the
    // peaks of the assistant's own voice. Spawned by energy, never on a timer,
    // so a quiet core stays quiet.
    const waves = [];
    let waveCooldown = 0;
    const spawnWave = (strength) => {
      waves.push({ r: 0.16, life: 1, strength });
      if (waves.length > 6) waves.shift();
    };

    // Sparks in orbit just outside the coils, each on its own lane and speed.
    const sparks = Array.from({ length: coarse ? 10 : 18 }, (_, i) => ({
      angle: Math.random() * TAU,
      lane: 0.295 + (i % 3) * 0.017,
      speed: (0.35 + Math.random() * 0.6) * (i % 2 ? 1 : -1),
      tail: 0.18 + Math.random() * 0.22,
    }));

    // ------------------------------------------------------------- helpers
    const lerp = (a, b, k) => a + (b - a) * k;
    // Frame-rate independent approach: the same k means the same speed at
    // 60 Hz and at 120 Hz. The old code lerped by a constant per frame, so a
    // 120 Hz screen animated everything at double speed.
    const approach = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

    const shiftHue = ([r, g, b], degrees) => {
      if (!degrees) return [r, g, b];
      // Small rotation in a cheap YIQ-style space: enough for a tint nudge,
      // and far cheaper per frame than a full HSL round trip.
      const rad = (degrees * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const m0 = 0.299 + 0.701 * cosA + 0.168 * sinA;
      const m1 = 0.587 - 0.587 * cosA + 0.330 * sinA;
      const m2 = 0.114 - 0.114 * cosA - 0.497 * sinA;
      const m3 = 0.299 - 0.299 * cosA - 0.328 * sinA;
      const m4 = 0.587 + 0.413 * cosA + 0.035 * sinA;
      const m5 = 0.114 - 0.114 * cosA + 0.292 * sinA;
      const m6 = 0.299 - 0.3 * cosA + 1.25 * sinA;
      const m7 = 0.587 - 0.588 * cosA - 1.05 * sinA;
      const m8 = 0.114 + 0.886 * cosA - 0.203 * sinA;
      return [
        Math.max(0, Math.min(255, r * m0 + g * m1 + b * m2)),
        Math.max(0, Math.min(255, r * m3 + g * m4 + b * m5)),
        Math.max(0, Math.min(255, r * m6 + g * m7 + b * m8)),
      ];
    };

    // Real playback amplitude, or null when there is no analyser to ask.
    const readVoice = () => {
      const analyser = analyserRef.current;
      const bins = specRef.current;
      if (!analyser || !bins) return null;
      analyser.getByteFrequencyData(bins);
      let sum = 0;
      for (let i = 0; i < bins.length; i += 1) sum += bins[i];
      return { amplitude: Math.min(1, sum / bins.length / 140), bins };
    };

    // ------------------------------------------------------------- drawing
    const drawFrame = (dt) => {
      const cx = width / 2;
      const cy = height / 2;
      const state = stateRef.current;
      const listening = state === 'listening' || state === 'capturing';
      const thinking = state === 'thinking' || state === 'uploading';
      const speaking = state === 'speaking';
      const failing = state === 'error' || state === 'critical' || state === 'permission';

      if (state !== lastState) { flash = 1; lastState = state; }
      flash = Math.max(0, flash - dt * 2.4);

      // Drive. Listening is the microphone, which is the honest source while
      // the user is the one talking. Speaking is the assistant's own output
      // when an analyser exists, and an internal envelope when it does not.
      const voice = speaking ? readVoice() : null;
      let target = 0;
      if (listening) target = normalizeLevel(volumeRef.current);
      else if (speaking) {
        target = voice ? voice.amplitude
          : 0.42 + Math.sin(time * 7.3) * 0.16 + Math.sin(time * 11.7) * 0.1;
      } else if (thinking) target = 0.24 + Math.sin(time * 2.1) * 0.08;
      level = approach(level, Math.max(0, Math.min(1, target)), 9, dt);

      const tone = toneRef.current;
      hue = approach(hue, tone.hue, 2.2, dt);
      const base = STATE_TINT[state] || STATE_TINT.idle;
      for (let i = 0; i < 3; i += 1) tint[i] = approach(tint[i], base[i], 3.2, dt);
      const [R, G, B] = shiftHue(tint, hue).map((v) => Math.round(v));
      const rgba = (a) => `rgba(${R},${G},${B},${Math.max(0, Math.min(1, a))})`;

      const energy = Math.max(0, Math.min(1.25,
        level + flash * 0.35 + tone.energy * 0.5 + (thinking ? 0.18 : 0)));

      ctx.clearRect(0, 0, width, height);

      // --- haze -------------------------------------------------------
      // Drawn normally so it can darken the corners; every layer after it is
      // additive, which is what makes the core feel like it emits light.
      const haze = ctx.createRadialGradient(cx, cy, 0, cx, cy, unit * 0.72);
      haze.addColorStop(0, rgba(0.1 + energy * 0.09));
      haze.addColorStop(0.55, rgba(0.03));
      haze.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = 'lighter';

      // --- dust -------------------------------------------------------
      // Listening pulls it inward: the core is receiving, and the motion says
      // so without a caption.
      const pull = listening ? 0.16 : 0;
      for (let i = 0; i < dust.length; i += 1) {
        const p = dust[i];
        p.x += p.drift * dt;
        p.y += p.rise * dt;
        if (p.x < -0.05) p.x = 1.05; else if (p.x > 1.05) p.x = -0.05;
        if (p.y < -0.05) p.y = 1.05; else if (p.y > 1.05) p.y = -0.05;
        p.twinkle += dt * (0.6 + p.depth);
        const px = lerp(p.x * width, cx, pull * p.depth);
        const py = lerp(p.y * height, cy, pull * p.depth);
        const shimmer = 0.72 + Math.sin(p.twinkle) * 0.28;
        ctx.beginPath();
        ctx.arc(px, py, p.r * (1 + energy * 0.35), 0, Math.PI * 2);
        ctx.fillStyle = rgba(p.a * shimmer * (0.5 + energy * 0.5));
        ctx.fill();
      }

      const u = unit;
      // Neon: a wide faint pass under a thin bright one.
      const glowArc = (r, a0, a1, alpha, w) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, a0, a1);
        ctx.strokeStyle = rgba(alpha * 0.16);
        ctx.lineWidth = w * 5;
        ctx.stroke();
        ctx.strokeStyle = rgba(alpha);
        ctx.lineWidth = w;
        ctx.stroke();
      };

      spin += dt * (thinking ? 1.6 : speaking ? 0.7 : failing ? 0.15 : 0.32);
      chase += dt * (thinking ? 5.2 : speaking ? 3.4 : listening ? 2.4 : 1.1);

      // --- machined bezel and housing (solid metal, drawn normally) ----
      ctx.globalCompositeOperation = 'source-over';
      const bezelR = u * 0.425;
      const metal = ctx.createLinearGradient(cx - bezelR, cy - bezelR, cx + bezelR, cy + bezelR);
      metal.addColorStop(0, '#5d6f86');
      metal.addColorStop(0.35, '#121a26');
      metal.addColorStop(0.62, '#2a3748');
      metal.addColorStop(1, '#070b11');
      // A solid backplate: the room behind must not show through the device.
      const plate = ctx.createRadialGradient(cx, cy, 0, cx, cy, bezelR);
      plate.addColorStop(0, '#0a1626');
      plate.addColorStop(0.7, '#060c16');
      plate.addColorStop(1, '#03060c');
      ctx.beginPath();
      ctx.arc(cx, cy, bezelR, 0, TAU);
      ctx.fillStyle = plate;
      ctx.fill();
      // Fine machining lines on the plate between the coils and the scales.
      ctx.strokeStyle = 'rgba(120,160,200,0.07)';
      ctx.lineWidth = 1;
      for (const k of [0.305, 0.312, 0.358, 0.4]) {
        ctx.beginPath();
        ctx.arc(cx, cy, u * k, 0, TAU);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, bezelR, 0, TAU);
      ctx.strokeStyle = metal;
      ctx.lineWidth = u * 0.03;
      ctx.stroke();
      const housing = ctx.createRadialGradient(cx, cy, u * 0.15, cx, cy, u * 0.3);
      housing.addColorStop(0, 'rgba(6,12,20,0.92)');
      housing.addColorStop(1, 'rgba(14,22,34,0.96)');
      ctx.beginPath();
      ctx.arc(cx, cy, u * 0.3, 0, TAU);
      ctx.arc(cx, cy, u * 0.15, 0, TAU, true);
      ctx.fillStyle = housing;
      ctx.fill();

      // --- coils: ten blocks, lit from inside --------------------------
      const r1 = u * 0.178;
      const r2 = u * 0.282;
      const coilPath = (a, h1, h2) => {
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a - h1) * r1, cy + Math.sin(a - h1) * r1);
        ctx.lineTo(cx + Math.cos(a - h2) * r2, cy + Math.sin(a - h2) * r2);
        ctx.arc(cx, cy, r2, a - h2, a + h2);
        ctx.lineTo(cx + Math.cos(a + h1) * r1, cy + Math.sin(a + h1) * r1);
        ctx.arc(cx, cy, r1, a + h1, a - h1, true);
        ctx.closePath();
      };
      const coilLight = [];
      for (let i = 0; i < COILS; i += 1) {
        const a = (i / COILS) * TAU + spin * 0.18;
        coilPath(a, 0.19, 0.215);
        const shell = ctx.createLinearGradient(
          cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        shell.addColorStop(0, '#1d2a3a');
        shell.addColorStop(1, '#0a1019');
        ctx.fillStyle = shell;
        ctx.fill();
        // The light runs round the ring; louder means every coil brighter.
        const run = Math.max(0, Math.cos(a - chase)) ** 3;
        coilLight.push({ a, light: Math.min(1, 0.28 + run * 0.55 + energy * 0.35) });
      }

      ctx.globalCompositeOperation = 'lighter';

      ctx.lineCap = 'round';
      for (const { a, light } of coilLight) {
        coilPath(a, 0.19, 0.215);
        ctx.strokeStyle = rgba(light * 0.55);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // The winding: a bright bar down the middle of each coil.
        const bar = ctx.createLinearGradient(
          cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        bar.addColorStop(0, rgba(light));
        bar.addColorStop(1, rgba(light * 0.25));
        ctx.strokeStyle = bar;
        for (const [w, k] of [[u * 0.03, 0.22], [u * 0.009, 1]]) {
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * (r1 + u * 0.012), cy + Math.sin(a) * (r1 + u * 0.012));
          ctx.lineTo(cx + Math.cos(a) * (r2 - u * 0.014), cy + Math.sin(a) * (r2 - u * 0.014));
          ctx.globalAlpha = k;
          ctx.lineWidth = w;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.lineCap = 'butt';

      // --- HUD scales outside the coils --------------------------------
      // Ticks, every fifth long, turning against the coils.
      const ticks = coarse ? 60 : 90;
      for (let i = 0; i < ticks; i += 1) {
        const a = (i / ticks) * TAU - spin * 0.35;
        const long = i % 5 === 0;
        const ri = u * (long ? 0.37 : 0.381);
        const ro = u * 0.395;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
        ctx.lineTo(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro);
        ctx.strokeStyle = rgba((long ? 0.55 : 0.22) * (0.6 + energy * 0.5));
        ctx.lineWidth = long ? 1.6 : 1;
        ctx.stroke();
      }
      // Segmented rings, turning both ways.
      for (let i = 0; i < 3; i += 1) {
        const a0 = spin * 0.9 + (i * TAU) / 3;
        glowArc(u * 0.345, a0, a0 + 1.35, 0.6 + energy * 0.3, 2);
        const b0 = -spin * 1.3 + (i * TAU) / 3 + 0.6;
        glowArc(u * 0.325, b0, b0 + 0.55, 0.35 + energy * 0.3, 1.2);
      }
      // The level arc: how loud, right now, from the top.
      if (level > 0.02) glowArc(u * 0.41, -Math.PI / 2, -Math.PI / 2 + level * TAU, 0.85, 2.4);
      glowArc(bezelR - u * 0.017, 0, TAU, 0.18 + energy * 0.25, 1);

      // --- spectrum, only from a real analyser -------------------------
      if (voice) {
        const bins = voice.bins;
        const bars = coarse ? 48 : 72;
        const inner = u * 0.302;
        for (let i = 0; i < bars; i += 1) {
          const bin = bins[Math.floor((i / bars) * bins.length * 0.7)] / 255;
          const a = (i / bars) * TAU - Math.PI / 2;
          const len = u * (0.004 + bin * 0.04);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
          ctx.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len));
          ctx.strokeStyle = rgba(0.25 + bin * 0.75);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // --- sparks in orbit ---------------------------------------------
      for (const p of sparks) {
        p.angle += dt * p.speed * (0.6 + energy * 1.6);
        const r = u * p.lane;
        const forward = p.speed > 0;
        ctx.beginPath();
        ctx.arc(cx, cy, r, p.angle - (forward ? p.tail : 0), p.angle + (forward ? 0 : p.tail));
        ctx.strokeStyle = rgba(0.18 + energy * 0.35);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + Math.cos(p.angle) * r, cy + Math.sin(p.angle) * r, 1.6 + energy * 1.4, 0, TAU);
        ctx.fillStyle = rgba(0.7 + energy * 0.3);
        ctx.fill();
      }

      // --- shockwaves --------------------------------------------------
      waveCooldown -= dt;
      if (flash > 0.95 && waveCooldown <= 0) { spawnWave(1); waveCooldown = 0.25; }
      if (speaking && level > 0.45 && waveCooldown <= 0) { spawnWave(level); waveCooldown = 0.55; }
      for (let i = waves.length - 1; i >= 0; i -= 1) {
        const w = waves[i];
        w.life -= dt * 0.9;
        w.r += dt * 0.32;
        if (w.life <= 0) { waves.splice(i, 1); continue; }
        glowArc(u * w.r, 0, TAU, w.life * w.life * 0.55 * w.strength, 1.5);
      }

      // --- inner ring and nucleus --------------------------------------
      const breathe = 1 + Math.sin(time * 1.6) * 0.04;
      const innerR = u * 0.152;
      glowArc(innerR, 0, TAU, 0.75 + energy * 0.25, 2.4);
      glowArc(innerR * 0.86, 0, TAU, 0.3 + level * 0.4, 1);

      const coreR = Math.min(innerR * 0.9, u * 0.072 * breathe * (1 + level * 0.35));
      const corona = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerR * 1.05);
      corona.addColorStop(0, 'rgba(255,255,255,1)');
      corona.addColorStop((coreR / innerR) * 0.55, rgba(0.95));
      corona.addColorStop(coreR / innerR, rgba(0.45 + level * 0.3));
      corona.addColorStop(1, rgba(0.04));
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR * 1.05, 0, TAU);
      ctx.fill();

      // Plasma inside the ring: three soft loops turning slowly.
      for (let k = 0; k < 3; k += 1) {
        const turn = spin * (k % 2 ? -0.6 : 0.6);
        ctx.beginPath();
        for (let s = 0; s <= 48; s += 1) {
          const a = (s / 48) * TAU;
          const r = innerR * (0.55 + 0.22 * Math.sin(a * 3 + time * (1.2 + k * 0.4) + k * 2.1) * (0.5 + energy));
          const x = cx + Math.cos(a + turn) * r;
          const y = cy + Math.sin(a + turn) * r;
          if (s) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.strokeStyle = rgba(0.16 + energy * 0.2);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // White-hot centre with a faint colour fringe.
      const fringe = (0.8 + energy * 2) * (failing ? 2.4 : 1);
      const shells = [
        [`rgba(255,${G},${B},0.45)`, -fringe],
        [`rgba(${R},${G},255,0.45)`, fringe],
        ['rgba(255,255,255,0.95)', 0],
      ];
      for (const [colour, dx] of shells) {
        ctx.beginPath();
        ctx.arc(cx + dx, cy, coreR * 0.62, 0, TAU);
        ctx.fillStyle = colour;
        ctx.fill();
      }

      // Anamorphic flare: a long thin streak and a short upright one.
      const flare = (sx, sy, alpha) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(sx, sy);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, u * 0.5);
        g.addColorStop(0, rgba(alpha));
        g.addColorStop(0.25, rgba(alpha * 0.25));
        g.addColorStop(1, rgba(0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, u * 0.5, 0, TAU);
        ctx.fill();
        ctx.restore();
      };
      flare(1.5, 0.035, 0.5 + energy * 0.4);
      flare(0.03, 0.45, 0.25 + energy * 0.25);

      ctx.globalCompositeOperation = 'source-over';
    };

    // ------------------------------------------------------------ lifecycle
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      // Bounded resolution: a desktop at 3x on a large stage is millions of
      // pixels of additive blending per frame for no visible gain.
      const cap = coarse ? 1.5 : 2;
      let dpr = Math.min(window.devicePixelRatio || 1, cap);
      const budget = coarse ? 1_300_000 : 2_600_000;
      const pixels = rect.width * rect.height * dpr * dpr;
      if (pixels > budget) dpr *= Math.sqrt(budget / pixels);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (w === width && h === height) return true;
      canvas.width = w;
      canvas.height = h;
      width = w;
      height = h;
      unit = Math.min(w, h);
      buildDust();
      return true;
    };

    const loop = (now) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      time += dt;
      if (width > 0) drawFrame(dt);
      raf = requestAnimationFrame(loop);
    };

    // Reduced motion: one composed frame, redrawn only when the size or the
    // state changes. Still a core, still coloured by state - it simply does
    // not move, which is what the preference asks for.
    let still = null;
    const startStill = () => {
      const paint = () => { if (measure()) drawFrame(0.016); };
      paint();
      still = window.setInterval(paint, 1000);
    };

    const start = () => {
      measure();
      if (reduceQuery?.matches) startStill();
      else { last = performance.now(); raf = requestAnimationFrame(loop); }
    };

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (still) { window.clearInterval(still); still = null; }
    };

    const onMotionChange = () => { stop(); start(); };
    reduceQuery?.addEventListener?.('change', onMotionChange);

    // Nothing is drawn while the page is not being looked at. Browsers throttle
    // requestAnimationFrame for a hidden document, but throttled is not
    // stopped, and on a phone this loop is the most expensive thing on the
    // screen: a call left open in the background should cost nothing at all.
    const onVisibility = () => {
      if (document.hidden) stop();
      else if (!raf && !still) start();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { measure(); })
      : null;
    observer?.observe(canvas);
    if (!observer) window.addEventListener('resize', measure);

    start();

    return () => {
      disposed = true;
      stop();
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', measure);
      reduceQuery?.removeEventListener?.('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="h-full w-full"
      // Also in a style, and not only in the utility classes. A canvas with no
      // CSS size falls back to its width/height attributes, and this component
      // sets those from the measured CSS size - so the two chase each other and
      // the element grows every frame. It happened the moment the core was
      // mounted on a page that had not loaded the utility stylesheet. display
      // block additionally removes the inline-layout descender gap.
      style={{ display: 'block', width: '100%', height: '100%' }}
      role="img"
      // What it is showing, not merely that it exists. The core is the only
      // indication of several of these conditions on the call screen, and
      // "energy core visualisation" told a screen reader none of them.
      aria-label={`SMARAN.AI energy core. ${coreStateLabel(voiceState)}.`}
    />
  );
};

export default EnergyCore;
