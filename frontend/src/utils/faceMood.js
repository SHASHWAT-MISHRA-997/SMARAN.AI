/**
 * The mood of what the character is saying, for her face.
 *
 * Amarya's face used to follow only what she was doing - idle, listening,
 * thinking, speaking - so a joke, an apology and a question all came with the
 * same face ("ek hi expression har jagah"). This reads the line she is
 * saying, in English, Hinglish or Hindi, and names a mood the face can show.
 *
 * Words, not a model: it runs on every line, instantly, offline, and the
 * rules are here to read. Checked in order - an apology that ends in a
 * question mark is an apology, a "wow, sorry" is sorry.
 */

const RULES = [
  ['apologetic', /\b(sorry|apolog\w*|my mistake|maaf|maafi|kshama|i (?:can't|cannot|couldn't|could not)|unable|failed|not able|nahi ho (?:paya|payi|saka|saki))\b|माफ़|क्षमा/i],
  ['sad', /\b(sad|unfortunately|bad news|passed away|lost|miss(?:ed)? you|lonely|hurt|dukh|udaas|udas|afsos|bura laga|ro (?:raha|rahi))\b|दुख|उदास|अफ़सोस/i],
  ['surprised', /\b(wow|whoa|really\?|no way|oh my|omg|amazing|incredible|unbelievable|arre|are wah|kya baat|sach me|sach mein|seriously\?)\b|अरे|वाह|सच में/i],
  ['playful', /\b(haha|hehe|lol|joke|kidding|funny|tease|naughty|mazak|mazaak|shaitan|😄|😜|😉)\b|मज़ाक/i],
  ['joyful', /\b(great|awesome|congrat\w*|yay|happy|glad|love|wonderful|fantastic|excellent|perfect|well done|badhai|mubarak|bahut (?:accha|achha|badhiya)|shandar|zabardast|khush)\b|बधाई|बहुत अच्छा|शानदार|ज़बरदस्त|खुश/i],
  ['warm', /\b(hello|hi|hey|namaste|good (?:morning|evening|night)|welcome|thank(?:s| you)|shukriya|dhanyavaad|dhanyavad|take care|kaise ho|kaisi ho)\b|नमस्ते|शुक्रिया|धन्यवाद/i],
  ['thoughtful', /\b(let me think|hmm+|maybe|perhaps|depends|i think|i believe|consider|soch(?:ti|ta|o)?|shayad)\b|शायद|सोच/i],
];

/** One of: apologetic, sad, surprised, playful, joyful, warm, thoughtful, curious, neutral. */
export function moodOf(text) {
  const line = String(text || '').slice(0, 500);
  if (!line.trim()) return 'neutral';
  for (const [mood, pattern] of RULES) {
    if (pattern.test(line)) return mood;
  }
  if (/[?？]\s*$|\?\s/.test(line) || /\b(kya|kaun|kaise|kab|kyun|kahan)\b|क्या|कैसे|क्यों/i.test(line)) return 'curious';
  if (/!/.test(line)) return 'joyful';
  return 'neutral';
}

export default moodOf;
