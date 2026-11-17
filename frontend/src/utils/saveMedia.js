import { Capacitor } from '@capacitor/core';
import { device } from './devicePlugin';
import { fetchWithAuth } from '../context/AuthContext';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Save an image or video URL (blob:, data:, or http:) to the device Downloads folder
 * on native Android, or trigger a standard browser download on desktop/web.
 */
export async function saveMediaFile(url, filename, mimeType = '') {
  if (!url) throw new Error('Nothing to download.');
  const safeName = (filename || 'smaran-media').replace(/[\\/:*?"<>|]+/g, '_');

  if (Capacitor.isNativePlatform()) {
    let base64 = '';
    let resolvedMime = mimeType;
    if (url instanceof Blob) {
      resolvedMime = resolvedMime || url.type || 'application/octet-stream';
      base64 = await blobToBase64(url);
    } else if (typeof url === 'string' && url.startsWith('data:')) {
      const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(url);
      if (!match) throw new Error('Invalid media data.');
      resolvedMime = resolvedMime || match[1] || 'application/octet-stream';
      base64 = match[2];
    } else {
      // A PC-hosted file needs the phone's sign-in header; blob: URLs don't.
      const response = url.startsWith('http') ? await fetchWithAuth(url) : await fetch(url);
      if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
      const blob = await response.blob();
      resolvedMime = resolvedMime || blob.type || 'application/octet-stream';
      base64 = await blobToBase64(blob);
    }
    return await device.saveMedia({
      base64,
      filename: safeName,
      mimeType: resolvedMime,
    });
  }

  const href = url instanceof Blob ? URL.createObjectURL(url) : url;
  const link = document.createElement('a');
  link.href = href;
  link.download = safeName;
  link.rel = 'noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (url instanceof Blob) setTimeout(() => URL.revokeObjectURL(href), 5000);
  return { saved: true, filename: safeName };
}
