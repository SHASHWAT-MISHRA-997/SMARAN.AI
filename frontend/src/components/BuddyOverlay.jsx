import React, { useEffect, useRef, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { fetchLocalSpeech } from '../utils/localSpeech';
import { PET_FORMS, PetAvatar } from './DesktopPet';

/**
 * The screen buddy (backend app/screen_buddy.py): the small always-on-top
 * window that appears when you ask about your screen.
 *
 * It shows what the backend says - listening, thinking, the answer or what
 * went wrong - and reads the answer aloud once. When the answer is about one
 * place on the screen the window was put just below-right of it, and the
 * arrow in the top-left corner points at that place.
 */
const FACE = { listening: 'waiting', thinking: 'review', answer: 'typing', error: 'failed', idle: 'idle' };

export default function BuddyOverlay() {
  const [state, setState] = useState({ phase: 'idle' });
  const [pet, setPet] = useState(() => {
    const saved = localStorage.getItem('sm_pet_type');
    return PET_FORMS[saved] ? saved : 'luna';
  });
  const spoken = useRef(0);
  const audio = useRef(null);

  useEffect(() => {
    const syncPet = (event) => {
      const next = event?.detail?.pet || localStorage.getItem('sm_pet_type');
      if (next && PET_FORMS[next]) setPet(next);
    };
    window.addEventListener('smaran:pet-change', syncPet);
    window.addEventListener('storage', syncPet);
    return () => {
      window.removeEventListener('smaran:pet-change', syncPet);
      window.removeEventListener('storage', syncPet);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/buddy/state`);
        if (res.ok && !stop) setState(await res.json());
      } catch { /* the app is starting or stopping */ }
      if (!stop) setTimeout(poll, 600);
    };
    poll();
    return () => { stop = true; };
  }, []);

  // Read each new answer aloud once, with the same voice endpoint chat uses.
  useEffect(() => {
    if (state.phase !== 'answer' || !state.answer || spoken.current === state.at) return;
    spoken.current = state.at;
    (async () => {
      try {
        const blob = await fetchLocalSpeech({ text: state.answer.slice(0, 600), gender: 'male' });
        audio.current?.pause();
        audio.current = new Audio(URL.createObjectURL(blob));
        await audio.current.play();
      } catch { /* the words are on screen either way */ }
    })();
  }, [state.phase, state.answer, state.at]);

  const close = () => {
    audio.current?.pause();
    fetchWithAuth(`${API_BASE}/api/buddy/dismiss`, { method: 'POST' }).catch(() => {});
  };

  const text = state.phase === 'listening' ? 'Listening… press the shortcut again when you are done.'
    : state.phase === 'thinking' ? (state.question ? `Looking at your screen: “${state.question}”` : 'Looking at your screen…')
    : state.phase === 'error' ? state.error
    : state.answer || '';

  return (
    <div className="flex h-screen w-screen select-none items-start gap-3 overflow-hidden bg-[#0b0b12] p-3 text-zinc-100">
      <div className="relative shrink-0">
        {state.point && (
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26"
               className="absolute -left-2 -top-2 text-emerald-400 drop-shadow-[0_0_6px_rgba(16,185,129,0.9)]">
            <path d="M2 2 L22 10 L13 13 L10 22 Z" fill="currentColor" />
          </svg>
        )}
        <PetAvatar pet={pet} size={92} activity={FACE[state.phase] || 'idle'} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-black uppercase tracking-widest text-emerald-400">SMARAN</p>
          <button type="button" onClick={close} aria-label="Close"
                  className="rounded-lg px-2 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white">✕</button>
        </div>
        <p role="status" aria-live="polite"
           className={`mt-1 max-h-[205px] overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed ${
             state.phase === 'error' ? 'text-amber-300' : 'text-zinc-100'}`}>
          {text}
        </p>
        {state.phase === 'answer' && state.model && (
          <p className="mt-1 text-[10px] text-zinc-500">Seen by {state.model}</p>
        )}
      </div>
    </div>
  );
}
