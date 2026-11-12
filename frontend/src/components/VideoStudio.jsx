import React from 'react';
import CloudVideo from './CloudStudio';
import PhoneStudio from './PhoneStudio';
import { isNativeApp, loadLink } from '../utils/hostLink';
import StudioHeader from './StudioHeader';

/**
 * A screen for making short clips - in the cloud only.
 *
 * The "This PC" tab (LTX-Video after a 3 GB PyTorch download) was removed by
 * the owner (2026-11-09): with Windows' Smart App Control on, Windows refuses
 * the unsigned PyTorch files, so it ended in an error after the download.
 * Clips are made free on Hugging Face (Wan 2.2, LTX-Video), no key needed.
 */
const VideoStudio = () => (
  <div className="studio-shell h-full overflow-y-auto p-4 sm:p-7">
    <div className="studio-workspace space-y-5">
      <StudioHeader kind="video"/>
      {/* A phone with no PC linked makes it itself: there is no computer to ask. */}
      {isNativeApp() && !loadLink()?.url ? <PhoneStudio kind="video" /> : <CloudVideo kind="video" />}
    </div>
  </div>
);

export default VideoStudio;
