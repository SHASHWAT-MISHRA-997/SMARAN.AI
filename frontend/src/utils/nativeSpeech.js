import { registerPlugin } from '@capacitor/core';

const speech = registerPlugin('SmaranSpeech');
let activeListening = null;
let activeSpeechCleanup = null;
let speechGeneration = 0;
let microphoneRequest = null;

/**
 * Ask for the microphone once, however many callers want it at the same time.
 *
 * Opening a voice call asks from two places at once - the listener here and
 * the background service in deviceControl - and two overlapping permission
 * requests on Android leave the second one hanging or rejected. Sharing the
 * one in flight means a single prompt, and both get its answer.
 */
export const ensureMicrophone = () => {
  if (!microphoneRequest) {
    microphoneRequest = speech.requestPermissions()
      .then((permission) => permission?.speechRecognition === 'granted')
      .catch(() => false)
      .finally(() => { microphoneRequest = null; });
  }
  return microphoneRequest;
};
const errorMessage = (code) => ({
  1: 'Speech recognition timed out. Check the phone’s connection and try again.',
  2: 'Speech recognition could not reach its service. Check the phone’s connection.',
  3: 'The microphone could not record audio.',
  4: 'The phone’s speech service reported a server error.',
  5: 'The phone’s speech service stopped unexpectedly. Try again.',
  9: 'Microphone permission was refused.',
  8: 'The phone’s speech recognizer is busy. Stop other voice input and try again.',
  12: 'This language is not supported by the phone’s speech service.',
  13: 'Download this language in the phone’s speech settings, then try again.',
  background: 'Dictation stopped because the app moved to the background.',
}[code] || 'The phone’s speech service could not finish recognition. Try again.');

export const available = async () => {
  try { return Boolean((await speech.available())?.available); } catch { return false; }
};

export const speak = async ({ text, language = 'en-IN', gender = 'male', rate = 0.95, pitch = 1.0, onStart, onEnd, onError, onRange }) => {
  const generation = ++speechGeneration;
  await stopSpeaking(false);
  if (generation !== speechGeneration) return;
  const handles = [];
  const cleanup = async () => {
    await Promise.allSettled(handles.splice(0).map(h => h.remove()));
    if (activeSpeechCleanup === cleanup) activeSpeechCleanup = null;
  };
  activeSpeechCleanup = cleanup;
  try {
    const utteranceId = `tts_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    handles.push(await speech.addListener('ttsStart', (data) => {
      if (generation === speechGeneration && data.utteranceId === utteranceId) onStart?.();
    }));
    handles.push(await speech.addListener('ttsEnd', async (data) => {
      if (data.utteranceId === utteranceId) {
        await cleanup();
        if (generation === speechGeneration) onEnd?.();
      }
    }));
    handles.push(await speech.addListener('ttsError', async (data) => {
      if (data.utteranceId === utteranceId) {
        await cleanup();
        if (generation === speechGeneration) onError?.(data);
      }
    }));
    // Where the voice is, word by word, so the caption can follow it. Only
    // engines that implement onRangeStart send this; when none arrives the
    // caption simply never highlights, which is the intended degradation.
    handles.push(await speech.addListener('ttsRange', (data) => {
      if (generation === speechGeneration && data.utteranceId === utteranceId) onRange?.(Number(data.start) || 0);
    }));

    if (generation !== speechGeneration) { await cleanup(); return; }
    await speech.speak({ text, language, gender, rate, pitch, utteranceId });
    return {
      stop: async () => {
        await cleanup();
        if (generation === speechGeneration) {
          speechGeneration++;
          await speech.stopSpeaking();
        }
      }
    };
  } catch (err) {
    await cleanup();
    console.warn('nativeSpeech.speak error:', err);
    throw err;
  }
};

export const stopSpeaking = async (invalidate = true) => {
  if (invalidate) speechGeneration++;
  if (activeSpeechCleanup) await activeSpeechCleanup();
  try {
    await speech.stopSpeaking();
  } catch (err) {
    console.warn('nativeSpeech.stopSpeaking error:', err);
  }
};

/**
 * True when a final result is most likely noise, not speech: only filler
 * sounds, a line speech engines write for silence ("Thank you for watching"),
 * or one or two words the recogniser itself was unsure of (a cough, a fan).
 * The rest is cleaned when dictation ends (dictationClean.js).
 */
export function isNoise(heard, confidence) {
  const text = String(heard || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  if (words.every((w) => /^(?:u+m+|u+h+m*|e+r+m+|h+m+|a+h+|m+h*m+|o+h+)[,.!?]*$/i.test(w))) return true;
  if (/^(?:thank you|thanks)( so much)?( for watching| for listening)?[.!]*$|^[\s♪♫.…,-]*$|^\[?(?:music|applause|noise|silence)\]?$/iu.test(text)) return true;
  return Number.isFinite(confidence) && confidence >= 0 && confidence < 0.3 && words.length <= 2;
}

export const listen = async ({ language, onText, onEnd, continuous = false }) => {
  if (activeListening) await activeListening.cancel();
  if (!(await ensureMicrophone())) throw new Error('Microphone permission was refused.');

  const handles = [];
  let finished = false;
  let stopping = false;
  let waitingToRestart = false;
  let emptyTurns = 0;
  let completedText = '';
  let partialText = '';
  let restartTimer;
  let resultTimer;

  const text = () => [completedText, partialText].filter(Boolean).join(' ').trim();
  const clearTimers = () => {
    clearTimeout(restartTimer);
    clearTimeout(resultTimer);
  };
  const finish = async (reason, message) => {
    if (finished) return;
    finished = true;
    clearTimers();
    await Promise.allSettled(handles.map(handle => handle.remove()));
    try { await speech.cancel(); } catch {}
    if (activeListening === stopListening) activeListening = null;
    onEnd?.({ reason, message });
  };
  const startTurn = async () => {
    if (finished || stopping) return;
    waitingToRestart = false;
    partialText = '';
    clearTimeout(resultTimer);
    resultTimer = setTimeout(() => { void finish('timeout', 'The phone speech service did not respond. Stop other voice input and try again.'); }, 30000);
    await speech.start({ language });
  };
  const completeTurn = (reason) => {
    clearTimeout(resultTimer);
    emptyTurns = reason === 'no-speech' ? emptyTurns + 1 : 0;
    if (emptyTurns >= 3 && !text()) {
      void finish('no-speech', 'No speech was detected. Speak near the phone microphone, check the selected recognition language and any connected headset, then try again.');
      return;
    }
    completedText = text();
    partialText = '';
    if (continuous && !stopping) {
      waitingToRestart = true;
      restartTimer = setTimeout(() => {
        void startTurn().catch(error => finish('error', error.message));
      }, reason === 'no-speech' ? 250 : 120);
    } else {
      void finish(stopping ? 'manual' : reason);
    }
  };
  const stopListening = async () => {
    if (finished || stopping) return;
    stopping = true;
    clearTimeout(restartTimer);
    if (waitingToRestart) {
      await finish('manual');
      return;
    }
    clearTimeout(resultTimer);
    resultTimer = setTimeout(() => {
      void finish('timeout', 'The phone did not return a final transcript. Text already heard has been kept.');
    }, 10_000);
    try { await speech.stop(); } catch (error) { await finish('error', error.message); }
  };
  stopListening.cancel = () => finish('cancelled');
  Object.defineProperty(stopListening, 'ended', { get: () => finished });
  activeListening = stopListening;

  try {
    handles.push(await speech.addListener('recognitionResults', data => {
      if (finished) return;
      let heard = data.matches?.[0]?.trim();
      // A cough or a fan heard as a word: not kept.
      if (heard && data.isFinal && isNoise(heard, data.confidence)) heard = '';
      if (heard) {
        if (data.isFinal) {
          completedText = completedText ? `${completedText} ${heard}` : heard;
          partialText = '';
        } else {
          partialText = heard;
        }
        onText?.(text());
      }
      if (data.isFinal) completeTurn(heard ? 'final' : 'no-speech');
    }));
    handles.push(await speech.addListener('listeningState', data => {
      if (finished || data.status !== 'processing') return;
      clearTimeout(resultTimer);
      resultTimer = setTimeout(() => {
        void finish('timeout', 'The phone did not return a final transcript. Text already heard has been kept.');
      }, 15_000);
    }));
    handles.push(await speech.addListener('recognitionError', data => {
      if (finished) return;
      if (data.retrySystem) { void startTurn().catch(error => finish('error',error.message)); return; }
      if (data.noSpeech) completeTurn('no-speech');
      else void finish('error', errorMessage(data.code));
    }));
    await startTurn();
    return stopListening;
  } catch (error) {
    await finish('error', error.message);
    throw error;
  }
};
