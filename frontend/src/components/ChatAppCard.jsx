import React, { useEffect, useRef, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/* An app inside a chat message (backend app/chat_apps.py).

   The page runs in a frame sandboxed without allow-same-origin and forbids
   itself the network, so the only way it can do anything is to ask here over
   postMessage. Each request is checked against the frame it came from, then
   handed to the backend, which checks it against what the app declared:
   its own saved data, its declared actions, or text for the chat box. */

export const APP_MARKER = /^\[\[smaran-app:([a-z][a-z0-9-]{1,31}):([A-Za-z0-9_-]{4,64})\]\]$/;

export const appMarker = (appId) => {
  const instance = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
  return `[[smaran-app:${appId}:${instance}]]`;
};

async function api(path, init) {
  const res = await fetchWithAuth(`${API_BASE}/api/apps/${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `The app request failed (${res.status}).`);
  return data;
}

export default function ChatAppCard({ appId, instance }) {
  const frame = useRef(null);
  const [html, setHtml] = useState('');
  const [height, setHeight] = useState(180);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api(`${appId}/page`).then((d) => { if (live) setHtml(d.html); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [appId]);

  useEffect(() => {
    const onMessage = async (event) => {
      const d = event.data;
      // Only this card's own frame, and only the shape the bridge sends.
      if (!frame.current || event.source !== frame.current.contentWindow || !d || d.smaran !== 1) return;
      if (d.type === 'resize') {
        setHeight(Math.max(120, Math.min(720, Number(d.height) || 180)));
        return;
      }
      const reply = (ok, payload) => frame.current?.contentWindow?.postMessage(
        { smaran: 1, id: d.id, ok, ...(ok ? { result: payload } : { error: String(payload) }) }, '*');
      try {
        if (d.type === 'state.get') {
          reply(true, (await api(`${appId}/state/${instance}`)).state);
        } else if (d.type === 'state.set') {
          await api(`${appId}/state/${instance}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: d.state }),
          });
          reply(true, true);
        } else if (d.type === 'call') {
          const out = await api(`${appId}/call`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: String(d.action || ''), args: d.args || {} }),
          });
          reply(true, out.result);
        } else if (d.type === 'send') {
          // Into the chat box, never sent on its own: the person sends it.
          window.dispatchEvent(new CustomEvent('smaran:compose', { detail: String(d.text || '').slice(0, 20000) }));
          reply(true, true);
        } else {
          reply(false, 'Not something an app can ask for.');
        }
      } catch (err) {
        reply(false, err.message);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appId, instance]);

  if (error) {
    return <p className="my-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">{error}</p>;
  }
  return (
    <div className="my-3 max-w-2xl overflow-hidden rounded-2xl border border-indigo-500/30 bg-zinc-950 shadow-lg">
      {html ? (
        <iframe
          ref={frame}
          title={`${appId} app`}
          sandbox="allow-scripts allow-forms"
          srcDoc={html}
          style={{ height }}
          className="block w-full border-0 bg-zinc-950 transition-[height] duration-200"
        />
      ) : (
        <p className="p-3 text-xs text-zinc-600 dark:text-zinc-400">Opening the app…</p>
      )}
    </div>
  );
}
