/* What the companion should feel about an answer, from the answer itself.
 *
 * The pet only knew "working", "done" and "failed", so every reply got the
 * same wave whatever it said (owner, 2026-11-17: "no facial expression and
 * no body action according to the answers"). This reads the finished reply -
 * no model, no network - and picks one of a few moods the pet can act out. */

const SAD = /\b(sorry|unfortunately|cannot|can't|couldn't|unable|failed|error|not possible|no response|didn't work|maaf|nahi ho)\b/i;
const HAPPY = /\b(great|awesome|congrat\w*|well done|perfect|excellent|happy|glad|love|wonderful|amazing|success\w*|done|ready|badhai|shabash)\b|(?:\u{1F389}|\u{1F60A}|\u{1F604}|\u{1F973}|\u2705|\u2764\uFE0F?)/iu;
const SURPRISE = /\b(wow|surprising\w*|incredible|did you know|fun fact|actually|believe it or not|whoa)\b/i;

export function moodFromReply(text = '') {
  const t = String(text || '').slice(0, 4000);
  if (!t.trim()) return 'failed';
  const head = t.slice(0, 600);
  if (SAD.test(head)) return 'sad';
  if (SURPRISE.test(head)) return 'surprised';
  if (HAPPY.test(head)) return 'happy';
  // Ends by asking the person something back.
  if (/\?\s*$/.test(t.trim().slice(-200))) return 'curious';
  return 'happy';
}

export const MOOD_MESSAGES = {
  happy: 'Here you go!',
  sad: 'Sorry about that…',
  surprised: 'Whoa!',
  curious: 'What do you think?',
};
