import React, { useEffect, useState } from 'react';
import { ImageOff, RefreshCw } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { mediaCss, readMedia } from '../utils/mediaAttrs';

/**
 * A picture, GIF or video clip in a page or on a slide - the media block of
 * utils/pageBlocks.js (`![photo: what it shows](https://...)`).
 *
 * On a slide a video plays on its own, muted and looping, like a moving
 * picture; in the editor it has controls. A file that will not load offers
 * a clean retry state or fallback instead of a dead container.
 */
export default function MediaBlock({ block, slide = false, className = '', fill = false, label: figureLabel = '' }) {
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState('');
  const [key, setKey] = useState(0);
  // A "video" whose file turns out to be a picture is shown as one rather
  // than as a broken player.
  const [asImage, setAsImage] = useState(false);

  useEffect(() => {
    setFailed(false);
    setAsImage(false);
    setSource('');
    if (block.url?.startsWith('local-asset:')) {
      // Kept on this phone (utils/localPages.js).
      let objectUrl;
      let live = true;
      import('../utils/localPages.js').then(({ assetBlob }) => assetBlob(block.url)).then((blob) => {
        if (!live) return;
        if (!blob) { setFailed(true); return; }
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      }).catch(() => setFailed(true));
      return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }
    if (!block.url?.startsWith('/api/pages/assets/')) {
      // If Wikimedia or external sent an .ogv file which Chromium cannot decode,
      // mark it as needing fallback
      if (block.kind === 'video' && block.url?.toLowerCase().endsWith('.ogv')) {
        setFailed(true);
        return;
      }
      setSource(block.url || '');
      return;
    }
    const controller = new AbortController();
    let objectUrl;
    fetchWithAuth(`${API_BASE}${block.url}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Media unavailable');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [block.url, block.kind, key]);

  // Settings (size, crop, focus, alignment) ride in the label - utils/mediaAttrs.js.
  const { caption: label, attrs } = readMedia(block.text);
  const caption = label.replace(/^(photo|image|picture|gif|video)\s*:\s*/i, '');
  const pictureCss = mediaCss(attrs);

  if (!block.url || failed) {
    return (
      <div className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-400/40 bg-zinc-900/40 p-6 text-center text-sm ${className}`}>
        <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
          <ImageOff className="h-5 w-5 shrink-0 text-amber-400" />
          <span className="font-medium text-zinc-200">
            {failed ? `Media preview unavailable${caption ? `: ${caption}` : ''}` : (caption || 'No media specified')}
          </span>
        </div>
        <p className="max-w-md text-xs text-zinc-600 dark:text-zinc-400">
          {failed
            ? 'The remote media server could not stream this clip on this device. You can replace or upload your own file.'
            : 'You can attach or upload an image, GIF, or video here.'}
        </p>
        <div className="mt-2 flex items-center gap-2">
          {failed && (
            <button
              type="button"
              onClick={() => { setFailed(false); setKey((k) => k + 1); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
            >
              <RefreshCw className="h-3 w-3" /> Retry load
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!source) {
    return (
      <div className={`flex items-center justify-center rounded-xl border border-dashed border-zinc-400/40 p-6 text-sm text-zinc-600 dark:text-zinc-400 ${className}`} role="status">
        Loading media preview…
      </div>
    );
  }

  const media = block.kind === 'video' && !asImage ? (
    <video
      key={`vid-${key}`}
      src={source}
      style={pictureCss}
      className={`${slide ? 'h-full' : ''} w-full rounded-xl ${fill || attrs.crop ? 'object-cover' : 'object-contain'}`}
      onError={() => setAsImage(true)}
      {...(slide
        ? { autoPlay: true, muted: true, loop: true, playsInline: true }
        : { controls: true, preload: 'metadata' })}
    />
  ) : (
    <img
      key={`img-${key}`}
      src={source}
      alt={caption}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={pictureCss}
      className={`${slide ? 'h-full' : ''} w-full rounded-xl ${fill || attrs.crop ? 'object-cover' : 'object-contain'}`}
    />
  );

  return (
    <figure className={`overflow-hidden ${className}`}
            style={slide ? undefined : attrs.wrap ? { width: '100%' } : { width: `${attrs.w || 100}%`, marginLeft: attrs.align === 'left' ? 0 : 'auto', marginRight: attrs.align === 'right' ? 0 : 'auto' }}>
      <div className={`overflow-hidden rounded-xl ${slide ? 'h-full' : attrs.crop ? '' : 'max-h-[32rem]'}`}>{media}</div>
      {!slide && (caption || figureLabel) && <figcaption className="mt-1 text-center text-xs text-zinc-600 dark:text-zinc-400">{figureLabel && <b>{figureLabel}: </b>}{caption}</figcaption>}
    </figure>
  );
}
