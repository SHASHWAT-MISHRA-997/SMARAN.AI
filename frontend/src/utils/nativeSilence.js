/* What to do when Android's recogniser ends a session having heard nothing.
 *
 * Android closes a listening session after a few seconds of silence. That is
 * normal, not a fault. The voice call used to give up after four such ends in
 * a row (about half a minute of quiet) and show "Paused - tap Try again", so a
 * person who simply stopped talking for a moment came back to a dead mic.
 *
 * Now the call keeps listening for as long as it is open and on screen. The
 * restart slows down gently while it stays quiet, and only after a long
 * stretch of silence does it pause, to spare the battery of a phone left on
 * the table with the call open.
 *
 * Pure, so the tests can drive it with a fake clock.
 */

export const SILENCE_PAUSE_MS = 10 * 60 * 1000;
const FIRST_DELAY_MS = 400;
const MAX_DELAY_MS = 2500;

export function nativeSilenceStep(state, now, { visible, canListen }) {
  const prev = state && state.since != null ? state : { since: now, ends: 0 };
  if (!visible || !canListen) {
    // Not listening for a reason of its own; the silence clock starts afresh
    // when listening does.
    return { action: 'idle', state: heardSpeech() };
  }
  if (now - prev.since >= SILENCE_PAUSE_MS) {
    return { action: 'pause', state: heardSpeech() };
  }
  const ends = prev.ends + 1;
  const delay = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** Math.min(ends - 1, 3));
  return { action: 'restart', delay, state: { since: prev.since, ends } };
}

export function heardSpeech() {
  return { since: null, ends: 0 };
}
