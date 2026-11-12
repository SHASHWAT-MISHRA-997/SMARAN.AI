// Store actual bytes, not expiring provider URLs. API keys are never stored here.
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('smaran-media-library', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('media', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function transaction(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('media', mode);
      const req = action(tx.objectStore('media'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Media storage failed.'));
    });
  } finally { db.close(); }
}
export async function saveLocalMedia(kind, source, prompt, signal) {
  const response = await fetch(source, { signal });
  if (!response.ok) throw new Error('Could not download the finished media for your library.');
  const blob = await response.blob();
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  if (!blob.size || !blob.type.startsWith(`${kind}/`)) throw new Error('The provider returned an invalid media file.');
  const id = crypto.randomUUID();
  await transaction('readwrite', store => store.put({ id, kind, blob, prompt,
    name: `${kind === 'image' ? 'Image' : 'Video'} ${new Date().toLocaleString()}`, created: Date.now() }));
  // Best effort: ask the WebView not to evict the library under storage pressure.
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }
  return id;
}
export const listLocalMedia = async kind => (await transaction('readonly', store => store.getAll()))
  .filter(item => item.kind === kind).sort((a,b) => b.created - a.created);
export const deleteLocalMedia = id => transaction('readwrite', store => store.delete(id));
export async function renameLocalMedia(id, name) {
  // Read and update inside one transaction, so a concurrent deletion cannot resurrect the file.
  const db = await open();
  try { await new Promise((resolve, reject) => {
    const tx = db.transaction('media', 'readwrite');
    const store = tx.objectStore('media');
    const req = store.get(id);
    req.onsuccess = () => { if (req.result) store.put({ ...req.result, name: name.trim().slice(0,120) }); };
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  }); } finally { db.close(); }
}
