import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Eye,
  FlipHorizontal,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ScanLine,
  Send,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { streamVisionReply } from '../utils/standalone';
import * as nativeSpeech from '../utils/nativeSpeech';

const QUICK_PROMPTS = [
  'What am I looking at? Give a clear, helpful summary.',
  'Read and transcribe all visible text accurately.',
  'Translate any visible text into clear English and Hindi.',
  'Inspect this carefully and spot any issues, errors, or next steps.',
];

function speakOutLoud(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  if (isNativeApp()) {
    nativeSpeech.speak({ text: clean, language: 'en-IN' }).catch(() => {});
    return;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.rate = 1.04;
      window.speechSynthesis.speak(utter);
    } catch { /* speech synthesis blocked */ }
  }
}

function stopVoiceOutput() {
  if (isNativeApp()) {
    nativeSpeech.stopSpeaking().catch(() => {});
    return;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

export default function LiveVisionStudio({ active = true, embedded = false, onOpenSettings }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const abortRef = useRef(null);
  const feedEndRef = useRef(null);

  const [sourceMode, setSourceMode] = useState('camera'); // 'camera' | 'screen' | 'image' | 'off'
  const [facingMode, setFacingMode] = useState(() => (isNativeApp() ? 'environment' : 'user'));
  const [frozenUrl, setFrozenUrl] = useState('');
  const [frozenB64, setFrozenB64] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [resolution, setResolution] = useState('');

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [autoWatch, setAutoWatch] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [micListening, setMicListening] = useState(false);
  const [observations, setObservations] = useState([]);
  const [copiedId, setCopiedId] = useState('');
  const micStopRef = useRef(null);

  const stopMediaTracks = useCallback(() => {
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => track.stop());
      } catch { /* ignore */ }
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch { /* ignore */ }
    }
    setResolution('');
  }, []);

  const startCamera = useCallback(async (requestedFacing = facingMode) => {
    setCameraError('');
    setFrozenUrl('');
    setFrozenB64('');
    stopMediaTracks();
    if (!navigator?.mediaDevices?.getUserMedia) {
      setSourceMode('off');
      setCameraError('Live camera API is unavailable here. Upload or snap a photo below.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      setSourceMode('camera');
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      return true;
    } catch (err) {
      // Fall back without facingMode constraint if desktop camera rejects ideal 'environment'
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        streamRef.current = stream;
        setSourceMode('camera');
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        return true;
      } catch (fallbackErr) {
        setSourceMode('off');
        const msg = fallbackErr?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or upload a frame.'
          : (err?.message || 'No live camera detected. Upload a photo or share your screen.');
        setCameraError(msg);
        return false;
      }
    }
  }, [facingMode, stopMediaTracks]);

  const startScreenShare = useCallback(async () => {
    setCameraError('');
    setFrozenUrl('');
    setFrozenB64('');
    stopMediaTracks();
    if (!navigator?.mediaDevices?.getDisplayMedia) {
      setCameraError('Screen sharing is not supported in this view.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false });
      streamRef.current = stream;
      setSourceMode('screen');
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopMediaTracks();
        setSourceMode('off');
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      return true;
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setCameraError('Screen share cancelled or blocked.');
      }
      setSourceMode('off');
      return false;
    }
  }, [stopMediaTracks]);

  useEffect(() => {
    if (!active) {
      setAutoWatch(false);
      stopVoiceOutput();
      if (micStopRef.current) {
        try { micStopRef.current(); } catch { /* ignore */ }
        micStopRef.current = null;
      }
      setMicListening(false);
      stopMediaTracks();
      return undefined;
    }
    if (sourceMode === 'camera' && !frozenB64) {
      startCamera(facingMode);
    }
    return () => {
      stopMediaTracks();
      stopVoiceOutput();
      abortRef.current?.abort();
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const captureFrame = useCallback(() => {
    if (frozenB64) {
      return {
        b64: frozenB64,
        preview: frozenUrl || `data:image/jpeg;base64,${frozenB64}`,
      };
    }
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const canvas = canvasRef.current || document.createElement('canvas');
    canvasRef.current = canvas;
    const maxW = 1280;
    const scale = Math.min(1, maxW / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    return {
      b64: dataUrl.split(',')[1] || '',
      preview: dataUrl,
    };
  }, [frozenB64, frozenUrl]);

  const toggleFreeze = () => {
    if (frozenB64) {
      setFrozenB64('');
      setFrozenUrl('');
      if (sourceMode === 'image') startCamera(facingMode);
      return;
    }
    const snap = captureFrame();
    if (!snap) return;
    setFrozenB64(snap.b64);
    setFrozenUrl(snap.preview);
  };

  const handleFilePick = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    stopMediaTracks();
    setCameraError('');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const b64 = dataUrl.split(',')[1] || '';
      if (!b64) return;
      setSourceMode('image');
      setFrozenUrl(dataUrl);
      setFrozenB64(b64);
    };
    reader.readAsDataURL(file);
  };

  const inspectFrame = useCallback(async (overridePrompt) => {
    const question = (overridePrompt ?? prompt).trim() || QUICK_PROMPTS[0];
    if (busy) return;
    const snap = captureFrame();
    if (!snap?.b64) {
      setCameraError('Waiting for camera/screen frame — allow camera or upload an image.');
      return;
    }

    setBusy(true);
    setStreamingText('');
    setCameraError('');
    if (!overridePrompt && prompt.trim()) setPrompt('');
    const controller = new AbortController();
    abortRef.current = controller;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const phoneOnly = isNativeApp() && !loadLink()?.url;

    try {
      let answer = '';
      let modelTag = '';
      if (phoneOnly) {
        const res = await streamVisionReply({
          imageBase64: snap.b64,
          mimeType: 'image/jpeg',
          prompt: question,
          signal: controller.signal,
          onToken: (chunk) => setStreamingText((prev) => prev + chunk),
        });
        answer = res.text;
        modelTag = res.model || res.provider || 'mobile-vision';
      } else {
        const res = await fetchWithAuth(`${API_BASE}/api/studio/live-vision/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ image_base64: snap.b64, prompt: question }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || `Live Vision failed (${res.status}).`);
        answer = String(data.answer || '').trim();
        modelTag = data.model || data.where || 'vision';
      }

      setObservations((prev) => [
        ...prev.slice(-19),
        {
          id,
          at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          question,
          answer,
          thumb: snap.preview,
          model: modelTag,
        },
      ]);
      if (speakReplies && answer) speakOutLoud(answer);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setObservations((prev) => [
          ...prev.slice(-19),
          {
            id,
            at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            question,
            answer: err.message || 'Could not inspect this frame.',
            thumb: snap.preview,
            error: true,
          },
        ]);
      }
    } finally {
      setStreamingText('');
      setBusy(false);
      abortRef.current = null;
    }
  }, [busy, captureFrame, prompt, speakReplies]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [observations.length, streamingText]);

  // Periodic Auto-Watch loop while toggle is enabled
  useEffect(() => {
    if (!active || !autoWatch || frozenB64 || sourceMode === 'off') return undefined;
    const timer = window.setInterval(() => {
      if (!busy) inspectFrame('Briefly describe any new movement, text, or important details visible now.');
    }, 6500);
    return () => window.clearInterval(timer);
  }, [active, autoWatch, busy, frozenB64, inspectFrame, sourceMode]);

  const toggleVoiceAsk = async () => {
    if (micListening) {
      setMicListening(false);
      if (micStopRef.current) {
        try { micStopRef.current(); } catch { /* ignore */ }
        micStopRef.current = null;
      }
      return;
    }
    setCameraError('');
    if (isNativeApp()) {
      try {
        let heardSoFar = '';
        setMicListening(true);
        const stopFn = await nativeSpeech.listen({
          language: 'en-IN',
          continuous: false,
          onText: (txt) => {
            heardSoFar = txt;
            setPrompt(txt);
          },
          onEnd: () => {
            setMicListening(false);
            micStopRef.current = null;
            if (heardSoFar.trim()) inspectFrame(heardSoFar.trim());
          },
        });
        micStopRef.current = () => {
          if (typeof stopFn?.cancel === 'function') stopFn.cancel();
          else if (typeof stopFn === 'function') stopFn();
        };
      } catch (err) {
        setMicListening(false);
        setCameraError(err?.message || 'Microphone permission unavailable.');
      }
      return;
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setCameraError('Browser speech recognition is unavailable here; type your question instead.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    let latest = '';
    rec.onresult = (evt) => {
      let text = '';
      for (let i = 0; i < evt.results.length; i += 1) text += `${evt.results[i][0]?.transcript || ''} `;
      latest = text.trim();
      setPrompt(latest);
    };
    rec.onerror = () => { setMicListening(false); };
    rec.onend = () => {
      setMicListening(false);
      micStopRef.current = null;
      if (latest.trim()) inspectFrame(latest.trim());
    };
    micStopRef.current = () => rec.stop();
    setMicListening(true);
    rec.start();
  };

  return (
    <div className={`${embedded ? '' : 'h-full overflow-y-auto bg-zinc-50 dark:bg-[#0b0d13] p-3 sm:p-6'} text-zinc-900 dark:text-zinc-100`}>
      <div className="mx-auto max-w-6xl space-y-4">
        {!embedded && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-white dark:bg-[#121622] px-4 py-3 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500">
                <Eye className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
                  Live Vision Studio
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-500">
                    Optical HUD
                  </span>
                </h1>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Real-time camera &amp; screen viewfinder with instant visual inspection and voice answers.
                </p>
              </div>
            </div>
            {onOpenSettings && isNativeApp() && !loadLink()?.url && (
              <button
                type="button"
                onClick={() => onOpenSettings('provider')}
                className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold hover:border-emerald-500/50 cursor-pointer"
              >
                Vision Model Settings
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Viewfinder Stage */}
          <div className="lg:col-span-7 space-y-3">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-emerald-500/30 bg-[#05070c] shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth && v.videoHeight) setResolution(`${v.videoWidth}×${v.videoHeight}`);
                }}
                className={`h-full w-full object-contain ${frozenUrl ? 'hidden' : 'block'}`}
              />
              {frozenUrl && (
                <img src={frozenUrl} alt="Captured inspection frame" className="h-full w-full object-contain" />
              )}

              {/* Optical HUD Reticle Overlay */}
              <div className="pointer-events-none absolute inset-0">
                <span className="absolute left-3 top-3 h-5 w-5 border-l-2 border-t-2 border-emerald-400/75" />
                <span className="absolute right-3 top-3 h-5 w-5 border-r-2 border-t-2 border-emerald-400/75" />
                <span className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-emerald-400/75" />
                <span className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-emerald-400/75" />
                {busy && (
                  <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent animate-pulse" />
                )}
              </div>

              {/* Status Pill */}
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-[11px] font-mono text-white backdrop-blur-md border border-white/10">
                <span className={`h-2 w-2 rounded-full ${
                  frozenUrl ? 'bg-amber-400' : sourceMode === 'off' ? 'bg-rose-500' : 'bg-emerald-400 animate-pulse'
                }`} />
                <span>
                  {frozenUrl
                    ? 'FROZEN FRAME'
                    : sourceMode === 'screen'
                      ? 'SCREEN FEED'
                      : sourceMode === 'camera'
                        ? `CAMERA (${facingMode === 'environment' ? 'REAR' : 'FRONT'})`
                        : 'FEED OFF'}
                </span>
                {resolution && !frozenUrl && <span className="text-zinc-400">· {resolution}</span>}
              </div>

              {autoWatch && !frozenUrl && (
                <div className="absolute right-4 top-4 flex items-center gap-1.5 rounded-full bg-emerald-600/90 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white">
                  <Radio className="h-3 w-3 animate-pulse" /> Auto-Watch Live
                </div>
              )}

              {/* Fallback CTA when no camera/stream active */}
              {sourceMode === 'off' && !frozenUrl && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/70 backdrop-blur-sm">
                  <Camera className="h-10 w-10 text-emerald-400/80" />
                  <p className="max-w-sm text-xs text-zinc-300 leading-relaxed">
                    {cameraError || 'Start your camera, share a window, or upload a photo for instant AI visual inspection.'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-black text-white cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Start Camera
                    </button>
                    {navigator?.mediaDevices?.getDisplayMedia && (
                      <button
                        type="button"
                        onClick={startScreenShare}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/15 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <Monitor className="h-3.5 w-3.5" /> Share Screen
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/15 px-3.5 py-2 text-xs font-bold text-white cursor-pointer">
                      <Upload className="h-3.5 w-3.5" /> Upload Frame
                      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handleFilePick} />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Hardware & Stream Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141724] p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                    sourceMode === 'camera' && !frozenUrl ? 'bg-emerald-600 text-white' : 'border border-zinc-300 dark:border-zinc-700 hover:border-emerald-500/50'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" /> Camera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = facingMode === 'environment' ? 'user' : 'environment';
                    setFacingMode(next);
                    startCamera(next);
                  }}
                  title="Flip front / rear camera"
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-bold hover:border-emerald-500/50 cursor-pointer"
                >
                  <FlipHorizontal className="h-3.5 w-3.5" /> Flip
                </button>
                {navigator?.mediaDevices?.getDisplayMedia && (
                  <button
                    type="button"
                    onClick={startScreenShare}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                      sourceMode === 'screen' && !frozenUrl ? 'bg-cyan-600 text-white' : 'border border-zinc-300 dark:border-zinc-700 hover:border-cyan-500/50'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" /> Screen
                  </button>
                )}
                <button
                  type="button"
                  disabled={sourceMode === 'off' && !frozenUrl}
                  onClick={toggleFreeze}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer transition ${
                    frozenUrl ? 'bg-amber-600 text-white' : 'border border-zinc-300 dark:border-zinc-700 hover:border-amber-500/50'
                  }`}
                >
                  {frozenUrl ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  <span>{frozenUrl ? 'Resume Live' : 'Freeze Frame'}</span>
                </button>
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold hover:border-indigo-500/50 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" /> Image
                  <input type="file" accept="image/*" className="sr-only" onChange={handleFilePick} />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={sourceMode === 'off' || Boolean(frozenUrl)}
                  onClick={() => setAutoWatch((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer transition ${
                    autoWatch ? 'bg-emerald-600 text-white shadow-[0_0_16px_rgba(16,185,129,0.4)]' : 'border border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Auto-Watch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !speakReplies;
                    setSpeakReplies(next);
                    if (!next) stopVoiceOutput();
                  }}
                  title={speakReplies ? 'Mute spoken vision answers' : 'Speak vision answers aloud'}
                  className={`rounded-xl border p-1.5 cursor-pointer ${
                    speakReplies ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500' : 'border-zinc-300 dark:border-zinc-700 text-zinc-500'
                  }`}
                >
                  {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {cameraError && sourceMode !== 'off' && (
              <p role="alert" className="text-xs font-semibold text-amber-500 px-1">{cameraError}</p>
            )}
          </div>

          {/* Right: Visual Inspector & Q&A */}
          <div className="lg:col-span-5 flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#131622] overflow-hidden min-h-[380px] max-h-[620px]">
            <div className="border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScanLine className="h-4 w-4 text-emerald-500" />
                <span className="text-xs font-black uppercase tracking-wider">Visual Inspector</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => inspectFrame()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-black text-white disabled:opacity-45 cursor-pointer"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{busy ? 'Inspecting…' : 'Inspect Now'}</span>
              </button>
            </div>

            {/* Quick Prompt Chips */}
            <div className="border-b border-zinc-200 dark:border-zinc-800 px-3 py-2 flex flex-wrap gap-1.5 bg-zinc-50/70 dark:bg-zinc-900/40">
              {[
                ['Identify object', QUICK_PROMPTS[0]],
                ['Extract text', QUICK_PROMPTS[1]],
                ['Translate EN/HI', QUICK_PROMPTS[2]],
                ['Find issues', QUICK_PROMPTS[3]],
              ].map(([label, q]) => (
                <button
                  key={label}
                  type="button"
                  disabled={busy}
                  onClick={() => inspectFrame(q)}
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-bold hover:border-emerald-500/60 cursor-pointer disabled:opacity-40"
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Observations Feed */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {!observations.length && !streamingText && (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-xs text-zinc-500 space-y-2">
                  <ScanLine className="h-8 w-8 text-emerald-500/40" />
                  <p className="font-semibold text-zinc-700 dark:text-zinc-300">Ready to see</p>
                  <p>Point your camera at documents, code, hardware, or screens and press <strong>Inspect Now</strong> or speak your question.</p>
                </div>
              )}

              {observations.map((obs) => (
                <div
                  key={obs.id}
                  className={`rounded-2xl border p-3 text-xs space-y-2 ${
                    obs.error
                      ? 'border-rose-500/35 bg-rose-500/5'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-[#191d2b]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {obs.thumb && (
                      <img src={obs.thumb} alt="" className="h-12 w-16 rounded-lg object-cover border border-zinc-300/40 dark:border-zinc-700 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-500">
                        <span>{obs.at}</span>
                        {obs.model && <span className="truncate max-w-[140px] text-emerald-500 font-bold">{obs.model}</span>}
                      </div>
                      <p className="mt-0.5 font-bold text-zinc-900 dark:text-white line-clamp-2">{obs.question}</p>
                    </div>
                  </div>
                  <p className={`whitespace-pre-wrap leading-relaxed ${obs.error ? 'text-rose-500' : 'text-zinc-700 dark:text-zinc-200'}`}>
                    {obs.answer}
                  </p>
                  {!obs.error && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(obs.answer);
                            setCopiedId(obs.id);
                            window.setTimeout(() => setCopiedId(''), 1500);
                          } catch { /* ignore */ }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-0.5 text-[10px] font-bold hover:text-emerald-500 cursor-pointer"
                      >
                        {copiedId === obs.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedId === obs.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {streamingText && (
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-3 text-xs space-y-1">
                  <span className="text-[10px] font-mono font-bold text-emerald-500 flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Reading live frame…
                  </span>
                  <p className="whitespace-pre-wrap leading-relaxed">{streamingText}</p>
                </div>
              )}
              <div ref={feedEndRef} />
            </div>

            {/* Question Composer + Voice Ask */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inspectFrame();
              }}
              className="border-t border-zinc-200 dark:border-zinc-800 p-3 flex items-center gap-2 bg-zinc-50/70 dark:bg-zinc-900/50"
            >
              <button
                type="button"
                disabled={busy}
                onClick={toggleVoiceAsk}
                title={micListening ? 'Stop voice prompt' : 'Ask with voice'}
                className={`rounded-xl border p-2.5 cursor-pointer transition shrink-0 ${
                  micListening
                    ? 'border-rose-500 bg-rose-500/15 text-rose-500 animate-pulse'
                    : 'border-zinc-300 dark:border-zinc-700 hover:border-emerald-500/50'
                }`}
              >
                {micListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask about what SMARAN sees…"
                className="flex-1 min-w-0 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={busy}
                aria-label="Inspect frame with prompt"
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 p-2.5 text-white disabled:opacity-40 cursor-pointer shrink-0"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
