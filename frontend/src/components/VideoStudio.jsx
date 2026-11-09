import React from 'react';
import { Film } from 'lucide-react';
import CloudVideo from './CloudStudio';
import PhoneStudio from './PhoneStudio';
import { isNativeApp, loadLink } from '../utils/hostLink';

/**
 * A screen for making short clips - in the cloud only.
 *
 * The "This PC" tab (LTX-Video after a 3 GB PyTorch download) was removed by
 * the owner (2026-11-09): with Windows' Smart App Control on, Windows refuses
 * the unsigned PyTorch files, so it ended in an error after the download.
 * Clips are made free on Hugging Face (Wan 2.2, LTX-Video), no key needed.
 */
const VideoStudio = () => (
  <div className="h-full overflow-y-auto p-4 sm:p-6">
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-black text-zinc-900 dark:text-white">
          <Film className="h-5 w-5 text-indigo-500" /> Video
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Made free in the cloud - Wan 2.2 and LTX-Video on Hugging Face, no key needed. About a minute;
          the video is saved on this computer.
        </p>
      </div>
      {/* A phone with no PC linked makes it itself: there is no computer to ask. */}
      {isNativeApp() && !loadLink()?.url ? <PhoneStudio kind="video" /> : <CloudVideo kind="video" />}
    </div>
  </div>
);

export default VideoStudio;
