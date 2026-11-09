import React, { useRef, useState } from 'react';
import { Download, Loader2, Play, Square } from 'lucide-react';
import { makeImages, makeVideo } from '../utils/phoneMedia';
import { takeStudioPrompt } from '../utils/studioHandoff';

/**
 * Images and Video on a phone used on its own (no PC linked): made straight
 * from the phone - see utils/phoneMedia.js.
 */
export default function PhoneStudio({ kind }) {
  const video = kind === 'video';
  const [prompt, setPrompt] = useState(() => takeStudioPrompt(video ? 'videos' : 'images'));
  const [count, setCount] = useState(4);
  const [aspect, setAspect] = useState(video ? '9:16' : '1:1');
  const [seconds, setSeconds] = useState(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [made, setMade] = useState([]);
  const stopper = useRef(null);

  const start = async (event) => {
    event.preventDefault();
    if (!prompt.trim() || busy) return;
    stopper.current = new AbortController();
    setBusy(true); setError(''); setMade([]);
    try {
      const options = { aspect, onNote: setNote, signal: stopper.current.signal };
      const result = video ? [await makeVideo(prompt.trim(), { ...options, seconds })]
        : await makeImages(prompt.trim(), { ...options, count });
      setMade(result);
      setNote(video ? 'Done.' : `${result.length} picture${result.length === 1 ? '' : 's'} made.`);
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
      setNote('');
    } finally {
      setBusy(false);
    }
  };

  const field = 'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  return (
    <form onSubmit={start} className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} disabled={busy}
                placeholder={video ? 'A drone shot over green tea gardens at sunrise' : 'A cosy café in Mumbai on a rainy evening, warm lights'}
                className={field} />
      <div className="grid grid-cols-2 gap-2 text-xs font-bold text-zinc-500">
        {video ? (
          <label>Length
            <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} disabled={busy} className={`${field} mt-1`}>
              <option value={3}>3 seconds</option><option value={5}>5 seconds</option><option value={8}>8 seconds</option>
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
          <select value={aspect} onChange={(e) => setAspect(e.target.value)} disabled={busy} className={`${field} mt-1`}>
            <option value="9:16">9:16 phone</option><option value="1:1">1:1 square</option><option value="16:9">16:9 wide</option>
          </select>
        </label>
      </div>
      {busy ? (
        <button type="button" onClick={() => stopper.current?.abort()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/50 px-4 py-2 text-sm font-bold text-rose-500">
          <Square className="h-4 w-4" /> Stop
        </button>
      ) : (
        <button type="submit" disabled={!prompt.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">
          <Play className="h-4 w-4" /> Make {video ? 'the video' : count > 1 ? `${count} pictures` : 'the picture'}
        </button>
      )}
      {note && <p className="flex items-center gap-2 text-xs text-zinc-500">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{note}</p>}
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {made.length > 0 && (
        <div className={video ? '' : 'grid grid-cols-2 gap-2'}>
          {made.map((url) => (
            <div key={url} className="space-y-1">
              {video ? <video src={url} controls playsInline className="w-full rounded-xl" />
                : <img src={url} alt={prompt} className="w-full rounded-xl" />}
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                <Download className="h-3.5 w-3.5" /> Open to save
              </a>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-zinc-500">
        Made from this phone: pictures by Pollinations (free, no key), video by LTX-Video on Hugging Face (free,
        limited GPU time a day). Only your description is sent to them.
      </p>
    </form>
  );
}
