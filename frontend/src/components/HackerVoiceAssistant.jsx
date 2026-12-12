import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic,
  MicOff,
  X,
  Zap,
  Send,
  RefreshCw,
  Cpu,
  UserRound,
  Monitor,
  Camera,
  Phone as PhoneIcon,
  Eye,
} from 'lucide-react';
import { LiveVoiceSession } from '../utils/liveVoice';
import { liveVoiceForPersona } from '../utils/liveVoicePersona';
import { Ambience } from '../utils/ambience';
import * as nativeSpeech from '../utils/nativeSpeech';
import { openAppSettings } from '../utils/deviceControl';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { micIsBlockedByOrigin, MIC_BLOCKED_REASON } from '../utils/device';

/** No computer behind the phone: the live session these controls need. */
const noBackend = () => isNativeApp() && !loadLink()?.url;
import EnergyCore from './EnergyCore';
import { resolveCoreState } from '../utils/coreStates';
import CyberFX from './CyberFX';
import { isDesktopApp } from './RightPanel';
import AvatarVideo, { AVATAR_CHARACTERS } from './AvatarVideo';
import AvatarMMD, { MMD_CHARACTERS } from './AvatarMMD';
import VisionViewport from './VisionViewport';
import { useVisionStageLabel } from '../utils/visionProgress';

/* Speak has three characters, the owner's choice (2026-11-09): Amarya, Myra
   and the Energy Core. The app's companions (Smaru and friends) were offered
   here too and are not any more; they stay as the floating companion. The
   Microsoft Store edition has the Energy Core alone (Amarya and Myra cannot be
   shipped there - THIRD-PARTY-NOTICES.md). */

/* Which voice direction a character gets: Amarya and Myra have theirs; the
   energy core speaks as SMARAN itself. One rule, used for the live voice and
   the ambience alike. */
const personaFor = (showAvatar, avatarId) => (
  !showAvatar ? 'core' : (avatarId === 'evelyn' ? 'myraa' : 'myra'));
import CyberStage from './CyberStage';
import CharacterScene from './CharacterScene';
import { moodOf } from '../utils/faceMood';
import {
  classifyTranscriptionFailure, createSpeechGate, levelDb, pollFinalTranscript, silenceWindowMs, voiceOutcomeKind,
} from '../utils/voiceStatus';
import { captionScrollTop, captionSplit } from '../utils/spokenProgress';
import { openMicrophone } from '../utils/voiceSettings.js';
import { nativeSilenceStep, heardSpeech } from '../utils/nativeSilence.js';
import { getProvider } from '../utils/standalone';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/* Prebuilt Gemini Live voices, grouped so a user can simply pick male or
   female. The service decides the exact timbre; these are its own voices. */
/**
 * One round control in the call bar.
 *
 * Circular with the label underneath, the way a phone shows mute and
 * speaker: the shape carries the meaning, so seven of them read as a set
 * rather than as seven competing buttons.
 */
/** Markdown marks taken out of a caption: emphasis, headings, inline code, bullets. */
export const plainCaption = (text) => String(text || '')
  .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2')
  .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|[.,!?;:]|$)/g, '$1$2')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/^\s{0,3}#{1,6}\s+/gm, '')
  .replace(/^\s*[-*•]\s+/gm, '')
  .replace(/\*\*/g, '');

const CallToggle = ({ icon: Icon, label, active = false, disabled = false, danger = false, muted = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={label}
    className="group flex w-[52px] flex-col items-center gap-1.5 disabled:opacity-25 sm:w-[58px]"
  >
    <span
      className={`voice-glass-button flex h-11 w-11 items-center justify-center rounded-full border backdrop-blur-xl transition-all
        group-active:scale-90 group-hover:shadow-[0_0_22px_rgba(140,170,255,.4)] sm:h-12 sm:w-12 ${
        danger
          ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
          : active
            ? 'border-red-300/80 bg-white text-zinc-900 shadow-[0_0_22px_rgba(248,113,113,.55)]'
            : muted
              ? 'border-white/10 bg-white/[.04] text-zinc-500 group-hover:text-zinc-300'
              : 'border-white/12 bg-white/[.07] text-zinc-200 group-hover:bg-white/[.13]'
      }`}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
    <span className={`text-[10px] font-medium leading-none ${active ? 'text-white' : 'text-zinc-500'}`}>
      {label}
    </span>
  </button>
);

const isMobileVoiceDevice = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

/**
 * 3D Holographic Iron Man Mark-LXXXV & JARVIS Cyber Arc Reactor Canvas
 * Features:
 * - 180-degree smooth orbital oscillating rotation with 3D perspective projection
 * - Glowing neon visor HUD eyes (reactive to audio frequency & AI thinking/speaking state)
 * - Holographic HUD rings, reticles, particle starfield, and laser audio equalizer
 */
/**
 * IRIS-style AI Core — a particle sphere with orbital rings.
 *
 * Points are distributed over a sphere with the Fibonacci lattice, projected in
 * 3D and rendered with additive blending. The shell breathes with the user's
 * microphone level and pulses while the assistant speaks, shifting from the
 * idle neon green to cyan as it becomes active.
 */




/* ==========================================================================
   IRIS-style dashboard pieces
   Neon-on-black glass panels that report live host telemetry. Every number
   comes from the telemetry feed; anything the host does not report is shown as
   unavailable rather than invented.
   ========================================================================== */



// The Store edition does not use the Jarvis name (a Marvel trademark).
const STORE_BUILD = import.meta.env.VITE_STORE_BUILD === '1';

export const HackerVoiceAssistant = ({ isOpen, cameraCall = false, onClose, onSendQuery, onSendVisionQuery, isSpeakingAudio, speechProgress, stopSpeaking, speakText, selectedLanguage = 'hi', voiceAiResponse = '', activeModelDisplay = 'Auto Model', API_BASE, token, audioEnabled, autoSpeakEnabled }) => {
  const [voiceState, setVoiceState] = useState('idle');
  // What a camera question is waiting on, with a running clock ("Looking at
  // the picture · 12s"), in place of a bare "Thinking…".
  const visionStageText = useVisionStageLabel(selectedLanguage);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isMuted, setIsMuted] = useState(false);

  /* How long the call has been running.
   *
   * "You cannot tell when the call started or ended" was the report, and a
   * colour and a word were the only signals: red means end, green means
   * start, and neither says whether anything is happening right now. Every
   * phone answers this the same way, with a clock that is running or is not
   * there at all. */
  const [callSeconds, setCallSeconds] = useState(0);
  const [chatHistory, setChatHistory] = useState([]);
  const [textInput, setTextInput] = useState('');
  const [micVolume, setMicVolume] = useState(0);
   // 'jarvis' | 'cyberpunk' | 'quantum'
  // Picture-in-picture shrinks and pins the real desktop window, so you can
  // use another application while this keeps listening. A panel drawn inside
  const [pipOn, setPipOn] = useState(false);

  // Spoken "turn on camera" and "share my screen" arrive here. The live
  // session owns the video sources, and it is in this component, so the
  // command is carried the last step by an event rather than by reaching
  // across from the chat.
  useEffect(() => {
    const apply = (event) => {
      const { mode, on } = event.detail || {};
      const session = liveSessionRef.current;
      if (!session) return;
      if (on) session.startVision(mode);
      else session.stopVision();
    };
    window.addEventListener('smaran:vision', apply);
    return () => window.removeEventListener('smaran:vision', apply);
  }, []);

  // If the window was already pinned when this mounted - reopened while in
  // picture-in-picture - the class has to match. On closing, never leave sm-pip behind.
  useEffect(() => {
    if (!isOpen) {
      if (pipOn) setPipOn(false);
      document.documentElement.classList.remove('sm-pip', 'sm-pip-figure');
      return;
    }
    document.documentElement.classList.toggle('sm-pip', pipOn);
  }, [pipOn, isOpen]);

  // Scrolled to its newest line by the effect further down, once the line it
  // follows has been worked out.
  const captionRef = useRef(null);
  // A zero-width marker sitting exactly between the spoken and unspoken text,
  // so the scroll can find the voice without measuring characters.
  const spokenEdgeRef = useRef(null);

  // Whether there is a network at all. The core had no way to show this, so
  // with the connection gone it went on drawing a healthy cyan idle core while
  // nothing could be reached - the one indicator on this screen saying the
  // opposite of the truth.
  // A model downloaded on this phone answers when the internet is gone (ChatArea switches to it).
  const [hasOfflineModel, setHasOfflineModel] = useState(false);
  useEffect(() => {
    if (!isNativeApp()) return;
    import('../utils/phoneModels').then((m) => m.downloadedPhoneModels()).then((list) => setHasOfflineModel(list.length > 0)).catch(() => {});
  }, [isOpen]);
  const [online, setOnline] = useState(() => (
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  ));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Ending the call has to end the voice too. The red handset stopped the
  // live session and closed the screen but never stopped playback, so she went
  // on talking to a screen that was no longer there - and so did the X, the
  // back gesture, and every other way out. Done here, where all of them meet.
  useEffect(() => {
    if (!isOpen) stopSpeaking?.();
  }, [isOpen, stopSpeaking]);

  // The call screen already has a character on it. The desktop companion is
  // fixed to the window rather than to the page, so she stayed put and floated
  // over the call - on a phone, directly across the status line under Amarya.
  // Two characters on one screen was never intended; the companion stands down
  // while the call is up.
  useEffect(() => {
    document.documentElement.classList.toggle('sm-voice-open', isOpen);
    return () => document.documentElement.classList.remove('sm-voice-open');
  }, [isOpen]);

  /* Maximising the window is a way of saying "give me the whole thing back",
     and it was being ignored: the window grew and the page stayed in its
     pinned layout, so a full-screen window showed a picture-in-picture. The
     pinned size is 320 wide, so anything comfortably past it means the window
     has been pulled back out by hand, and the app should agree rather than
     wait to be told twice. */
  useEffect(() => {
    if (!pipOn) return undefined;
    const onResize = () => {
      if (isNativeApp()) {
        if (window.innerWidth >= 360 && window.innerHeight >= 520) {
          setPipOn(false);
          document.documentElement.classList.remove('sm-pip', 'sm-pip-figure');
        }
        return;
      }
      if (window.innerWidth > 520) {
        fetch(`${API_BASE}/api/window/pip`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ on: false }),
        }).catch(() => {});
        setPipOn(false);
        document.documentElement.classList.remove('sm-pip');
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pipOn]);

  const [micStatus, setMicStatus] = useState('idle');
  // Bumped by the "Try again" button so the microphone effect below runs
  // a second time. Nothing else reads it.
  const [micRetry, setMicRetry] = useState(0);
  // Set when Allow microphone had to send the person to Android Settings, so
  // coming back to the app tries again by itself instead of waiting for a tap.
  const sentToSettingsRef = useRef(false);

  /* Ask again; and when Android will not ask any more, go where the switch is.
     Android answers "denied" without showing anything once the prompt has
     been refused twice, so on a phone a plain retry could never succeed. */
  const allowMicrophone = async () => {
    setRecognizerStatus('idle');
    setRecognizerIssue('');
    setVoiceIssue('');
    setHeardNothing(false);
    nativeEndRunRef.current = 0;
    nativeSilenceRef.current = heardSpeech();
    if (voiceStateRef.current === 'error') {
      setVoiceState('listening');
      voiceStateRef.current = 'listening';
    }
    if (isNativeApp() && micStatus === 'denied') {
      if (await nativeSpeech.ensureMicrophone()) {
        setMicRetry((n) => n + 1);
        return;
      }
      sentToSettingsRef.current = await openAppSettings();
      return;
    }
    setMicRetry((n) => n + 1);
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const cameBack = () => {
      if (document.visibilityState !== 'visible') return;
      if (sentToSettingsRef.current) {
        sentToSettingsRef.current = false;
        setMicRetry((n) => n + 1);
        return;
      }
      // Leaving the app stops Android's recogniser ("Dictation stopped because
      // the app moved to the background"); back in the call, listen again
      // without making the person press Try again.
      if (micStatus !== 'denied' && !isMutedRef.current && !isSpeakingRef.current && voiceStateRef.current !== 'thinking' && (
        ['error', 'unavailable', 'no-speech', 'idle', 'stopped'].includes(recognizerStatusRef.current)
        || voiceStateRef.current === 'error'
        || (isNativeApp() && !nativeStopRef.current)
      )) {
        allowMicrophone();
      }
    };
    document.addEventListener('visibilitychange', cameBack);
    return () => document.removeEventListener('visibilitychange', cameBack);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, micStatus]);
  const [recognizerStatus, setRecognizerStatus] = useState('idle');
  const recognizerStatusRef = useRef('idle');
  recognizerStatusRef.current = recognizerStatus;
  const [recorderStatus, setRecorderStatus] = useState('idle');
  const [vadStatus, setVadStatus] = useState('idle');

  const [uploadStatus, setUploadStatus] = useState('idle');
  const [voiceIssue, setVoiceIssue] = useState('');
  /* Set when a turn ended with no words, cleared the moment anything is heard.
   *
   * Hearing nothing is an ordinary outcome of listening - the room was quiet,
   * or the words did not carry. It is not a fault, and it needs its own line
   * in the status bar, because the alternative was falling through to the
   * failure branch and telling somebody their microphone did not work when it
   * had just been recording them. */
  const [heardNothing, setHeardNothing] = useState(false);

  // Real-time streaming voice (Gemini Live). When active it replaces the
  // record-then-transcribe path with a continuous two-way audio stream, which
  // also works in the packaged desktop window where SpeechRecognition does not.
  const [liveAvailable, setLiveAvailable] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const liveActiveRef = useRef(false);
  useEffect(() => { liveActiveRef.current = liveActive; }, [liveActive]);
  const [liveState, setLiveState] = useState('idle');
  const liveSessionRef = useRef(null);
  const [speechBus, setSpeechBus] = useState(null);
  const [visionMode, setVisionMode] = useState('off');
  const visionPreviewRef = useRef(null);
  /* Vision outside a live session: the call's own camera, back or front.
     Each question asked while it is on is answered about what it shows
     (onSendVisionQuery). null = off, else the facingMode in use. */
  const [camFacing, setCamFacing] = useState(null);
  const camFacingRef = useRef(null);
  const [camStream, setCamStream] = useState(null);
  const camStreamRef = useRef(null);
  useEffect(() => { camFacingRef.current = camFacing; }, [camFacing]);
  useEffect(() => {
    if (!isOpen || !camFacing) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
      setCamStream(null);
      if (!isOpen) setCamFacing(null);
      return undefined;
    }
    let cancelled = false;
    navigator.mediaDevices?.getUserMedia?.({
      video: { facingMode: { ideal: camFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    }).then((stream) => {
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = stream;
      setCamStream(stream);
      // The computer's local vision model loads now, while the camera is
      // being pointed, not after the first question (21 s cold, on the
      // owner's PC). Nothing to load on a phone without the computer.
      if (!(isNativeApp() && !loadLink()?.url)) {
        fetchWithAuth(`${API_BASE}/api/studio/live-vision/warm`, { method: 'POST' }).catch(() => {});
      }
    }).catch((err) => {
      if (cancelled) return;
      setCamFacing(null);
      setVoiceIssue(err?.name === 'NotAllowedError'
        ? 'Camera permission is off. Allow the camera for SMARAN.AI to use Vision.'
        : `The camera could not start: ${err?.message || 'unavailable'}`);
    });
    return () => { cancelled = true; };
  }, [isOpen, camFacing]);
  useEffect(() => () => { camStreamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  // One frame from the preview, as base64 JPEG, for a question about it.
  const captureCameraFrame = useCallback(() => {
    const video = visionPreviewRef.current;
    if (!camStreamRef.current || !video || !video.videoWidth) return '';
    // 768px is plenty to read a label or a screen and is about half the
    // upload of 1024px, which on a phone's mobile data was seconds per question.
    const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75).split(',')[1] || '';
  }, []);
  // A question goes with a frame when the call's camera is on.
  const sendQuestion = useCallback(async (query) => {
    const frame = camFacingRef.current && onSendVisionQuery ? captureCameraFrame() : '';
    if (frame) return onSendVisionQuery(query, frame);
    return onSendQuery?.(query);
  }, [captureCameraFrame, onSendQuery, onSendVisionQuery]);
  useEffect(() => {
    const el = visionPreviewRef.current;
    if (!el) return;
    const stream = camStream || (visionMode !== 'off' ? liveSessionRef.current?.getVisionStream?.() : null);
    if (el.srcObject !== (stream || null)) {
      el.srcObject = stream || null;
      if (stream) el.play?.().catch(() => {});
    }
  }, [visionMode, liveActive, camStream, camFacing]);

  // Character choice is remembered. Gemini Live's reference voice is derived
  // from that character, so a stale device preference cannot change timbre.
  const [avatarId, setAvatarId] = useState(() => {
    const saved = localStorage.getItem('sm_avatar_id');
    // A character that no longer exists leaves the picker showing a blank and
    // the panel rendering nothing. Riyo and the companions (pet:...) were
    // removed, so anyone who had one selected is moved back to Myra.
    const known = saved === 'core'
      || MMD_CHARACTERS.some((c) => c.id === saved)
      || AVATAR_CHARACTERS.some((c) => c.id === saved);
    return known ? saved : 'anime-girl';
  });
  // Background ambience: always on while the call is open, soft, and ducked
  // while the assistant speaks so it never sits over words. There is no
  // switch for it any more (owner, 2026-12-09): the Vision button took its place.
  const ambienceRef = useRef(null);



  // The Store edition shows the Energy Core and nothing else. (A pet saved by
  // an earlier version used to be shown as a video character that does not
  // exist there, and the call screen crashed on opening.)
  const [showAvatar, setShowAvatar] = useState(() => localStorage.getItem('sm_show_avatar') !== 'false');

  // Start and switch the bed with the workspace and the chosen character.
  useEffect(() => {
    if (!isOpen) {
      ambienceRef.current?.stop();
      ambienceRef.current = null;
      return undefined;
    }
    if (!Ambience.isSupported()) return undefined;
    const profile = personaFor(showAvatar, avatarId);
    const ambience = ambienceRef.current || new Ambience();
    ambienceRef.current = ambience;
    ambience.start(profile);
    return undefined;
  }, [isOpen, showAvatar, avatarId]);

  // Tear the bed down when the workspace closes for good.
  useEffect(() => () => {
    ambienceRef.current?.stop();
    ambienceRef.current = null;
  }, []);

  // Duck under the assistant's own voice.
  useEffect(() => {
    ambienceRef.current?.duck(Boolean(isSpeakingAudio));
  }, [isSpeakingAudio]);
  useEffect(() => {
    localStorage.setItem('sm_avatar_id', avatarId);
    localStorage.setItem('sm_voice_persona', !showAvatar ? 'core' : avatarId === 'evelyn' ? 'amarya' : 'myra');
    localStorage.setItem('sm_voice_gender', showAvatar ? 'female' : 'male');

  }, [avatarId, showAvatar]);
  useEffect(() => { localStorage.setItem('sm_show_avatar', String(showAvatar)); }, [showAvatar]);
  const [recognizerIssue, setRecognizerIssue] = useState('');

  const recognitionRef = useRef(null);
  /* Set once the browser's speech service has proved unusable, so it is not
     tried again for the rest of the session. Without this the error handler
     restarted it half a second later, forever.

     True from the start in the packaged desktop window: WebView2 exposes
     webkitSpeechRecognition with nothing behind it, so trying it there only
     ever costs a failed attempt and the flicker that goes with it. */
  const speechServiceUnusableRef = useRef(isDesktopApp());

  /* Where the current conversation starts in the chat history. Captured each
     time the session opens, so nothing said before it can be mistaken for
     something said during it. */
  /* Set when starting a live call failed, so it is not retried on a loop. */
  const liveStartFailedRef = useRef(false);
  /* Whether the panel was open on the previous run, so "it just opened"
     can be told apart from "this effect ran again". */
  const wasOpenRef = useRef(false);
  const sessionHistoryBaseRef = useRef(0);
  useEffect(() => {
    if (isOpen) sessionHistoryBaseRef.current = chatHistory.length;
    // chatHistory is deliberately not a dependency: this records where the
    // session began, and must not move as the conversation grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  const micStreamRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const transcriptionInFlightRef = useRef(false);
  const autoSendInFlightRef = useRef(false);
  /* Why the recorded-audio fallback last produced nothing.
   *
   * '' when it has not run or it worked, 'unreachable' when there was no
   * transcription endpoint to talk to - which is the ordinary case for a phone
   * that has never been paired with a desktop - 'empty' when it ran and heard
   * nothing, and 'failed' when a server answered and refused.
   *
   * These are three different sentences to say to somebody, and they used to
   * be one. */
  const fallbackReasonRef = useRef('');
  const lastSpeechTimeRef = useRef(Date.now());
  const hasSpokenRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const voiceStateRef = useRef('idle');
  const isMutedRef = useRef(false);
  /* Floating (picture-in-picture): Android gives a floating app's speech
     recogniser silence, so this listened to nothing and restarted every five
     seconds - while holding the microphone the wake listener needed. While
     floating the call does not listen; "Hey SMARAN" brings it back full
     screen (SmaranVoiceService) and listening resumes. */
  const floatingRef = useRef(typeof document !== 'undefined'
    && document.documentElement.classList.contains('sm-pip'));
  /* Whether the call is still on screen, readable from callbacks that were
   * created once and outlive a close - the delayed restarts and the wait for a
   * final transcript both continue running after the screen has gone
   * otherwise. */
  const isOpenRef = useRef(isOpen);
  const transcriptRef = useRef('');
  const interimTranscriptRef = useRef('');
  const finalTranscriptRef = useRef('');
  const lastSentQueryRef = useRef({ text: '', at: 0 });
  const resumeListeningRef = useRef(() => {});
  const chatScrollRef = useRef(null);

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    interimTranscriptRef.current = interimTranscript;
  }, [interimTranscript]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatHistory, voiceAiResponse, interimTranscript, transcript]);

  // Sync latest AI response into conversation bubble stream
  useEffect(() => {
    if (voiceAiResponse) {
      setChatHistory((prev) => {
        if (prev.length === 0) {
          return [{ role: 'assistant', text: voiceAiResponse }];
        }
        const last = prev[prev.length - 1];
        if (last.role === 'assistant') {
          return [...prev.slice(0, -1), { role: 'assistant', text: voiceAiResponse }];
        }
        return [...prev, { role: 'assistant', text: voiceAiResponse }];
      });
      // The response text can arrive before audio generation starts. Let the
      // real audio onplay event move the HUD to `speaking`; otherwise a failed
      // autoplay/TTS request would leave the assistant stuck forever.
      if (voiceStateRef.current === 'thinking' && (!autoSpeakEnabled || !audioEnabled)) {
        setVoiceState('idle');
        voiceStateRef.current = 'idle';
        hasSpokenRef.current = false;
        resumeListeningRef.current();
      }
    }
    if (!voiceAiResponse || !autoSpeakEnabled || !audioEnabled) return undefined;
    const recoveryTimer = window.setTimeout(() => {
      if (voiceStateRef.current === 'thinking' && !isSpeakingRef.current && isOpen && !isMutedRef.current) {
        setVoiceState('idle');
        voiceStateRef.current = 'idle';
        resumeListeningRef.current();
      }
    }, 8000);
    return () => window.clearTimeout(recoveryTimer);
  }, [audioEnabled, autoSpeakEnabled, isOpen, voiceAiResponse]);

  // =========================================================================
  // CONTINUOUS HANDS-FREE VOICE RECOGNITION LOOP
  // =========================================================================
  /** The phone's own recogniser, when one is listening. */
  const nativeStopRef = useRef(null);
  const nativeRestartTimeoutRef = useRef(null);
  const nativeSessionCountRef = useRef(0);
  // How many native sessions in a row ended instantly having heard
  // nothing. Reset by the first word heard.
  const nativeEndRunRef = useRef(0);
  const nativeSilenceRef = useRef(heardSpeech());

  const stopRecognition = useCallback(() => {
    if (nativeRestartTimeoutRef.current) {
      clearTimeout(nativeRestartTimeoutRef.current);
      nativeRestartTimeoutRef.current = null;
    }
    if (nativeStopRef.current) {
      const end = nativeStopRef.current;
      nativeStopRef.current = null;
      if (typeof end.cancel === 'function') {
        try { end.cancel(); } catch {}
      } else {
        Promise.resolve(end()).catch(() => {});
      }
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch  {}
      recognitionRef.current = null;
    }
  }, []);

  const getRecognitionLang = (langCode) => {
    const map = {
      // Match Dictate's Indian-English locale and native bilingual recognition.
      en: 'en-IN',
      hi: 'hi-IN',
      gu: 'gu-IN',
      pa: 'pa-IN',
      mr: 'mr-IN',
      ta: 'ta-IN',
      te: 'te-IN',
      ml: 'ml-IN',
      kn: 'kn-IN',
      bn: 'bn-IN',
    };
    return map[langCode] || 'en-US';
  };

  const startFreshRecorder = useCallback(() => {
    if (isNativeApp()) return null;
    const stream = micStreamRef.current;
    if (!isOpen || isMutedRef.current || !stream) return null;
    if (!window.MediaRecorder) {
      setRecorderStatus('unavailable');
      return null;
    }
    if (!stream.getAudioTracks().some((track) => track.readyState === 'live')) {
      setRecorderStatus('error');
      setVoiceIssue('The granted microphone stream is no longer active.');
      return null;
    }
    if (mediaRecorderRef.current?.state === 'recording') {
      setRecorderStatus('recording');
      return mediaRecorderRef.current;
    }

    try {
      setRecorderStatus('starting');
      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data?.size > 0) audioChunksRef.current.push(event.data);
      };
      // Do not use a timeslice here. Stopping the recorder finalizes a complete,
      // decodable container for the local Whisper fallback.
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecorderStatus('recording');
      return recorder;
    } catch (error) {
      console.warn('Local voice recorder could not start:', error);
      setRecorderStatus('error');
      setVoiceIssue(`Audio recorder could not start: ${error?.message || 'unsupported recorder'}`);
      return null;
    }
  }, [isOpen]);

  const finalizeRecordedAudio = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return null;

    if (recorder.state !== 'inactive') {
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        recorder.addEventListener('stop', finish, { once: true });
        try {
          recorder.stop();
        } catch  {
          finish();
        }
        window.setTimeout(finish, 2000);
      });
    }

    if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
    setRecorderStatus('stopped');
    const chunks = audioChunksRef.current;
    audioChunksRef.current = [];
    if (!chunks.length) return null;
    const mimeType = recorder.mimeType || chunks[0]?.type || 'audio/webm';
    return new Blob(chunks, { type: mimeType });
  }, []);

  const startRecognition = useCallback(() => {
    if (!isOpen || isMutedRef.current || floatingRef.current) return;
    stopRecognition();

    /* There is no microphone on this origin. SpeechRecognition is still
       defined here, so every check below concludes it can listen - which is
       how this ended on "voice input unavailable" with a Try again button for
       something retrying cannot change. */
    if (micIsBlockedByOrigin()) {
      setRecognizerStatus('unavailable');
      setRecognizerIssue(MIC_BLOCKED_REASON);
      return;
    }

    // Android WebView repeatedly tears down its hosted SpeechRecognition
    // service, producing the audible mic on/off loop. Mobile already has the
    // local MediaRecorder + VAD + Whisper path below, which is more reliable.
    //
    // The desktop window is the same story and was not covered. WebView2
    // exposes webkitSpeechRecognition without any speech service behind it,
    // so it fails with 'network', the handler below restarted it half a
    // second later, and it failed again - a loop that took the microphone
    // with it. That is why a voice call went green and dropped straight away
    // and why nothing spoken ever reached the assistant. Once the service has
    // shown it cannot work, this session stops asking.
    /* Ask the phone itself.
     *
     * The branch below says speech is "transcribed locally" and on a phone
     * with no computer linked that was not true: it recorded, posted the audio
     * to a backend that is not there, got this app's own index.html back, and
     * the call sat on "waiting" having heard nothing. Android has its own
     * recogniser; it feeds the same transcript the rest of this screen reads,
     * so the silence watchdog and auto-send work unchanged.
     *
     * The recorder still runs alongside it - that is where the level meter and
     * the silence detection come from, not the words. */
    if (isNativeApp()) {
      const sessionId = ++nativeSessionCountRef.current;
      (async () => {
        if (!(await nativeSpeech.available())) {
          if (sessionId !== nativeSessionCountRef.current) return;
          setRecognizerStatus('unavailable');
          setRecognizerIssue('This phone has no speech recogniser available.');
          return;
        }
        if (sessionId !== nativeSessionCountRef.current || !isOpen || isMutedRef.current) return;
        const startedAt = Date.now();
        let heardAnything = false;
        try {
          const stopListening = await nativeSpeech.listen({
            language: getRecognitionLang(selectedLanguage),
            continuous: true,
            onText: (heard) => {
              if (sessionId !== nativeSessionCountRef.current) return;
              heardAnything = true;
              nativeEndRunRef.current = 0;
              nativeSilenceRef.current = heardSpeech();
              setTranscript(heard);
              transcriptRef.current = heard;
              hasSpokenRef.current = true;
              lastSpeechTimeRef.current = Date.now();
              if (voiceStateRef.current === 'idle' || voiceStateRef.current === 'vad-ready') {
                setVoiceState('listening');
                voiceStateRef.current = 'listening';
              }
            },
            /* Android stops listening on its own, and nothing was told.
             *
             * Android's recogniser ends a session after a pause - that is
             * its normal behaviour, not a fault. The plugin reports it,
             * and dictation acts on it; this passed no onEnd at all, so
             * the session died and the screen went on saying 'Listening'.
             * Nothing more was ever heard. Pausing mid-sentence was
             * enough to do it, which is why Speak on the phone looked
             * like it simply did not work.
             *
             * The Web Speech path below has restarted itself on 'end'
             * since the beginning. This is the same thing, for the
             * recogniser the phone actually uses. */
            onEnd: ({ reason, message } = {}) => {
              if (sessionId !== nativeSessionCountRef.current) return;
              nativeStopRef.current = null;
              if (reason === 'cancelled' || reason === 'manual') return;
              // ERROR_NO_MATCH means the recognizer did start (and may even
              // have seen microphone levels), but it did not produce words.
              // It is not a missing microphone or recognizer. Keep the
              // diagnosis honest and let the status card say that this turn
              // was not transcribed instead of "Voice input unavailable".
              if (reason === 'no-speech') {
                const step = nativeSilenceStep(nativeSilenceRef.current, Date.now(), {
                  visible: document.visibilityState === 'visible',
                  canListen: isOpen && !isMutedRef.current
                    && voiceStateRef.current !== 'thinking'
                    && voiceStateRef.current !== 'speaking',
                });
                nativeSilenceRef.current = step.state;
                if (step.action === 'restart') {
                  setHeardNothing(false);
                  setRecognizerStatus('active');
                  setRecognizerIssue('');
                  if (nativeRestartTimeoutRef.current) clearTimeout(nativeRestartTimeoutRef.current);
                  nativeRestartTimeoutRef.current = setTimeout(() => {
                    nativeRestartTimeoutRef.current = null;
                    if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
                      startRecognition();
                    }
                  }, step.delay);
                  return;
                }
                if (step.action === 'idle') {
                  // Hidden, muted or mid-answer: the visibility handler and
                  // the end of the answer start listening again.
                  setRecognizerStatus('idle');
                  return;
                }
                setHeardNothing(true);
                setRecognizerStatus('no-speech');
                setRecognizerIssue('Paused after a long silence to save battery — tap Try again to resume listening.');
                return;
              }
              if (message) {
                setRecognizerStatus('unavailable');
                setRecognizerIssue(message);
                return;
              }
              // A session that ends at once, having heard nothing, is a
              // recogniser that cannot run - usually Google's speech
              // service disabled or a missing language pack. Restarting
              // it forever would hold the microphone and drain the
              // battery to no purpose, which is the loop the Web Speech
              // path already had to learn its way out of.
              if (!heardAnything && Date.now() - startedAt < 1200) {
                nativeEndRunRef.current += 1;
              } else {
                nativeEndRunRef.current = 0;
              }
              if (nativeEndRunRef.current >= 3) {
                setRecognizerStatus('unavailable');
                setRecognizerIssue('This phone stops listening the moment it starts. '
                  + 'On most Android phones that is Google’s speech service '
                  + 'being disabled, or the language pack for this language '
                  + 'not being installed.');
                return;
              }
              const canListen = isOpen && !isMutedRef.current
                && voiceStateRef.current !== 'thinking'
                && voiceStateRef.current !== 'speaking';
              if (!canListen) {
                // Say what is true. Claiming 'active' while nothing is
                // listening is how this hid for so long.
                setRecognizerStatus('idle');
                return;
              }
              if (nativeRestartTimeoutRef.current) {
                clearTimeout(nativeRestartTimeoutRef.current);
              }
              nativeRestartTimeoutRef.current = setTimeout(() => {
                nativeRestartTimeoutRef.current = null;
                if (isOpen && !isMutedRef.current
                    && voiceStateRef.current !== 'thinking'
                    && voiceStateRef.current !== 'speaking') {
                  startRecognition();
                }
              }, 300);
            },
          });
          if (sessionId !== nativeSessionCountRef.current || !isOpen || isMutedRef.current) {
            if (typeof stopListening?.cancel === 'function') stopListening.cancel();
            return;
          }
          nativeStopRef.current = stopListening;
          setMicStatus('granted');
          setVoiceState('listening');
          voiceStateRef.current = 'listening';
          setRecognizerStatus('active');
          setRecognizerIssue('');
        } catch (error) {
          if (sessionId !== nativeSessionCountRef.current) return;
          const message = String(error?.message || '').toLowerCase();
          if (message.includes('no match')
              || message.includes("didn't understand")
              || message.includes('no speech')
              || message.includes('client side error')) {
            // A quiet test interval is an ordinary recognition outcome. The
            // native wrapper normally converts it into onEnd; keep this
            // guard for plugin versions that reject before that conversion.
            setRecognizerStatus('idle');
            setRecognizerIssue('No speech was heard; listening again.');
            if (isOpen && !isMutedRef.current
                && voiceStateRef.current !== 'thinking'
                && voiceStateRef.current !== 'speaking') {
              if (nativeRestartTimeoutRef.current) {
                clearTimeout(nativeRestartTimeoutRef.current);
              }
              nativeRestartTimeoutRef.current = setTimeout(() => {
                nativeRestartTimeoutRef.current = null;
                if (isOpen && !isMutedRef.current
                    && voiceStateRef.current !== 'thinking'
                    && voiceStateRef.current !== 'speaking') {
                  startRecognition();
                }
              }, 300);
            }
            return;
          }
          /* A refused microphone is its own state, not "unavailable".
             It fell through to here, left voiceState on 'permission', and
             the screen said "Waiting for microphone permission" for as long
             as the call stayed open - after the person had already answered.
             Nothing restarts from here: asking again in a loop would pop the
             prompt over and over, or, once Android stops showing it, spin. */
          if (message.includes('permission') || message.includes('refused')) {
            setMicStatus('denied');
            setRecognizerStatus('denied');
            setVoiceState('error');
            voiceStateRef.current = 'error';
            setRecognizerIssue('SMARAN.AI is not allowed to use the microphone. '
              + 'Tap Allow microphone - if Android no longer asks, it opens '
              + "this app's settings: turn Microphone on there and come back.");
            return;
          }
          setRecognizerStatus('unavailable');
          setRecognizerIssue(error?.message || 'The phone would not start listening.');
        }
      })();
      return;
    }

    if (isMobileVoiceDevice() || speechServiceUnusableRef.current) {
      setRecognizerStatus('local');
      setRecognizerIssue('Listening on this device; speech is transcribed locally.');
      startFreshRecorder();
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setRecognizerStatus('unavailable');
      setRecognizerIssue('Live recognition is unavailable; recorded audio will be transcribed locally instead.');
      return;
    }

    try {
      setRecognizerStatus('starting');
      setRecognizerIssue('');
      const recognition = new SpeechRecognition();
      recognition.lang = getRecognitionLang(selectedLanguage);
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setRecognizerStatus('active');
        setRecognizerIssue('');
        setVoiceIssue('');
        setHeardNothing(false);
        setVoiceState('listening');
        voiceStateRef.current = 'listening';
      };

      recognition.onresult = (event) => {
        if (voiceStateRef.current !== 'listening') return;

        let newFinalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            newFinalText += result[0].transcript + ' ';
          } else {
            interimText += result[0].transcript;
          }
        }
        if (newFinalText.trim()) {
          finalTranscriptRef.current = `${finalTranscriptRef.current} ${newFinalText}`.trim();
        }
        const finalText = finalTranscriptRef.current;
        interimText = interimText.trim();

        if (finalText || interimText) {
          setVadStatus('speech-detected');
          // Something was heard, so the previous turn's "I did not catch that"
          // has stopped being true and must stop being displayed.
          setHeardNothing(false);
          hasSpokenRef.current = true;
          lastSpeechTimeRef.current = Date.now();
        }

        setTranscript(finalText);
        transcriptRef.current = finalText;
        setInterimTranscript(interimText);
        interimTranscriptRef.current = interimText;
      };

      recognition.onerror = (e) => {
        if (e.error === 'aborted') {
          setRecognizerStatus('stopped');
          return;
        }
        if (e.error === 'no-speech') {
          setRecognizerStatus('active');
          if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
            setTimeout(() => {
              if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
                startRecognition();
              }
            }, isMobileVoiceDevice() ? 900 : 300);
          }
          return;
        }
        // These three mean the hosted speech service is unusable, not that
        // the microphone is. Retrying only produced the same failure again.
        // 'service-not-allowed' was being reported as a denied microphone,
        // which sent people to check a permission that was already granted.
        if (['network', 'service-not-allowed', 'language-not-supported'].includes(e.error)) {
          speechServiceUnusableRef.current = true;
          setRecognizerStatus('local');
          setRecognizerIssue('Listening on this device; speech is transcribed locally.');
          startFreshRecorder();
          return;
        }

        const permissionError = e.error === 'not-allowed';
        setRecognizerStatus(permissionError ? 'denied' : 'error');
        setRecognizerIssue(permissionError
          ? 'Microphone permission was denied. Allow it, then try again.'
          : `Speech recognition error: ${e.error || 'unknown error'}.`);
        if (permissionError && mediaRecorderRef.current?.state !== 'recording') {
          setVoiceState('error');
          voiceStateRef.current = 'error';
        }
        if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
          setTimeout(() => {
            if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
              startRecognition();
            }
          }, isMobileVoiceDevice() ? 1000 : 500);
        }
      };

      recognition.onend = () => {
        // onerror fires first and onend follows it, so without this the
        // restart it just decided against happened anyway.
        if (speechServiceUnusableRef.current) return;
        setRecognizerStatus((current) => current === 'denied' || current === 'error' ? current : 'active');
        if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
          setTimeout(() => {
            if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') {
              startRecognition();
            }
          }, isMobileVoiceDevice() ? 900 : 250);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (error) {
      setRecognizerStatus('error');
      setRecognizerIssue(`Speech recognition could not start: ${error?.message || 'unknown error'}.`);
      setTimeout(() => {
        if (isOpen && !isMutedRef.current && voiceStateRef.current !== 'thinking' && voiceStateRef.current !== 'speaking') startRecognition();
      }, 500);
    }
  }, [isOpen, selectedLanguage, stopRecognition, startFreshRecorder]);

  resumeListeningRef.current = () => {
    // The live stream owns the microphone while it is running. Taking it here
    // is what made "Start talking" end the moment it began: the session
    // closed, this grabbed the device, the session restarted, could not get
    // the device, errored, and closed again.
    if (liveActiveRef.current || liveSessionRef.current) return;
    setUploadStatus('idle');
    const vadReady = Boolean(analyserRef.current && audioContextRef.current?.state !== 'closed');
    setVadStatus(vadReady ? 'ready' : 'unavailable');
    setVoiceState(vadReady ? 'vad-ready' : 'idle');
    voiceStateRef.current = vadReady ? 'vad-ready' : 'idle';
    startFreshRecorder();
    startRecognition();
  };

  // When AI finishes speaking -> automatically restart listening loop for perpetual conversation
  const wasSpeakingRef = useRef(false);
  useEffect(() => {
    const previouslySpeaking = wasSpeakingRef.current;
    wasSpeakingRef.current = isSpeakingAudio;
    isSpeakingRef.current = isSpeakingAudio;
    if (isSpeakingAudio) {
      setVoiceState('speaking');
      voiceStateRef.current = 'speaking';
      stopRecognition();
      finalizeRecordedAudio().catch(() => {});
    } else if (previouslySpeaking || voiceStateRef.current === 'speaking') {
      setVoiceState('idle');
      voiceStateRef.current = 'idle';
      hasSpokenRef.current = false;
      setTranscript('');
      setInterimTranscript('');
      transcriptRef.current = '';
      interimTranscriptRef.current = '';
      setTimeout(() => {
        if (isOpen && !isMutedRef.current) {
          startFreshRecorder();
          startRecognition();
        }
      }, 150);
    }
  }, [isSpeakingAudio, isOpen, finalizeRecordedAudio, startFreshRecorder, startRecognition, stopRecognition]);

  useEffect(() => {
    if (!isNativeApp()) return undefined;
    const onPip = (event) => {
      const floating = Boolean(event?.detail?.floating);
      floatingRef.current = floating;
      setPipOn(floating);
      if (floating) {
        stopRecognition();
      } else if (isOpen && !isMutedRef.current && !isSpeakingRef.current) {
        setTimeout(() => {
          if (!floatingRef.current) {
            startFreshRecorder();
            startRecognition();
          }
        }, 300);
      }
    };
    window.addEventListener('smaran:pip', onPip);
    return () => window.removeEventListener('smaran:pip', onPip);
  }, [isOpen, startFreshRecorder, startRecognition, stopRecognition]);

  // Backend Audio Transcription Fallback (Whisper)
  const transcribeBackendAudio = useCallback(async () => {
    if (transcriptionInFlightRef.current) return '';
    if (isNativeApp() && noBackend()) {
      fallbackReasonRef.current = 'unreachable';
      setUploadStatus('unavailable');
      return '';
    }
    transcriptionInFlightRef.current = true;
    try {
      const audioBlob = await finalizeRecordedAudio();
      if (!audioBlob) return '';
      if (audioBlob.size < 400) return '';

      setUploadStatus('uploading');
      setVoiceState('uploading');
      voiceStateRef.current = 'uploading';
      setVoiceIssue('');

      const formData = new FormData();
      const extension = audioBlob.type.includes('mp4') ? 'm4a' : audioBlob.type.includes('ogg') ? 'ogg' : 'webm';
      formData.append('file', audioBlob, `voice_query.${extension}`);
      // Detect speech independently of the desired reply language.
      formData.append('language', 'auto');
      // A spoken turn: greedy decoding and no second VAD pass. Several times
      // quicker than the finished-recording settings, and a conversation
      // turn is short enough that beam search buys almost nothing.
      formData.append('live', '1');
      formData.append('request_id', window.crypto?.randomUUID?.() || `${Date.now()}`);
      const res = await fetch(`${API_BASE}/api/voice/transcribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (res.ok) {
        const data = await res.json();
        const backendTranscript = (data?.transcript || '').trim();
        setUploadStatus(backendTranscript ? 'complete' : 'empty');
        fallbackReasonRef.current = backendTranscript ? '' : 'empty';
        return backendTranscript;
      }
      // A phone that was never paired serves the app shell and nothing else,
      // so the transcription route is simply not there. That is a missing
      // option, not a broken microphone.
      const httpReason = classifyTranscriptionFailure(null, res.status);
      if (httpReason === 'unreachable') {
        fallbackReasonRef.current = 'unreachable';
        setUploadStatus('unavailable');
        return '';
      }
      throw new Error(`Local transcription returned HTTP ${res.status}`);
    } catch (error) {
      console.warn('Local voice transcription failed:', error);
      // fetch rejects rather than resolving when there is nothing listening,
      // which is what happens on a standalone phone with no desktop paired.
      const unreachable = classifyTranscriptionFailure(error) === 'unreachable';
      fallbackReasonRef.current = unreachable ? 'unreachable' : 'failed';
      setUploadStatus(unreachable ? 'unavailable' : 'error');
      if (!unreachable) {
        setVoiceIssue(`Recorded-audio transcription failed: ${error?.message || 'transcription service refused the request'}`);
      }
      return '';
    } finally {
      transcriptionInFlightRef.current = false;
    }
  }, [API_BASE, finalizeRecordedAudio, selectedLanguage, token]);

  /* How long to wait for a final result once the audio has gone quiet.
   *
   * The watchdog has already waited 850 ms, so this is on top of that. It is
   * an upper bound and is usually not reached: the recogniser commits as soon
   * as it is sure, and this returns the moment it does. */
  const FINAL_TRANSCRIPT_GRACE_MS = 320;

  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);

  const waitForFinalTranscript = useCallback(async () => {
    const deadline = Date.now() + FINAL_TRANSCRIPT_GRACE_MS;
    const quietSince = lastSpeechTimeRef.current;
    for (;;) {
      // The precedence lives in pollFinalTranscript, where it is unit tested.
      const decision = pollFinalTranscript({
        finalText: transcriptRef.current,
        lastSpeechAt: lastSpeechTimeRef.current,
        quietSince,
        muted: isMutedRef.current,
        open: isOpenRef.current,
        expired: Date.now() >= deadline,
      });
      if (decision !== 'wait') return decision;
      await new Promise((resolve) => { window.setTimeout(resolve, 60); });
    }
  }, []);

  // Trigger send when user stops talking (0.85s silence detected)
  const triggerAutoSend = useCallback(async () => {
    // The live session owns the conversation when it is running. Without
    // this the old record-transcribe-send path fired as well, so one spoken
    // sentence went down two routes at once: the slow one answered second
    // and overwrote the live reply, and consecutive sentences ran together.
    if (liveActiveRef.current) return;
    if (autoSendInFlightRef.current || voiceStateRef.current === 'thinking' || voiceStateRef.current === 'speaking' || isMutedRef.current) return;
    autoSendInFlightRef.current = true;

    try {
      fallbackReasonRef.current = '';
      let finalQuery = (transcriptRef.current || '').trim();

      /* Give the recogniser its last word before committing the turn.
       *
       * The silence watchdog fires 850 ms after the audio stops. Android's
       * recogniser commits its final result some hundreds of milliseconds
       * after that, so at the moment this ran there was often only interim
       * text - and taking it sent half a sentence and discarded the rest when
       * it arrived. That is the "it cuts my sentences" report.
       *
       * Waiting is bounded, and the interim is still used if nothing final
       * turns up: losing the tail of a sentence is bad, losing the whole turn
       * is worse.
       *
       * If the user simply started talking again, the pause was inside a
       * sentence rather than the end of one, and there is nothing to send. */
      if (!finalQuery && (interimTranscriptRef.current || '').trim()) {
        const outcome = await waitForFinalTranscript();
        // Resumed speech is mid-sentence; a closed or muted call has nobody to
        // answer. Neither is a turn.
        if (outcome === 'resumed' || outcome === 'cancelled') return;
        finalQuery = (transcriptRef.current || interimTranscriptRef.current || '').trim();
      }

      if (!finalQuery) {
        if (!isNativeApp()) {
          const backendText = await transcribeBackendAudio();
          if (backendText) finalQuery = backendText.trim();
        }
      } else {
        // Native SpeechRecognition already supplied the text. Discard its parallel
        // recording so a later fallback cannot repeat an older utterance.
        await finalizeRecordedAudio();
      }

      if (!finalQuery || finalQuery.length < 2) {
        // Say so. This reset the state and went back to listening
        // without a word, which is indistinguishable from the app
        // having ignored you - and it is the likeliest outcome when the
        // recogniser is running against a language it does not have.
        const nothingHeard = selectedLanguage === 'hi'
          ? 'मैंने कुछ सुना नहीं। थोड़ा पास आकर दोबारा कहिए।'
          : 'I did not catch that. Say it again, a little closer to the microphone.';
        setVoiceIssue(nothingHeard);
        setHeardNothing(true);
        setChatHistory((prev) => [...prev, { role: 'assistant', text: nothingHeard }]);
        const willSpeak = Boolean(autoSpeakEnabled && audioEnabled && speakText);
        if (willSpeak) {
          setVoiceState('speaking');
          voiceStateRef.current = 'speaking';
          speakText(nothingHeard, selectedLanguage);
        }
        hasSpokenRef.current = false;

        /* Go back to listening, unconditionally.
         *
         * This used to be guarded by `voiceStateRef.current !== 'error'`, and
         * the fallback above set exactly that state whenever it could not
         * reach a transcription endpoint. On a phone with no paired desktop
         * that is every turn, so the first silence put Speak into an error it
         * could never leave: the reset was skipped, the state stayed 'error',
         * and every following turn skipped the reset too.
         *
         * Nothing above this line is a reason not to keep listening. A real
         * fault - a denied microphone, a recogniser that will not start - is
         * carried by micStatus and recognizerStatus, which are not touched
         * here and still stop the call on their own.
         */
        const vadReady = Boolean(analyserRef.current && audioContextRef.current?.state !== 'closed');
        if (!willSpeak) {
          setVoiceState(vadReady ? 'vad-ready' : 'idle');
          voiceStateRef.current = vadReady ? 'vad-ready' : 'idle';
        }
        setVadStatus(vadReady ? 'ready' : 'unavailable');
        // An upload that failed on the way to this point has been accounted
        // for; leaving it set would keep the failure branch lit afterwards.
        setUploadStatus((previous) => (previous === 'error' ? 'idle' : previous));
        startFreshRecorder();
        if (!willSpeak) {
          startRecognition();
        }
        return;
      }

      const normalizedQuery = finalQuery.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
      const now = Date.now();
      if (lastSentQueryRef.current.text === normalizedQuery && now - lastSentQueryRef.current.at < 12000) {
        // Shown, not spoken. Repeating a sentence usually means the
        // first one was not heard, and answering that with a spoken
        // complaint every time would be worse than the silence - but
        // the silence itself read as the app being broken.
        setVoiceIssue(selectedLanguage === 'hi'
          ? 'यही बात अभी-अभी पूछी गई थी, इसलिए दोबारा नहीं भेजी।'
          : 'That was the same as the last question, so it was not sent again.');
        hasSpokenRef.current = false;
        finalTranscriptRef.current = '';
        startFreshRecorder();
        return;
      }
      lastSentQueryRef.current = { text: normalizedQuery, at: now };

      // Add user message to conversation list
      setChatHistory((prev) => [...prev, { role: 'user', text: finalQuery }]);
      setUploadStatus('idle');
      setVoiceState('thinking');
      voiceStateRef.current = 'thinking';
      hasSpokenRef.current = false;

      setTranscript('');
      setInterimTranscript('');
      transcriptRef.current = '';
      interimTranscriptRef.current = '';
      finalTranscriptRef.current = '';
      stopRecognition();

      await sendQuestion(finalQuery);
    } catch (error) {
      console.warn('Voice query failed:', error);
      setVoiceIssue(`Voice query failed: ${error?.message || 'model request unavailable'}`);
      setVoiceState('error');
      voiceStateRef.current = 'error';
      startFreshRecorder();
      startRecognition();
    } finally {
      autoSendInFlightRef.current = false;
    }
  }, [audioEnabled, autoSpeakEnabled, finalizeRecordedAudio, sendQuestion, selectedLanguage,
      speakText, startFreshRecorder, startRecognition, stopRecognition, transcribeBackendAudio,
      waitForFinalTranscript]);

  // Silence watchdog. The window is not fixed: it starts at 850 ms for a short
  // reply and stretches toward two seconds once enough has been said that this
  // is plainly dictation, whose sentences have longer gaps between them. The
  // rule lives in silenceWindowMs, where it is unit tested.
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      if (['listening', 'capturing', 'vad-ready'].includes(voiceStateRef.current) && hasSpokenRef.current && !isMutedRef.current) {
        const elapsed = Date.now() - lastSpeechTimeRef.current;
        const spoken = (transcriptRef.current || interimTranscriptRef.current || '').length;
        if (elapsed > silenceWindowMs({ spokenChars: spoken })) {
          triggerAutoSend();
        }
      }
    }, 120);

    return () => clearInterval(interval);
  }, [isOpen, triggerAutoSend]);

  // Setup Microphone & AudioContext metering
  useEffect(() => {
    if (!isOpen) return;
    // The live stream owns the microphone when it is running. Letting the
    // turn-based recorder start as well made both compete for the device, and
    // the slow upload-and-transcribe path answered instead of the live one.
    if (liveActive || liveAvailable) {
      // Clear any half-finished request from a previous pass. Without this the
      // status stayed on 'requesting' forever: the first run asked for the
      // microphone, liveAvailable resolved while that prompt was open, and the
      // re-run bailed out here leaving the old status stranded on screen even
      // though permission had in fact been granted.
      setMicStatus((current) => (current === 'requesting' ? 'idle' : current));
      setVoiceState((current) => (current === 'permission' ? 'idle' : current));
      if (voiceStateRef.current === 'permission') voiceStateRef.current = 'idle';
      return;
    }
    let isMounted = true;

    const initMicrophone = async () => {
      try {
        setMicStatus('requesting');
        setRecognizerStatus('idle');
        setRecorderStatus('idle');
        setVadStatus('idle');
        setUploadStatus('idle');
        setVoiceIssue('');
        setHeardNothing(false);
        setRecognizerIssue('');
        setVoiceState('permission');
        voiceStateRef.current = 'permission';

        // Android's recognizer owns microphone capture. Opening a WebView
        // recorder at the same time can silence the recognizer on devices
        // that do not share input streams. Native text events drive the
        // existing silence watchdog; a second recorder is unnecessary here.
        if (isNativeApp()) {
          setMicStatus('idle');
          startRecognition();
          return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
          // Capacitor can expose no WebView media device on a particular
          // Android/WebView build even though Android's native recogniser is
          // available and RECORD_AUDIO is granted.  Do not turn that WebView
          // limitation into “Voice input unavailable”; start the native path
          // directly and let it report its own service/permission result.
          if (isNativeApp()) {
            setMicStatus('idle');
            setVoiceIssue('WebView microphone capture is unavailable; using Android speech input.');
            startRecognition();
            return;
          }
          setMicStatus('unavailable');
          setVoiceIssue('This browser does not expose microphone capture to the application.');
          setVoiceState('error');
          voiceStateRef.current = 'error';
          return;
        }

        if (micStreamRef.current) {
          try { micStreamRef.current.getTracks().forEach((t) => t.stop()); } catch  {}
        }
        if (audioContextRef.current) {
          try { audioContextRef.current.close(); } catch  {}
        }

        const stream = await openMicrophone({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });

        if (!isMounted) {
          stream.getTracks().forEach((t) => t.stop());
          // Permission was granted; do not leave the label claiming otherwise.
          setMicStatus((current) => (current === 'requesting' ? 'idle' : current));
          return;
        }
        micStreamRef.current = stream;
        setMicStatus('granted');

        startFreshRecorder();

        try {
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          // 2048 samples (about 43 ms) of waveform per frame: long enough
          // for a steady loudness reading, short enough to see word gaps.
          analyser.fftSize = 2048;
          source.connect(analyser);
          analyserRef.current = analyser;
          setVadStatus('ready');
          setVoiceState('vad-ready');
          voiceStateRef.current = 'vad-ready';

          const samples = new Float32Array(analyser.fftSize);
          // A new microphone session is a new room: measure it again rather
          // than trusting a baseline from somewhere the person no longer is.
          // The rule, and why it is in decibels, is in createSpeechGate.
          const gate = createSpeechGate();
          const updateVolume = () => {
            if (!isMounted) return;
            analyser.getFloatTimeDomainData(samples);
            const db = levelDb(samples);
            // -70 dB (silence) to -10 dB (shouting) across the meter.
            setMicVolume(Math.max(0, Math.min(100, Math.round((db + 70) * 1.67))));
            // Always run local volume/silence detection. Chromium-derived
            // browsers may expose SpeechRecognition while its hosted service is
            // unavailable; in that case this path still sends recorded audio to
            // the bundled local faster-whisper endpoint.
            //
            // The room is measured whatever is happening; after that, only
            // while listening, so the assistant's own reply is never taken
            // for the room or for the person.
            const listening = ['listening', 'capturing', 'vad-ready'].includes(voiceStateRef.current) && !isMutedRef.current;
            if ((gate.floor === null || listening) && gate.feed(db, Date.now()) && listening) {
              if (!hasSpokenRef.current) {
                setVadStatus('speech-detected');
                setHeardNothing(false);
                if (voiceStateRef.current !== 'listening') {
                  setVoiceState('capturing');
                  voiceStateRef.current = 'capturing';
                }
              }
              hasSpokenRef.current = true;
              lastSpeechTimeRef.current = Date.now();
            }
            requestAnimationFrame(updateVolume);
          };
          updateVolume();
        } catch (error) {
          setVadStatus('unavailable');
          setVoiceIssue(`Audio level detection is unavailable: ${error?.message || 'AudioContext could not start'}`);
        }

        startRecognition();
      } catch (error) {
        if (!isMounted) return;
        const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
        setMicStatus(denied ? 'denied' : 'error');
        setRecorderStatus('idle');
        setVadStatus('idle');

        /* On a phone, this failure does not mean voice input is gone.
         *
         * startRecognition() is the last line of the try above, so
         * anything that threw before it - getUserMedia, the recorder,
         * the audio context - meant it never ran. On Android that is the
         * one path that would have worked: the phone's own recogniser
         * captures its own audio and never touches getUserMedia. The
         * screen then said "Voice input unavailable", which was true only
         * because the app had stopped trying.
         *
         * What is actually lost here is the level meter and the silence
         * detection, both of which come from the audio graph. Listening
         * does not depend on them. */
        // Capacitor's WebView can reject getUserMedia even when Android has
        // granted RECORD_AUDIO (the WebView origin is not the Android app
        // origin).  That failure only removes the level meter/recorder; it
        // must never stop us from asking Android's SpeechRecognizer, which
        // owns its microphone permission separately.
        if (isNativeApp()) {
          setVoiceIssue(`The audio meter could not start (${error?.name || 'error'}: `
            + `${error?.message || 'no detail'}), so this phone's own recogniser is `
            + 'being used instead.');
          startRecognition();
          return;
        }

        setRecognizerStatus('idle');
        // The name as well as the message. "Microphone initialization
        // failed" on its own is the same sentence for a missing device, a
        // busy device and a WebView that refused, and a screenshot of it
        // tells nobody which.
        setVoiceIssue(denied
          ? 'Microphone permission was denied. Allow microphone access to use voice input.'
          : `Microphone initialization failed - ${error?.name || 'Error'}: `
            + `${error?.message || 'no input device available'}`);
        setVoiceState('error');
        voiceStateRef.current = 'error';
      }
    };

    initMicrophone();

    return () => {
      isMounted = false;
      stopRecognition();
      if (micStreamRef.current) {
        try { micStreamRef.current.getTracks().forEach((t) => t.stop()); } catch  {}
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch  {}
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch  {}
      }
      setRecorderStatus('stopped');
      setRecognizerStatus('stopped');
      setVadStatus('idle');
    };
  }, [isOpen, liveActive, liveAvailable, startFreshRecorder, startRecognition, stopRecognition, micRetry]);

  const handleManualTextSubmit = async (e) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    const query = textInput.trim();
    setTextInput('');
    setChatHistory((prev) => [...prev, { role: 'user', text: query }]);
    setVoiceState('thinking');
    voiceStateRef.current = 'thinking';
    if (liveActiveRef.current && liveSessionRef.current) {
      liveSessionRef.current.sendText(query);
      return;
    }
    stopSpeaking();
    stopRecognition();

    try {
      await sendQuestion(query);
    } catch (error) {
      setVoiceIssue(`Typed voice-session request failed: ${error?.message || 'model request unavailable'}`);
      setVoiceState('error');
      voiceStateRef.current = 'error';
    }
  };

  // Is a real-time voice key configured on this install?
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/voice/live/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        // A configured key is not consent to replace local speech with a
        // metered service. Only an explicit saved Gemini choice enables it.
        if (!cancelled) setLiveAvailable(Boolean(data?.available)
          && localStorage.getItem('sm_voice_engine') === 'gemini');
      } catch  {
        /* leave real-time voice switched off */
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, API_BASE, token, micRetry]);

  // Set when the person hangs up, cleared when the panel is opened again.
   // Without it there is no way to tell "no session yet" from "deliberately
   // ended", and the auto-start effect cannot respect the difference.
  const endedByUserRef = useRef(false);

  // Which source to share is asked once, from the one Vision button.
  const [visionMenuOpen, setVisionMenuOpen] = useState(false);

  // Which engine serves a live call. Remembered, because someone running
  // without a key wants local every time, not once.
  // Preserve the local choice; reference-voice matching must not silently
  // migrate an installation to a paid service. Chosen in Settings -> Voice
  // ("Voice in calls") and read again each time the call opens, so a change
  // there applies to the next call without restarting the app.
  const readEngine = () => (localStorage.getItem('sm_voice_engine') === 'gemini' ? 'gemini' : 'local');
  const [voiceEngine, setVoiceEngine] = useState(readEngine);
  useEffect(() => { if (isOpen) setVoiceEngine(readEngine()); }, [isOpen]);
  useEffect(() => { localStorage.setItem('sm_voice_engine', voiceEngine); }, [voiceEngine]);

  useEffect(() => {
    if (!liveActive) { setCallSeconds(0); return undefined; }
    setCallSeconds(0);
    const started = Date.now();
    const timer = setInterval(
      () => setCallSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [liveActive]);

  const stopLiveSession = useCallback(async () => {
    const session = liveSessionRef.current;
    liveSessionRef.current = null;
    endedByUserRef.current = true;
    // Silence her first. Hanging up released the microphone but left the
    // reply already in flight still playing, so she kept talking after the
    // call had visibly ended. This runs before anything else so the voice
    // stops on the same click rather than after the teardown.
    stopSpeaking?.();
    setLiveActive(false);
    setLiveState('idle');
    // Clear what was being said as well as the flags. Without this the
    // last utterance stayed on screen after the session ended, and was
    // still sitting there when the next one started.
    setTranscript('');
    setInterimTranscript('');
    transcriptRef.current = '';
    interimTranscriptRef.current = '';
    finalTranscriptRef.current = '';
    if (session) await session.stop();
  }, [stopSpeaking]);

  const startLiveSession = useCallback(async () => {
    // The turn-based recogniser and the live stream must not hold the
    // microphone at the same time.
    stopRecognition();
    try { await finalizeRecordedAudio(); } catch  { /* nothing recorded */ }
    if (micStreamRef.current) {
      try { micStreamRef.current.getTracks().forEach((t) => t.stop()); } catch  {}
      micStreamRef.current = null;
    }

    setRecognizerStatus('idle');
    setRecorderStatus('idle');
    setVadStatus('idle');
    setUploadStatus('idle');

    const session = new LiveVoiceSession({
      engine: voiceEngine,
      onStateChange: (state) => {
        setLiveState(state);
        if (state === 'connecting') {
          setVoiceState('connecting');
          voiceStateRef.current = 'connecting';
        } else if (state === 'thinking') {
          setVoiceState('thinking');
          voiceStateRef.current = 'thinking';
        } else if (state === 'speaking') {
          setVoiceState('speaking');
          voiceStateRef.current = 'speaking';
        } else if (state === 'listening') {
          setVoiceState(isMutedRef.current ? 'muted' : 'listening');
          voiceStateRef.current = isMutedRef.current ? 'muted' : 'listening';
        } else if (state === 'closed' || state === 'error') {
          liveSessionRef.current = null;
          setLiveActive(false);
          setVoiceState('idle');
          voiceStateRef.current = 'idle';
          window.setTimeout(() => resumeListeningRef.current(), 250);
        }
      },
      onLevel: (level) => setMicVolume(level),
      onUserTranscript: (heard) => {
        const piece = String(heard || '').trim();
        if (!piece) return;
        setHeardNothing(false);
        setVadStatus('speech-detected');
        const combined = transcriptRef.current
          ? `${transcriptRef.current.trim()} ${piece}`
          : piece;
        transcriptRef.current = combined;
        setTranscript(combined);
      },
      onText: (text) => {
        const pendingUser = transcriptRef.current.trim();
        if (pendingUser) {
          transcriptRef.current = '';
          setTranscript('');
        }
        setChatHistory((prev) => {
          const next = pendingUser ? [...prev, { role: 'user', text: pendingUser }] : prev;
          const last = next[next.length - 1];
          if (last && last.role === 'assistant' && last.streaming) {
            return [...next.slice(0, -1), { ...last, text: last.text + text }];
          }
          return [...next, { role: 'assistant', text, streaming: true }];
        });
      },
      onTurnComplete: () => {
        transcriptRef.current = '';
        setTranscript('');
        setVadStatus('ready');
        setChatHistory((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === 'assistant' && last.streaming) {
            return [...prev.slice(0, -1), { ...last, streaming: false }];
          }
          return prev;
        });
      },
      onError: (message) => {
        setVoiceIssue(message);
        setLiveState('error');
        liveSessionRef.current = null;
        setLiveActive(false);
        window.setTimeout(() => resumeListeningRef.current(), 250);
      },
      onSpeechBus: (busNode, busContext) => setSpeechBus({ node: busNode, context: busContext }),
      // Gemini asked for one of SMARAN's own controls: ChatArea does it (and
      // asks on screen before a delete).
      onUiAction: (payload) => window.dispatchEvent(new CustomEvent('smaran:live-control', { detail: payload })),
      // A step of a task Gemini is doing on the computer, shown in the call.
      onActionStep: (payload) => {
        if (!payload?.label) return;
        setChatHistory((prev) => [...prev, {
          role: 'assistant', text: `${payload.ok === false ? '✗' : '✓'} ${payload.label}`, streaming: false,
        }]);
      },
      onVisionChange: (mode) => setVisionMode(mode),
    });

    liveSessionRef.current = session;
    setLiveActive(true);
    setLiveState('connecting');
    setVoiceState('connecting');
    voiceStateRef.current = 'connecting';
    setMicStatus('granted');
    setVoiceIssue('');
    liveStartFailedRef.current = false;
    const persona = personaFor(showAvatar, avatarId);
    const started = await session.start({
      apiBase: API_BASE,
      // Use the same explicit reply language as the input bar.
      language: selectedLanguage,
      // Keep the reference timbre fixed: Aoede for Myra/Amarya and Orus for
      // Energy Core. The server enforces the same mapping for untrusted calls.
      voice: liveVoiceForPersona(persona),
      gender: persona === 'core' ? 'male' : 'female',
      // Which character is on screen decides how the voice is directed:
      // pitch, pacing and manner differ per persona, not just the timbre.
      persona,
    });
    if (!started) {
      liveStartFailedRef.current = true;
      await stopLiveSession();
    }
  }, [API_BASE, selectedLanguage, finalizeRecordedAudio, stopRecognition, stopLiveSession, showAvatar, avatarId, voiceEngine]);

  const previousReplyLanguage = useRef(selectedLanguage);
  useEffect(() => {
    if (previousReplyLanguage.current === selectedLanguage) return;
    previousReplyLanguage.current = selectedLanguage;
    if (!isOpen || !liveSessionRef.current) return;
    let cancelled = false;
    (async () => {
      await stopLiveSession();
      if (cancelled) return;
      endedByUserRef.current = false;
      liveStartFailedRef.current = false;
      await startLiveSession();
    })();
    return () => { cancelled = true; };
  }, [selectedLanguage, isOpen, stopLiveSession, startLiveSession]);

  // Always release the microphone and socket when the panel closes.
  useEffect(() => {
    if (!isOpen && liveSessionRef.current) stopLiveSession();
    // Only when the panel actually opens - not every time this effect runs.
    // stopLiveSession is a dependency and is rebuilt when hanging up, so this
    // re-ran immediately after a hang-up and cleared the very flag that
    // records the hang-up. The auto-start effect then started the call again,
    // which is why pressing the red button appeared to do nothing at all.
    if (isOpen && !wasOpenRef.current) {
      endedByUserRef.current = false;
      liveStartFailedRef.current = false;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, stopLiveSession]);

  // Opening the panel starts the conversation. Requiring a second click on
  // "Go Live" before the assistant would listen made it feel switched off.
  useEffect(() => {
    if (!isOpen || !liveAvailable || liveSessionRef.current) return;
    // Only until the person hangs up. This effect re-runs whenever
    // startLiveSession is rebuilt - which happens on a character, language or
    // voice change - so ending a call and then changing any of those started
    // it again on its own, and the red button appeared to do nothing.
    if (endedByUserRef.current) return;
    // A start that already failed will fail again the same way. Retrying it
    // on a timer produced a call that looked like it ended the instant it
    // began, over and over, with nothing explaining why. One attempt, and the
    // reason stays on screen.
    if (liveStartFailedRef.current) return;
    startLiveSession();
  }, [isOpen, liveAvailable, startLiveSession]);

  const selectCharacter = useCallback(async (next) => {
    // Gemini fixes the speaker when a connection starts. Changing only the
    // avatar leaves the previous speaker talking through the new character.
    const wasConnected = Boolean(liveSessionRef.current);
    await stopLiveSession();
    if (wasConnected) endedByUserRef.current = false;
    liveStartFailedRef.current = false;
    localStorage.setItem('sm_voice_gender', next === 'core' ? 'male' : 'female');
    localStorage.setItem('sm_voice_persona', next === 'core' ? 'core' : next === 'evelyn' ? 'amarya' : 'myra');
    setShowAvatar(next !== 'core');
    if (next !== 'core') setAvatarId(next);
  }, [stopLiveSession]);

  const toggleMute = () => {
    if (liveActiveRef.current && liveSessionRef.current) {
      const nextMuted = !isMuted;
      isMutedRef.current = nextMuted;
      setIsMuted(nextMuted);
      liveSessionRef.current.setMuted(nextMuted);
      if (nextMuted) {
        setVoiceState('muted');
        voiceStateRef.current = 'muted';
        setMicVolume(0);
      } else {
        setVoiceIssue('');
        setHeardNothing(false);
        const resumed = liveState === 'speaking' ? 'speaking' : 'listening';
        setVoiceState(resumed);
        voiceStateRef.current = resumed;
      }
      return;
    }
    if (isMuted) {
      isMutedRef.current = false;
      setIsMuted(false);
      setVoiceIssue('');
      setHeardNothing(false);
      const vadReady = Boolean(analyserRef.current && audioContextRef.current?.state !== 'closed');
      setVadStatus(vadReady ? 'ready' : 'unavailable');
      setVoiceState(vadReady ? 'vad-ready' : 'idle');
      voiceStateRef.current = vadReady ? 'vad-ready' : 'idle';
      startFreshRecorder();
      startRecognition();
    } else {
      isMutedRef.current = true;
      setIsMuted(true);
      stopRecognition();
      finalizeRecordedAudio().catch(() => {});
      setVoiceState('muted');
      voiceStateRef.current = 'muted';
      setVadStatus('idle');
    }
  };

  const answersOffline = isNativeApp() && (getProvider() === 'phone' || hasOfflineModel);
  const liveHearingText = (transcript || interimTranscript || '').trim();
  const liveVoiceStatus = (() => {
    if (!online && !answersOffline && micStatus !== 'denied' && voiceState !== 'muted') {
      return {
        label: 'Offline',
        detail: 'No network connection, so nothing can be sent or answered. '
          + 'Reconnect and this picks up where it left off.',
        tone: 'rose',
        icon: 'error',
      };
    }
    if (isSpeakingAudio || voiceState === 'speaking' || liveState === 'speaking') {
      return {
        label: 'Playing response audio',
        detail: 'Assistant audio playback is active.',
        tone: 'amber',
        icon: 'speaking',
      };
    }
    if (voiceState === 'thinking' || liveState === 'thinking') {
      return {
        label: 'Waiting for model response',
        detail: 'The captured prompt was sent; generating a spoken reply.',
        tone: 'cyan',
        icon: 'loading',
      };
    }
    if (uploadStatus === 'uploading' || voiceState === 'uploading') {
      return {
        label: 'Uploading recorded audio',
        detail: 'Recorded audio is being sent to the configured transcription endpoint.',
        tone: 'cyan',
        icon: 'loading',
      };
    }
    if (isMuted || voiceState === 'muted') {
      return {
        label: 'Microphone muted',
        detail: 'Voice capture is paused by the user.',
        tone: 'zinc',
        icon: 'muted',
      };
    }
    if (liveActive) {
      if (liveState === 'connecting' || voiceState === 'connecting') {
        return {
          label: 'Connecting live voice…',
          detail: 'Opening real-time two-way voice stream.',
          tone: 'cyan',
          icon: 'loading',
        };
      }
      if (micVolume >= 12 || Boolean(liveHearingText)) {
        return {
          label: 'Hearing you…',
          detail: liveHearingText || 'Microphone is picking up your voice live.',
          tone: 'emerald',
          icon: 'listening',
        };
      }
      return {
        label: 'Listening — speak anytime',
        detail: 'Real-time two-way voice stream is active.',
        tone: 'emerald',
        icon: 'listening',
      };
    }
    if (micStatus === 'requesting' || voiceState === 'permission') {
      return {
        label: 'Waiting for microphone permission',
        detail: 'The browser has not granted microphone access yet.',
        tone: 'amber',
        icon: 'loading',
      };
    }
    if (isNativeApp() && recognizerStatus === 'no-speech') {
      return {
        label: 'Paused — tap Try again',
        detail: recognizerIssue || 'Tap Try again to resume listening.',
        tone: 'amber',
        icon: 'listening',
      };
    }
    const nativeRecognizerFailed = isNativeApp()
      && (recognizerStatus === 'unavailable' || recognizerStatus === 'error' || recognizerStatus === 'denied');
    const outcome = voiceOutcomeKind({
      micStatus, voiceState, uploadStatus, heardNothing, nativeRecognizerFailed,
    });
    if (outcome === 'mic-denied' || outcome === 'voice-unavailable') {
      return {
        label: outcome === 'mic-denied' ? 'Microphone permission denied' : 'Voice input unavailable',
        detail: voiceIssue || recognizerIssue || 'No working voice-input path is currently reported.',
        tone: 'rose',
        icon: 'error',
      };
    }
    if (outcome === 'no-speech') {
      return {
        label: 'Listening — speak anytime',
        detail: 'Still listening for your voice.',
        tone: 'emerald',
        icon: 'listening',
      };
    }
    if (outcome === 'transcriber-unavailable') {
      return {
        label: 'Recorded-audio transcription unavailable',
        detail: voiceIssue
          || 'No transcription endpoint answered. The on-device recogniser is still active.',
        tone: 'amber',
        icon: 'listening',
      };
    }
    if (vadStatus === 'speech-detected' || voiceState === 'capturing'
        || ((vadStatus === 'ready' || recognizerStatus === 'active' || recorderStatus === 'recording') && micVolume >= 14)) {
      return {
        label: 'Hearing you…',
        detail: recognizerStatus === 'active'
          ? 'Listening — waiting for you to finish speaking.'
          : 'Local audio capture detected speech and is waiting for silence before transcription.',
        tone: 'emerald',
        icon: 'listening',
      };
    }
    if (recognizerStatus === 'active' && voiceState === 'listening') {
      return {
        label: 'Listening — speak anytime',
        detail: `Microphone granted; recognition locale ${getRecognitionLang(selectedLanguage)} is active.`,
        tone: 'emerald',
        icon: 'listening',
      };
    }
    if (recorderStatus === 'recording') {
      const vadReady = vadStatus === 'ready';
      return {
        label: vadReady ? 'Listening — speak anytime' : 'Local audio recorder active',
        detail: vadReady
          ? (recognizerStatus === 'unavailable' || recognizerStatus === 'error' || recognizerStatus === 'denied'
              ? (recognizerIssue || 'Live recognition is unavailable; recorded audio is transcribed locally instead.')
              : 'Microphone capture and local speech detection are active.')
          : (voiceIssue || 'Audio is recording, but automatic speech/silence detection is unavailable.'),
        tone: vadReady ? 'emerald' : 'amber',
        icon: vadReady ? 'listening' : 'error',
      };
    }
    if (micStatus === 'granted') {
      return {
        label: 'Microphone access granted',
        detail: voiceIssue || recognizerIssue || 'Voice capture components are initializing.',
        tone: voiceIssue || recognizerIssue ? 'amber' : 'cyan',
        icon: voiceIssue || recognizerIssue ? 'error' : 'loading',
      };
    }
    return {
      label: 'Voice session idle',
      detail: 'No active microphone capture or recognition has been reported.',
      tone: 'zinc',
      icon: 'idle',
    };
  })();

  const [shownVoiceStatus, setShownVoiceStatus] = useState(liveVoiceStatus);
  useEffect(() => {
    if (liveVoiceStatus.label === shownVoiceStatus.label
        && liveVoiceStatus.detail === shownVoiceStatus.detail) return undefined;
    const immediateLabels = new Set([
      'Hearing you…',
      'Listening — speak anytime',
      'Listening',
      'Waiting for model response',
      'Playing response audio',
      'Microphone muted',
      'Connecting live voice…',
    ]);
    const immediate = liveVoiceStatus.icon === 'error'
      || liveVoiceStatus.icon === 'speaking'
      || shownVoiceStatus.label === 'Voice session idle'
      || shownVoiceStatus.label === 'Connecting live voice…'
      || immediateLabels.has(liveVoiceStatus.label);
    if (immediate) {
      setShownVoiceStatus(liveVoiceStatus);
      return undefined;
    }
    const timer = window.setTimeout(() => setShownVoiceStatus(liveVoiceStatus), 320);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveVoiceStatus.label, liveVoiceStatus.detail]);

  const currentVoiceStatus = shownVoiceStatus;

  // Being offline outranks whatever the call thinks it is doing, except for
  // the microphone conditions, which are local and still the thing to act on.
  const coreState = resolveCoreState({ voiceState, online: online || answersOffline });

  // The caption grows while she talks. Kept scrolled to its newest line, so a
  // long answer reads like subtitles rather than stopping wherever the box
  // ended. Left alone once the user has scrolled up to read something they
  // missed: yanking it back to the bottom mid-sentence is worse than not
  // following at all.
  //
  // Above the early return below, and watching the values the caption is
  // built from rather than the caption itself, because that is computed after
  // it. A hook placed after a conditional return runs on some renders and not
  // others, which React rejects outright.
  useEffect(() => {
    const box = captionRef.current;
    if (!box) return;
    const distanceFromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (distanceFromBottom < 48) box.scrollTop = box.scrollHeight;
  }, [transcript, interimTranscript, voiceAiResponse, chatHistory]);

  // Follow the voice down a long answer.
  //
  // The effect above only fires when the text changes, and while a reply is
  // being spoken it does not change at all - so the highlight walked out of
  // the visible area and kept going, which is exactly what was reported. This
  // watches the spoken position instead, and moves the box only once the
  // boundary has left a comfortable band, so it steps rather than jitters.
  //
  // Above the early return for the same reason as the effect above it: a hook
  // that runs on some renders and not others is rejected by React, and putting
  // one below the return has already caused error #310 on the device here.
  useEffect(() => {
    const box = captionRef.current;
    const edge = spokenEdgeRef.current;
    if (!box || !edge) return;
    // Measured against the box rather than through offsetTop, because the
    // marker's offsetParent is the paragraph, not the scrolling element.
    const boxRect = box.getBoundingClientRect();
    const edgeRect = edge.getBoundingClientRect();
    const edgeOffset = (edgeRect.top - boxRect.top) + box.scrollTop;
    const target = captionScrollTop({
      boxHeight: box.clientHeight,
      boxScrollTop: box.scrollTop,
      scrollHeight: box.scrollHeight,
      edgeOffset,
    });
    if (target === null) return;
    const gentle = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (typeof box.scrollTo === 'function') {
      box.scrollTo({ top: target, behavior: gentle ? 'auto' : 'smooth' });
    } else {
      box.scrollTop = target;
    }
  }, [speechProgress?.charIndex, speechProgress?.spokenText]);

  if (!isOpen) return null;

  const currentSpeakingText = transcript || interimTranscript;

  // The line shown large over the character: what the assistant last said, or
  // the words being picked up while the user is talking.
  // Only lines from this session. Reading the whole history meant the last
  // thing said in a previous conversation was put back on screen the moment
  // a new one opened, as though she had just said it - and it stayed there
  // after the call ended, and came back after closing and reopening.
  const lastAssistantLine = chatHistory
    .slice(sessionHistoryBaseRef.current)
    .filter((m) => m.role === 'assistant')
    .slice(-1)[0]?.text || '';
  // Only while a conversation is actually running. Once it ends the line
  // is history, and leaving it up made an ended session look live.
  // Listing the resting states rather than the busy ones: 'capturing' and
  // 'uploading' are also mid-conversation, and a whitelist would have
  // silently dropped the caption during them.
  const RESTING = ['idle', 'error', 'muted', 'permission'];
  const conversing = liveActive || !RESTING.includes(voiceState);
  // A caption is read, not rendered as Markdown: "**Generative AI**" showed
  // its asterisks under Energy Core (2026-11-17).
  const latestSpokenLine = conversing
    ? plainCaption(currentSpeakingText || voiceAiResponse || lastAssistantLine)
    : '';
  // What she is saying sets her face (Amarya): a joke, a sorry and a question
  // no longer share one expression.
  const faceMood = moodOf(currentSpeakingText || voiceAiResponse || lastAssistantLine);

  // Split at wherever the voice has reached. The engine reports its position in
  // the stripped text it was given, not in this line, so the two are matched up
  // by word; see utils/spokenProgress.js.
  const { spoken: spokenSoFar, pending: spokenAhead } = captionSplit({
    displayText: latestSpokenLine,
    spokenText: speechProgress?.spokenText || '',
    charIndex: speechProgress?.charIndex ?? -1,
  });


  const statusToneClasses = {
    amber: 'text-amber-400',
    cyan: 'text-emerald-400',
    emerald: 'text-emerald-400',
    rose: 'text-rose-400',
    zinc: 'text-zinc-400',
  };
  const statusDotClasses = {
    amber: 'bg-amber-400',
    cyan: 'bg-emerald-400',
    emerald: 'bg-emerald-400',
    rose: 'bg-rose-400',
    zinc: 'bg-zinc-500',
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-zinc-100 animate-in fade-in duration-200 overflow-hidden font-sans">

      {/* The room the character stands in: grid floor, motes, scan sweep,
          brackets and vignette. It reacts to her voice, so the space feels
          part of the conversation rather than a looping wallpaper. */}
      <CyberFX
        intensity={liveState === 'speaking' || voiceState === 'speaking' ? 1 : liveActive ? 0.55 : 0.3}
        active={liveActive}
        hue="red"
      />

      {/* Top Cyberpunk JARVIS HUD Header */}
      <div className="voice-header voice-glass voice-glass-deep relative z-10 flex items-center justify-between px-3 sm:px-8 py-2.5 sm:py-3.5 border-x-0 border-t-0">
        {/* The title used to sit on the same line as a "Real-Time
            Conversation" badge, both at full size, beside three pickers and
            two buttons. Below about 1200px there was not room: the name broke
            across two lines, the badge wrapped under it, and everything
            collided. min-w-0 and truncate let this side give way instead of
            pushing, the badge only appears where there is room for it, and
            the name stays on one line. */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-0.5 shadow-[0_0_18px_rgba(0,255,65,0.2)]">
            <div className="w-full h-full bg-black rounded-[10px] flex items-center justify-center">
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 animate-pulse" />
            </div>
          </div>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-xs sm:text-sm font-black uppercase tracking-widest text-white">
              <span className="truncate whitespace-nowrap text-emerald-400 drop-shadow-[0_0_10px_rgba(0,255,65,0.5)]">
                {cameraCall ? 'Live Vision' : 'SMARAN.AI Voice'}
              </span>
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[9px] text-zinc-400 sm:text-[10px]">
              <span className={`w-1.5 h-1.5 shrink-0 rounded-full ${statusDotClasses[currentVoiceStatus.tone]} ${currentVoiceStatus.icon === 'loading' || currentVoiceStatus.icon === 'listening' ? 'animate-pulse' : ''}`} />
              <span className={`truncate ${statusToneClasses[currentVoiceStatus.tone]}`}>{cameraCall && noBackend() ? 'Pair with a computer for live camera' : currentVoiceStatus.label}</span>
            </p>
          </div>
        </div>

        {/* Never squeezed: this side keeps its size and the title side gives way. */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Active Model */}
          <div className="voice-glass hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold text-zinc-200 font-mono">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            {/* In a Gemini Live call Gemini answers, not the chat model - the
                chip read "LOCAL - Qwen" while Google was speaking. */}
            <span>{liveActive && voiceEngine === 'gemini' ? 'GEMINI LIVE · Google' : activeModelDisplay}</span>
          </div>

          {/* The voice-engine picker stood here reading "Local - no key",
              immediately beside the model chip reading "LOCAL - Auto Router".
              Two controls, near-identical words, and most people have no
              Gemini key for the one they were being asked to choose between.
              voiceEngine still exists and still decides who answers; it is
              simply not a second badge in this header. */}
          {/* Character picker. Not in the Store edition, where the core is the
              only character and a one-item list is a control with no choice. */}
          {(
          <div className="voice-glass flex items-center gap-1 rounded-xl px-2 py-1 max-w-[130px] sm:max-w-none" title="Choose a character. Gemini Live uses the reference Aoede voice for Myra and Amarya, and Orus for Energy Core.">
            <UserRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <select
              value={showAvatar ? avatarId : 'core'}
              onChange={(e) => {
                selectCharacter(e.target.value);
              }}
              className="bg-transparent text-[11px] font-black text-zinc-200 outline-none cursor-pointer truncate w-full"
            >
              {MMD_CHARACTERS.map((c) => (
                <option key={c.id} value={c.id} className="bg-zinc-900 text-white font-bold">
                  🌸 {c.name}
                </option>
              ))}
              {AVATAR_CHARACTERS.map((c) => (
                <option key={c.id} value={c.id} className="bg-zinc-900 text-white font-bold">
                  ✨ {c.name}
                </option>
              ))}
              <option value="core" className="bg-zinc-900 text-white font-bold">✦ Energy core</option>
            </select>
          </div>
          )}

          {/* Close / End Session. */}
          <button
            type="button"
            onClick={onClose}
            className="pip-hide voice-glass voice-glass-button p-1.5 sm:p-2 rounded-xl text-zinc-300 hover:text-white cursor-pointer"
            title={STORE_BUILD ? 'Close voice' : 'Close Jarvis'}
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>

      {/* Character-first stage. The assistant fills the view and everything
          else sits over it, so the conversation feels like looking at someone
          rather than reading a dashboard. */}
      <div className="relative z-10 flex-1 min-h-0 overflow-hidden">

        {/* The room she stands in. Behind the character, the caption and the
            controls, so nothing it draws competes with them. */}
        {/* Amarya and Myra each have a world of their own (CharacterScene);
            the Energy Core keeps its reactor room, dimmed so the core is the
            subject. */}
        {showAvatar ? (
          <CharacterScene
            character={avatarId === 'evelyn' ? 'amarya' : 'myra'}
            voiceState={voiceState === 'speaking' || liveState === 'speaking' ? 'speaking'
              : voiceState === 'thinking' || liveState === 'connecting' || liveState === 'thinking' ? 'thinking'
                : voiceState === 'listening' || liveState === 'listening' || liveActive ? 'listening' : 'idle'}
            voiceLevel={micVolume}
          />
        ) : (
          <CyberStage voiceState={voiceState} micVolume={micVolume} dim={0.8} />
        )}

        {/* Everything in front of the room is laid out in flow rather than
            stacked on one rectangle. */}
        <div className="voice-stage absolute inset-0 flex flex-col">
        <div className="voice-main flex-1 min-h-0 flex flex-col overflow-hidden">

        {/* The character */}
        <div key={showAvatar ? avatarId : 'core'} className="voice-figure character-enter relative flex-1 min-h-[180px] w-full h-full">
          {(visionMode !== 'off' || camFacing) && (
            <VisionViewport
              videoRef={visionPreviewRef}
              source={camFacing ? 'camera' : visionMode === 'camera' ? 'live-camera' : 'screen'}
              facing={camFacing || 'environment'}
              ready={camFacing ? Boolean(camStream) : true}
              state={
                voiceState === 'thinking' || liveState === 'thinking' || liveState === 'connecting' ? 'thinking'
                  : isSpeakingAudio || voiceState === 'speaking' || liveState === 'speaking' ? 'speaking'
                    : 'listening'
              }
              speakerName={showAvatar
                ? ([...MMD_CHARACTERS, ...AVATAR_CHARACTERS].find((c) => c.id === avatarId)?.name || '')
                : ''}
              progressLabel={visionStageText}
              onFlip={camFacing ? () => setCamFacing((f) => (f === 'user' ? 'environment' : 'user')) : undefined}
              onClose={() => { if (camFacing) setCamFacing(null); else liveSessionRef.current?.stopVision(); }}
            />
          )}
          {!showAvatar ? (
            <div className="w-full h-full flex items-center justify-center">
              <EnergyCore
                voiceState={coreState}
                micVolume={micVolume}
                /* The assistant's own voice, so the core reacts to what it is
                   saying rather than to the room the user is sitting in. The
                   avatar already listens to this same bus. */
                speechSource={speechBus?.node || null}
                speechContext={speechBus?.context || null}
                toneText={latestSpokenLine}
              />
            </div>
          ) : MMD_CHARACTERS.some((c) => c.id === avatarId) ? (
            <AvatarMMD
              characterId={avatarId}
              speechSource={speechBus?.node || null}
              speechContext={speechBus?.context || null}
              isSpeaking={voiceState === 'speaking' || liveState === 'speaking'}
              isListening={voiceState === 'listening' || liveState === 'listening' || liveActive}
              isThinking={voiceState === 'thinking' || liveState === 'connecting' || liveState === 'thinking'}
              mood={faceMood}
            />
          ) : (
            <AvatarVideo
              characterId={avatarId}
              isSpeaking={voiceState === 'speaking' || liveState === 'speaking'}
              isThinking={voiceState === 'thinking' || liveState === 'connecting' || liveState === 'thinking'}
            />
          )}
        </div>

        {/* What the assistant just said, in a box of its own beneath her. */}
        <div
          className={`voice-caption shrink min-h-0 max-h-[38%] overflow-hidden px-6 sm:px-12 flex justify-center ${
            latestSpokenLine ? 'py-2' : ''
          }`}
        >
          <div
            ref={captionRef}
            className="voice-caption-scroll max-w-3xl min-h-0 max-h-full overflow-y-auto overscroll-contain"
          >
            <p
              aria-live="polite"
              className="text-center text-lg sm:text-2xl md:text-3xl leading-relaxed font-medium text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.9)]"
            >
              {spokenSoFar ? <span className="voice-caption-said">{spokenSoFar}</span> : null}
              {latestSpokenLine ? <span ref={spokenEdgeRef} aria-hidden="true">{'​'}</span> : null}
              <span className="voice-caption-ahead">{spokenAhead}</span>
            </p>
          </div>
        </div>

        </div>{/* /voice-main */}

        {/* Live audio waveform + live user transcript (replaces duplicate status pill). */}
        <div className="voice-footer shrink-0 flex flex-col items-center gap-2 px-4 pb-2">

        {(() => {
          const needsRecovery = !micIsBlockedByOrigin() && (
            micStatus === 'denied' || micStatus === 'error' || micStatus === 'unavailable'
            || recognizerStatus === 'unavailable' || recognizerStatus === 'error' || recognizerStatus === 'denied' || recognizerStatus === 'no-speech'
          );
          const isSpeakingNow = isSpeakingAudio || voiceState === 'speaking' || liveState === 'speaking';
          const isThinkingNow = voiceState === 'thinking' || liveState === 'thinking' || liveState === 'connecting';
          const activeEnergy = isMuted ? 0 : isSpeakingNow ? 55 : Math.max(8, micVolume);
          const barWeights = [0.35, 0.6, 0.85, 0.7, 1.0, 0.9, 1.0, 0.72, 0.88, 0.58, 0.35];
          const barColor = isMuted
            ? 'bg-zinc-600'
            : isSpeakingNow
              ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
              : isThinkingNow
                ? 'bg-sky-400 animate-pulse'
                : micVolume >= 12 || Boolean(liveHearingText)
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]'
                  : 'bg-emerald-400/55';
          return (
            <div className="voice-glass flex items-center gap-3 px-3.5 py-1.5 rounded-full max-w-xl">
              <div className="flex items-center gap-[3px] h-4" aria-hidden="true">
                {barWeights.map((weight, idx) => {
                  const pct = isMuted ? 20 : Math.min(100, Math.max(18, Math.round(activeEnergy * weight)));
                  return (
                    <span
                      key={idx}
                      className={`w-[3px] rounded-full transition-all duration-100 ${barColor}`}
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
              {liveHearingText ? (
                <span className="truncate max-w-[56vw] text-xs font-medium text-emerald-200">
                  “{liveHearingText}”
                </span>
              ) : isThinkingNow ? (
                <span className="flex items-center gap-1.5 text-[11px] font-mono text-sky-300">
                  <RefreshCw className="w-3 h-3 animate-spin" /> {visionStageText || 'Thinking…'}
                </span>
              ) : isSpeakingNow ? (
                <span className="text-[11px] font-mono text-amber-300">Speaking…</span>
              ) : needsRecovery ? (
                <button
                  type="button"
                  onClick={allowMicrophone}
                  className="text-[11px] font-mono font-bold text-amber-300 hover:text-white cursor-pointer"
                >
                  {isNativeApp() && micStatus === 'denied' ? 'Tap to allow microphone' : 'Tap to resume mic'}
                </button>
              ) : isMuted ? (
                <span className="flex items-center gap-1 text-[11px] font-mono text-zinc-400">
                  <MicOff className="w-3 h-3" /> Muted
                </span>
              ) : (
                <span className="text-[11px] font-mono text-emerald-300/90">
                  {micVolume >= 12 ? 'Hearing you…' : 'Speak naturally'}
                </span>
              )}
            </div>
          );
        })()}

        {/* Message box, centred under the character. */}
        <div className="pip-hide w-full flex justify-center">
          <form onSubmit={handleManualTextSubmit} className="w-full max-w-2xl flex items-center gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Type a message..."
              className="voice-glass flex-1 min-w-0 rounded-2xl px-5 py-3.5 text-sm sm:text-base text-white placeholder-white/45 focus:outline-none focus:border-white/35 focus:shadow-[0_0_28px_rgba(140,170,255,0.25)] transition-all"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              className="voice-glass voice-glass-button p-3.5 rounded-2xl text-sky-200 hover:text-white disabled:opacity-30 cursor-pointer"
              aria-label="Send message"
            >
              <Send className="w-5 h-5" />
            </button>
          </form>
        </div>

        </div>{/* /voice-footer */}
        </div>{/* /voice-stage */}
      </div>


      {/* Call bar. */}
      <div className="voice-callbar voice-glass voice-glass-deep relative z-10 border-x-0 border-b-0 px-4 pb-4 pt-3 sm:px-8">

        {!micIsBlockedByOrigin()
          && (micStatus === 'denied' || micStatus === 'error' || micStatus === 'unavailable'
            || recognizerStatus === 'unavailable' || recognizerStatus === 'error' || recognizerStatus === 'denied' || recognizerStatus === 'no-speech') && (
          <div className="voice-callbar-status mb-2.5 flex justify-center">
            <button
              type="button"
              onClick={allowMicrophone}
              className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/20 cursor-pointer"
            >
              {isNativeApp() && micStatus === 'denied' ? 'Allow microphone' : 'Try microphone again'}
            </button>
          </div>
        )}

        {currentVoiceStatus.icon === 'error' && (
          <p role="status" className="mb-3 mx-auto max-w-xl text-center text-xs leading-relaxed text-rose-200 break-words">
            {currentVoiceStatus.detail}
          </p>
        )}

        <div className="flex items-end justify-center gap-3 sm:gap-5">
          <CallToggle
            icon={isMuted ? MicOff : Mic}
            label={isMuted ? 'Unmute' : 'Mute'}
            active={!isMuted}
            danger={isMuted}
            onClick={toggleMute}
          />

          {/* The one control that is not a toggle: answer or hang up. */}
          <button
            type="button"
            onClick={async () => {
              if (isMobileVoiceDevice()) { stopSpeaking?.(); onClose?.(); return; }
              if (!liveActive) { startLiveSession(); return; }
              /* Hanging up leaves the call, the way hanging up does.
               *
               * This ended the live session and stayed on this screen, so
               * pressing the red phone appeared to do nothing: the call was
               * over and the call screen was still there, and getting back
               * to the conversation meant finding the X in the corner. The
               * button is a handset, it rotates like one, and it says "End
               * the conversation" - every part of it promises to put you
               * back where you were. Reported as "call end nahi hota". */
              await stopLiveSession();
              onClose?.();
            }}
            className={`group relative -mb-1 flex h-16 w-16 items-center justify-center rounded-full
              transition-all duration-300 active:scale-95 sm:h-[72px] sm:w-[72px] ${
              (isMobileVoiceDevice() || liveActive)
                ? 'bg-rose-600 shadow-[0_0_28px_rgba(225,29,72,.55)] hover:bg-rose-500'
                : 'bg-emerald-500 shadow-[0_0_28px_rgba(16,185,129,.5)] hover:bg-emerald-400'
            }`}
            title={isMobileVoiceDevice() ? 'End the conversation' : (liveActive ? 'End the conversation' : 'Start talking')}
          >
            {/* A ring that breathes while the call is live. */}
            {(isMobileVoiceDevice() || liveActive) && (
              <span className="absolute inset-0 animate-ping rounded-full bg-rose-500/40" aria-hidden="true" />
            )}
            <PhoneIcon className={`relative h-7 w-7 text-white transition-transform duration-300 ${
              (isMobileVoiceDevice() || liveActive) ? 'rotate-[135deg]' : 'group-hover:scale-110'
            }`} />
          </button>

          {/* Every other control here has a word under it; this one, the only
              one that changes meaning, had nothing but a colour. Red and green
              do not say whether they describe the state or the action, so
              there was no way to tell "the call is running" from "press to
              start". The word does. */}
          <span className="pointer-events-none absolute translate-y-[3.1rem] whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-white/70">
            {isMobileVoiceDevice()
              ? 'End'
              : liveActive
                /* The clock, not the word. A number that is changing is the
                   one thing that cannot be mistaken for a label. */
                ? `End · ${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(callSeconds % 60).padStart(2, '0')}`
                : 'Start'}
          </span>

          {/* Vision: show the phone's back or front camera and ask about it.
              In a live session it shares the camera (or screen) with the
              session; otherwise the call opens its own camera and every
              question is answered about what it shows. One button, where
              Ambience used to be (owner, 2026-12-09). */}
          {(navigator.mediaDevices?.getUserMedia || navigator.mediaDevices?.getDisplayMedia) && (
          <div className="relative">
            <CallToggle
              icon={camFacing || visionMode === 'camera' ? Camera : visionMode === 'screen' ? Monitor : Eye}
              label="Vision"
              active={Boolean(camFacing) || visionMode !== 'off'}
              onClick={() => {
                if (liveActive && liveSessionRef.current) {
                  if (!cameraCall && navigator.mediaDevices?.getDisplayMedia && !isMobileVoiceDevice()) { setVisionMenuOpen((v) => !v); return; }
                  if (visionMode === 'camera') liveSessionRef.current.stopVision();
                  else if (navigator.mediaDevices?.getUserMedia) liveSessionRef.current.startVision('camera');
                  return;
                }
                if (!navigator.mediaDevices?.getUserMedia) return;
                setCamFacing((f) => (f ? null : 'environment'));
              }}
            />
            {visionMenuOpen && liveActive && (
              <div className="voice-glass voice-glass-deep absolute bottom-full left-1/2 z-20 mb-3 -translate-x-1/2 rounded-2xl p-1">
                {[['screen', 'Screen', Monitor], ['camera', 'Camera', Camera]].filter(([mode]) => mode === 'camera' ? navigator.mediaDevices?.getUserMedia : navigator.mediaDevices?.getDisplayMedia).map(([mode, text, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      const session = liveSessionRef.current;
                      setVisionMenuOpen(false);
                      if (!session) return;
                      if (visionMode === mode) session.stopVision();
                      else session.startVision(mode);
                    }}
                    className={`flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-bold transition-colors cursor-pointer ${
                      visionMode === mode
                        ? 'bg-cyan-500/15 text-cyan-200'
                        : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {text}
                    {visionMode === mode && <span className="ml-auto pl-2 text-[10px] font-mono">ON</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}
        </div>
      </div>


    </div>
  );
};

export default HackerVoiceAssistant;
