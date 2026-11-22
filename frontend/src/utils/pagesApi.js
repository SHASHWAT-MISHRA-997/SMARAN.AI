import { saveBlob } from './saveFile';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

import { isNativeApp, loadLink } from './hostLink';

/**
 * What the Pages editor and the Sheet editor share: the /api/pages calls,
 * saving with versions, and exporting (backend: app/pages.py).
 */

const noBackend = () => isNativeApp() && !loadLink()?.url;

export const pagesApi = (path, options) => apiAt('/api/pages', path, options);
/* Meeting notes for a page (backend: app/meetings.py). */
export const meetingsApi = (path, options) => apiAt('/api/meetings', path, options);

export async function uploadMeetingRecording(pageId, payload) {
  if (noBackend()) {
    const clean = String(payload?.browser_transcript || '').trim();
    if (!clean) throw new Error('No speech captured in offline mode.');
    const key = `smaran_page_transcript_${pageId}`;
    const prev = localStorage.getItem(key) || '';
    const next = prev ? `${prev}\n\n**You** (00:00): ${clean}` : `**You** (00:00): ${clean}`;
    localStorage.setItem(key, next);
    return { phase: 'done', page_id: pageId, transcript: next, error: '' };
  }
  return meetingsApi(`/${encodeURIComponent(pageId)}/upload`, {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  });
}

async function apiAt(base, path, options = {}) {
  // A phone with no computer paired keeps its Office Suite on the phone
  // (utils/localPages.js) - the same editor as the computer (2026-11-23).
  if (noBackend() && base === '/api/pages') {
    const { localPagesApi } = await import('./localPages.js');
    return localPagesApi(path, options);
  }
  const res = await fetchWithAuth(`${API_BASE}${base}${path}`, {
    ...options,
    headers: options.body instanceof FormData ? options.headers : { 'Content-Type': 'application/json', ...options.headers },
  });
  if (options.raw) {
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`);
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.detail || `HTTP ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return data;
}

const SAVE_AFTER_MS = 700;

/**
 * Saves a page a moment after the last change, carrying the version it
 * started from. A save from an older version (the page open in another
 * window) comes back 409 and is reported, never forced over the newer text.
 */
export function usePageSave(page, onSaved) {
  const [status, setStatus] = useState('Saved');
  const [conflict, setConflict] = useState(false);
  const version = useRef(page.version);
  const pending = useRef(null);
  const timer = useRef(null);
  const saving = useRef(null);
  const savedHandler = useRef(onSaved); savedHandler.current = onSaved;

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    while (saving.current) await saving.current;
    const change = pending.current;
    if (!change) return true;
    pending.current = null;
    setStatus('Saving…');
    const operation = (async () => { try {
      const saved = await pagesApi(`/${page.id}`, { method: 'PUT', body: JSON.stringify({ version: version.current, ...change }) });
      version.current = saved.version;
      setStatus('Saved');
      savedHandler.current(saved);
      return true;
    } catch (err) {
      pending.current = { ...change, ...pending.current };
      if (err.status === 409) { setConflict(true); setStatus('Not saved — your changes remain in this editor'); return false; }
      setStatus(`Not saved: ${err.message}`);
      return false;
    } })();
    saving.current = operation;
    try { return await operation; } finally { saving.current = null; }
  }, [page.id]);

  const queue = useCallback((change) => {
    pending.current = { ...pending.current, ...change };
    setStatus('Editing…');
    clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_AFTER_MS);
  }, [save]);

  // Leaving the page (another page, another view, closing) saves what is left.
  useEffect(() => () => { if (pending.current) save(); }, [save]);

  return { status, setStatus, conflict, save, queue };
}

/**
 * A page exported as `format`. In the desktop window the backend saves it to
 * Documents\SMARAN.AI and shows it in Explorer (a browser-style download goes
 * nowhere there); in a browser it downloads. Returns what to tell the person.
 */
/**
 * Mermaid diagrams drawn as pictures for a Word, PDF, HTML or PowerPoint file.
 * The backend cannot run Mermaid, so each ```mermaid block in the saved page
 * is drawn here, uploaded as a page asset, and named in the export request in
 * order; the backend puts each picture where its block was. A diagram that
 * will not draw is left as its text ("-" keeps the order).
 */
async function diagramsFor(pageId, format) {
  if (!['docx', 'pdf', 'html', 'pptx', 'slides'].includes(format)) return '';
  let content = '';
  try { content = (await pagesApi(`/${pageId}`)).content || ''; } catch { return ''; }
  const { parseBlocks } = await import('./pageBlocks.js');
  const codes = parseBlocks(content).filter((b) => b.type === 'code' && b.language === 'mermaid').map((b) => b.text);
  if (!codes.length) return '';
  const { mermaidPng } = await import('../components/MermaidDiagram.jsx');
  const names = [];
  for (const code of codes) {
    try {
      const form = new FormData();
      form.append('file', new File([await mermaidPng(code)], 'diagram.png', { type: 'image/png' }));
      const asset = await pagesApi('/assets', { method: 'POST', body: form });
      names.push(/\/api\/pages\/assets\/([a-f0-9]{64}\.png)$/.exec(asset.url || '')?.[1] || '-');
    } catch { names.push('-'); }
  }
  return names.some((n) => n !== '-') ? `&diagrams=${names.join(',')}` : '';
}

export async function exportPage(pageId, format) {
  if (noBackend()) {
    const { exportLocal } = await import('./localPages.js');
    const where = await exportLocal(pageId, format);
    return where ? `Saved to ${typeof where === 'string' ? where : 'Downloads'}` : 'Saved';
  }
  const res = await pagesApi(`/${pageId}/export?format=${format}${await diagramsFor(pageId, format)}`, { raw: true });
  const header = res.headers.get('content-disposition') || '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  const name = (star && decodeURIComponent(star[1])) || /filename="([^"]+)"/.exec(header)?.[1] || `page.${format}`;
  // Save dialog in the desktop window, Downloads on a phone, and a notice
  // either way (utils/saveFile). It used to save twice in the desktop window
  // (a download that went nowhere, then a silent copy in Documents).
  const where = await saveBlob(await res.blob(), name);
  return where ? `Saved ${name}` : 'Save cancelled';
}
