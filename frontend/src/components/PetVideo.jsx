import React, { useEffect, useRef, useState } from 'react';
import { isSpeakingNow, onSpeaking } from '../utils/speakingState';

/* The companion as film: a rendered character (FLUX picture brought to life
 * with Wan 2.2, every frame cut out, see-through WebM) with one clip per
 * action. Which clip plays is decided by what the app is doing:
 *
 *   the voice playing, or words appearing on screen  -> talking
 *   working on a reply                               -> thinking
 *   the answer's mood (utils/petMood.js)             -> happy / sad / surprised
 *   a wave                                           -> wave
 *   otherwise                                        -> idle
 *
 * Two players are stacked and cross-faded, so a change never shows a gap. */

const CLIP_FOR = {
  idle: 'idle', typing: 'idle', waiting: 'idle', review: 'talking', running: 'thinking', curious: 'thinking',
  happy: 'happy', jumping: 'happy', waving: 'wave', sad: 'sad', failed: 'sad', surprised: 'surprised',
};

export default function PetVideo({ pet, size = 120, activity = 'idle', still = false }) {
  const base = `${import.meta.env.BASE_URL || '/'}pets/video/${pet}`;
  const a = useRef(null);
  const b = useRef(null);
  const front = useRef('a');
  const showing = useRef('');
  const [talkingNow, setTalkingNow] = useState(isSpeakingNow());
  const [faded, setFaded] = useState(false);

  // Words being shown or a voice playing make it talk, for as long as they last.
  useEffect(() => {
    let timer = 0;
    const talk = () => { setTalkingNow(true); clearTimeout(timer); timer = setTimeout(() => setTalkingNow(isSpeakingNow()), 700); };
    const level = (e) => { if ((e.detail?.level || 0) > .08) talk(); };
    const off = onSpeaking((v) => { if (v) talk(); else setTalkingNow(false); });
    window.addEventListener('smaran:pet-talk', talk);
    window.addEventListener('smaran:pet-level', level);
    return () => { clearTimeout(timer); off(); window.removeEventListener('smaran:pet-talk', talk); window.removeEventListener('smaran:pet-level', level); };
  }, []);

  const clip = talkingNow ? 'talking' : (CLIP_FOR[activity] || 'idle');

  useEffect(() => {
    if (still || clip === showing.current) return;
    showing.current = clip;
    const next = front.current === 'a' ? b.current : a.current;
    const prev = front.current === 'a' ? a.current : b.current;
    if (!next) return;
    next.src = `${base}/${clip}.webm`;
    next.currentTime = 0;
    const swap = () => {
      next.style.opacity = '1';
      if (prev) prev.style.opacity = '0';
      front.current = front.current === 'a' ? 'b' : 'a';
      setFaded(true);
    };
    // Only a clip that really plays replaces what is on screen; a missing one
    // leaves the picture (or the last clip) in place.
    next.play().then(swap, () => { showing.current = ''; });
  }, [clip, base, still]);

  const layer = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', transition: 'opacity .25s ease', pointerEvents: 'none' };
  // The same moment acted on the picture itself (index.css .pet-render--*),
  // so it reacts even where a clip is missing or video cannot play.
  const mood = talkingNow ? 'talking'
    : { running: 'thinking', curious: 'curious', happy: 'happy', jumping: 'happy', waving: 'happy', sad: 'sad', failed: 'sad', surprised: 'surprised', review: 'talking' }[activity] || 'idle';
  const marks = size < 40 ? null : {
    happy: <><i className="pet-mark pet-blush pet-blush-l" /><i className="pet-mark pet-blush pet-blush-r" /><i className="pet-mark pet-spark">✦</i></>,
    sad: <i className="pet-mark pet-tear" />,
    surprised: <i className="pet-mark pet-pop">!</i>,
    curious: <i className="pet-mark pet-pop pet-pop-q">?</i>,
    thinking: <i className="pet-mark pet-dots"><b /><b /><b /></i>,
  }[mood];
  return (
    <span className={`pet-render pet-render--${mood} ${still ? 'pet-render--still' : ''}`}
      style={{ position: 'relative', display: 'inline-block', width: size, height: size, fontSize: size }} aria-hidden="true">
      {/* A still first, so something lovely is there before any clip has loaded. */}
      <img src={`${base}/idle.webp`} alt="" style={{ ...layer, opacity: faded && !still ? 0 : 1 }} draggable={false} />
      {!still && <>
        <video ref={a} muted playsInline loop preload="auto" style={{ ...layer, opacity: 0 }} />
        <video ref={b} muted playsInline loop preload="auto" style={{ ...layer, opacity: 0 }} />
      </>}
      {marks}
    </span>
  );
}
