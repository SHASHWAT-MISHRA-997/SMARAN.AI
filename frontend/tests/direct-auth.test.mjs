import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const directAuthPath = join(here, '..', 'src', 'utils', 'directAuth.js');

function loadDirectAuth(mockFetch, win) {
  const source = readFileSync(directAuthPath, 'utf8')
    .replace(/^import .*?;\s*/gm, '')
    .replace(/\bexport\s+(?=(?:const|async|function))/g, '');
  const fn = new Function(
    'API_BASE',
    'CapacitorHttp',
    'device',
    'window',
    'fetch',
    `${source}\nreturn { startOAuth, enabledProviders };`,
  );
  return fn('', {}, {}, win, mockFetch);
}

function loadStartOAuth(mockFetch, mockOpen) {
  return loadDirectAuth(mockFetch, { open: mockOpen }).startOAuth;
}

test('a hosted page (VPS address) signs in with Google popup and the web client, not the localhost flow', async () => {
  const calls = [];
  let requested;
  const win = {
    location: { hostname: 'smaran-kvm4.example.ts.net' },
    open: () => { throw new Error('the localhost popup flow must not run on a hosted page'); },
    google: { accounts: { oauth2: { initTokenClient(options) {
      requested = options;
      return { requestAccessToken: () => options.callback({ access_token: 'ya29.token' }) };
    } } } },
  };
  const { startOAuth, enabledProviders } = loadDirectAuth(async (url, init) => {
    calls.push([url, init?.body]);
    if (url.endsWith('/api/auth/direct/config')) {
      return new Response(JSON.stringify({ google_client_id: 'web.apps.googleusercontent.com', google_desktop_client_id: 'desk' }), { status: 200 });
    }
    if (url.endsWith('/api/auth/google')) {
      return new Response(JSON.stringify({ access_token: 'session', user: { id: 1, email: 'a@b.com' } }), { status: 200 });
    }
    throw new Error(`unexpected ${url}`);
  }, win);

  assert.deepEqual(await enabledProviders(), ['google']);
  const result = await startOAuth('google');
  assert.equal(requested.client_id, 'web.apps.googleusercontent.com');
  assert.equal(result.provider, 'google');
  assert.equal(result.access_token, 'session');
  assert.deepEqual(JSON.parse(calls.at(-1)[1]), { access_token: 'ya29.token' });
  assert.ok(!calls.some(([u]) => u.includes('/direct/google/start')));
});

test('startOAuth survives Google COOP popup.closed === true without cancelling the sign-in ticket', async () => {
  const calls = [];
  let pollCount = 0;
  const fakePopup = { opener: null, closed: false, closeCalled: false, close() { this.closeCalled = true; } };
  Object.defineProperty(fakePopup, 'location', {
    value: {
      set href(_v) {
        // Simulate Google's Cross-Origin-Opener-Policy making popup.closed report true immediately
        fakePopup.closed = true;
      },
    },
  });

  const startOAuth = loadStartOAuth(async (url) => {
    calls.push(url);
    if (url.endsWith('/api/auth/direct/google/start')) {
      return new Response(JSON.stringify({
        ticket: 'ticket_123456789012345678901234567890',
        url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc',
        expires_in: 60,
        interval: 0.01,
      }), { status: 200 });
    }
    if (url.endsWith('/api/auth/direct/poll')) {
      pollCount += 1;
      return new Response(JSON.stringify(
        pollCount >= 2 ? { status: 'complete', user: { id: 'u1', email: 'a@b.com' } } : { status: 'pending', interval: 0.01 },
      ), { status: 200 });
    }
    return new Response(JSON.stringify({ cancelled: true }), { status: 200 });
  }, () => fakePopup);

  const result = await startOAuth('google');
  assert.equal(result.status, 'complete');
  assert.equal(result.provider, 'google');
  assert.equal(pollCount, 2);
  assert.equal(fakePopup.closeCalled, true);
  assert.ok(!calls.some((u) => u.endsWith('/cancel')), `Unexpected cancel call: ${calls.join(', ')}`);
});

test('startOAuth cancels pending ticket when user aborts sign-in', async () => {
  const calls = [];
  const ac = new AbortController();
  const fakePopup = { opener: null, closed: false, location: { href: '' }, close() {} };

  const startOAuth = loadStartOAuth(async (url) => {
    calls.push(url);
    if (url.endsWith('/api/auth/direct/google/start')) {
      setTimeout(() => ac.abort(), 10);
      return new Response(JSON.stringify({
        ticket: 'ticket_123456789012345678901234567890',
        url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc',
        expires_in: 60,
        interval: 0.5,
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ cancelled: true }), { status: 200 });
  }, () => fakePopup);

  await assert.rejects(() => startOAuth('google', { signal: ac.signal }), { name: 'AbortError' });
  assert.ok(calls.some((u) => u.endsWith('/api/auth/direct/cancel')));
});
