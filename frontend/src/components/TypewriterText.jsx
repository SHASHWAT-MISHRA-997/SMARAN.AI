import React, { useEffect, useState } from 'react';

const motionReduced = () => {
  if (typeof document === 'undefined') return false;
  const pref = document.documentElement?.dataset?.reduceMotion;
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Smooth typewriter text cycler with glowing caret for PC, Mobile, and Web.
 * Calls onPhraseChange whenever the active phrase index changes so parent
 * highlight pills can run the currently displayed prompt on click.
 */
export default function TypewriterText({
  phrases = [],
  typeSpeed = 42,
  eraseSpeed = 24,
  pauseMs = 2200,
  className = '',
  cursorClassName = '',
  onPhraseChange,
}) {
  const list = Array.isArray(phrases) && phrases.length > 0 ? phrases : [''];
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [charCount, setCharCount] = useState(() => (motionReduced() ? list[0].length : 0));
  const [erasing, setErasing] = useState(false);

  const currentPhrase = list[phraseIndex % list.length] || '';

  useEffect(() => {
    onPhraseChange?.(currentPhrase);
  }, [currentPhrase, onPhraseChange]);

  useEffect(() => {
    if (list.length === 0) return undefined;
    if (motionReduced()) {
      setCharCount(currentPhrase.length);
      return undefined;
    }

    let delay = erasing ? eraseSpeed : typeSpeed;
    if (!erasing && charCount >= currentPhrase.length) {
      delay = pauseMs;
    } else if (erasing && charCount <= 0) {
      delay = 280;
    }

    const timer = window.setTimeout(() => {
      if (!erasing) {
        if (charCount < currentPhrase.length) {
          setCharCount((n) => n + 1);
        } else if (list.length > 1) {
          setErasing(true);
        }
      } else if (charCount > 0) {
        setCharCount((n) => n - 1);
      } else {
        setErasing(false);
        setPhraseIndex((idx) => (idx + 1) % list.length);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [charCount, currentPhrase, eraseSpeed, erasing, list.length, pauseMs, typeSpeed]);

  return (
    <span className={`inline-flex items-center ${className}`}>
      <span>{currentPhrase.slice(0, charCount)}</span>
      <span aria-hidden="true" className={`lg-caret ${cursorClassName}`} />
    </span>
  );
}
