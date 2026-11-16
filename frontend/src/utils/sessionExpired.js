/**
 * When a protected action is refused because this window's sign-in ended,
 * say so once, with a button that signs in again.
 *
 * Before this the refusal only appeared as red text inside whichever screen
 * asked ("Could not delete…", "No code" under Link your phone) while the
 * sidebar still read "Signed in" - nothing on screen led anywhere.
 */
const REFUSAL = 'This can only be done from the signed-in SMARAN window';

export function isSessionRefusal(status, detail) {
  return status === 403 && typeof detail === 'string' && detail.startsWith(REFUSAL);
}

function showBanner(onSignIn) {
  if (document.getElementById('smaran-session-ended')) return;
  const bar = document.createElement('div');
  bar.id = 'smaran-session-ended';
  bar.setAttribute('role', 'alert');
  bar.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483000;'
    + 'display:flex;gap:12px;align-items:center;max-width:min(640px,calc(100vw - 32px));padding:12px 16px;'
    + 'border-radius:14px;background:#1b1530;color:#fff;border:1px solid #6d5dfc;'
    + 'box-shadow:0 10px 40px rgba(0,0,0,.45);font:500 14px/1.4 system-ui,sans-serif';
  const text = document.createElement('span');
  text.textContent = 'Your sign-in on this computer has ended, so that action was not done. Sign in again to continue.';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Sign in again';
  button.style.cssText = 'flex:none;padding:8px 14px;border-radius:10px;border:0;background:#6d5dfc;color:#fff;font-weight:700;cursor:pointer';
  button.onclick = () => { bar.remove(); onSignIn(); };
  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  close.style.cssText = 'flex:none;background:none;border:0;color:#aaa;font-size:20px;cursor:pointer';
  close.onclick = () => bar.remove();
  bar.append(text, button, close);
  document.body.appendChild(bar);
}

/** Watch every response on the desktop window; `onSignIn` signs out and shows the sign-in screen. */
export function installSessionWatch(onSignIn) {
  if (typeof window === 'undefined' || window.__smSessionWatch) return;
  window.__smSessionWatch = true;
  const base = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await base(input, init);
    if (res.status === 403) {
      res.clone().json().then((body) => {
        if (isSessionRefusal(res.status, body?.detail)) showBanner(onSignIn);
      }).catch(() => {});
    }
    return res;
  };
}
