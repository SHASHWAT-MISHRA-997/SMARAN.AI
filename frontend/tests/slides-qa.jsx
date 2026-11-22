/* Isolated UI test for the slide editor (DeckView), its thumbnails and
 * Present mode - no sign-in or backend needed. Open /slides-qa.html on the
 * Vite dev server. ?theme=neon&transition=zoom&animation=stagger&present=1 */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';

// ?mode=light / ?mode=dark: the page in either theme (dark by default).
document.documentElement.classList.toggle('dark', new URLSearchParams(window.location.search).get('mode') !== 'light');
document.documentElement.classList.toggle('light', new URLSearchParams(window.location.search).get('mode') === 'light');
import DeckView from '../src/components/DeckView';
import SlideShow from '../src/components/SlideShow';
import { parseBlocks, splitSlides } from '../src/utils/pageBlocks';

// The same as THEMES in backend/app/pages.py.
const THEMES = {
  midnight: { label: 'Midnight', bg: '#0f172a', bg2: '#1e1b4b', fg: '#e2e8f0', accent: '#818cf8', accent2: '#22d3ee', font: 'Inter' },
  paper: { label: 'Paper', bg: '#ffffff', bg2: '#eef2ff', fg: '#1f2937', accent: '#4f46e5', accent2: '#06b6d4', font: 'Inter' },
  sunset: { label: 'Sunset', bg: '#3b0a2a', bg2: '#7c2d12', fg: '#fde7ef', accent: '#fb923c', accent2: '#f472b6', font: 'Georgia' },
  forest: { label: 'Forest', bg: '#0b2b1f', bg2: '#14532d', fg: '#e3f4ea', accent: '#34d399', accent2: '#a3e635', font: 'Georgia' },
  corporate: { label: 'Corporate', bg: '#f8fafc', bg2: '#e2e8f0', fg: '#0f172a', accent: '#1d4ed8', accent2: '#0ea5e9', font: 'Segoe UI' },
  neon: { label: 'Neon Tech', bg: '#05010f', bg2: '#1a0b3d', fg: '#f5f3ff', accent: '#a855f7', accent2: '#22d3ee', font: 'Segoe UI' },
  ocean: { label: 'Ocean', bg: '#082f49', bg2: '#0e7490', fg: '#ecfeff', accent: '#67e8f9', accent2: '#fde047', font: 'Segoe UI' },
  royal: { label: 'Royal', bg: '#1e0b36', bg2: '#4c1d95', fg: '#faf5ff', accent: '#fbbf24', accent2: '#e879f9', font: 'Georgia' },
  minimal: { label: 'Minimal', bg: '#fafaf9', bg2: '#f5f5f4', fg: '#18181b', accent: '#18181b', accent2: '#a1a1aa', font: 'Segoe UI' },
  mint: { label: 'Fresh Mint', bg: '#f0fdfa', bg2: '#ccfbf1', fg: '#134e4a', accent: '#0d9488', accent2: '#f59e0b', font: 'Segoe UI' },
};

// A web address, as decks use (a data: URL is not a media line). Any image the dev server has.
const PICTURE = `${window.location.origin}/scenes/amarya-wide.jpg`;
const DECK = `Opening line about warehouses that run themselves
# Evolution of Industrial Mobility
![photo: modern warehouse with robots](${PICTURE})
- Automation is transforming logistics and manufacturing worldwide
- AGVs and AMRs are the two main mobile automation technologies
- Knowing the difference guides investment decisions
# AGVs: Fixed Path Reliability
- Follow fixed paths using wires, magnets or laser markers
- Predictable in dedicated, restricted zones
- Changing routes takes time and money
# Key differences at a glance
- Navigation: fixed track vs free roaming
- Flexibility: low vs high
- Setup: infrastructure vs software maps
- Cost of change: high vs low
- Safety: zoned vs collaborative
- Scale: per line vs fleet-wide
- Data: limited vs rich telemetry
# Why it matters
> The best automation is the one that adapts as fast as your business does.
# Thank you`;

function App() {
  const params = new URLSearchParams(window.location.search);
  const [title, setTitle] = useState('AGV vs AMR: The Future of Warehouses');
  const [blocks, setBlocks] = useState(() => parseBlocks(DECK));
  const [theme, setTheme] = useState(params.get('theme') || 'neon');
  const [transition, setTransition] = useState(params.get('transition') || 'zoom');
  const [animation, setAnimation] = useState(params.get('animation') || 'stagger');
  const [presenting, setPresenting] = useState(params.get('present') === '1');
  const [background, setBackground] = useState(params.get('background') || 'gradient');
  return (
    <div style={{ height: '100vh' }}>
      <DeckView title={title} onTitle={setTitle} blocks={blocks} commit={setBlocks} themes={THEMES} theme={theme} onTheme={setTheme}
                transition={transition} onTransition={setTransition} animation={animation} onAnimation={setAnimation}
                background={background} onBackground={setBackground}
                onCommand={async (words) => { // the look part of pages.read_look, enough to try the bar here
                  const w = words.toLowerCase();
                  const pick = (list) => list.find((x) => w.includes(x));
                  const t = pick(Object.keys(THEMES)); if (t) setTheme(t);
                  const tr = pick(['flip', 'zoom', 'wipe', 'dissolve', 'morph', 'rotate', 'fade']); if (tr) setTransition(tr);
                  const b = pick(['aurora', 'mesh', 'grid', 'spotlight', 'solid']); if (b) setBackground(b);
                  return 'Done (test page)';
                }}
                onPresent={() => setPresenting(true)} onOutline={() => {}} onAskAi={() => {}} titles={{}} />
      {presenting && <SlideShow slides={splitSlides(title, blocks)} theme={THEMES[theme]} titles={{}} transition={transition}
                                animation={animation} background={background} onClose={() => setPresenting(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
