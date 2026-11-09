import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';

/**
 * A picture, GIF or video clip in a page or on a slide - the media block of
 * utils/pageBlocks.js (`![photo: what it shows](https://...)`).
 *
 * On a slide a video plays on its own, muted and looping, like a moving
 * picture; in the editor it has controls. A file that will not load says so
 * instead of leaving a broken-image icon.
 */
export default function MediaBlock({ block, slide = false, className = '' }) {
  const [failed, setFailed] = useState(false);
  const caption = String(block.text || '').replace(/^(photo|image|picture|gif|video)\s*:\s*/i, '');
  if (!block.url || failed) {
    return (
      <div className={`flex items-center gap-2 rounded-xl border border-dashed border-zinc-400/50 p-4 text-sm opacity-70 ${className}`}>
        <ImageOff className="h-4 w-4 shrink-0" />
        <span>{failed ? `This ${block.kind || 'picture'} did not load${caption ? `: ${caption}` : ''}.` : (caption || 'No file yet')}</span>
      </div>
    );
  }
  const media = block.kind === 'video' ? (
    <video src={block.url} className="h-full w-full rounded-xl object-cover" onError={() => setFailed(true)}
           {...(slide ? { autoPlay: true, muted: true, loop: true, playsInline: true } : { controls: true, preload: 'metadata' })} />
  ) : (
    <img src={block.url} alt={caption} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}
         className={`h-full w-full rounded-xl object-cover ${slide && block.kind !== 'gif' ? 'slide-kenburns' : ''}`} />
  );
  return (
    <figure className={`overflow-hidden ${className}`}>
      <div className={`overflow-hidden rounded-xl ${slide ? 'h-full' : 'max-h-80'}`}>{media}</div>
      {!slide && caption && <figcaption className="mt-1 text-xs text-zinc-500">{caption}</figcaption>}
    </figure>
  );
}
