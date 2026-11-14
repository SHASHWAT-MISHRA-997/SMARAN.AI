import React, { useEffect, useRef, useState } from 'react';

/**
 * Animated character driven by conversation state.
 *
 * Rather than posing a 3D rig, this plays short looping clips of a hand-drawn
 * character — one per state — and cross-fades between them. Drawn animation
 * reads as far more alive than a real-time mesh, which is why the reference
 * design uses video here.
 *
 * States map to what the assistant is doing:
 *   idle      — waiting, small natural movement
 *   thinking  — a reply is being produced
 *   talking   — audio is playing
 */
export const AVATAR_CHARACTERS = [
  {
    id: 'anime-girl',
    name: 'Myra',
    gender: 'female',
    /* How much of the clip, from the top, is shown. Her clips lift and swing a
       leg below the skirt; the owner did not want that shown (2026-11-09),
       so she is framed from the head to the hem and fades out there. */
    frame: 0.8,
    clips: {
      idle: '/avatar-video/idle.mp4',
      thinking: '/avatar-video/thinking.mp4',
      talking: '/avatar-video/talking.mp4',
    },
  },
];

const AvatarVideo = ({
  characterId = 'anime-girl',
  isSpeaking = false,
  isThinking = false,
  className = '',
}) => {
  const character =
    AVATAR_CHARACTERS.find((c) => c.id === characterId) || AVATAR_CHARACTERS[0];

  const state = isSpeaking ? 'talking' : isThinking ? 'thinking' : 'idle';

  // A character can ask to hold its first frame while nothing is happening.
  // The clip stays loaded, so the first word starts it moving with no pause.
  const holdStill = Boolean(character.stillWhenIdle) && state === 'idle';

  // Two stacked players let one clip fade in while the other fades out, so a
  // state change never shows a blank frame.
  const playerA = useRef(null);
  const playerB = useRef(null);
  const [frontIsA, setFrontIsA] = useState(true);
  const [loadError, setLoadError] = useState(false);
  /** True once a frame has actually played, not merely been asked to. */
  const [started, setStarted] = useState(false);
  const currentStateRef = useRef(null);

  // Which player is visible is tracked in a ref as well as state: reading it
  // from state inside the effect used a stale value when two state changes
  // landed in quick succession (idle -> thinking -> talking), which loaded the
  // new clip into the player that was already on screen.
  const frontIsARef = useRef(true);

  useEffect(() => {
    if (currentStateRef.current === state) return;
    const source = character.clips[state];
    if (!source) return;
    currentStateRef.current = state;

    const incoming = frontIsARef.current ? playerB.current : playerA.current;
    if (!incoming) return;

    incoming.src = source;
    incoming.load();

    /* Brought forward when it is genuinely playing, not when it is asked to.
     *
     * The swap used to happen on the same tick as load(), so the front player
     * was a video that had not decoded a frame yet - a beat of nothing at
     * every change, and if the clip failed to start, a still picture that
     * stayed still while the voice played. */
    let swapped = false;
    const bringForward = () => {
        if (swapped) return;
        swapped = true;
        frontIsARef.current = !frontIsARef.current;
        setFrontIsA(frontIsARef.current);
    };

    incoming.addEventListener('playing', bringForward, { once: true });
    // If it will not start at all, show it anyway rather than holding the old
    // clip for ever: a wrong frame beats a frozen character.
    const fallback = setTimeout(bringForward, 900);

    const play = incoming.play();
    if (play?.catch) play.catch(() => { /* autoplay of a muted clip rarely fails */ });

    return () => {
        clearTimeout(fallback);
        incoming.removeEventListener('playing', bringForward);
    };
  }, [state, character]);

  // Hold the frame while idle, and let it run the moment there is something
  // to react to.
  const holdStillRef = useRef(false);
  useEffect(() => {
    holdStillRef.current = holdStill;
    [playerA.current, playerB.current].forEach((video) => {
      if (!video || !video.src) return;
      if (holdStill) {
        video.pause();
      } else if (video.paused) {
        const play = video.play();
        if (play?.catch) play.catch(() => {});
      }
    });
  }, [holdStill]);

  // Prime the first clip.
  useEffect(() => {
    const first = playerA.current;
    if (!first) return;
    first.src = character.clips.idle;
    first.load();
    const play = first.play();
    if (play?.catch) play.catch(() => {});
    currentStateRef.current = 'idle';
    frontIsARef.current = true;
    setFrontIsA(true);
  }, [character]);

  // Keep the clips running: several embedded browsers pause media that is not
  // in a foreground tab, which left the character frozen.
  useEffect(() => {
    const keepPlaying = () => {
        // Do not restart what was paused on purpose. This watchdog exists
        // for embedded browsers that pause background media; without the
        // guard it undid the hold within a second and a half.
        if (holdStillRef.current) return;
      [playerA.current, playerB.current].forEach((video) => {
        if (video && video.src && video.paused) {
          const play = video.play();
          if (play?.catch) play.catch(() => {});
        }
      });
    };
    const timer = window.setInterval(keepPlaying, 1500);
    document.addEventListener('visibilitychange', keepPlaying);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', keepPlaying);
    };
  }, []);

  /* The clips have a flat navy backdrop of their own. Feathered out, it
     melts into the world behind her (CharacterScene) instead of sitting there
     as a box, and the corner watermark goes with it. */
  const feather = character.feather === false ? undefined
    : 'radial-gradient(ellipse 34% 82% at 50% 40%, #000 52%, rgba(0,0,0,0.55) 72%, transparent 100%)';
  // The bottom of the frame fades too, so a character framed short of her
  // feet dissolves into the scene rather than ending in a straight cut.
  // Use separate nested mask wrappers instead of multi-layer maskComposite/
  // WebkitMaskComposite: 'source-in', which hides the entire video in Blink/WebView2.
  const frame = character.frame || 1;
  const outerMaskStyle = feather ? { maskImage: feather, WebkitMaskImage: feather } : {};
  const innerMask = frame < 1 ? 'linear-gradient(180deg, #000 0%, #000 84%, rgba(0,0,0,0) 100%)' : undefined;
  const innerMaskStyle = innerMask ? { maskImage: innerMask, WebkitMaskImage: innerMask } : {};
  // A clip taller than the stage, anchored at the top: what lies below the
  // chosen frame falls outside it.
  const videoBox = frame < 1 ? { height: `${100 / frame}%`, bottom: 'auto' } : {};
  const sharedVideoProps = {
    muted: true,
    loop: true,
    playsInline: true,
    preload: 'auto',
    /* Explicitly off. Android's WebView draws its own play button over a
       <video> that has not started - a huge grey triangle across the whole
       character, which is the first thing you see when the call opens. */
    controls: false,
    disablePictureInPicture: true,
    onLoadedData: () => setStarted(true),
    onCanPlay: () => setStarted(true),
    onPlaying: () => setStarted(true),
    onError: () => setLoadError(true),
      // Filling is right for a tall portrait clip, where letterboxing left
      // large empty bands. It is wrong for a square composition in a wide
      // panel, which is why the character chooses.
      className: `absolute inset-0 w-full h-full ${
        character.fit === 'contain' ? 'object-contain' : 'object-cover object-top'
      } transition-opacity duration-500`,
  };

  // If the video clips cannot be loaded (files missing), render nothing
  // instead of showing a broken native video player with a giant play button.
  if (loadError) {
    return (
      <div className={`absolute inset-0 w-full h-full overflow-hidden flex flex-col items-center justify-center ${className}`}>
        <div className="relative flex items-center justify-center">
          <div className={`w-32 h-32 sm:w-40 sm:h-40 rounded-full bg-gradient-to-tr from-purple-600/30 via-indigo-500/20 to-pink-500/30 border border-purple-400/40 backdrop-blur-xl flex items-center justify-center shadow-[0_0_50px_rgba(168,85,247,0.35)] ${isSpeaking ? 'scale-110 animate-pulse' : isThinking ? 'animate-spin' : ''}`}>
            <span className="text-3xl sm:text-4xl select-none">✨</span>
          </div>
          <div className="absolute -inset-2 rounded-full border border-pink-400/20 animate-ping pointer-events-none" />
        </div>
        <p className="mt-4 text-xs font-black text-zinc-200 font-mono tracking-wider uppercase">
          {character.name || 'AI Assistant'} · Active
        </p>
      </div>
    );
  }

  return (
    <div className={`absolute inset-0 w-full h-full overflow-hidden flex items-center justify-center select-none pointer-events-none ${className}`}>
      {/* Held back until a frame has actually played. Even with controls off,
          the moment between mounting and the first frame showed the platform's
          own placeholder; covering it is the only thing that works on every
          WebView. */}
      {!started && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-24 h-24 rounded-full bg-white/5 border border-white/15 backdrop-blur-xl shadow-[0_0_60px_rgba(120,160,255,0.35)] animate-pulse" />
        </div>
      )}
      <div className="absolute inset-0 overflow-hidden" style={outerMaskStyle}>
        <div className="relative w-full h-full flex items-center justify-center" style={innerMaskStyle}>
          <video ref={playerA} {...sharedVideoProps}
                 style={{ ...videoBox, opacity: started && frontIsA ? 1 : 0 }} />
          <video ref={playerB} {...sharedVideoProps}
                 style={{ ...videoBox, opacity: started && !frontIsA ? 1 : 0 }} />
        </div>
      </div>
    </div>
  );
};

export default AvatarVideo;
