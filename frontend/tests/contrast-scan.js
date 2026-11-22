/* Readability check for a page in the browser (QA pages, or the app itself):
 * every visible text node and Lucide icon is measured against the colour
 * actually behind it, as WCAG does - 4.5:1 for text (3:1 when large), 3:1
 * for icons and placeholders. Run it from the console or a test:
 *   (await import('/tests/contrast-scan.js')).scan()
 * Gradient-clipped text, hidden hover-only controls and anything over a
 * photo are skipped (their colours cannot be measured this way). */
// Any CSS colour - rgb(), oklch() (Tailwind 4), color-mix() - read back as
// RGBA by letting the browser paint one pixel of it. Parsing only rgb()
// silently skipped every Tailwind colour.
const pixel = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return canvas.getContext('2d', { willReadFrequently: true });
})();
const cache = new Map();
const parse = (c) => {
  if (!c || c === 'transparent' || c === 'none') return null;
  if (cache.has(c)) return cache.get(c);
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = '#000';
  pixel.fillStyle = c;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
  const value = a === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r, g, b, a: a / 255 };
  cache.set(c, value);
  return value;
};
const lum = ({ r, g, b }) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const blend = (top, under) => ({
  r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1,
});

function background(el) {
  const stack = [];
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') {
      if (!/gradient/.test(cs.backgroundImage)) return null;      // a photo: cannot be measured
      const colours = (cs.backgroundImage.match(/(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^()]*(?:\([^()]*\)[^()]*)*\)/g) || []).map(parse).filter(Boolean);
      if (colours.length) {
        // The worst case of the gradient's colours is judged elsewhere; use their average.
        const avg = colours.reduce((s, c) => ({ r: s.r + c.r / colours.length, g: s.g + c.g / colours.length, b: s.b + c.b / colours.length, a: s.a + c.a / colours.length }), { r: 0, g: 0, b: 0, a: 0 });
        stack.push(avg);
        if (avg.a > 0.9) break;
      }
    }
    const c = parse(cs.backgroundColor);
    if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; }
  }
  let base = parse(getComputedStyle(document.documentElement).backgroundColor);
  const body = parse(getComputedStyle(document.body).backgroundColor);
  if (body && body.a > 0) base = body;
  if (!base || base.a === 0) base = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = stack.length - 1; i >= 0; i -= 1) base = blend(stack[i], base);
  return base;
}

const shown = (el) => {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
    && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
};
const opacity = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };

export function scan() {
  const fails = [];
  const seen = new Set();
  const check = (el, kind) => {
    if (!shown(el) || el.closest('[disabled]')) return;
    const o = opacity(el);
    if (o < 0.15) return;                                   // revealed on hover
    const cs = getComputedStyle(el);
    if (/text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '')) return;
    const fg0 = parse(kind === 'icon' ? (cs.stroke && cs.stroke !== 'none' ? cs.stroke : cs.color) : cs.color);
    if (!fg0 || fg0.a < 0.05) return;
    const bg = background(el);
    if (!bg) return;
    const fg = blend({ ...fg0, a: fg0.a * o }, bg);
    const r = ratio(fg, bg);
    const size = parseFloat(cs.fontSize);
    const need = kind === 'icon' ? 3 : (size >= 24 || (size >= 18.5 && Number(cs.fontWeight) >= 700) ? 3 : 4.5);
    if (r >= need) return;
    const label = kind === 'icon'
      ? `[icon] ${(el.getAttribute('class') || '').split(' ').find((c) => c.startsWith('lucide-')) || ''}`
      : el.textContent.trim().slice(0, 40);
    const key = `${label}|${Math.round(r * 10)}`;
    if (seen.has(key)) return;
    seen.add(key);
    fails.push({ ratio: Math.round(r * 100) / 100, need, text: label, cls: String(el.className?.baseVal ?? el.className ?? '').slice(0, 140) });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (t.textContent.trim() && t.parentElement && !['SCRIPT', 'STYLE', 'OPTION'].includes(t.parentElement.tagName)) check(t.parentElement, 'text');
  }
  document.querySelectorAll('svg.lucide').forEach((svg) => check(svg, 'icon'));
  document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach((el) => {
    if (el.value || !shown(el)) return;
    const fg = parse(getComputedStyle(el, '::placeholder').color);
    const bg = background(el);
    if (!fg || !bg) return;
    const r = ratio(blend(fg, bg), bg);
    if (r < 3) fails.push({ ratio: Math.round(r * 100) / 100, need: 3, text: `[placeholder] ${el.placeholder.slice(0, 30)}`, cls: el.className.slice(0, 140) });
  });
  return { dark: document.documentElement.classList.contains('dark'), count: fails.length, fails: fails.sort((a, b) => a.ratio - b.ratio) };
}
