/**
 * Pointer-tracked specular caustic highlights for Apple Liquid Glass surfaces.
 *
 * Updates --lg-x and --lg-y on the nearest glass surface under a desktop fine
 * pointer using a single passive document listener and requestAnimationFrame.
 * Automatically skips handheld devices and respects the user's reduce-motion setting.
 */

const GLASS_SELECTOR = [
  '.sm-glass-card',
  '.sm-portal-card',
  '.sm-key-portal',
  '.glass-deep',
  '.runtime-count-card',
  '.runtime-extension-card',
  '.performance-glass-card',
  '.performance-metric-card',
  '.smaran-welcome-header',
  '.smaran-welcome-action',
  '.composer-shell',
  '.extension-card',
  '.studio-composer',
  '.studio-job-card',
  '.media-creation-card',
  '.design-project',
  '.agent-workspace-heading',
  '.agent-directory-card',
  '.settings-modal-panel',
  '.developer-modal-card',
].join(', ');

const motionReduced = () => {
  const pref = document.documentElement?.dataset?.reduceMotion;
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

let installed = false;

export function installLiquidGlass() {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (document.documentElement.classList.contains('is-handheld')) return;
  if (typeof window.matchMedia === 'function' && !window.matchMedia('(pointer: fine)').matches) return;

  installed = true;
  let activeEl = null;
  let rafId = 0;
  let lastEvent = null;

  const clearActive = () => {
    if (!activeEl) return;
    activeEl.removeAttribute('data-lg-hover');
    activeEl = null;
  };

  const applyFrame = () => {
    rafId = 0;
    const e = lastEvent;
    if (!e || motionReduced() || document.documentElement.classList.contains('is-handheld')) {
      clearActive();
      return;
    }

    const target = e.target instanceof Element ? e.target.closest(GLASS_SELECTOR) : null;
    if (!target) {
      clearActive();
      return;
    }

    if (activeEl && activeEl !== target) {
      activeEl.removeAttribute('data-lg-hover');
    }

    const rect = target.getBoundingClientRect();
    target.style.setProperty('--lg-x', `${Math.round(e.clientX - rect.left)}px`);
    target.style.setProperty('--lg-y', `${Math.round(e.clientY - rect.top)}px`);
    target.setAttribute('data-lg-hover', '1');
    activeEl = target;
  };

  document.addEventListener('pointermove', (e) => {
    lastEvent = e;
    if (!rafId) rafId = window.requestAnimationFrame(applyFrame);
  }, { passive: true });

  window.addEventListener('blur', clearActive, { passive: true });
  document.addEventListener('pointerleave', clearActive, { passive: true });
}
