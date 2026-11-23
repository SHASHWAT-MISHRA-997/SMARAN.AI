import { studioOptions } from '../utils/studioOptions';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Play, Square, Sparkles } from 'lucide-react';
import { makeImages, makeVideo } from '../utils/phoneMedia';
import { googleImage, googleVideo } from '../utils/googleMedia';
import PhoneMediaLibrary from './PhoneMediaLibrary';
import { saveLocalMedia } from '../utils/localMediaLibrary';
import { takeStudioPrompt } from '../utils/studioHandoff';
import { saveMediaFile } from '../utils/saveMedia';
import { loadKeys } from '../utils/standalone';
import LocalDreamPanel from './LocalDreamPanel';

/**
 * Images and Video on a phone used on its own (no PC linked): made straight
 * from the phone - see utils/phoneMedia.js.
 */
export default function PhoneStudio({ kind }) {
  const video = kind === 'video';
  const [studioTab, setStudioTab] = useState('online');
  const [prompt, setPrompt] = useState(() => takeStudioPrompt(video ? 'videos' : 'images'));
  const [provider, setProvider] = useState('free');
  const hasGoogleKey = Boolean(loadKeys()?.google?.trim());
  const [count, setCount] = useState(4);
  const [aspect, setAspect] = useState(video ? '9:16' : '1:1');
  const [seconds, setSeconds] = useState(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [error, setError] = useState('');
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [made, setMade] = useState([]);
  const [savedIdx, setSavedIdx] = useState(-1);
  const stopper = useRef(null);
  const promptRef = useRef(null);
  const [nativeOutput, setNativeOutput] = useState(false);
  const requested = studioOptions(prompt);
  const incompatibleSize = !nativeOutput && (video ? (requested.videoResolution && requested.videoResolution !== '720p') || (requested.duration || seconds) > 15 : requested.imageSize && requested.imageSize !== '1K');
  useEffect(() => setNativeOutput(false), [prompt, provider]);
  useEffect(() => () => stopper.current?.abort(), []);
  const stop = () => { stopper.current?.abort(); setBusy(false); setNote('Generation stopped. Finished creations remain in your library.'); };

  const start = async (event, approved = false) => {
    event?.preventDefault();
    if (!prompt.trim() || busy || incompatibleSize) return;
    if (provider === 'gemini' && !approved) { setConfirmPaid(true); return; }
    setConfirmPaid(false);
    const controller = new AbortController();
    stopper.current = controller;
    const current = () => stopper.current === controller && !controller.signal.aborted;
    setBusy(true); setError(''); setMade([]); setNote('Preparing your request…');
    try {
      let saved = 0;
      const keep = async source => {
        if (!current()) throw new DOMException('Stopped', 'AbortError');
        await saveLocalMedia(kind, source, prompt.trim(), controller.signal);
        saved += 1;
        setLibraryRevision(v => v+1);
        if (current()) setMade(previous => [...previous, source]);
      };
      const options = { aspect: requested.aspect || aspect, seconds: nativeOutput ? Math.min(requested.duration || seconds, 15) : requested.duration || seconds, imageSize: nativeOutput ? '1K' : requested.imageSize || '1K', resolution: nativeOutput ? '720p' : requested.videoResolution || '720p', onNote: value => { if(current()) setNote(value); }, signal: controller.signal };
      let result;
      if (provider === 'gemini') {
        setNote(video ? 'Generating native scene audio and dialogue with Google…' : 'Generating with Gemini Image…');
        result = [];
        for (let i = 0; i < (video ? 1 : count); i += 1) {
          const source = await (video ? googleVideo : googleImage)(prompt.trim(), options);
          await keep(source); result.push(source);
        }
      } else if (video) { result = [await makeVideo(prompt.trim(), options)]; await keep(result[0]); }
      else result = await makeImages(prompt.trim(), { ...options, count, onMade: keep });
      if (!saved) throw new Error('The file was not saved to your library.');
      if (current()) setNote(video ? 'Done.' : `${result.length} picture${result.length === 1 ? '' : 's'} made.`);
    } catch (err) {
      if (current() && err.name !== 'AbortError') { setError(err.message); setNote(''); }
    } finally {
      if (stopper.current === controller) setBusy(false);
    }
  };

  const field = 'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  return (
    <>
      {!video && (
        <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Phone image workflows">
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'online'}
            onClick={() => setStudioTab('online')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              studioTab === 'online'
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            Online Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'local'}
            onClick={() => setStudioTab('local')}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              studioTab === 'local'
                ? 'border-violet-500 bg-violet-600 text-white'
                : 'border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            Local Models (Offline)
          </button>
        </div>
      )}
      {!video && studioTab === 'local' ? (
        <LocalDreamPanel mode="phone" onSaved={() => setLibraryRevision((v) => v + 1)} />
      ) : (
      <form onSubmit={start} className="studio-composer space-y-4 p-5 sm:p-6">
      <div className="studio-composer-heading"><h2><Sparkles className="mr-2 inline h-4 w-4 text-violet-400"/>Describe your {video ? 'scene' : 'vision'}</h2></div>
      <textarea ref={promptRef} aria-label="Your prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} disabled={busy}
                placeholder={video ? 'A drone shot over green tea gardens at sunrise' : 'A cosy café in Mumbai on a rainy evening, warm lights'}
                className={field} />
      <div className="studio-output-preview"><span>{requested.aspect || aspect}</span><span>{video ? `${nativeOutput ? Math.min(requested.duration || seconds, 15) : requested.duration || seconds} seconds` : `${count} images`}</span><span>{nativeOutput ? 'Native supported size' : (video ? requested.videoResolution : requested.imageSize) || 'Native supported size'}</span></div>
      {incompatibleSize && <div className="studio-compatibility" role="status"><strong>This free model cannot provide your requested output.</strong>Phone video supports clips up to 15 seconds at native size.<div><button type="button" onClick={()=>setNativeOutput(true)}>Use supported output</button></div></div>}
      {hasGoogleKey && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-zinc-600 dark:text-zinc-400">Engine</span>
          <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setProvider('free')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                provider === 'free' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              100% Free
            </button>
            <button
              type="button"
              onClick={() => setProvider('gemini')}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                provider === 'gemini' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {video ? 'Google Veo (My Key)' : 'Google Imagen (My Key)'}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 text-xs font-bold text-zinc-600 dark:text-zinc-400">
        {video ? (
          <label>Length
            <select value={requested.duration || seconds} onChange={(e) => setSeconds(Number(e.target.value))} disabled={busy || Boolean(requested.duration)} className={`${field} mt-1`}>
              {requested.duration && ![3,5,8,10,15].includes(requested.duration) && <option value={requested.duration}>{requested.duration} seconds (from prompt)</option>}
              <option value={3}>3 seconds</option><option value={5}>5 seconds</option><option value={8}>8 seconds</option><option value={10}>10 seconds</option><option value={15}>15 seconds</option>
            </select>
          </label>
        ) : (
          <label>Pictures
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy} className={`${field} mt-1`}>
              <option value={1}>1</option><option value={2}>2</option><option value={4}>4</option>
            </select>
          </label>
        )}
        <label>Shape
          <select value={requested.aspect || aspect} onChange={(e) => setAspect(e.target.value)} disabled={busy || Boolean(requested.aspect)} className={`${field} mt-1`}>
            <option value="9:16">9:16 phone</option><option value="1:1">1:1 square</option><option value="16:9">16:9 wide</option>
          </select>
        </label>
      </div>
      {busy ? (
        <button type="button" onClick={stop} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/50 px-4 py-2 text-sm font-bold text-rose-500">
          <Square className="h-4 w-4" /> Stop
        </button>
      ) : (
        <button type="submit" disabled={!prompt.trim() || incompatibleSize} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">
          <Play className="h-4 w-4" /> Make {video ? 'the video' : count > 1 ? `${count} pictures` : 'the picture'}
        </button>
      )}
      {note && <p className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{note}</p>}
      {error && <div role="alert" className="media-library-error">{error}</div>}
      {made.length > 0 && (
        <div className={video ? '' : 'grid grid-cols-2 gap-2'}>
          {made.map((url, idx) => (
            <div key={url} className="space-y-1.5">
              {video ? (
                <video
                  src={url}
                  controls
                  controlsList="nodownload"
                  playsInline
                  preload="auto"
                  onLoadedData={(e) => { if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.08; }}
                  className="w-full rounded-xl bg-black"
                />
              ) : <img src={url} alt={prompt} className="w-full rounded-xl" />}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const isWebm = video && String(url).includes('video/webm');
                      const ext = video ? (isWebm ? 'webm' : 'mp4') : 'png';
                      const name = `smaran-${kind}-${Date.now()}-${idx + 1}.${ext}`;
                      await saveMediaFile(url, name, video ? (isWebm ? 'video/webm' : 'video/mp4') : 'image/png');
                      setSavedIdx(idx);
                      setTimeout(() => setSavedIdx((v) => (v === idx ? -1 : v)), 3000);
                    } catch {
                      setError('Could not save — please try again.');
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${savedIdx === idx ? 'bg-emerald-600 text-white' : 'bg-violet-600/15 text-violet-300 hover:bg-violet-600/25'}`}
                >
                  <Download className="h-3.5 w-3.5" /> {savedIdx === idx ? 'Saved to Downloads ✓' : 'Download'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
        Free, no API key, no watermark - made by free public AI services, which are sometimes busy. Finished files are saved in the library on this phone.
      </p>
      {confirmPaid && <div role="dialog" aria-label="Confirm paid generation" className="space-y-2 rounded-xl border border-zinc-300 p-3 text-sm dark:border-zinc-700">
        <p>This generation uses your Google API quota and can incur provider charges. Consumer-app free credits do not apply.</p>
        <button type="button" onClick={()=>start(undefined,true)} className="mr-4 font-bold text-indigo-500">Confirm generation</button>
        <button type="button" onClick={()=>setConfirmPaid(false)}>Cancel</button>
      </div>}
    </form>
      )}
    <PhoneMediaLibrary kind={kind} revision={libraryRevision} onCreate={()=>promptRef.current?.focus()} onEdit={value=>{setPrompt(value); promptRef.current?.focus();}} onDelete={() => setMade([])} /></>
  );
}
