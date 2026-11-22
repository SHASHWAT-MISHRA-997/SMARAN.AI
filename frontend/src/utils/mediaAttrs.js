/**
 * A picture's settings, kept in its Markdown label so the page stays plain
 * Markdown (other apps just show the picture):
 *   ![photo: robot in a warehouse|w=60|align=center|crop=16:9|focus=50,40|side=left](url)
 * w      width in % of the column (10-100)
 * align  left | center | right            (documents)
 * crop   original | 16:9 | 4:3 | 1:1 | 3:4 | 9:16
 * focus  x,y in % - which part stays in view when cropped
 * side   left | right                      (slides: picture beside the words)
 * wrap   left | right                      (documents: the words flow around it)
 * pos    x,y,w,h in % of the slide         (slides: placed freely, dragged and resized)
 * Same rules in backend/app/pages.py (media_attrs).
 */
export const CROPS = ['original', '16:9', '4:3', '1:1', '3:4', '9:16'];

export function readMedia(label) {
  const [caption, ...parts] = String(label || '').split('|');
  const attrs = {};
  for (const part of parts) {
    const [k, v] = part.split('=').map((x) => (x || '').trim());
    if (k === 'w' && Number(v) >= 10 && Number(v) <= 100) attrs.w = Math.round(Number(v));
    else if (k === 'align' && ['left', 'center', 'right'].includes(v)) attrs.align = v;
    else if (k === 'crop' && CROPS.includes(v) && v !== 'original') attrs.crop = v;
    else if (k === 'side' && ['left', 'right'].includes(v)) attrs.side = v;
    else if (k === 'wrap' && ['left', 'right'].includes(v)) attrs.wrap = v;
    else if (k === 'pos') {
      const p = v.split(',').map(Number);
      if (p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) && p[2] >= 5 && p[3] >= 5) attrs.pos = p;
    }
    else if (k === 'focus') {
      const m = /^(\d{1,3}),(\d{1,3})$/.exec(v);
      if (m && Number(m[1]) <= 100 && Number(m[2]) <= 100) attrs.focus = [Number(m[1]), Number(m[2])];
    }
  }
  return { caption: caption.trim(), attrs };
}

export function writeMedia(caption, attrs) {
  const parts = [String(caption || '').replace(/[|[\]]/g, ' ').trim()];
  if (attrs.w && attrs.w !== 100) parts.push(`w=${attrs.w}`);
  if (attrs.align && attrs.align !== 'center') parts.push(`align=${attrs.align}`);
  if (attrs.crop && attrs.crop !== 'original') parts.push(`crop=${attrs.crop}`);
  if (attrs.focus && (attrs.focus[0] !== 50 || attrs.focus[1] !== 50)) parts.push(`focus=${attrs.focus[0]},${attrs.focus[1]}`);
  if (attrs.side && attrs.side !== 'right') parts.push(`side=${attrs.side}`);
  if (attrs.wrap) parts.push(`wrap=${attrs.wrap}`);
  if (attrs.pos) parts.push(`pos=${attrs.pos.map((n) => Math.round(n)).join(',')}`);
  return parts.join('|');
}

/** Keep a free-placed picture on the slide and at least 5% big. */
export function clampPos([x, y, w, h]) {
  const W = Math.min(100, Math.max(5, Math.round(w))); const H = Math.min(100, Math.max(5, Math.round(h)));
  return [Math.min(100 - W, Math.max(0, Math.round(x))), Math.min(100 - H, Math.max(0, Math.round(y))), W, H];
}

/** CSS for the picture itself from its settings. */
export function mediaCss(attrs) {
  const css = {};
  if (attrs.crop) { css.aspectRatio = attrs.crop.replace(':', ' / '); css.objectFit = 'cover'; }
  if (attrs.focus) css.objectPosition = `${attrs.focus[0]}% ${attrs.focus[1]}%`;
  return css;
}
