/**
 * Saving a file the way people expect: they choose where, and they are told
 * that it happened.
 *
 * Before this, a download in the desktop window went nowhere (a browser-style
 * <a download> has nowhere to go in pywebview), other buttons saved silently
 * into Documents\SMARAN.AI, and nothing said whether either worked.
 *
 *   desktop window  Windows' own Save As dialog (pywebview js_api.save_file)
 *   Android app     the Downloads folder, through the native bridge
 *   browser         the Save dialog where the browser has one, else a download
 *
 * Every outcome raises a notice (NoticeToast), including a failure.
 */
import { NOTICE_EVENT } from './companionInbox';
import { saveMediaFile } from './saveMedia';
import { Capacitor } from '@capacitor/core';

export const notify = (text) => {
  try { window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: { text } })); } catch { /* no window */ }
};

const safeName = (name) => Array.from(String(name || 'SMARAN file'), (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? '_' : ch)).join('').replace(/_+/g, '_').slice(0, 150);

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',', 2)[1] || '');
  reader.onerror = () => reject(reader.error || new Error('Could not read the file.'));
  reader.readAsDataURL(blob);
});

const EXTENSIONS = {
  'application/pdf': ['.pdf'], 'text/markdown': ['.md'], 'text/html': ['.html'], 'text/csv': ['.csv'],
  'image/png': ['.png'], 'image/svg+xml': ['.svg'], 'image/jpeg': ['.jpg'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
};

/** Save `blob` as `name`. Resolves to where it went, or null if cancelled. */
export async function saveBlob(blob, name) {
  const filename = safeName(name);
  try {
    if (typeof window !== 'undefined' && window.pywebview?.api?.save_file) {
      const path = await window.pywebview.api.save_file(filename, await toBase64(blob));
      if (!path) { notify('Save cancelled.'); return null; }
      notify(`Saved: ${path}`);
      return path;
    }
    if (Capacitor.isNativePlatform()) {
      await saveMediaFile(blob, filename, blob.type);
      notify(`Saved to Downloads: ${filename}`);
      return filename;
    }
    if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
      const type = (blob.type || '').split(';')[0];
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: filename,
          ...(EXTENSIONS[type] ? { types: [{ description: filename, accept: { [type]: EXTENSIONS[type] } }] } : {}),
        });
      } catch (error) {
        if (error?.name === 'AbortError') { notify('Save cancelled.'); return null; }
        throw error;
      }
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      notify(`Saved: ${handle.name}`);
      return handle.name;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = filename; link.rel = 'noreferrer';
    link.dataset.smaranHandled = '1';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    notify(`Downloaded: ${filename}`);
    return filename;
  } catch (error) {
    notify(`Could not save ${filename}: ${error?.message || error}`);
    throw error;
  }
}

/** Share a file with another app (phone share sheet, Windows share). Falls back to saving. */
export async function shareBlob(blob, name, title = '') {
  // The Android app: its own share sheet (the web view has no file sharing).
  if (Capacitor.isNativePlatform()) {
    try {
      const { device } = await import('./devicePlugin');
      const data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onloadend = () => resolve(String(r.result || '').split(',')[1] || '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      const res = await device.shareFile({ data, name: safeName(name), mime: blob.type || 'application/octet-stream', title: title || safeName(name) });
      if (res?.shared) return true;
    } catch { /* an older app without shareFile: saved below */ }
  }
  const file = new File([blob], safeName(name), { type: blob.type || 'application/octet-stream' });
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: title || file.name });
      notify('Shared.');
      return true;
    } catch (error) {
      if (error?.name === 'AbortError') return false;
    }
  }
  await saveBlob(blob, name);
  notify('Sharing is not available here, so the file was saved instead - attach it from where you saved it.');
  return false;
}

/**
 * Every <a download> in the app, made to work and to say so.
 *
 * In the desktop window those links went nowhere. Intercepted here, the file
 * is fetched and handed to saveBlob, so each existing download button gets a
 * Save dialog and a notice without being rewritten one by one.
 */
export function installDownloadInterceptor(fetcher = fetch) {
  if (typeof document === 'undefined' || window.__smaranDownloads) return;
  window.__smaranDownloads = true;
  document.addEventListener('click', (event) => {
    const link = event.target?.closest?.('a[download]');
    if (!link || link.dataset.smaranHandled || event.defaultPrevented) return;
    const href = link.getAttribute('href') || '';
    const sameOrigin = href.startsWith('blob:') || href.startsWith('data:') || href.startsWith('/')
      || href.startsWith(window.location.origin);
    const desktop = Boolean(window.pywebview?.api?.save_file);
    if (!desktop || !sameOrigin) {
      // A normal browser download: just say it started.
      notify(`Downloading: ${link.getAttribute('download') || 'file'}`);
      return;
    }
    event.preventDefault();
    (async () => {
      const response = href.startsWith('blob:') || href.startsWith('data:') ? await fetch(href) : await fetcher(href);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await saveBlob(await response.blob(), link.getAttribute('download') || href.split('/').pop() || 'file');
    })().catch((error) => notify(`Download failed: ${error?.message || error}`));
  }, true);
}
