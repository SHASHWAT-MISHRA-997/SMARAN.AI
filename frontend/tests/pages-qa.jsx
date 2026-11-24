/* Isolated UI test for Pages: a document, a sheet and a deck, with the
 * backend faked in the browser - no sign-in. Open /pages-qa.html on the Vite
 * dev server and pick a page in the list. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';

// ?mode=light / ?mode=dark: the page in either theme (dark by default).
document.documentElement.classList.toggle('dark', new URLSearchParams(window.location.search).get('mode') !== 'light');
document.documentElement.classList.toggle('light', new URLSearchParams(window.location.search).get('mode') === 'light');
import PagesView from '../src/components/PagesView';

const THEMES = {
  midnight: { label: 'Midnight', bg: '#0f172a', bg2: '#1e1b4b', fg: '#e2e8f0', accent: '#818cf8', accent2: '#22d3ee', font: 'Inter' },
  paper: { label: 'Paper', bg: '#ffffff', bg2: '#eef2ff', fg: '#1f2937', accent: '#4f46e5', accent2: '#06b6d4', font: 'Inter' },
  neon: { label: 'Neon Tech', bg: '#05010f', bg2: '#1a0b3d', fg: '#f5f3ff', accent: '#a855f7', accent2: '#22d3ee', font: 'Segoe UI' },
};
const now = Date.now() / 1000;
const PAGES = {
  doc1: { id: 'doc1', title: 'Project Proposal', kind: 'page', theme: 'midnight', version: 1, created_at: now, updated_at: now,
    content: `![photo: warehouse robots](${window.location.origin}/scenes/amarya-wide.jpg)
` + '## Summary\nSMARAN.AI keeps work on your own computer, fast and private.\n## Goals\n- Ship the slide editor\n- Make docs look like real documents\n- [ ] Review with the team\n> Simple things done well beat many things done badly.\n## Next steps\n1. Build\n2. Test\n3. Release' },
  sheet1: { id: 'sheet1', title: 'Monthly Budget', kind: 'sheet', theme: 'midnight', version: 1, created_at: now, updated_at: now,
    content: JSON.stringify({ cells: {"A1": "Item", "B1": "Category", "C1": "Amount", "D1": "GST", "A2": "Rent", "B2": "Home", "C2": "25000", "D2": "0", "A3": "Groceries", "B3": "Food", "C3": "8200", "D3": "410", "A4": "Internet", "B4": "Utilities", "C4": "999", "D4": "180", "A5": "Laptop EMI", "B5": "Tech", "C5": "12500", "D5": "2250", "A6": "Total", "C6": "=SUM(C2:C5)", "D6": "=SUM(D2:D5)"} }) },
  deck1: { id: 'deck1', title: 'AGV vs AMR', kind: 'page', theme: 'neon', transition: 'zoom', animation: 'stagger', version: 1, created_at: now, updated_at: now,
    content: '# Evolution of Industrial Mobility\n- Automation is transforming logistics\n- AGVs and AMRs lead mobile automation\n# AGVs: Fixed Path Reliability\n- Fixed paths with wires or markers\n- Predictable in restricted zones' },
};

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const path = new URL(url, window.location.origin).pathname;
  if (!path.startsWith('/api/')) return realFetch(input, init);
  const method = (init.method || 'GET').toUpperCase();
  if (path === '/api/pages' && method === 'GET') return json({ pages: Object.values(PAGES).map(({ content: _content, ...p }) => p), trash: [] });
  if (path === '/api/pages/themes') return json({ themes: THEMES, default: 'midnight' });
  if (path === '/api/pages/recipes') return json({ recipes: [] });
  const one = /^\/api\/pages\/([a-z0-9]+)$/.exec(path);
  if (one && PAGES[one[1]]) {
    if (method === 'PATCH' || method === 'PUT') {
      const patch = JSON.parse(init.body || '{}');
      Object.assign(PAGES[one[1]], patch, { version: PAGES[one[1]].version + 1 });
    }
    return json(PAGES[one[1]]);
  }
  return json({});
};

createRoot(document.getElementById('root')).render(<div className="dark:bg-zinc-950" style={{ height: '100vh', display: 'flex' }}><PagesView /></div>);
