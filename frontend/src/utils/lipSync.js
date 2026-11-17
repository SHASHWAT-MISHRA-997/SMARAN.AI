/* How open the companion's mouth is, from the voice actually playing.
 *
 * A copy of the reply's audio is decoded once into a loudness curve (one
 * value every 20 ms). While the <audio> element plays, its currentTime looks
 * the value up and it is sent out as `smaran:pet-level`. Playback itself is
 * untouched - nothing is routed through Web Audio, so this can never be the
 * reason a reply goes silent. */

const STEP = 0.02;

async function envelope(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  try {
    const data = await ctx.decodeAudioData(await blob.arrayBuffer());
    const ch = data.getChannelData(0);
    const per = Math.max(1, Math.round(data.sampleRate * STEP));
    const out = new Float32Array(Math.ceil(ch.length / per));
    let peak = 1e-6;
    for (let i = 0; i < out.length; i++) {
      let sum = 0;
      const end = Math.min(ch.length, (i + 1) * per);
      for (let j = i * per; j < end; j++) sum += ch[j] * ch[j];
      out[i] = Math.sqrt(sum / Math.max(1, end - i * per));
      if (out[i] > peak) peak = out[i];
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / (peak * 0.7));
    return out;
  } catch {
    return null;
  } finally {
    ctx.close?.();
  }
}

const send = (level) => window.dispatchEvent(new CustomEvent('smaran:pet-level', { detail: { level } }));

/** Follow `audio` (playing `blob`) and report its loudness until it stops. */
export function trackVoice(audio, blob) {
  let curve = null;
  let raf = 0;
  envelope(blob).then((c) => { curve = c; });
  const tick = () => {
    if (audio.paused || audio.ended) { send(0); return; }
    const i = Math.floor(audio.currentTime / STEP);
    send(curve && i < curve.length ? curve[i] : 0.5);
    raf = requestAnimationFrame(tick);
  };
  const start = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
  const stop = () => { cancelAnimationFrame(raf); send(0); };
  audio.addEventListener('play', start);
  audio.addEventListener('pause', stop);
  audio.addEventListener('ended', stop);
}
