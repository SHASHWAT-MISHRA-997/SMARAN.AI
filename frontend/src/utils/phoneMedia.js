/**
 * Pictures and short videos made straight from the phone, with no PC.
 *
 * The Images and Video screens asked the paired PC to do the work, so on a
 * phone used on its own they could not make anything (2026-11-10). These go
 * to the same free services the PC uses, from the phone itself:
 *
 *   * pictures: Pollinations, no key - about one picture every 45 seconds
 *     is allowed without a key, so several are made one after another,
 *     waiting the time the service asks for between them;
 *   * video: LTX-Video on Hugging Face, through its public Gradio API (it
 *     answers the app's origin). Free GPU time is shared and limited per
 *     connection, which is said plainly when it runs out.
 *
 * Only the description leaves the phone, to those two services.
 */

export const SIZES = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024] };
const LTX = 'https://lightricks-ltx-video-distilled.hf.space';
const LTX_SIZES = { '16:9': [768, 448], '9:16': [448, 768], '1:1': [576, 576] };

export function imageUrl(prompt, aspect = '1:1', seed = 1) {
  const [width, height] = SIZES[aspect] || SIZES['1:1'];
  const params = new URLSearchParams({ width, height, seed, nologo: 'true', model: 'flux' });
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(String(prompt).slice(0, 1500))}?${params}`;
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
});

/**
 * The picture as a data: URL, or an error saying how long to wait.
 *
 * Loaded as an <img>, a picture over the free limit came back as a picture
 * too - Pollinations' yellow "Free limit reached" card - and was shown as the
 * result (seen on the phone, 2026-11-10). Fetched, the same request answers
 * HTTP 402 with Retry-After, which can be waited for.
 */
export async function loadImage(url, { fetchImpl = fetch, timeoutMs = 120000, signal } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (response.status === 402 || response.status === 429) {
      const error = new Error('The free picture service allows one picture about every 45 seconds without a key.');
      error.retryAfter = Math.min(90, Number(response.headers.get('Retry-After')) || 46);
      throw error;
    }
    if (!response.ok) throw new Error(`The picture service refused (HTTP ${response.status}).`);
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('The picture service answered without a picture.');
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The picture could not be read.'));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    if (error.name === 'AbortError') throw new Error('The picture service did not answer in time.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** `count` pictures, one after another, waiting out the free limit between them. */
export async function makeImages(prompt, { count = 4, aspect = '1:1', onNote = () => {}, onMade = async () => {}, signal, load = loadImage, pause = wait } = {}) {
  const made = [];
  let lastError = null;
  for (let i = 0; i < count; i += 1) {
    if (signal?.aborted) break;
    const url = imageUrl(prompt, aspect, Math.floor(Math.random() * 1e9));
    onNote(count > 1 ? `Picture ${i + 1} of ${count}…` : 'Painting it…');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const source = await load(url, { signal });
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        await onMade(source);
        made.push(source);
        lastError = null;
        break;
      } catch (error) {
        if (signal?.aborted || error.name === 'AbortError') throw new DOMException('Stopped', 'AbortError');
        lastError = error;
        if (signal?.aborted || !error.retryAfter) break;
        onNote(`Picture ${i + 1} of ${count}: the free service asks to wait ${error.retryAfter} s…`);
        await pause(error.retryAfter * 1000, signal);
      }
    }
  }
  if (!made.length) throw lastError || new Error('No picture could be made.');
  return made;
}

/** Read Gradio's event stream until the call completes; returns the output file. */
async function gradioResult(response, signal) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  for (;;) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (event === 'error') {
          throw new Error('Hugging Face refused the video - almost always today\'s free GPU time being used up. Try again later, or use the PC.');
        }
        if (event === 'complete') {
          const result = JSON.parse(payload)[0];
          const file = result && typeof result === 'object' && 'video' in result ? result.video : result;
          if (!file?.url) throw new Error('The video model finished without a file.');
          return file.url;
        }
      }
    }
  }
  throw new Error('The video model stopped answering before it was ready - try again.');
}

/** A short video (up to 8 s) from LTX-Video; resolves to its URL. */
export async function makeVideo(prompt, { aspect = '16:9', seconds = 5, onNote = () => {}, signal, fetchImpl = fetch } = {}) {
  const [width, height] = LTX_SIZES[aspect] || LTX_SIZES['16:9'];
  const negative = 'worst quality, inconsistent motion, blurry, jittery, distorted, watermark, text';
  onNote('Asking LTX-Video on Hugging Face (free) - about a minute…');
  const started = await fetchImpl(`${LTX}/gradio_api/call/text_to_video`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: [String(prompt).slice(0, 1500), negative, null, null, height, width, 'text-to-video',
      Math.max(1, Math.min(8, Number(seconds) || 5)), 9, 42, true, 1, true] }),
  });
  if (!started.ok) throw new Error(`The video model could not start (HTTP ${started.status}). Try again in a few minutes.`);
  const { event_id: id } = await started.json();
  const stream = await fetchImpl(`${LTX}/gradio_api/call/text_to_video/${id}`, { signal });
  onNote('Making the video…');
  return gradioResult(stream, signal);
}
