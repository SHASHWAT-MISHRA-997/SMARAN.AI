import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { inDesktopWindow } from './device';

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
export async function exportPage(pageId, format) {
  try {
    const res = await pagesApi(`/${pageId}/export?format=${format}`, { raw: true });
    const header = res.headers.get('content-disposition') || '';
    const name = (/filename\*=UTF-8''([^;]+)/i.exec(header) && decodeURIComponent(/filename\*=UTF-8''([^;]+)/i.exec(header)[1]))
      || /filename="([^"]+)"/.exec(header)?.[1] || `page.${format}`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (inDesktopWindow()) {
      pagesApi(`/${pageId}/export?format=${format}`, { method: 'POST' }).catch(() => {});
    }
    return `Downloaded ${name}`;
  } catch (err) {
    if (inDesktopWindow()) {
      await pagesApi(`/${pageId}/export?format=${format}`, { method: 'POST' });
      return 'Saved to Documents\\SMARAN.AI';
    }
    throw err;
  }
}
