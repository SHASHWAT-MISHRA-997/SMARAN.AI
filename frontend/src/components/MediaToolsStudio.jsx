import React, { useEffect, useState } from 'react';
import {
  Check, Compass, Copy, Download, ExternalLink,
  Headphones, Languages, Loader2, Mic, Music, Scissors,
  Search, ShieldCheck, Sparkles, Volume2,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { fileUrl } from './DriveView';
import { useAuthedSrc } from '../utils/authedSrc';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { saveMediaFile } from '../utils/saveMedia';
import {
  listPhonePodcasts,
  phoneComposeMusic,
  phoneDeepResearch,
  phoneFactCheck,
  phoneFindDownloads,
  phoneGenerateVoiceover,
  phoneProducePodcast,
  phoneTranslate,
  phoneTrimVideo,
  playPodcastLines,
  stopDeviceSpeech,
} from '../utils/phoneStudios';

const LANG_OPTIONS = [
  ['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'],
  ['mr', 'Marathi'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'],
  ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'],
  ['zh-CN', 'Chinese (Simplified)'], ['ar', 'Arabic'], ['ru', 'Russian'], ['pt', 'Portuguese'],
];

const VOICE_LANGUAGES = [['en', 'English'], ['hi-latn', 'Hinglish'], ...LANG_OPTIONS.filter(([code]) => ['hi','bn','ta','te','mr','gu','kn','ml','es','fr','de','ru'].includes(code))];

function PodcastLibrary({ generating, phoneOnly }) {
  const [episodes, setEpisodes] = useState([]);
  const [episodeId, setEpisodeId] = useState('');
  const [speakingLineIdx, setSpeakingLineIdx] = useState(-1);
  const [coverBusy, setCoverBusy] = useState(false);
  const [error, setError] = useState('');
  const audio = useAuthedSrc(!phoneOnly && episodeId ? fileUrl(episodeId) : '');

  useEffect(() => {
    if (generating) return undefined;
    if (phoneOnly) {
      setEpisodes(listPhonePodcasts());
      return undefined;
    }
    const controller = new AbortController();
    fetchWithAuth(`${API_BASE}/api/drive?kind=podcast`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load your episodes.');
        const data = await response.json();
        const items = data.items || [];
        setEpisodes(items);
        // Episodes made before covers were automatic get one now, one at a
        // time so a long list does not fire a burst of photo searches.
        for (const episode of items.filter(item => !item.meta?.cover).slice(0, 12)) {
          if (controller.signal.aborted) break;
          try {
            const made = await fetchWithAuth(`${API_BASE}/api/drive/${encodeURIComponent(episode.id)}/cover/auto`, { method: 'POST', signal: controller.signal });
            if (!made.ok) continue;
            const { item } = await made.json();
            if (item) setEpisodes(current => current.map(old => old.id === item.id ? item : old));
          } catch { if (controller.signal.aborted) break; }
        }
      }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [generating, phoneOnly]);

  async function changeCover(event, id) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose a cover image up to 5 MB.');
      return;
    }
    setCoverBusy(true);
    const form = new FormData();
    form.set('file', file);
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/drive/${encodeURIComponent(id)}/cover`, { method: 'POST', body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Could not save the cover.');
      setEpisodes(current => current.map(episode => episode.id === id ? data.item : episode));
    } catch (err) { setError(err.message); }
    finally { setCoverBusy(false); }
  }

  return <section className="mt-6 space-y-3 border-t border-zinc-500/30 pt-5">
    <h2 className="text-lg font-semibold">Your episodes</h2>
    {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
    {!episodes.length && !error && <p className="text-sm text-zinc-600 dark:text-zinc-400">Episodes you create appear here.</p>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {episodes.map(episode => <article key={episode.id} className="min-w-0 rounded-2xl border border-zinc-500/30 p-3">
        <button type="button" aria-label={`Play ${episode.meta?.title || episode.name}`}
          onClick={() => setEpisodeId(episode.id)}
          className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-violet-800 to-slate-950 text-white">
          {episode.meta?.cover?.startsWith('data:image/jpeg;base64,') &&
            <img alt="" className="absolute inset-0 h-full w-full object-cover" src={episode.meta.cover} />}
          <Headphones className="relative h-9 w-9 rounded-full bg-black/60 p-2" />
        </button>
        <p className="mt-2 break-words text-sm font-semibold">{episode.title || episode.meta?.title || episode.name}</p>
        {!phoneOnly && <label className="mt-2 inline-block cursor-pointer text-xs text-indigo-500">
          {episode.meta?.cover ? 'Replace artwork' : 'Upload artwork'}
          <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={coverBusy}
            onChange={event => changeCover(event, episode.id)} />
        </label>}
        {phoneOnly && episodeId === episode.id && Array.isArray(episode.lines) && (
          <div className="mt-2 space-y-2 border-t border-zinc-500/20 pt-2 text-[11px]">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => playPodcastLines(episode.lines, episode.language, (idx) => setSpeakingLineIdx(idx))}
                className="rounded-lg bg-pink-600 px-2.5 py-1 font-bold text-white cursor-pointer"
              >
                Play Hosts
              </button>
              <button
                type="button"
                onClick={() => { stopDeviceSpeech(); setSpeakingLineIdx(-1); }}
                className="rounded-lg border border-zinc-400/40 px-2.5 py-1 font-bold cursor-pointer"
              >
                Stop
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1 text-zinc-600 dark:text-zinc-300">
              {episode.lines.map((line, i) => (
                <p key={i} className={speakingLineIdx === i ? 'font-bold text-pink-500' : ''}>
                  <strong>{line.speaker}:</strong> {line.text}
                </p>
              ))}
            </div>
          </div>
        )}
        {!phoneOnly && episodeId === episode.id && (audio
          ? <audio autoPlay controls src={audio} className="mt-2 w-full" />
          : <p className="text-xs text-zinc-600 dark:text-zinc-400">Loading audio…</p>)}
      </article>)}
    </div>
  </section>;
}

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

const DOWNLOAD_STARTERS = [
  'Attention Is All You Need arXiv PDF',
  'Ollama Linux release notes',
  'Reserve Bank of India annual report PDF',
];

/** Ultrarealistic specialized studios for Media, Audio, Research, Fact Check, Translation and Downloads. */
export default function MediaToolsStudio({
  studioKind,
  onSelectStudio,
  jobBusy,
  setJobBusy,
  setJobError,
  setJobSteps,
  setJobResult,
  runStreamJob,
}) {
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [voiceLanguage, setVoiceLanguage] = useState('en');
  const [podcastLength, setPodcastLength] = useState('short');
  const [onlineVoice, setOnlineVoice] = useState(false);
  const [voiceSpeed, setVoiceSpeed] = useState(1);
  const [audioVoice, setAudioVoice] = useState('female');
  const [clipFile, setClipFile] = useState(null);
  const [clipPreview, setClipPreview] = useState('');
  useEffect(() => {
    if (!clipFile) { setClipPreview(''); return; }
    const url = URL.createObjectURL(clipFile);
    setClipPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [clipFile]);
  const [clipInstruction, setClipInstruction] = useState('');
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


  const phoneOnly = isNativeApp() && !loadLink()?.url;
  const isMediaStudio = studioKind === 'audio' || studioKind === 'music' || studioKind === 'podcast' || studioKind === 'clip';

  const runPhoneJob = async (work) => {
    setJobBusy(true);
    setJobError('');
    setJobSteps?.([]);
    setJobResult?.(null);
    try {
      const item = await work((stepText) => {
        if (stepText) setJobSteps?.((prev) => [...prev.slice(-5), stepText]);
      });
      if (item) setJobResult?.(item);
    } catch (err) {
      setJobError(err?.message || 'Could not complete mobile task.');
    } finally {
      setJobSteps?.([]);
      setJobBusy(false);
    }
  };

  if (isMediaStudio) {
    const wordCount = mediaPrompt.trim().split(/\s+/).filter(Boolean).length;
    const estSeconds = Math.max(2, Math.round(wordCount / 2.4));

    return (
      <div className="space-y-5">
        {(studioKind === 'audio' || studioKind === 'podcast') && <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#141622]/90 backdrop-blur p-3.5 text-xs sm:text-sm">
          <label className="flex items-center justify-between sm:justify-start gap-2 font-semibold">
            <span>Language</span>
            <select className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-bold outline-none" value={voiceLanguage} onChange={e => setVoiceLanguage(e.target.value)}>
              {VOICE_LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          {studioKind === 'podcast' ? <label className="flex items-center justify-between sm:justify-start gap-2 font-semibold">
            <span>Target duration</span>
            <select className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-bold outline-none" value={podcastLength} onChange={e => setPodcastLength(e.target.value)}>
              <option value="short">3 minutes</option><option value="medium">6 minutes</option><option value="long">10 minutes</option>
            </select>
          </label> : <label className="flex items-center justify-between sm:justify-start gap-2 font-semibold">
            <span>Speaking pace</span>
            <select className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-bold outline-none" value={voiceSpeed} onChange={e => setVoiceSpeed(Number(e.target.value))}>
              <option value={0.85}>Relaxed</option><option value={1}>Standard</option><option value={1.15}>Faster</option>
            </select>
          </label>}
          {studioKind === 'audio' && voiceLanguage === 'en' && <label className="inline-flex items-center gap-2 font-semibold cursor-pointer"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={onlineVoice} onChange={e => setOnlineVoice(e.target.checked)} /> Use online neural voice</label>}
          <span className="text-[11px] text-zinc-600 dark:text-zinc-400 sm:col-span-2 lg:w-full">Online neural voices send the script to Microsoft. Offline voiceover supports English.</span>
        </div>}

        {/* Top Media Lab Studio Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="grid w-full grid-cols-2 gap-1 rounded-2xl bg-zinc-100 dark:bg-zinc-900 p-1 border border-zinc-200 dark:border-zinc-800 sm:inline-flex sm:w-auto sm:flex-wrap">
            {MEDIA_TABS.map(([id, label, Icon]) => {
              const active = studioKind === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={jobBusy || active}
                  onClick={() => onSelectStudio(id, label)}
                  className={`inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-xl px-2 py-2 text-left text-xs font-semibold transition cursor-pointer sm:px-3.5 ${
                    active
                      ? 'bg-white dark:bg-[#22242e] text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-indigo-500 dark:text-indigo-400' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
            Output saves automatically inside <strong className="text-zinc-700 dark:text-zinc-300">Drive</strong>
          </span>
        </div>

        {/* Voiceover Studio */}
        {studioKind === 'audio' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Narration Script</span>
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
              <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>{wordCount} words · Estimated duration ~{wordCount ? Math.round(estSeconds / voiceSpeed) : 0}s</span>
                <span>Saved as playable audio in Drive</span>
              </div>
            </div>

            <div className="lg:col-span-4 space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400">Choose Voice Persona</p>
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
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">{sub}</p>
                    </div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => (phoneOnly
                  ? runPhoneJob((onProgress) => phoneGenerateVoiceover({
                      script: mediaPrompt, voice: audioVoice, language: voiceLanguage, speed: voiceSpeed, onProgress,
                    }))
                  : runStreamJob('/api/studio/audio', { script: mediaPrompt, voice: audioVoice, language: voiceLanguage, speed: voiceSpeed, neural: onlineVoice || voiceLanguage !== 'en' }))}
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
              <span className="text-xs font-bold text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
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
              <span className="text-xs text-zinc-600 dark:text-zinc-400">Uses cloud Lyria/MusicGen or built-in local synthesizer fallback.</span>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => (phoneOnly
                  ? runPhoneJob((onProgress) => phoneComposeMusic({ prompt: mediaPrompt, onProgress }))
                  : runStreamJob('/api/studio/music', { prompt: mediaPrompt }))}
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
              <span className="text-xs font-bold text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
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
              <span className="text-xs text-zinc-600 dark:text-zinc-400">Generates natural back-and-forth dialogue and saves audio in Drive.</span>
              <button
                type="button"
                disabled={jobBusy || !mediaPrompt.trim()}
                onClick={() => {
                  const langLabel = VOICE_LANGUAGES.find(([code]) => code === voiceLanguage)?.[1] || 'English';
                  if (phoneOnly) {
                    runPhoneJob((onProgress) => phoneProducePodcast({
                      topic: mediaPrompt, length: podcastLength, voiceLanguage, language: langLabel, onProgress,
                    }));
                    return;
                  }
                  runStreamJob('/api/studio/podcast', { topic: mediaPrompt, length: podcastLength, voice_language: voiceLanguage, language: langLabel });
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-pink-600 hover:bg-pink-500 px-5 py-2.5 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
              >
                {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Headphones className="w-3.5 h-3.5" />}
                <span>{jobBusy ? 'Producing Episode…' : 'Produce Podcast'}</span>
              </button>
            </div>
          </div>
        )}

        {studioKind === 'podcast' && <PodcastLibrary generating={jobBusy} phoneOnly={phoneOnly} />}

        {/* Highlight Cutter */}
        {studioKind === 'clip' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 to-indigo-500/5 p-4">
              <p className="flex items-center gap-2 text-sm font-bold"><Scissors className="h-4 w-4 text-sky-500" /> Trim a highlight</p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">Choose the start and duration. Preview or download the resulting MP4 here.</p>
            </div>
            <label className="block space-y-2 rounded-2xl border border-dashed border-sky-500/40 bg-sky-500/5 p-4">
              <span className="block font-semibold">Upload a video</span>
              <span className="block text-xs text-zinc-600 dark:text-zinc-400">MP4, MOV, M4V, MKV or WebM up to 100 MB. Processed on the connected SMARAN computer.</span>
              <input type="file" accept=".mp4,.mov,.m4v,.mkv,.webm" disabled={jobBusy}
                className="block w-full text-sm" onChange={event => {
                  const file = event.target.files?.[0];
                  if (file?.size > 100 * 1024 * 1024) {
                    event.target.value = '';
                    setClipFile(null);
                    setJobError('Choose a video up to 100 MB.');
                    return;
                  }
                  setJobError('');
                  setClipFile(file || null);
                }} />
            </label>
            {clipPreview && <video controls playsInline preload="metadata" src={clipPreview} className="max-h-72 w-full rounded-xl bg-black" />}
            <div className="space-y-1.5">
              <label htmlFor="highlight-source" className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Local video file path</label>
              <input
                id="highlight-source"
                value={clipPath}
                disabled={Boolean(clipFile) || jobBusy}
                onChange={(e) => setClipPath(e.target.value)}
                placeholder="e.g. C:\Videos\product_demo.mp4 or /home/user/Videos/demo.mp4"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-sky-500"
              />
            </div>
            {clipFile && <label className="block space-y-2 text-sm">
              <span className="font-semibold">Find a highlight by prompt <span className="text-zinc-600 dark:text-zinc-400">(optional)</span></span>
              <textarea rows={2} maxLength={500} disabled={jobBusy} value={clipInstruction}
                onChange={event => setClipInstruction(event.target.value)}
                placeholder="Find where the speaker explains the next steps."
                className="block w-full rounded-xl border border-zinc-500/40 bg-transparent p-3" />
              <span className="block text-xs text-zinc-600 dark:text-zinc-400">Searches spoken content in the first 15 minutes. Your configured AI model reads the transcript.</span>
            </label>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="highlight-start" className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Start time (seconds)</label>
                <input
                  id="highlight-start"
                  type="number" min="0" max="86400" step="0.1"
                  value={clipStart}
                  disabled={Boolean(clipFile && clipInstruction.trim()) || jobBusy}
                  onChange={(e) => setClipStart(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-sky-500"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="highlight-duration" className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Clip duration (seconds)</label>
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
              disabled={jobBusy || (!clipFile && !clipPath.trim()) || !clipStart.trim() || Number(clipStart) < 0 || Number(clipStart) > 86400 || Number(clipDuration) < 1 || Number(clipDuration) > 600}
              onClick={() => {
                const start = Number(clipStart);
                const duration = Number(clipDuration);
                if (phoneOnly) {
                  runPhoneJob((onProgress) => phoneTrimVideo({ file: clipFile, startSec: start, durationSec: duration, onProgress }));
                  return;
                }
                if (!clipFile) {
                  runStreamJob('/api/studio/clip', { path: clipPath.trim(), start_sec: start, duration_sec: duration });
                  return;
                }
                const form = new FormData();
                form.set('file', clipFile);
                form.set('start_sec', String(start));
                form.set('duration_sec', String(duration));
                form.set('instruction', clipInstruction.trim());
                runStreamJob('/api/studio/clip/upload', form);
              }}
              className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 px-5 py-2.5 text-xs font-black text-white shadow-md shadow-sky-500/20 disabled:opacity-40 cursor-pointer"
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
          <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Quick Investigation Starters</span>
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
          onClick={() => (phoneOnly
            ? runPhoneJob((onProgress) => phoneDeepResearch({ question: mediaPrompt, onProgress }))
            : runStreamJob('/api/studio/page', { question: mediaPrompt, mode: 'deep' }))}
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
            <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">Target:</span>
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
            <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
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
            <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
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
              {trOutput || <span className="text-zinc-600 dark:text-zinc-400">Your translated output will appear here…</span>}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={jobBusy || !trText.trim()}
          onClick={async () => {
            setJobBusy(true); setJobError('');
            try {
              if (phoneOnly) {
                const translated = await phoneTranslate({ text: trText, targetLang: trTarget, tone: trTone });
                setTrOutput(translated || '');
                return;
              }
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
          className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 px-5 py-2.5 text-xs font-black text-white shadow-md shadow-violet-500/20 disabled:opacity-40 cursor-pointer"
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
          <span className="text-xs text-zinc-600 dark:text-zinc-400">Breaks text into atomic factual claims and cross-checks live web citations.</span>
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
              if (phoneOnly) {
                const data = await phoneFactCheck({ text: fcText });
                setFcClaims(data.claims || []);
                return;
              }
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
          className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 px-5 py-2.5 text-xs font-black text-white shadow-md shadow-sky-500/20 disabled:opacity-40 cursor-pointer"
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
                <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">{c.why}</p>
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
          <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 mr-1">Try searching:</span>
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
            if (phoneOnly) {
              setDlCandidates(await phoneFindDownloads(dlQuery.trim()));
              return;
            }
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
            <Search className="w-4 h-4 text-zinc-600 dark:text-zinc-400 shrink-0" />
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
            className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 px-5 py-2.5 text-xs font-black text-white shadow-md shadow-cyan-500/20 disabled:opacity-40 cursor-pointer"
          >
            {jobBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>Find Files</span>
          </button>
        </form>

        <div className="space-y-2">
          {dlCandidates.map((c) => (
            <div key={c.url} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#141622]/90 backdrop-blur p-3.5 text-xs">
              <div className="min-w-0">
                <p className="font-bold truncate">{c.name}</p>
                <p className="text-zinc-600 dark:text-zinc-400 truncate font-mono text-[11px]">{c.site} · {c.url}</p>
              </div>
              {c.web_page ? (
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto text-center rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 font-semibold">Open source</a>
              ) : <button
                type="button"
                disabled={jobBusy}
                onClick={() => {
                  if (!phoneOnly) {
                    runStreamJob('/api/studio/download/fetch', { url: c.url, name: c.name });
                    return;
                  }
                  runPhoneJob(async (onProgress) => {
                    onProgress(`Downloading ${c.name} onto phone…`);
                    try {
                      const res = await fetch(c.url);
                      if (!res.ok) throw new Error(String(res.status));
                      const blob = await res.blob();
                      await saveMediaFile(blob, c.name, blob.type || 'application/octet-stream');
                      return {
                        id: `dl_${Date.now()}`,
                        name: c.name,
                        mime: blob.type || 'application/octet-stream',
                        blob,
                        localUrl: URL.createObjectURL(blob),
                      };
                    } catch {
                      window.open(c.url, '_blank', 'noopener,noreferrer');
                      return null;
                    }
                  });
                }}
                className="w-full sm:w-auto rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2.5 font-black text-white shrink-0 cursor-pointer disabled:opacity-50"
              >
                {phoneOnly ? 'Save to Phone' : 'Save to Drive'}
              </button>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return null;
}
