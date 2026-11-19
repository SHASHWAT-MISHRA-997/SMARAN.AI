/**
 * Dictated words as you meant them - the Wispr Flow half of dictation, on the
 * device, with no cloud call.
 *
 * - Fillers go: um, uh, hmm, erm.
 * - Self-corrections are applied: "kal 5 baje, nahi 6 baje" -> "kal 6 baje";
 *   "send it to Rahul, no wait, to Amit" -> "send it to Amit"; "scratch that"
 *   drops the sentence before it.
 * - Noise is not written: speech engines turn silence, fans and music into
 *   "Thank you for watching", "♪", "[Music]" - lines like that are dropped.
 * - Stutters ("the the", "I I") collapse; a capital starts it and a full stop
 *   ends it (Latin script only - Hindi stays as spoken).
 *
 * The backend (app/dictation.py) does the same for the PC hotkey; both are
 * tested on the same sentences.
 */

const FILLERS = /(^|[\s,])(?:u+m+|u+h+m*|e+r+m+|h+m+|a+h+)(?=[\s,.!?]|$)[,.]?/gi;
const STUTTER = /\b(the|a|an|i|to|and|we|it|you|in|of|for|my|this|is|was|are|main|mai|hum|ki|ko|ka|ke)(?:\s+\1\b)+/gi;

/* Things speech engines write for silence or noise, never said by anyone
   dictating. Whole-line matches only. */
const NOISE_LINES = [
  /^\s*(?:\[|\()?\s*(?:music|applause|laughter|silence|noise|inaudible|background noise|blank_audio)\s*(?:\]|\))?\s*$/i,
  /^[\s♪♫🎵.…,-]*$/u,
  /^\s*(?:thank you|thanks)( so much)?( for watching| for listening)?[.!]*\s*$/i,
  /^\s*(?:please )?(?:like and )?subscribe( to (?:my|the|our) channel)?[.!]*\s*$/i,
  /^\s*(?:subtitles|captions) (?:by|from) .{0,40}$/i,
  /^\s*you\s*$/i,
];

/* "X, no wait, Y" - the words after the marker replace the matching words
   before it. Markers in English and Hinglish. */
const CORRECTION = /[,.]?\s*\b(?:no no|no wait|no,? sorry|sorry|i mean|i meant|actually|wait|rather|nahi nahi|nahi|matlab|mera matlab|galti se|sorry sorry)\b[,.]?\s+/i;
const SCRATCH = /(?:^|[.!?]\s*)[^.!?]*?[,.]?\s*\b(?:scratch that|delete that|cancel that|ignore that|ye hatao|isko hatao)\b[.!]?\s*/gi;

function applyCorrection(sentence) {
  let text = sentence;
  for (let guard = 0; guard < 4; guard += 1) {
    const m = text.match(CORRECTION);
    if (!m || m.index === 0) break;
    const before = text.slice(0, m.index).trim();
    const after = text.slice(m.index + m[0].length).trim();
    if (!before || !after) break;
    // "nahi" / "actually" in an ordinary sentence ("main nahi aaunga") is not
    // a correction: only treat it as one when what follows replaces something
    // of the same kind - a number for a number, or the same leading word.
    const afterWords = after.split(/\s+/);
    const beforeWords = before.split(/\s+/);
    const num = /^\d/;
    let cut = -1;
    if (num.test(afterWords[0])) {
      for (let i = beforeWords.length - 1; i >= 0; i -= 1) if (num.test(beforeWords[i])) { cut = i; break; }
    } else {
      const lead = afterWords[0].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      for (let i = beforeWords.length - 1; i >= 0; i -= 1) {
        if (beforeWords[i].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === lead) { cut = i; break; }
      }
    }
    if (cut < 0) break;
    // The correction replaces as many words as it has: "6 baje" replaces
    // "5 baje", and "milte hain" after them stays.
    const kept = beforeWords.slice(cut + afterWords.length).join(' ').replace(/[,.]+$/, '');
    text = [...beforeWords.slice(0, cut), after, kept].filter(Boolean).join(' ');
  }
  return text;
}

function finish(text) {
  let out = text.replace(/\s{2,}/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/^[\s,]+|[\s,]+$/g, '');
  if (/^[a-z]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
  if (/[A-Za-z0-9]$/.test(out)) out += '.';
  return out;
}

/** Clean dictated text. `asSpoken` keeps every word (only noise is dropped). */
export function cleanDictation(raw, { asSpoken = false } = {}) {
  const lines = String(raw || '').split(/\n+/).filter((line) => !NOISE_LINES.some((re) => re.test(line)));
  let text = lines.join(' ').trim();
  if (!text || asSpoken) return text;
  text = text.replace(SCRATCH, (m) => (/^[.!?]/.test(m) ? m[0] + ' ' : ''));
  text = text.replace(FILLERS, '$1');
  text = text.replace(STUTTER, '$1');
  text = text.split(/(?<=[.!?])\s+/).map(applyCorrection).join(' ');
  return finish(text);
}
