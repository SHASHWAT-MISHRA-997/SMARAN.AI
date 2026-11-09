/**
 * Links inside a page shown in a frame (Drive's research pages, Design
 * previews).
 *
 * A link followed inside the frame tried to load the website in that small
 * frame. Almost every site refuses to be framed, so the person saw a grey
 * "blocked" picture instead of the source (2026-11-10, a research page's
 * sources and a design's buttons). Web links now open in the browser, page
 * anchors (#features) still scroll, and anything else - a design's made-up
 * "/signup" - does nothing instead of loading this app into the frame.
 *
 * The frame needs sandbox "allow-popups allow-popups-to-escape-sandbox" for
 * a web link to leave it; the desktop app hands that new window to the
 * system browser.
 */

const WEB = /^(https?:|mailto:)/i;

/** Rewrite the links of an HTML document. Pure: string in, string out. */
export function prepareFramedHtml(html, { parse = (text) => new DOMParser().parseFromString(text, 'text/html') } = {}) {
  const source = String(html || '');
  if (!/<a\b/i.test(source)) return source;
  const doc = parse(source);
  doc.querySelectorAll('a[href]').forEach((link) => {
    const href = (link.getAttribute('href') || '').trim();
    if (WEB.test(href)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    } else if (!href.startsWith('#')) {
      // Nowhere real to go: keep the look of a link, lose the navigation.
      link.setAttribute('data-href', href);
      link.removeAttribute('href');
      link.setAttribute('role', 'link');
      link.style.cursor = 'pointer';
    }
  });
  const doctype = /^\s*<!doctype[^>]*>/i.exec(source)?.[0] || '<!DOCTYPE html>';
  return `${doctype}\n${doc.documentElement.outerHTML}`;
}

/** The sandbox for a frame whose web links may open in the browser. */
export const sandboxFor = ({ scripts = false } = {}) =>
  [scripts && 'allow-scripts', 'allow-popups', 'allow-popups-to-escape-sandbox'].filter(Boolean).join(' ');
