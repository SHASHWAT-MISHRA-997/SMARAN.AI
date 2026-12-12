import React, { useState } from 'react';
import { SwitchCamera, X, Sparkles, ScanEye, Monitor } from 'lucide-react';
import './VisionViewport.css';

/* Vision's camera view.

   It used to be a 144px thumbnail in the corner with "VISION", a flip icon
   and "Stop" squeezed onto one line under it - on a phone the word Stop was
   cut off and the picture was too small to see what was being asked about
   (owner, 2026-12-09: "ui and ux sahi nahi dikhta"). On a phone the camera
   is now the stage, the way a viewfinder is; on a wider screen it is a
   large card beside the character.

   source  'camera' (the call's own camera), 'live-camera' or 'screen'
           (shared with a live session)
   facing  'user' | 'environment' for the call's camera
   state   'listening' | 'thinking' | 'speaking'
*/
export default function VisionViewport({
  videoRef,
  source = 'camera',
  facing = 'environment',
  ready = true,
  state = 'listening',
  speakerName = '',
  progressLabel = '',
  onFlip,
  onClose,
}) {
  const [flips, setFlips] = useState(0);
  const isScreen = source === 'screen';
  const mirrored = source === 'camera' && facing === 'user';
  const sub = isScreen ? 'Screen' : source === 'camera' ? (facing === 'user' ? 'Front' : 'Back') : 'Camera';

  return (
    <div className="vv-shell" data-state={state} data-ready={ready ? 'true' : 'false'} data-screen={isScreen ? 'true' : 'false'}>
      <div className="vv-ring-wrap" aria-hidden="true"><div className="vv-ring" /></div>
      <div className="vv-screen">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="vv-video"
          style={mirrored ? { transform: 'scaleX(-1)' } : undefined}
        />

        {!ready && (
          <div className="vv-loading" role="status">
            <span className="vv-loading-ring" aria-hidden="true" />
            <span>Opening camera…</span>
          </div>
        )}

        <div className="vv-shade-top" aria-hidden="true" />
        <div className="vv-shade-bottom" aria-hidden="true" />
        <div className="vv-vignette" aria-hidden="true" />

        {/* The frame she looks through: four corners that close in and
            brighten while she is looking, and a scan that sweeps the picture. */}
        {!isScreen && (
          <div className="vv-frame" aria-hidden="true">
            <span className="vv-corner vv-tl" />
            <span className="vv-corner vv-tr" />
            <span className="vv-corner vv-bl" />
            <span className="vv-corner vv-br" />
            <span className="vv-reticle" />
          </div>
        )}
        <div className="vv-scan" aria-hidden="true" />
        <div className="vv-flash" aria-hidden="true" />

        <div className="vv-top">
          <div className="vv-pill">
            <span className="vv-live-dot" aria-hidden="true" />
            <span>Vision</span>
            <span className="vv-sub">· {sub}</span>
          </div>
          <div className="vv-actions">
            {source === 'camera' && onFlip && (
              <button
                type="button"
                className="vv-btn"
                onClick={() => { setFlips((n) => n + 1); onFlip(); }}
                title={facing === 'user' ? 'Use the back camera' : 'Use the front camera'}
                aria-label={facing === 'user' ? 'Use the back camera' : 'Use the front camera'}
              >
                <SwitchCamera className="vv-flip-icon" style={{ transform: `rotate(${flips * 180}deg)` }} />
              </button>
            )}
            <button
              type="button"
              className="vv-btn"
              onClick={onClose}
              title={isScreen ? 'Stop sharing the screen' : 'Turn the camera off'}
              aria-label={isScreen ? 'Stop sharing the screen' : 'Turn the camera off'}
            >
              <X />
            </button>
          </div>
        </div>

        <div className="vv-bottom">
          <div className="vv-status" aria-live="polite">
            {state === 'thinking' ? (
              <>
                <ScanEye className="vv-status-icon vv-status-icon-look" aria-hidden="true" />
                <span className="vv-shimmer">{progressLabel || 'Looking closely…'}</span>
              </>
            ) : state === 'speaking' ? (
              <>
                <span className="vv-bars" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                <span>{speakerName ? `${speakerName} is answering` : 'Answering'}</span>
              </>
            ) : (
              <>
                {isScreen
                  ? <Monitor className="vv-status-icon" aria-hidden="true" />
                  : <Sparkles className="vv-status-icon" aria-hidden="true" />}
                <span>{isScreen ? 'Ask about anything on your screen' : 'Point at anything and ask'}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
