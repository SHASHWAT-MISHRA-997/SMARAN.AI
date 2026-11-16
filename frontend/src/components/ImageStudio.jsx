import React from 'react';
import CloudVideo from './CloudStudio';
import PhoneStudio from './PhoneStudio';
import { isNativeApp, loadLink } from '../utils/hostLink';
import StudioHeader from './StudioHeader';

/**
 * A screen for making pictures - in the cloud only.
 *
 * It had a "This PC" tab as well: Stable Diffusion on this computer, after a
 * 3 GB download of PyTorch. With Windows' Smart App Control on - the default
 * on new PCs, and on in the Microsoft Store edition's audience - Windows
 * refuses those unsigned files, so the tab was a download that ended in an
 * error. The owner removed it (2026-11-09). Pictures are made free in the
 * cloud: FLUX with a free NVIDIA key, or FLUX on Hugging Face with no key at all.
 */
const ImageStudio = () => (
  <div className="studio-shell h-full overflow-y-auto p-4 sm:p-7">
    <div className="studio-workspace space-y-5">
      <StudioHeader kind="image"/>
      {/* A phone with no PC linked makes it itself: there is no computer to ask. */}
      {isNativeApp() && !loadLink()?.url ? <PhoneStudio kind="image" /> : <CloudVideo kind="image" />}
    </div>
  </div>
);

export default ImageStudio;
