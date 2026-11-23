import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { device } from './devicePlugin';

export function formatModelBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)} GB`;
  if (n >= 1_000_000) return `${Math.round(n / 1_000_000)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export async function fetchLocalImageState(mode = 'pc') {
  if (mode === 'phone') {
    try {
      return await device.localImageModels();
    } catch {
      return { engine: { installed: false, note: 'Android bridge unavailable.' }, models: [], free_bytes: 0, unavailable: true };
    }
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models`);
  if (!res.ok) throw new Error(`Could not load local models (HTTP ${res.status}).`);
  return res.json();
}

export async function installPcLocalEngine(backend = 'auto') {
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/engine/install`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backend }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not start engine install.');
  return data;
}

export async function downloadLocalImageModel(mode, id) {
  if (mode === 'phone') {
    return device.localImageDownload({ id });
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not start download.');
  return data;
}

export async function cancelLocalImageDownload(mode, id) {
  if (mode === 'phone') {
    return device.localImageCancel({ id });
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  return res.json().catch(() => ({}));
}

export async function deleteLocalImageModel(mode, id) {
  if (mode === 'phone') {
    return device.localImageDelete({ id });
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not remove model.');
  return data;
}

export async function addCustomLocalImageModel(mode, payload) {
  if (mode === 'phone') {
    return device.localImageAddCustom(payload);
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not add custom model.');
  return data;
}

export async function startLocalImageGeneration(mode, payload) {
  if (mode === 'phone') {
    return device.localImageGenerate(payload);
  }
  const res = await fetchWithAuth(`${API_BASE}/api/image/local-models/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not start local generation.');
  return data;
}

export async function stopLocalImageGeneration(mode, jobId) {
  if (mode === 'phone') {
    return device.localImageStop();
  }
  if (!jobId) return { status: 'stopped' };
  const res = await fetchWithAuth(`${API_BASE}/api/image/job/${jobId}/stop`, { method: 'POST' });
  return res.json().catch(() => ({ status: 'stopped' }));
}
