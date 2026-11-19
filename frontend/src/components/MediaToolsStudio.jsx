import React, { useState } from 'react';
import {
  Check, CheckCircle2, Compass, Copy, Download, ExternalLink,
  Headphones, Languages, Loader2, Mic, Music, PhoneCall, Scissors,
  Search, ShieldCheck, Smartphone, Sparkles, Volume2,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

const LANG_OPTIONS = [
  ['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'],
  ['mr', 'Marathi'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'],
  ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'],
  ['zh-CN', 'Chinese (Simplified)'], ['ar', 'Arabic'], ['ru', 'Russian'], ['pt', 'Portuguese'],
];

const MEDIA_TABS = [
  ['audio', 'Voiceover Studio', Volume2],
  ['music', 'Music Composer', Music],
  ['podcast', 'Dual-Host Podcast', Headphones],
  ['clip', 'Highlight Cutter', Scissors],
];

const SCRIPT_STARTERS = [
  ['Product Launch', 'Meet SMARAN.AI — a fast, private AI workstation running directly on your hardware with zero recurring cloud tax.'],
  ['Course Intro', 'Welcome to Module 1. Today we will map out your local-first architecture, security boundaries, and rapid prototyping flow.'],
  ['Hinglish Promo', 'Ab apne laptop pe hi chalaiye offline voice assistant aur coding workspace, bilkul private aur fast.'],
];

const MUSIC_MOODS = [
  ['Lo-Fi Chill', 'Warm lo-fi chillhop piano beats, soft vinyl crackle, 78 BPM, relaxing late-night coding vibe'],
  ['Cinematic Epic', 'Modern orchestral strings, deep brass swells, resonant percussion, inspiring product reveal score'],
  ['Upbeat Synth', 'Energetic retro synthwave pulse, crisp arpeggios, bright driving bassline, 118 BPM'],
  ['Acoustic Dawn', 'Gentle fingerpicked acoustic guitar, warm upright pad, calm morning optimism'],
];

const PODCAST_TOPICS = [
  ['Local AI vs Cloud', 'Why local open-weight models plus optional cloud keys beat monolithic subscriptions in 2026'],
  ['Engineering Productivity', 'How autonomous coding agents with checkpoints and live browser verification cut bug triage time'],
  ['Privacy-First CRM', 'Keeping client pipelines, invoicing, and WhatsApp follow-ups on your own machine'],
];

const RESEARCH_STARTERS = [
  'Compare quantized local 8B–32B models vs frontier cloud APIs on latency, privacy, and total cost',
  'India UPI global merchant expansion and cross-border real-time payment rails 2025–2026',
  'Security sandboxing best practices for autonomous desktop AI coding agents',
];

const FACT_STARTERS = [
  'WebAssembly 2.0 supports SIMD vector instructions across all major desktop browsers cleanly.',
  'Python 3.12 requires macOS 10.9 or newer on Apple Silicon.',
];

const TRANSLATE_STARTERS = [
  'Your deployment passed all unit checks and is scheduled for review shortly.',
  'Please share your updated commercial quote before Friday 5 PM IST so we can finalize onboarding.',
];

const CALL_TEMPLATES = [
  'Quick reminder about our product walkthrough call in 15 minutes.',
  'Just checking in regarding the updated proposal — let me know a good time to connect.',
  'Please review the latest release notes and call back when free.',
];

const DOWNLOAD_STARTERS = [
  'Attention Is All You Need arXiv PDF',
  'Ollama Linux release notes',
  'Reserve Bank of India annual report PDF',
];

/** Ultrarealistic specialized studios for Media, Audio, Research, Fact Check, Translation, Dispatch, and Downloads. */
export default function MediaToolsStudio({
  studioKind,
  onSelectStudio,
  jobBusy,
  setJobBusy,
  setJobError,
  runStreamJob,
  onOpenPairing,
  onRefreshDevices,
  callDevices,
  callContacts,
}) {
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [audioVoice, setAudioVoice] = useState('female');
  const [clipPath, setClipPath] = useState('');
  const [clipStart, setClipStart] = useState('0');
  const [clipDuration, setClipDuration] = useState('15');

  const [trText, setTrText] = useState('');
  const [trTarget, setTrTarget] = useState('hi');
  const [trTone, setTrTone] = useState('standard');
  const [trOutput, setTrOutput] = useState('');
  const [trCopied, setTrCopied] = useState(false);

  const [fcText, setFcText] = useState('');
  const [fcClaims, setFcClaims] = useState([]);

  const [dlQuery, setDlQuery] = useState('');
  const [dlCandidates, setDlCandidates] = useState([]);

  const [callTarget, setCallTarget] = useState('');
  const [callMsg, setCallMsg] = useState('');
  const [callStatus, setCallStatus] = useState('');

  const isMediaStudio = studioKind === 'audio' || studioKind === 'music' || studioKind === 'podcast' || studioKind === 'clip';

  if (isMediaStudio) {
    const wordCount = mediaPrompt.trim().split(/\s+/).filter(Boolean).length;
    const estSeconds = Math.max(2, Math.round(wordCount / 2.4));

    return (
      <div className="space-y-5">
        {/* Top Media Lab Studio Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-zinc-100 dark:bg-zinc-900 p-1 border border-zinc-200 dark:border-zinc-800">
            {MEDIA_TABS.map(([id, label, Icon]) => {
              const active = studioKind === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={jobBusy || active}
                  onClick={() => onSelectStudio(id, label)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#22242e] text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-indigo-500 dark:text-indigo-400' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-zinc-500">
            Output saves automatically inside <strong className="text-zinc-700 dark:text-zinc-300">Drive</strong>
          </span>
        </div>

        {/* Voiceover Studio */}
        {studioKind === 'audio' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-zinc-500">Narration Script</span>
                <div className="flex flex-wrap gap-1.5">
                  {SCRIPT_STARTERS.map(([name, txt]) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setMediaPrompt(txt)}
                      className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-bold hover:border-indigo-500/50 cursor-pointer"
                    >
                      + {name}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={7}
                value={mediaPrompt}
                onChange={(e) => setMediaPrompt(e.target.value)}
                placeholder="Paste your narration script, video voiceover, or announcement text..."
                className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm leading-relaxed outline-none focus:border-indigo-500"
              />
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>{wordCount} words · Estimated duration ~{wordCount ? estSeconds : 0}s</span>
                <span>Saved as playable audio in Drive</span>
              </div>
            </div>

            <div className="lg:col-span-4 space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Choose Voice Persona</p>
                {[
                  ['female', 'Asha', 'Warm, articulate female narrator'],
                  ['male', 'Dev', 'Clear, grounded male narrator'],
                ].map(([val, name, sub]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAudioVoice(val)}
                    className={`w-full flex items-center gap-3 rounded-xl border p-3 text-left transition cursor-pointer ${
                      audioVoice === val
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#1a1c25]'
                    }`}
                  >
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      audioVoice === val ? 'bg-indigo-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-400'
                    }`}>
                      <Mic className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-black">{name}</p>
                      <p className="text-[11px] text-zinc-500 truncate">{sub}</p>
                    </div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => runStreamJob('/api/studio/audio', { script: mediaPrompt, voice: audioVoice })}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
              >
                {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{jobBusy ? 'Rendering Voiceover…' : 'Generate Voiceover'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Music Composer */}
        {studioKind === 'music' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-bold text-zinc-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-fuchsia-400" /> Click a Mood Preset or Write Your Own Prompt
              </span>
              <div className="flex flex-wrap gap-2">
                {MUSIC_MOODS.map(([label, desc]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setMediaPrompt(desc)}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-bold hover:border-fuchsia-500/60 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={5}
              value={mediaPrompt}
              onChange={(e) => setMediaPrompt(e.target.value)}
              placeholder="Describe genre, instruments, tempo, and energy (e.g. atmospheric lo-fi electric piano with soft percussion)..."
              className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm outline-none focus:border-fuchsia-500"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-500">Uses cloud Lyria/MusicGen or built-in local synthesizer fallback.</span>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => runStreamJob('/api/studio/music', { prompt: mediaPrompt })}
                className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
              >
                {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music className="w-3.5 h-3.5" />}
                <span>{jobBusy ? 'Composing Track…' : 'Compose Track'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Dual-Host Podcast */}
        {studioKind === 'podcast' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-bold text-zinc-500 flex items-center gap-1.5">
                <Headphones className="w-3.5 h-3.5 text-pink-400" /> Topic Starters or Article URL
              </span>
              <div className="flex flex-wrap gap-2">
                {PODCAST_TOPICS.map(([name, topic]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setMediaPrompt(topic)}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-bold hover:border-pink-500/60 cursor-pointer"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={5}
              value={mediaPrompt}
              onChange={(e) => setMediaPrompt(e.target.value)}
              placeholder="Enter any topic, research brief, or web article URL to turn into a lively two-host discussion..."
              className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm outline-none focus:border-pink-500"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-500">Generates natural back-and-forth dialogue and saves audio in Drive.</span>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => runStreamJob('/api/studio/podcast', { topic: mediaPrompt, length: 'short' })}
                className="inline-flex items-center gap-2 rounded-xl bg-pink-600 hover:bg-pink-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
              >
                {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Headphones className="w-3.5 h-3.5" />}
                <span>{jobBusy ? 'Producing Episode…' : 'Produce Podcast'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Highlight Cutter */}
        {studioKind === 'clip' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 to-indigo-500/5 p-4">
              <p className="flex items-center gap-2 text-sm font-bold"><Scissors className="h-4 w-4 text-sky-500" /> Trim a highlight</p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">Choose the start and duration. Preview or download the resulting MP4 here.</p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="highlight-source" className="block text-[11px] font-bold text-zinc-500">Local video file path</label>
              <input
                id="highlight-source"
                value={clipPath}
                onChange={(e) => setClipPath(e.target.value)}
                placeholder="e.g. C:\Videos\product_demo.mp4 or /home/user/Videos/demo.mp4"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-sky-500"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="highlight-start" className="block text-[11px] font-bold text-zinc-500">Start time (seconds)</label>
                <input
                  id="highlight-start"
                  type="number" min="0" max="86400" step="0.1"
                  value={clipStart}
                  onChange={(e) => setClipStart(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-sky-500"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="highlight-duration" className="text-[11px] font-bold text-zinc-500">Clip duration (seconds)</label>
                  <div className="flex gap-1">
                    {['15', '30', '60'].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setClipDuration(sec)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          clipDuration === sec ? 'bg-sky-600 text-white' : 'border border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="highlight-duration"
                  type="number" min="1" max="600" step="0.1"
                  value={clipDuration}
                  onChange={(e) => setClipDuration(e.target.value)}
                  placeholder="15"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-sky-500"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={jobBusy || !clipPath.trim() || !clipStart.trim() || Number(clipStart) < 0 || Number(clipStart) > 86400 || Number(clipDuration) < 1 || Number(clipDuration) > 600}
              onClick={() => runStreamJob('/api/studio/clip', {
                path: clipPath.trim(),
                start_sec: Number(clipStart),
                duration_sec: Number(clipDuration),
              })}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
            >
              {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
              <span>{jobBusy ? 'Cutting Highlight…' : 'Cut Clip into Drive'}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  if (studioKind === 'deepresearch') {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/5 px-4 py-3 text-xs text-zinc-600 dark:text-zinc-300 flex items-center gap-2.5">
          <Compass className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>Multi-source investigation: gathers sources, compares evidence, and saves a cited dossier inside <strong>Drive</strong>.</span>
        </div>
        <div className="space-y-1.5">
          <span className="text-[11px] font-bold text-zinc-500">Quick Investigation Starters</span>
          <div className="flex flex-wrap gap-1.5">
            {RESEARCH_STARTERS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setMediaPrompt(q)}
                className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-left hover:border-indigo-500/60 cursor-pointer"
              >
                {q.length > 52 ? `${q.slice(0, 52)}…` : q}
              </button>
            ))}
          </div>
        </div>
        <textarea
          rows={5}
          value={mediaPrompt}
          onChange={(e) => setMediaPrompt(e.target.value)}
          placeholder="Ask any complex technical, financial, or market research question..."
          className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm outline-none focus:border-indigo-500"
        />
        <button
          type="button"
          disabled={jobBusy || !mediaPrompt.trim()}
          onClick={() => runStreamJob('/api/studio/page', { question: mediaPrompt, mode: 'deep' })}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
        >
          {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Compass className="w-3.5 h-3.5" />}
          <span>{jobBusy ? 'Researching Sources…' : 'Start Multi-Source Dossier'}</span>
        </button>
      </div>
    );
  }

  if (studioKind === 'translate') {
    const srcWords = trText.trim().split(/\s+/).filter(Boolean).length;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-zinc-500">Target:</span>
            <select
              value={trTarget}
              onChange={(e) => setTrTarget(e.target.value)}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-bold outline-none"
            >
              {LANG_OPTIONS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
            <div className="flex flex-wrap gap-1">
              {['standard', 'formal', 'casual', 'technical', 'poetic'].map((tone) => (
                <button
                  key={tone}
                  type="button"
                  onClick={() => setTrTone(tone)}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-bold capitalize cursor-pointer ${
                    trTone === tone ? 'bg-violet-600 text-white' : 'border border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  {tone}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TRANSLATE_STARTERS.map((txt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setTrText(txt)}
                className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-bold hover:border-violet-500/60 cursor-pointer"
              >
                Sample {idx + 1}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span className="font-bold">Source Text</span>
              <span className="font-mono">{srcWords} words</span>
            </div>
            <textarea
              rows={8}
              value={trText}
              onChange={(e) => setTrText(e.target.value)}
              placeholder="Paste text to translate across 25+ languages with nuance and formatting preserved..."
              className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm outline-none focus:border-violet-500"
            />
          </div>

          <div className="space-y-2 flex flex-col">
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span className="font-bold">Translated Output ({LANG_OPTIONS.find((l) => l[0] === trTarget)?.[1]})</span>
              {trOutput && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(trOutput);
                      setTrCopied(true);
                      window.setTimeout(() => setTrCopied(false), 1800);
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-0.5 font-bold hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                >
                  {trCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{trCopied ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
            <div className="flex-1 min-h-44 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#13151d] p-4 text-sm whitespace-pre-wrap">
              {trOutput || <span className="text-zinc-400">Your translated output will appear here…</span>}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={jobBusy || !trText.trim()}
          onClick={async () => {
            setJobBusy(true); setJobError('');
            try {
              const res = await fetchWithAuth(`${API_BASE}/api/studio/translate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: trText, target_lang: trTarget, tone: trTone }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.detail || 'Translation failed');
              setTrOutput(data.translated || '');
            } catch (err) { setJobError(err.message); }
            finally { setJobBusy(false); }
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
        >
          {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
          <span>{jobBusy ? 'Translating…' : 'Translate Now'}</span>
        </button>
      </div>
    );
  }

  if (studioKind === 'factcheck') {
    const supportedCount = fcClaims.filter((c) => c.verdict === 'supported').length;
    const contradictedCount = fcClaims.filter((c) => c.verdict === 'contradicted').length;
    const unclearCount = fcClaims.length - supportedCount - contradictedCount;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-zinc-500">Breaks text into atomic factual claims and cross-checks live web citations.</span>
          <div className="flex flex-wrap gap-1.5">
            {FACT_STARTERS.map((sample, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setFcText(sample)}
                className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-bold hover:border-sky-500/60 cursor-pointer"
              >
                Sample Claim {i + 1}
              </button>
            ))}
          </div>
        </div>
        <textarea
          rows={4}
          value={fcText}
          onChange={(e) => setFcText(e.target.value)}
          placeholder="Paste any paragraph, stat, or statement to verify against web evidence..."
          className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 p-4 text-sm outline-none focus:border-sky-500"
        />
        <button
          type="button"
          disabled={jobBusy || !fcText.trim()}
          onClick={async () => {
            setJobBusy(true); setJobError(''); setFcClaims([]);
            try {
              const res = await fetchWithAuth(`${API_BASE}/api/fact-check`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: fcText }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.detail || 'Fact check failed');
              setFcClaims(data.claims || []);
              if (data.note) setJobError(data.note);
            } catch (err) { setJobError(err.message); }
            finally { setJobBusy(false); }
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
        >
          {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
          <span>{jobBusy ? 'Checking Sources…' : 'Verify Claims'}</span>
        </button>

        {fcClaims.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap gap-2 text-[11px] font-black">
              <span className="rounded-lg bg-emerald-500/15 text-emerald-500 px-3 py-1">{supportedCount} Supported</span>
              <span className="rounded-lg bg-rose-500/15 text-rose-500 px-3 py-1">{contradictedCount} Contradicted</span>
              <span className="rounded-lg bg-amber-500/15 text-amber-500 px-3 py-1">{unclearCount} Unverified</span>
            </div>
            {fcClaims.map((c, idx) => (
              <div key={idx} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <strong className="text-sm">{c.claim}</strong>
                  <span className={`px-2.5 py-0.5 rounded-full font-black uppercase text-[10px] shrink-0 ${
                    c.verdict === 'supported' ? 'bg-emerald-500/15 text-emerald-500'
                      : c.verdict === 'contradicted' ? 'bg-rose-500/15 text-rose-500' : 'bg-amber-500/15 text-amber-500'
                  }`}>{c.verdict}</span>
                </div>
                <p className="text-zinc-500 leading-relaxed">{c.why}</p>
                {c.source?.url && (
                  <a href={c.source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-400 hover:underline font-semibold">
                    <span>{c.source.title || c.source.url}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (studioKind === 'download') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-zinc-500 mr-1">Try searching:</span>
          {DOWNLOAD_STARTERS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setDlQuery(q)}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-bold hover:border-cyan-500/60 cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={async (event) => {
          event.preventDefault();
          if (jobBusy || dlQuery.trim().length < 3) return;
          setJobBusy(true); setJobError(''); setDlCandidates([]);
          try {
            const res = await fetchWithAuth(`${API_BASE}/api/studio/download/find`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ request: dlQuery.trim(), include_sources: true }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || 'Search failed');
            setDlCandidates(data.candidates || []);
          } catch (err) { setJobError(err.message); }
          finally { setJobBusy(false); }
        }}>
          <div className="flex-1 flex items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5">
            <Search className="w-4 h-4 text-zinc-400 shrink-0" />
            <input
              aria-label="File URL or search terms"
              value={dlQuery}
              onChange={(e) => setDlQuery(e.target.value)}
              placeholder="Paste a direct URL, arXiv paper title, or official release to find..."
              className="w-full bg-transparent text-xs outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={jobBusy || dlQuery.trim().length < 3}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
          >
            {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>Find Files</span>
          </button>
        </form>

        <div className="space-y-2">
          {dlCandidates.map((c) => (
            <div key={c.url} className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-3.5 text-xs">
              <div className="min-w-0">
                <p className="font-bold truncate">{c.name}</p>
                <p className="text-zinc-500 truncate font-mono text-[11px]">{c.site} · {c.url}</p>
              </div>
              {c.web_page ? (
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="rounded-xl border px-3.5 py-2 font-semibold">Open source</a>
              ) : <button
                type="button"
                disabled={jobBusy}
                onClick={() => runStreamJob('/api/studio/download/fetch', { url: c.url, name: c.name })}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 font-black text-white shrink-0 cursor-pointer disabled:opacity-50"
              >
                Save to Drive
              </button>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (studioKind === 'call') {
    return (
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                callDevices.length ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'
              }`}>
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <p className="font-black text-sm">{callDevices.length ? `${callDevices.length} Paired Android Phone` : 'No Phone Paired Yet'}</p>
                <p className="text-[11px] text-zinc-500">
                  {callDevices.length ? `Paired: ${callDevices[0]?.name || callDevices[0]?.id}` : 'Scan the QR code from the SMARAN.AI Android app on the same Wi-Fi.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPairing}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 font-bold hover:border-indigo-500/60 cursor-pointer shrink-0"
            >
              Pair a phone
            </button>
            <button type="button" onClick={onRefreshDevices} className="rounded-xl border px-3 py-1.5 font-bold">
              Refresh devices
            </button>
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 flex items-center justify-between gap-3">
            <div>
              <p className="font-black text-sm">{callContacts.length} Saved Contacts</p>
              <p className="text-[11px] text-zinc-500">Pick a contact below or type a phone number directly.</p>
            </div>
          </div>
        </div>

        {callContacts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {callContacts.slice(0, 8).map((ct, idx) => {
              const label = ct.name || ct.phone || String(ct);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCallTarget(label)}
                  className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-1 font-bold hover:border-amber-500/60 cursor-pointer"
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-zinc-500">Contact Name or Phone Number</label>
            <input
              value={callTarget}
              onChange={(e) => setCallTarget(e.target.value)}
              placeholder="e.g. +91 98XXXXXXXX or Aarav Mehta"
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 outline-none focus:border-amber-500"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-zinc-500">Follow-Up Message / Call Note</label>
            <input
              value={callMsg}
              onChange={(e) => setCallMsg(e.target.value)}
              placeholder="Message or callback instruction..."
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CALL_TEMPLATES.map((tpl) => (
            <button
              key={tpl}
              type="button"
              onClick={() => setCallMsg(tpl)}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold hover:border-amber-500/50 cursor-pointer"
            >
              {tpl}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={jobBusy || !callTarget.trim() || !callDevices.length}
          onClick={async () => {
            setCallStatus('');
            setJobBusy(true);
            setJobError('');
            try {
              const res = await fetchWithAuth(`${API_BASE}/api/companion/dispatch`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  device_id: callDevices[0].id,
                  action: 'message',
                  data: { text: [`Follow up with ${callTarget.trim()}`, callMsg.trim()].filter(Boolean).join('\n') },
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.dispatched) throw new Error(data.detail || 'Could not queue the follow-up.');
              setCallStatus(`Follow-up queued for ${data.target || 'your paired phone'}. Open SMARAN.AI on the phone to receive it.`);
            } catch (err) { setJobError(err.message); }
            finally { setJobBusy(false); }
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2.5 font-black text-white disabled:opacity-40 cursor-pointer"
        >
          <PhoneCall className="w-3.5 h-3.5" /> Queue follow-up
        </button>

        {callStatus && (
          <p className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 font-bold text-indigo-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{callStatus}</span>
          </p>
        )}
      </div>
    );
  }

  return null;
}
