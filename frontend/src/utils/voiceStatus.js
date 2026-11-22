/**
 * Which of the failure-shaped voice conditions, if any, is actually true.
 *
 * This is the ordering that produced the reported bug, so it is pulled out
 * where it can be asserted on rather than read.
 *
 * What went wrong: the recorded-audio transcriber is a fallback, run whenever
 * the on-device recogniser returns no words. A phone that has never been
 * paired with a desktop has no transcription endpoint, so the fallback failed
 * on every quiet moment - and its failure was folded into the same condition
 * as a denied microphone. The call reported "Voice input unavailable" while
 * the microphone was working, with "I did not catch that" printed underneath
 * it: one line saying try again, the other saying the hardware is broken.
 *
 * The distinctions that matter here:
 *
 *   mic-denied              the user refused, or the platform refuses
 *   voice-unavailable       no input path works at all
 *   no-speech               a turn ended with no words; still listening
 *   transcriber-unavailable the fallback route is missing; recogniser is fine
 *
 * Returns null when nothing is wrong, so the caller falls through to its
 * ordinary listening and speaking states.
 */
export function voiceOutcomeKind({
  micStatus = 'idle',
  voiceState = 'idle',
  uploadStatus = 'idle',
  heardNothing = false,
  nativeRecognizerFailed = false,
} = {}) {
  if (micStatus === 'denied') return 'mic-denied';
  if (micStatus === 'unavailable' || micStatus === 'error'
      || voiceState === 'error' || nativeRecognizerFailed) {
    return 'voice-unavailable';
  }
  // Ahead of the transcriber, because when both are true the useful sentence
  // is the one about this turn.
  if (heardNothing) return 'no-speech';
  if (uploadStatus === 'error' || uploadStatus === 'unavailable') return 'transcriber-unavailable';
  return null;
}

/**
 * How long silence must last before a turn is treated as finished.
 *
 * A single number cannot serve both things people do here. Answering a
 * question is a short burst and a short gap: waiting two seconds after "yes"
 * feels broken. Dictating a paragraph is long, and the gaps between its
 * sentences are longer than the gap that ends a reply - so the same 850 ms
 * that keeps a conversation responsive cuts a dictated sentence in half. That
 * is the reported "it cuts my sentences".
 *
 * So the window grows with how much has already been said, which is the one
 * signal available before the sentence is over. It is not a blanket increase:
 * a short utterance still ends after `base`.
 *
 * @param {{spokenChars?: number, base?: number, max?: number}} input
 * @returns {number} milliseconds of silence that end the turn
 */
// 650/1500 ms (was 850/2200): the owner found voice slow to notice the end
// of a sentence. Short replies are answered sooner; a long thought still gets
// room to pause.
export function silenceWindowMs({ spokenChars = 0, base = 650, max = 1500 } = {}) {
  const chars = Math.max(0, Number(spokenChars) || 0);
  // Below this it is a reply; above it, a dictation. Between them it eases.
  const SHORT = 40;
  const LONG = 220;
  if (chars <= SHORT) return base;
  if (chars >= LONG) return max;
  const progress = (chars - SHORT) / (LONG - SHORT);
  return Math.round(base + (max - base) * progress);
}

/**
 * Decides, frame by frame, whether someone is talking.
 *
 * It is fed the microphone's loudness in decibels (RMS of the waveform). It
 * used to read the mean of the analyser's frequency bytes instead, and that
 * scale squeezes everything together. Measured on a laptop microphone, the
 * room read 22-26 and a sentence from the speakers read 31-33. The bar was
 * "4 above the room", so the room's own drift counted as speech. Speak then
 * sat on "Speech detected" and never ended the turn, or sent a recording of
 * the room that came back as "I did not catch that". In decibels the same
 * room was about -45 dB and the sentence -25 to -11 dB, a gap a fixed margin
 * can rely on.
 *
 * The first frames measure the room (the median, so one cough cannot set the
 * bar). Speech is `marginDb` above it, held for `holdMs`. A loud sound that
 * never dips back to the room for `stuckMs` is not a person: it becomes the
 * new room, so a fan switched on cannot hold the call open forever.
 *
 * @returns {{feed(db: number, now: number): boolean, reset(): void, readonly floor: number|null}}
 *   feed returns true while speech is heard.
 */
export function createSpeechGate({
  calibrationFrames = 30, marginDb = 10, quietDb = 5, minDb = -58, holdMs = 140, stuckMs = 10000,
} = {}) {
  let floor = null;
  let seen = [];
  let loudSince = 0;
  let lastQuietAt = 0;
  return {
    get floor() { return floor; },
    reset() { floor = null; seen = []; loudSince = 0; lastQuietAt = 0; },
    feed(rawDb, now) {
      const db = Number.isFinite(rawDb) ? rawDb : -120;
      if (floor === null) {
        seen.push(db);
        if (seen.length >= calibrationFrames) {
          const sorted = [...seen].sort((a, b) => a - b);
          floor = sorted[Math.floor(sorted.length / 2)];
          lastQuietAt = now;
        }
        return false;
      }
      const speakAt = Math.max(minDb, floor + marginDb);
      const quietAt = speakAt - (marginDb - quietDb);
      if (db >= speakAt) {
        if (now - lastQuietAt > stuckMs) {
          floor = db - quietDb;
          loudSince = 0;
          lastQuietAt = now;
          return false;
        }
        if (!loudSince) loudSince = now;
        return now - loudSince >= holdMs;
      }
      if (db < quietAt) {
        loudSince = 0;
        lastQuietAt = now;
        // The room changes slowly (a window shut, a fan off): follow it.
        floor = floor * 0.95 + db * 0.05;
      }
      return false;
    },
  };
}

/** The waveform's loudness in decibels (0 dB is full scale). */
export function levelDb(samples) {
  let energy = 0;
  for (let i = 0; i < samples.length; i += 1) energy += samples[i] * samples[i];
  return 10 * Math.log10(energy / Math.max(1, samples.length) + 1e-12);
}

/**
 * What to do at one tick of the wait for a recogniser's final result.
 *
 * The silence watchdog fires 850 ms after the audio stops, but a recogniser
 * commits its final result later than that. Reading the interim text at the
 * watchdog was sending half a sentence and throwing away the rest when it
 * arrived - the reported "it cuts my sentences".
 *
 * Pure so the ordering can be asserted. The precedence matters: a cancelled
 * call beats everything, resumed speech beats a final result even once one has
 * arrived, and the deadline is the last resort.
 *
 * That middle rule is the one worth stating, because the obvious order is
 * wrong. A recogniser can commit "Please open" while the speaker is already
 * saying the rest of the sentence; sending it because a final exists is the
 * same cut-off sentence this function was written to prevent, just arriving by
 * a different route. Resumed audio means the pause was a breath, so whatever
 * was committed during it belongs to a sentence that is still being spoken.
 *
 *   final      the recogniser committed and nobody spoke after; send that
 *   resumed    audio came back, so the pause was a breath - send nothing
 *   cancelled  muted or closed; there is nobody to answer
 *   timeout    nothing final arrived; the caller falls back to the interim
 *   wait       keep polling
 */
export function pollFinalTranscript({
  finalText = '',
  lastSpeechAt = 0,
  quietSince = 0,
  muted = false,
  open = true,
  expired = false,
} = {}) {
  if (muted || !open) return 'cancelled';
  if (lastSpeechAt > quietSince) return 'resumed';
  if (String(finalText).trim()) return 'final';
  if (expired) return 'timeout';
  return 'wait';
}

/**
 * Why a recorded-audio transcription attempt produced nothing.
 *
 * 'unreachable' means there was nothing listening - the ordinary case for a
 * standalone phone, and not a fault to report as one. 'failed' means a server
 * answered and refused, which is worth surfacing.
 */
export function classifyTranscriptionFailure(error, httpStatus) {
  if (httpStatus === 404 || httpStatus === 501) return 'unreachable';
  if (typeof httpStatus === 'number' && httpStatus > 0) return 'failed';
  const message = String(error?.message || error || '');
  if (error instanceof TypeError) return 'unreachable';
  if (/failed to fetch|networkerror|load failed|network request failed|econnrefused/i.test(message)) {
    return 'unreachable';
  }
  return 'failed';
}
