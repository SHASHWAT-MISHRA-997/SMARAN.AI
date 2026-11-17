import { useEffect, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/* On a phone linked to a PC, media lives on the PC and its routes need the
 * phone's sign-in header. <img>/<video> cannot send headers, so they got a 401
 * and showed a broken picture. Fetch those with auth and hand back a blob URL.
 * On the PC itself (API_BASE is '') the plain URL already works. */
const cache = new Map();

export function useAuthedSrc(url) {
  const remote = Boolean(API_BASE && url && url.startsWith(API_BASE));
  const [src, setSrc] = useState(remote ? cache.get(url) || '' : url);
  useEffect(() => {
    if (!remote) { setSrc(url); return; }
    if (cache.has(url)) { setSrc(cache.get(url)); return; }
    let live = true;
    fetchWithAuth(url)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(b => { const u = URL.createObjectURL(b); cache.set(url, u); if (live) setSrc(u); })
      .catch(() => { if (live) setSrc(''); });
    return () => { live = false; };
  }, [url, remote]);
  return src;
}

export const mediaIsRemote = () => Boolean(API_BASE);
