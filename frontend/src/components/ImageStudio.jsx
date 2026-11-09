import React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import CloudVideo from './CloudStudio';
import PhoneStudio from './PhoneStudio';
import { isNativeApp, loadLink } from '../utils/hostLink';

/**
 * A screen for making pictures - in the cloud only.
 *
 * It had a "This PC" tab as well: Stable Diffusion on this computer, after a
 * 3 GB download of PyTorch. With Windows' Smart App Control on - the default
 * on new PCs, and on in the Microsoft Store edition's audience - Windows
 * refuses those unsigned files, so the tab was a download that ended in an
 * error. The owner removed it (2026-11-09). Pictures are made free in the
 * cloud: FLUX with a free NVIDIA key, or Pollinations with no key at all.
 */
const ImageStudio = () => (
  <div className="h-full overflow-y-auto p-4 sm:p-6">
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-black text-zinc-900 dark:text-white">
          <ImageIcon className="h-5 w-5 text-indigo-500" /> Images
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Made free in the cloud in seconds - FLUX.1-dev on your free NVIDIA key, or Pollinations with no key.
          The picture is saved on this computer.
        </p>
      </div>
      {/* A phone with no PC linked makes it itself: there is no computer to ask. */}
      {isNativeApp() && !loadLink()?.url ? <PhoneStudio kind="image" /> : <CloudVideo kind="image" />}
    </div>
  </div>
);

export default ImageStudio;
