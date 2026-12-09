import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { ensureDeviceUser, getCurrentUser } from './context/AuthContext.jsx';
import './index.css';
import './liquidGlass.css';
import { isHandheld } from './utils/device';
import { installCompanionFetch } from './utils/companionAuth';
import { installHaptics } from './utils/haptics';
import { installLiquidGlass } from './utils/liquidGlass';
import { installSessionWatch } from './utils/sessionExpired';
import { removeRetiredProviderSettings } from './utils/providerMigration.js';
import { installDownloadInterceptor } from './utils/saveFile';
import { installDomTranslate } from './utils/domTranslate';
import { fetchWithAuth } from './context/AuthContext.jsx';

removeRetiredProviderSettings();

// Settings -> Display Language, on every screen (utils/domTranslate).
installDomTranslate();

// The paired phone proves itself on every request to its desktop, chat included.
installCompanionFetch();

// A protected action refused because this window's sign-in ended says so,
// with a Sign in again button (utils/sessionExpired).
installSessionWatch(() => import('./components/GoogleAuthGate.jsx').then((m) => m.signOutEverywhere()));

// Every control answers a press with a small sound and, on a phone, a tick
// (utils/haptics; Settings -> Appearance turns it off).
installHaptics();

// Pointer-tracked specular caustic highlights on Apple Liquid Glass surfaces.
installLiquidGlass();

// Every download button: a Save dialog in the desktop window, and a notice
// everywhere saying it happened (utils/saveFile).
installDownloadInterceptor((url) => fetchWithAuth(url));

// Phones and tablets get the still versions of the decorations (index.css,
// `html.is-handheld`). Set by device, before the first render, rather than
// left to a hover/pointer media query that not every WebView answers the
// same way.
if (isHandheld()) {
  document.documentElement.classList.add('is-handheld');
  // The page itself must never scroll on a phone (index.css); if the keyboard
  // or a focus jump still nudges it, put it back so the input bar stays put.
  window.addEventListener('scroll', () => { if (window.scrollY) window.scrollTo(0, 0); }, { passive: true });
}

// Unregister ALL service workers — nginx cache-control headers handle caching.
// This prevents stale SW caches from ever blocking updates again.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((reg) => {
      reg.unregister();
      console.log('[SW] Unregistered:', reg.scope);
    });
  });
}

async function initApp() {
  // The screen buddy's own small window (backend host_window.show_buddy)
  // loads this same page at #buddy and shows only the buddy.
  // A teammate on the Wi-Fi (app/team.py) opens /?join=CODE or /#team and
  // sees the Team space only - not the owner's app.
  const teamPortal = new URLSearchParams(window.location.search).has('join') || window.location.hash === '#team';
  // A teammate who opens the plain address lands in their Team space, not in
  // an app whose every request the server refuses them. Asked only off this
  // computer, and briefly, so the owner's own window starts as fast as ever.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  if (!teamPortal && !local && window.location.hash !== '#buddy') {
    try {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 1500);
      const res = await fetch('/api/auth/me', { credentials: 'include', signal: stop.signal });
      clearTimeout(timer);
      const me = res.ok ? await res.json() : null;
      if (me && (me.role === 'member' || me.role === 'viewer')) {
        window.location.replace(`${window.location.pathname}#team`);
        window.location.reload();
        return;
      }
    } catch { /* not answered: carry on as before */ }
  }
  const view = window.location.hash === '#buddy'
    ? React.createElement(React.lazy(() => import('./components/BuddyOverlay.jsx')))
    : teamPortal
      ? React.createElement(React.lazy(() => import('./components/TeamView.jsx').then((m) => ({ default: m.TeamPortal }))))
      : <App />;
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <ThemeProvider>
        <ErrorBoundary>
          <React.Suspense fallback={null}>{view}</React.Suspense>
        </ErrorBoundary>
      </ThemeProvider>
    </React.StrictMode>
  );
  // A sleeping paired computer must not leave the phone on a blank splash.
  // The local interface can render while the optional session is restored.
  try {
    await ensureDeviceUser();
    await getCurrentUser();
  } catch {
    console.info('The local interface is available; session restoration did not finish.');
  }
}

initApp().catch((e) => console.error('App init failed:', e));
