/**
 * Names a speech recogniser cannot know, and their exact spelling.
 *
 * "Who is the developer of smaran.ai and tell me about Shashwat Mishra" came
 * back as "...of Ismaran.ai ... about Sarswar Mishra" (owner, 2026-11-23).
 * Whisper given these words as a hint wrote "SMARAN.AI ... Sashwat Mishra";
 * the near-miss left is corrected here to the spelling on the list.
 * The list: SMARAN's own words plus names the person has told SMARAN (saved
 * facts), so their own name, company and city are heard right too.
 */
const BUILT_IN = ['SMARAN.AI', 'Smaran', 'Shashwat Mishra', 'Shashwat', 'Greymatter Robotics', 'Vadodara', 'Makarpura',
  'Gemma', 'Groq', 'Gemini', 'Ollama', 'Office Suite', 'AMRYA', 'MYRA'];

/** Words to expect: built in, plus capitalised names from saved facts. */
export function vocabulary(facts = []) {
  const extra = [];
  for (const f of facts) {
    const text = String(f?.content || f?.fact || f || '');
    for (const m of text.matchAll(/\b([A-Z][\p{L}&.-]+(?:\s+[A-Z][\p{L}&.-]+){0,3})\b/gu)) {
      if (!/^(The|This|That|He|She|They|I|A|An)$/.test(m[1])) extra.push(m[1]);
    }
  }
  return [...new Set([...BUILT_IN, ...extra])].slice(0, 60);
}

/** The hint Whisper takes: a short list it should expect to hear. */
export const whisperPrompt = (words) => `${words.slice(0, 40).join(', ')}.`;

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Near-misses of listed names replaced by the listed spelling:
 * "Ismaran.ai" -> "SMARAN.AI", "Sarswar Mishra" -> "Shashwat Mishra".
 * Only words of five letters or more, close in spelling, are changed; an
 * ordinary word is never turned into a name.
 */
export function correctNames(text, words = BUILT_IN) {
  let out = String(text || '');
  const targets = [...words].sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length);
  for (const target of targets) {
    const parts = target.split(/\s+/);
    const n = parts.length;
    const key = norm(target);
    if (key.length < 5) continue;
    const tokens = out.split(/(\s+)/);
    const wordsIdx = tokens.map((t, i) => (/\S/.test(t) ? i : -1)).filter((i) => i >= 0);
    for (let w = 0; w + n <= wordsIdx.length; w += 1) {
      const span = wordsIdx.slice(w, w + n);
      const said = span.map((i) => tokens[i]).join(' ');
      const trail = (said.match(/[?!,;:]+$|(?<!\.\w*)\.$/) || [''])[0];
      const core = norm(said.slice(0, said.length - trail.length));
      if (!core || core === key) continue;
      // A first-name near-miss may stand before the exact surname: "Sarswar Mishra".
      // Or the same letters, give or take one, in a scrambled order:
      // "isamran.ai" for "smaran.ai" (heard on the phone, 2026-11-23).
      const counts = (w) => [...w].reduce((m, c) => ({ ...m, [c]: (m[c] || 0) + 1 }), {});
      const ca = counts(core); const cb = counts(key);
      const letterGap = [...new Set([...Object.keys(ca), ...Object.keys(cb)])].reduce((sum, c) => sum + Math.abs((ca[c] || 0) - (cb[c] || 0)), 0);
      const close = distance(core, key) <= Math.max(1, Math.floor(key.length * (n > 1 ? 0.3 : 0.25)))
        || (key.length >= 6 && letterGap <= 1 && distance(core, key) <= 3);
      const sameStart = core[0] === key[0] || core.slice(1, 4) === key.slice(0, 3) || core.slice(0, 2) === key.slice(1, 3);
      if (close && (sameStart || letterGap <= 1)) {
        tokens[span[0]] = target + trail;
        for (const i of span.slice(1)) tokens[i] = '';
        for (const i of span.slice(1)) if (tokens[i - 1] && /^\s+$/.test(tokens[i - 1])) tokens[i - 1] = '';
      }
    }
    out = tokens.join('');
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}
