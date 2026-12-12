import { useEffect, useState } from 'react';

/**
 * What a question about the camera is waiting on right now, so the call can
 * say it - "loading the phone model, 34s" - instead of one unchanging
 * "Looking closely..." while nothing seems to happen (owner, 2026-12-12:
 * "user ko pata hi nahi chalta ki kuch ho bhi raha hai ya nahi").
 *
 * Stages, in the order they happen:
 *   loading   the phone is putting its model into memory (slow the first time)
 *   reading   the model is taking in the picture and the question
 *   searching looking the subject up on the web
 *   sending   the picture is on its way to a cloud model
 *   writing   the answer is being written (and spoken)
 *   ''        nothing is pending
 */
const EVENT = 'smaran:vision-progress';
let current = { stage: '', since: 0, startedAt: 0 };

export function visionProgress() {
  return current;
}

/** Move to a stage. The question's own clock starts at the first stage. */
export function setVisionStage(stage) {
  const now = Date.now();
  const startedAt = stage ? (current.stage ? current.startedAt : now) : 0;
  if (stage === current.stage) return;
  current = { stage: stage || '', since: now, startedAt };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: current }));
  }
}

export function onVisionProgress(listener) {
  if (typeof window === 'undefined') return () => {};
  const handler = (event) => listener(event.detail || current);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

const LABELS = {
  en: {
    loading: 'Loading the phone model (first time takes about a minute)',
    reading: 'Looking at the picture',
    searching: 'Checking the web',
    sending: 'Sending the picture',
    writing: 'Answering',
  },
  hi: {
    loading: 'फ़ोन का मॉडल लोड हो रहा है (पहली बार लगभग एक मिनट)',
    reading: 'तस्वीर देखी जा रही है',
    searching: 'वेब पर खोज जारी है',
    sending: 'तस्वीर भेजी जा रही है',
    writing: 'जवाब आ रहा है',
  },
};

/** "Looking at the picture · 12s" - the stage and how long the question has waited. */
export function visionStageLabel(progress, language = 'en', now = Date.now()) {
  const stage = progress?.stage;
  if (!stage) return '';
  const words = (LABELS[language] || LABELS.en)[stage] || LABELS.en[stage] || '';
  if (!words) return '';
  const seconds = progress.startedAt ? Math.max(0, Math.round((now - progress.startedAt) / 1000)) : 0;
  return seconds >= 1 ? `${words} · ${seconds}s` : words;
}

/** The current stage as words with a running clock, for a component. */
export function useVisionStageLabel(language) {
  const [progress, setProgress] = useState(visionProgress);
  const [now, setNow] = useState(Date.now());
  useEffect(() => onVisionProgress(setProgress), []);
  useEffect(() => {
    if (!progress.stage) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [progress.stage]);
  return visionStageLabel(progress, language, now);
}
