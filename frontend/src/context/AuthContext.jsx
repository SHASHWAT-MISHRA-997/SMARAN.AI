import { companionHeaders } from '../utils/companionAuth';

/* Where the API is, for this launch.
 *
 * On the desktop the backend is the page's own origin and the empty string is
 * right. In the Android shell the origin is the app's own bundle of files -
 * there is no server behind it - so every request went to the local asset
 * server, which answers anything without a dot in the last path segment with
 * index.html and a 200. The app spent its whole life talking to its own HTML.
 *
 * hostLink already knew the answer: pairing stores the desktop's address on
 * this network. Nothing was reading it. This does, and it reads it
 * synchronously from storage so that the value is settled before the first
 * request goes out. Re-pairing reloads the app, which is what makes a plain
 * constant enough here.
 */
const pairedHost = () => {
  try {
    const capacitor = typeof window !== 'undefined' ? window.Capacitor : null;
    const native = Boolean(capacitor?.isNativePlatform?.() ?? capacitor?.isNative);
    if (!native) return '';
    const raw = localStorage.getItem('sm_host_link');
    return (raw ? JSON.parse(raw)?.url : '') || '';
  } catch {
    return '';
  }
};

export const API_BASE = import.meta.env.VITE_API_BASE_URL || pairedHost() || '';

const DEVICE_ID_KEY = 'smaran_ai_device_id';
const DEVICE_FP_KEY = 'smaran_ai_device_fingerprint';

export function getDeviceFingerprint() {
  if (typeof window === 'undefined') return 'server';
  let fp = localStorage.getItem(DEVICE_FP_KEY);
  if (!fp) {
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width + 'x' + screen.height,
      new Date().getTimezoneOffset(),
      navigator.hardwareConcurrency || 4,
      navigator.deviceMemory || 'unknown',
    ];
    fp = btoa(components.join('|')).slice(0, 64);
    localStorage.setItem(DEVICE_FP_KEY, fp);
  }
  return fp;
}

export function getDeviceId() {
  if (typeof window === 'undefined') return 'server';
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = 'device_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export function clearDeviceSession() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(DEVICE_ID_KEY);
    localStorage.removeItem(DEVICE_FP_KEY);
  }
}

export async function ensureDeviceUser() {
  const deviceId = getDeviceId();
  const deviceFingerprint = getDeviceFingerprint();
  try {
    const res = await fetch(`${API_BASE}/api/auth/device-login`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json', 
        'X-Device-ID': deviceId, 
        'X-Device-Fingerprint': deviceFingerprint 
      },
      credentials: 'include',
      body: JSON.stringify({ device_id: deviceId, device_fingerprint: deviceFingerprint }),
    });
    if (res.ok) {
      const data = await res.json();
      return data;
    }
  } catch (e) {
    console.error('Device login failed:', e);
  }
  return { device_id: deviceId };
}

/* registerUser and loginUser are gone with /api/auth/register and
   /api/auth/login. SMARAN.AI holds no password: signing in happens at
   Google, GitHub or LinkedIn through Supabase, and the only thing that
   reaches this backend is a token it verifies with Supabase. */

export async function logoutUser() {
  localStorage.setItem('sm_auth_logged_out', 'true');
  try {
    // Get session token from cookie
    const sessionToken = document.cookie.split('; ').find(row => row.startsWith('session_token='))?.split('=')[1];

    const headers = {
      'X-Device-ID': getDeviceId(),
      'X-Device-Fingerprint': getDeviceFingerprint(),
    };

    // Add Authorization header if we have a session token
    if (sessionToken) {
      headers['Authorization'] = `Bearer ${sessionToken}`;
    }

    const res = await fetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    return await res.json();
  } catch (e) {
    console.error('Logout error:', e);
    return { message: 'Logged out locally' };
  }
}

let _windowSessionPromise = null;

export async function ensureWindowSession(force = false) {
  if (typeof window === 'undefined') return null;
  let savedUser = null;
  try {
    const raw = localStorage.getItem('smaran_google_user');
    if (raw) savedUser = JSON.parse(raw);
  } catch {}
  const existingToken =
    savedUser?.session_token ||
    localStorage.getItem('sm_session_token') ||
    localStorage.getItem('session_token');
  if (existingToken && !force) return existingToken;
  if (!savedUser && !force) return null;
  if (_windowSessionPromise) return _windowSessionPromise;

  const deviceId = getDeviceId();
  const deviceFingerprint = getDeviceFingerprint();
  _windowSessionPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/window-session`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-ID': deviceId,
          'X-Device-Fingerprint': deviceFingerprint,
          ...(existingToken ? { Authorization: `Bearer ${existingToken}` } : {}),
        },
        body: JSON.stringify({
          email: savedUser?.email || null,
          name: savedUser?.name || savedUser?.username || null,
          provider: savedUser?.provider || 'local',
          device_fingerprint: deviceFingerprint,
        }),
      });
      if (res.status === 401) {
        try {
          localStorage.removeItem('sm_session_token');
          localStorage.removeItem('session_token');
          const nativeStandalone = Boolean(
            typeof window !== 'undefined' &&
            (window.Capacitor?.isNativePlatform?.() ?? window.Capacitor?.isNative) &&
            !API_BASE
          );
          if (!nativeStandalone && savedUser) {
            // Do not leave a stale signed-in profile when the desktop backend
            // explicitly says the session is not valid (causes 403 on guarded routes).
            localStorage.removeItem('smaran_google_user');
            window.dispatchEvent(new CustomEvent('smaran:signed-out'));
          } else if (savedUser?.session_token) {
            const { session_token: _drop, ...rest } = savedUser;
            localStorage.setItem('smaran_google_user', JSON.stringify(rest));
          }
        } catch {}
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        if (data?.access_token) {
          localStorage.setItem('sm_session_token', data.access_token);
          if (savedUser) {
            localStorage.setItem(
              'smaran_google_user',
              JSON.stringify({ ...savedUser, session_token: data.access_token })
            );
          }
          return data.access_token;
        }
      }
    } catch (e) {
      console.warn('ensureWindowSession failed:', e);
    } finally {
      _windowSessionPromise = null;
    }
    return null;
  })();
  return _windowSessionPromise;
}

let _didInitialExtend = false;

export async function getCurrentUser() {
  try {
    let shouldExtend = false;
    try {
      if (!_didInitialExtend && localStorage.getItem('smaran_google_user')) {
        _didInitialExtend = true;
        shouldExtend = true;
      }
    } catch {}
    await ensureWindowSession(shouldExtend);
    const token =
      localStorage.getItem('sm_session_token') ||
      localStorage.getItem('session_token');
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      credentials: 'include',
      headers: {
        'X-Device-ID': getDeviceId(),
        'X-Device-Fingerprint': getDeviceFingerprint(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (e) {
    console.warn('getCurrentUser failed:', e);
  }
  return null;
}

export async function fetchWithAuth(url, options = {}) {
  const deviceId = getDeviceId();
  const deviceFingerprint = getDeviceFingerprint();
  let token = null;
  let hasSavedProfile = false;
  try {
    const rawUser = localStorage.getItem('smaran_google_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      hasSavedProfile = Boolean(parsed);
      token = parsed?.session_token;
    }
    if (!token) {
      token = localStorage.getItem('sm_session_token') || localStorage.getItem('session_token');
    }
  } catch {}
  if (!token && hasSavedProfile) {
    token = await ensureWindowSession(false);
  }
  const buildHeaders = (tok) => {
    const authHeaders = tok && !options.headers?.Authorization ? { 'Authorization': `Bearer ${tok}` } : {};
    return {
      'X-Device-ID': deviceId,
      'X-Device-Fingerprint': deviceFingerprint,
      ...authHeaders,
      ...companionHeaders(),
      ...options.headers,
    };
  };
  let res = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
    credentials: 'include',
  });
  if (res.status === 403 && hasSavedProfile && !options._retriedSession) {
    const refreshed = await ensureWindowSession(true);
    if (refreshed) {
      res = await fetch(url, {
        ...options,
        _retriedSession: true,
        headers: buildHeaders(refreshed),
        credentials: 'include',
      });
    }
  }
  return res;
}
