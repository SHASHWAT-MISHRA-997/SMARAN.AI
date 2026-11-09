/**
 * Whether a chat message asks for a picture or a video to be made.
 *
 * The same rules as is_image_generation_request / is_video_generation_request
 * in backend/app/local_image.py, for a phone answering on its own: a verb
 * ("make", "banao", typos allowed), then a picture or video noun within eight
 * words; set phrases ("photo banao", "draw a"); never a how-to question, and
 * never "draw a conclusion".
 */
const MAKE_VERBS = ['generate', 'create', 'make', 'draw', 'render', 'animate',
  'banao', 'bana', 'banaa', 'banado', 'banaye', 'banaiye', 'बनाओ', 'बनाना', 'बनाइए'];
const IMAGE_NOUNS = ['image', 'picture', 'photo', 'photograph', 'poster', 'logo', 'wallpaper',
  'illustration', 'artwork', 'tasveer', 'tasvir', 'chitra', 'photu', 'छवि', 'तस्वीर', 'फोटो', 'चित्र'];
const VIDEO_NOUNS = ['video', 'vidio', 'clip', 'animation', 'movie', 'reel', 'footage', 'चलचित्र', 'वीडियो'];
const IMAGE_COMMANDS = ['draw a', 'draw me', 'draw an', 'sketch a', 'sketch me', 'paint a',
  'image banao', 'image bana', 'photo banao', 'picture banao', 'tasveer banao', 'tasvir banao', 'chitra banao',
  'छवि बनाओ', 'तस्वीर बनाओ', 'फोटो बनाओ', 'चित्र बनाओ'];
const NOT_DRAWING = ['draw a conclusion', 'draw a comparison', 'draw a parallel', 'draw a distinction',
  'draw a line under', 'draw attention', 'draw the line', 'draw a blank', 'draw a salary'];
const VIDEO_COMMANDS = ['video banao', 'video bana', 'vidio banao', 'वीडियो बनाओ', 'चलचित्र बनाओ'];
const QUESTION_MARKERS = ['how to', 'how do i', 'kaise', 'कैसे'];

/** One letter changed, added or removed is still the word: "craete" is "create". */
function nearly(token, verb) {
  if (token === verb) return true;
  if (verb.length < 4 || Math.abs(token.length - verb.length) > 1) return false;
  const d = Array.from({ length: token.length + 1 }, (_, i) => [i, ...Array(verb.length).fill(0)]);
  for (let j = 1; j <= verb.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= token.length; i += 1) {
    for (let j = 1; j <= verb.length; j += 1) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (token[i - 1] === verb[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && token[i - 1] === verb[j - 2] && token[i - 2] === verb[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[token.length][verb.length] <= 1;
}

function asksFor(text, commands, nouns) {
  if (QUESTION_MARKERS.some((m) => text.includes(m)) || NOT_DRAWING.some((p) => text.includes(p))) return false;
  if (commands.some((c) => text.includes(c))) return true;
  const words = text.split(' ');
  return words.some((word, i) => MAKE_VERBS.some((v) => nearly(word, v))
    // Hinglish and Hindi put the verb last: "beach ki photo bana do".
    && [...words.slice(Math.max(0, i - 3), i), ...words.slice(i + 1, i + 10)].some((w) => nouns.includes(w.replace(/[.,!?:;"']/g, ''))));
}

const flat = (prompt) => String(prompt || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

export function isVideoRequest(prompt) {
  const text = flat(prompt);
  return text.startsWith('/video') || asksFor(text, VIDEO_COMMANDS, VIDEO_NOUNS);
}

export function isImageRequest(prompt) {
  const text = flat(prompt);
  if (text.startsWith('/image')) return true;
  if (asksFor(text, VIDEO_COMMANDS, VIDEO_NOUNS)) return false;
  return asksFor(text, IMAGE_COMMANDS, IMAGE_NOUNS);
}

/** The description without "/image" or "/video". */
export const mediaPrompt = (prompt) => String(prompt || '').replace(/^\s*\/(image|video|txt2img)\s*/i, '').trim();
