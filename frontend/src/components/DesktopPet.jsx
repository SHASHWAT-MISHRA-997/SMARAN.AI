import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import PetVideo from './PetVideo';

const STATES = {
  idle: { row: 0, frames: 6, speed: 420 },
  'running-right': { row: 1, frames: 8, speed: 100 },
  'running-left': { row: 2, frames: 8, speed: 100 },
  waving: { row: 3, frames: 4, speed: 170 },
  jumping: { row: 4, frames: 5, speed: 150 },
  failed: { row: 5, frames: 8, speed: 180 },
  waiting: { row: 6, frames: 6, speed: 350 },
  running: { row: 7, frames: 6, speed: 180 },
  typing: { row: 7, frames: 6, speed: 115 },
  review: { row: 8, frames: 6, speed: 260 },
  // Moods picked from the answer itself (utils/petMood.js).
  happy: { row: 3, frames: 4, speed: 170 },
  sad: { row: 5, frames: 8, speed: 180 },
  surprised: { row: 4, frames: 5, speed: 150 },
  curious: { row: 6, frames: 6, speed: 350 },
};

/* The companions: rendered characters that move in real clips (PetVideo.jsx).
   The drawn pets, the 3D robot and the puppets before them were replaced at
   the owner's request (2026-11-17). */
export const PET_FORMS = {
  luna: { name: 'Luna', description: 'A fluffy white cat with holographic armour and a glowing heart core.', kind: 'video' },
  blaze: { name: 'Blaze', description: 'A little pink dragon with glowing neon wings and a heart of light.', kind: 'video' },
  fenn: { name: 'Fenn', description: 'A fennec fox with huge ears, silver armour and a glowing heart.', kind: 'video' },
};

/* Still when there is nothing to show, on a phone. */
const holdStillWhenIdle = () => typeof window !== 'undefined' && Boolean(
  document.documentElement.classList.contains('is-handheld')
  || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export const PetAvatar = ({ pet = 'luna', size = 56, activity = 'idle', className = '' }) => {
  const still = activity === 'idle' && holdStillWhenIdle();
  return (
    <span className={`inline-block ${className}`} style={{ width: size, height: size }}>
      <PetVideo pet={PET_FORMS[pet] ? pet : 'luna'} size={size} activity={activity} still={still || size < 40} />
    </span>
  );
};

const labelFor = (state) => ({
  idle: 'SMARAN AI is ready!',
  typing: 'Listening to your idea…',
  running: 'Crafting response…',
  review: 'Ready with insights!',
  waiting: 'Awaiting your direction',
  waving: 'Glad to assist you!',
  jumping: 'Super excited!',
  failed: 'Let me try that again',
  happy: 'Here you go!',
  sad: 'Sorry about that…',
  surprised: 'Whoa!',
  curious: 'What do you think?',
}[state] || 'SMARAN AI Companion');

const DesktopPet = () => {
  const frame = useRef(null);

  /* Where the user put it, remembered between sessions.
     Null means "never moved", which leaves the CSS corner in charge. */
  const [pinned, setPinned] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sm_pet_position') || 'null');
      return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : null;
    } catch { return null; }
  });
  const [dragging, setDragging] = useState(false);
  const dragState = useRef(null);

  const holdTimer = useRef(null);
  const startDrag = (clientX, clientY) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    dragState.current = {
      dx: clientX - box.left,
      dy: clientY - box.top,
      w: box.width,
      h: box.height,
      moved: false,
    };
    setDragging(true);
  };
  const beginDrag = (event) => {
    // Only a primary press on the companion itself, so the close button and
    // the speech bubble's own controls still work normally.
    if (event.button !== 0) return;
    if (event.pointerType === 'touch') {
      /* On a phone a swipe that began on the companion dragged it, so scrolling
         the chat moved it onto the model picker (owner's phone, 2026-11-22).
         A finger has to hold it a moment first; a swipe just scrolls. */
      const { clientX, clientY } = event;
      window.clearTimeout(holdTimer.current);
      holdTimer.current = window.setTimeout(() => startDrag(clientX, clientY), 350);
      const cancel = () => { window.clearTimeout(holdTimer.current); cleanup(); };
      const cleanup = () => {
        window.removeEventListener('pointerup', cancel);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('pointermove', moved);
      };
      const moved = (e) => {
        if (Math.hypot(e.clientX - clientX, e.clientY - clientY) > 10 && !dragState.current) cancel();
      };
      window.addEventListener('pointerup', cancel);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('pointermove', moved);
      return;
    }
    startDrag(event.clientX, event.clientY);
  };
  /* A double tap puts it back in its corner - a companion dragged somewhere
     awkward could otherwise never be returned there. */
  const resetPlace = () => {
    setPinned(null);
    try { localStorage.removeItem('sm_pet_position'); } catch { /* not fatal */ }
  };
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (event) => {
      const state = dragState.current;
      if (!state) return;
      state.moved = true;
      /* Kept inside the window. Dragged past an edge it would otherwise sit
         half off-screen with no way to get hold of it again. */
      const x = Math.min(Math.max(0, event.clientX - state.dx), window.innerWidth - state.w);
      const y = Math.min(Math.max(0, event.clientY - state.dy), window.innerHeight - state.h);
      setPinned({ x, y });
    };
    const onUp = () => {
      setDragging(false);
      if (dragState.current?.moved) {
        setPinned((current) => {
          try { localStorage.setItem('sm_pet_position', JSON.stringify(current)); } catch { /* not fatal */ }
          return current;
        });
      }
      dragState.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);

  /* A window that gets smaller can leave it stranded outside the viewport. */
  useEffect(() => {
    if (!pinned) return undefined;
    const onResize = () => setPinned((p) => (p ? {
      x: Math.min(p.x, Math.max(0, window.innerWidth - 96)),
      y: Math.min(p.y, Math.max(0, window.innerHeight - 96)),
    } : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pinned]);
  const [visible, setVisible] = useState(() => localStorage.getItem('sm_pet_visible') !== 'false');
  const [pet, setPet] = useState(() => {
    const saved = localStorage.getItem('sm_pet_type');
    return PET_FORMS[saved] ? saved : 'luna';
  });
  const [size, setSize] = useState(() => Number(localStorage.getItem('sm_pet_size') || 76));
  const [state, setState] = useState('idle');
  const [showMessage, setShowMessage] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  useEffect(() => {
    const update = (event) => {
      if (typeof event.detail?.visible === 'boolean') setVisible(event.detail.visible);
      if (event.detail?.pet && PET_FORMS[event.detail.pet]) setPet(event.detail.pet);
      if (Number.isFinite(event.detail?.size)) setSize(event.detail.size);
    };
    // A "working" state that nothing ends would show "Crafting response…"
    // for ever (it did, after a coding run). With no news for 3 minutes the
    // companion goes back to idle; any new event starts the clock again.
    let stale = null;
    const react = (event) => {
      const next = STATES[event.detail?.state] ? event.detail.state : 'idle';
      setState(next);
      setShowMessage(Boolean(event.detail?.message));
      window.clearTimeout(stale);
      if (next !== 'idle' && next !== 'typing' && next !== 'running' && next !== 'review' && next !== 'waiting') {
        // A reaction to an answer is held long enough to be seen.
        stale = window.setTimeout(() => setState('idle'), ['happy', 'sad', 'surprised', 'curious'].includes(next) ? 4500 : 2400);
      } else if (next !== 'idle') {
        stale = window.setTimeout(() => { setState('idle'); setShowMessage(false); }, 180000);
      }
    };
    window.addEventListener('smaran:pet-change', update);
    window.addEventListener('smaran:pet-state', react);
    return () => {
      window.clearTimeout(stale);
      window.removeEventListener('smaran:pet-change', update);
      window.removeEventListener('smaran:pet-state', react);
    };
  }, []);

  const shown = visible && Boolean(PET_FORMS[pet]);

  // The companion floats above the composer, over the bottom of the message
  // list, so a reply can scroll underneath it - and the copy and download
  // buttons sit exactly there. The list reserves this much room at its foot.
  // Published the way the composer publishes its own height, and set to zero
  // when the companion is turned off so nothing reserves space for a
  // character that is not on screen.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!shown) {
      root.style.setProperty('--sm-pet-h', '0px');
      return undefined;
    }
    const measure = () => {
      const height = frame.current?.getBoundingClientRect().height || 0;
      root.style.setProperty('--sm-pet-h', `${Math.round(height)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (frame.current) observer.observe(frame.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      root.style.setProperty('--sm-pet-h', '0px');
    };
  }, [shown, size]);

  if (!shown) return null;

  return (
    <aside
      ref={frame}
      aria-label="Desktop AI Companion"
      /* Dragged position wins over the CSS corner.
         It was pinned to the bottom-right by .sm-pet and could not be moved,
         so it covered whatever happened to be under that corner. Once it has
         been dragged, inline left/top take over and the CSS right/bottom are
         cleared, because a box cannot honour both. Until then the corner
         placement stands, so nothing changes for anyone who never drags it. */
      style={pinned ? { left: `${pinned.x}px`, top: `${pinned.y}px`, right: 'auto', bottom: 'auto' } : undefined}
      onPointerDown={beginDrag}
      onDoubleClick={resetPlace}
      title={pinned ? 'Double-tap to put the companion back in its corner' : undefined}
      className={`sm-pet fixed z-30 flex flex-col items-end pointer-events-none transition-all duration-300 ${
        dragging ? 'sm-pet-dragging' : ''
      }`}
    >
      {/* Interactive Floating speech bubble */}
      {showMessage && !minimized && (
        <div className="pointer-events-auto mb-2 max-w-[240px] animate-bounce rounded-2xl border border-indigo-500/40 bg-zinc-900/95 backdrop-blur-md px-3.5 py-2 text-center text-[11px] font-bold text-zinc-100 shadow-[0_8px_30px_rgba(99,102,241,0.25)] flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-spin" />
          <span className="flex-1 leading-snug">{labelFor(state)}</span>
          <button
            type="button"
            onClick={() => setShowMessage(false)}
            className="text-zinc-600 dark:text-zinc-400 hover:text-white p-0.5"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Companion Quick Switcher Dropdown */}
      {showPicker && (
        <div className="pointer-events-auto mb-2 p-2 rounded-2xl border border-zinc-700/80 bg-zinc-950/95 backdrop-blur-xl shadow-2xl w-56 flex flex-col gap-1 z-50">
          <div className="flex items-center justify-between px-2 py-1 text-[11px] font-black text-indigo-400 uppercase tracking-wider">
            <span>Choose Companion</span>
            <button onClick={() => setShowPicker(false)} className="text-zinc-600 dark:text-zinc-400 hover:text-white">
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto grid grid-cols-2 gap-1 pr-1">
            {Object.entries(PET_FORMS).map(([id, info]) => (
              <button
                key={id}
                onClick={() => {
                  setPet(id);
                  localStorage.setItem('sm_pet_type', id);
                  window.dispatchEvent(new CustomEvent('smaran:pet-change', { detail: { pet: id, visible: true } }));
                  setShowPicker(false);
                  setState('waving');
                  setShowMessage(true);
                }}
                className={`flex items-center gap-1.5 p-1.5 rounded-xl text-left text-xs font-semibold transition ${
                  pet === id ? 'bg-indigo-600/30 text-indigo-200 border border-indigo-500/50' : 'hover:bg-zinc-800/80 text-zinc-300'
                }`}
              >
                <PetAvatar pet={id} size={22} />
                <span className="truncate">{info.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Companion Button Capsule */}
      <div className="pointer-events-auto relative group flex items-center">
        {/* Companion Avatar */}
        <button
          type="button"
          aria-label={`${PET_FORMS[pet]?.name || 'Luna'}, your animated SMARAN companion`}
          title={`Click to wave! Double click to switch companion (${PET_FORMS[pet]?.name})`}
          onClick={() => {
            setState((prev) => (prev === 'waving' ? 'idle' : 'waving'));
            setShowMessage(true);
          }}
          /* The tooltip promised this and nothing implemented it.
             There was no onDoubleClick at all, so the sentence under the
             companion described a feature that did not exist. */
          onDoubleClick={(event) => {
            event.preventDefault();
            const ids = Object.keys(PET_FORMS);
            const next = ids[(ids.indexOf(pet) + 1) % ids.length];
            setPet(next);
            // Remembered, the same way the picker remembers it - otherwise the
            // companion would change and then change back on the next start.
            localStorage.setItem('sm_pet_type', next);
            window.dispatchEvent(new CustomEvent('smaran:pet-change', { detail: { pet: next, visible: true } }));
            setState('jumping');
            setShowMessage(true);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setShowPicker((v) => !v);
          }}
          className="group relative border-0 bg-transparent p-0 cursor-pointer transform hover:scale-110 active:scale-95 transition-all duration-200 focus:outline-none"
        >
          {/* The neon ring that sat behind the companion was removed at the
              owner's request (2026-11-17): the pet stands on its own. */}
          <span className="relative z-[1] block">
            <PetAvatar pet={pet} size={minimized ? 36 : size} activity={state} />
          </span>
        </button>

        {/* Hover mini menu */}
        <div className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 absolute -top-8 right-0 flex items-center gap-1 bg-zinc-900/90 border border-zinc-700/60 rounded-full px-2 py-0.5 text-[10px] text-zinc-300 shadow-lg pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            className="hover:text-indigo-300 font-bold px-1"
            title="Switch companion"
          >
            {PET_FORMS[pet]?.name}
          </button>
          <span className="text-zinc-600">·</span>
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            className="hover:text-white px-1"
            title={minimized ? 'Expand' : 'Compact'}
          >
            {minimized ? '+' : '–'}
          </button>
        </div>
      </div>

      {/* Ground Shadow */}
      <span className="pointer-events-none mt-1 h-1.5 w-12 rounded-full bg-black/40 blur-[3px]" />
    </aside>
  );
};

export default DesktopPet;

