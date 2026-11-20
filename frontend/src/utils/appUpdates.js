import { App } from '@capacitor/app';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { device } from './devicePlugin';
import { isNativeApp } from './hostLink';

const RELEASES = 'https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases';
const PLAY = 'https://play.google.com/store/apps/details?id=ai.smaran.app';
const CACHE_MS = 6 * 60 * 60 * 1000;
let androidCache;

export function isNewerRelease(latest, current) {
  const version = (value) => /^v?(\d+(?:\.\d+){1,3})$/i.exec(value || '')?.[1].split('.').map(Number);
  const a = version(latest);
  const b = version(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const delta = (a[i] || 0) - (b[i] || 0);
    if (delta) return delta > 0;
  }
  return false;
}

export async function checkAppUpdates(force = false) {
  if (!isNativeApp()) {
    const response = await fetchWithAuth(`${API_BASE}/api/updates/check?force=${force}`, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`Update check returned HTTP ${response.status}.`);
    return response.json();
  }

  // The linked PC may have a different version or be offline.
  const [appInfo, source] = await Promise.all([
    App.getInfo().catch(() => ({})),
    device.updateChannel().catch(() => ({})),
  ]);
  const current = appInfo.version || import.meta.env.VITE_APP_VERSION;
  const play = source.installer === 'com.android.vending';
  const base = { current_version: current, platform: 'android', release_page: `${RELEASES}/latest`,
    store_url: play ? PLAY : null, store_label: play ? 'Open Google Play' : null };
  if (!force && androidCache?.current_version === current && Date.now() - androidCache.fetchedAt < CACHE_MS) {
    if (androidCache.store_url === base.store_url) return androidCache;
  }
  if (play) {
    try {
      const result = await device.checkPlayUpdate();
      if (!result.checked) throw new Error('Google Play returned an unknown update status.');
      androidCache = { ...base, checked: true, update_available: result.available === true,
        latest_version: result.available ? String(result.versionCode) : null, fetchedAt: Date.now() };
      return androidCache;
    } catch (error) {
      return { ...base, checked: false, reason: error.message || 'Google Play could not check this installation.' };
    }
  }
  try {
    const response = await fetch('https://api.github.com/repos/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest', {
      credentials: 'omit', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Release feed returned HTTP ${response.status}.`);
    const release = await response.json();
    const tag = typeof release.tag_name === 'string' && /^v?\d+(?:\.\d+){1,3}$/i.test(release.tag_name) ? release.tag_name : '';
    if (!tag || !/^\d+(?:\.\d+){1,3}$/.test(current || '')) throw new Error('Could not compare the installed and published versions.');
    const apk = (Array.isArray(release.assets) ? release.assets : []).find((asset) =>
      typeof asset?.browser_download_url === 'string'
      && asset.browser_download_url.startsWith(`${RELEASES}/download/${tag}/`)
      && /\.apk$/i.test(asset.browser_download_url));
    if (!apk && isNewerRelease(tag, current)) throw new Error('The latest release does not have an Android build.');
    androidCache = { ...base, checked: true, latest_version: tag.replace(/^v/i, ''),
      update_available: Boolean(apk) && isNewerRelease(tag, current), android_url: apk?.browser_download_url,
      notes: typeof release.body === 'string' ? release.body.slice(0, 4000) : '', fetchedAt: Date.now() };
    return androidCache;
  } catch (error) {
    return { ...base, checked: false, reason: error.message };
  }
}
