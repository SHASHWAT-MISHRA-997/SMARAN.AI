import { MOOD_MESSAGES, moodFromReply } from './petMood';

/** Broadcast a companion mood/activity state and optional speech bubble. */
export function emitPetState(state, message = '') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('smaran:pet-state', {
    detail: { state, message },
  }));
}

/** Pulse the companion's talking mouth/animation as text streams in. */
export function emitPetTalk(text = '') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('smaran:pet-talk', {
    detail: { text },
  }));
}

/** React to a finished assistant reply using moodFromReply(). */
export function emitPetReply(text = '') {
  const mood = moodFromReply(text);
  emitPetState(mood, MOOD_MESSAGES[mood] || '');
  return mood;
}
