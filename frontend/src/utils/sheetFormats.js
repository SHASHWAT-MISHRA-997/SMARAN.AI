/**
 * Cell formatting for sheets, saved beside the cells as
 *   formats: { A1: { b, i, u, s, color, fill, align, num, dec, border, wrap, size } }
 * num: general | number | inr | usd | percent | date ; dec: 0-4 decimals.
 * The same keys are checked in backend/app/sheets.py (clean, to_xlsx).
 */
export const NUMBER_FORMATS = [['general', 'General'], ['number', 'Number'], ['inr', '₹ Rupees'], ['usd', '$ Dollars'],
  ['percent', 'Percent'], ['date', 'Date']];
const HEX = /^#[0-9a-fA-F]{6}$/;

export function cleanFormat(f) {
  const out = {};
  if (!f || typeof f !== 'object') return out;
  for (const k of ['b', 'i', 'u', 's']) if (f[k]) out[k] = true;
  if (HEX.test(f.color || '')) out.color = f.color;
  if (HEX.test(f.fill || '')) out.fill = f.fill;
  if (['left', 'center', 'right'].includes(f.align)) out.align = f.align;
  if (NUMBER_FORMATS.some(([id]) => id === f.num) && f.num !== 'general') out.num = f.num;
  if (Number.isInteger(f.dec) && f.dec >= 0 && f.dec <= 4) out.dec = f.dec;
  if (['all', 'outer', 'bottom', 'thick'].includes(f.border)) out.border = f.border;
  if (f.wrap) out.wrap = true;
  if (Number.isInteger(f.size) && f.size >= 8 && f.size <= 36 && f.size !== 13) out.size = f.size;
  return out;
}

/** How a value shows with its cell's number format. */
export function formatValue(value, f = {}) {
  if (typeof value !== 'number' || !f.num) return null;
  const dec = f.dec ?? (f.num === 'percent' ? 0 : 2);
  const opts = { minimumFractionDigits: dec, maximumFractionDigits: dec };
  switch (f.num) {
    case 'number': return value.toLocaleString('en-IN', opts);
    case 'inr': return `₹${value.toLocaleString('en-IN', opts)}`;
    case 'usd': return `$${value.toLocaleString('en-US', opts)}`;
    case 'percent': return `${(value * 100).toLocaleString('en-IN', opts)}%`;
    case 'date': {
      // A spreadsheet date: days since 1899-12-30.
      const day = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
      return Number.isNaN(day.getTime()) ? null : day.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
    default: return null;
  }
}

/** CSS for a cell from its format. */
export function formatCss(f = {}) {
  const css = {};
  if (f.b) css.fontWeight = 700;
  if (f.i) css.fontStyle = 'italic';
  const deco = [f.u && 'underline', f.s && 'line-through'].filter(Boolean).join(' ');
  if (deco) css.textDecoration = deco;
  if (f.color) css.color = f.color;
  if (f.fill) css.backgroundColor = f.fill;
  if (f.align) css.textAlign = f.align;
  if (f.size) css.fontSize = `${f.size}px`;
  if (f.wrap) { css.whiteSpace = 'normal'; css.lineHeight = '1.15'; css.overflow = 'hidden'; }
  if (f.border === 'all') css.boxShadow = 'inset 0 0 0 1px #3f3f46';
  if (f.border === 'outer' || f.border === 'thick') css.boxShadow = `inset 0 0 0 ${f.border === 'thick' ? 2 : 1}px #27272a`;
  if (f.border === 'bottom') css.boxShadow = 'inset 0 -2px 0 0 #27272a';
  return css;
}

/**
 * Conditional formatting, saved as rules: [{ range: 'B2:B9', kind }]
 * kind: negative (red text) | above (above the range's average: green fill)
 *       scale (green high -> red low) | bars (a bar for each value)
 */
export const RULES = [['negative', 'Highlight negatives'], ['above', 'Above average'], ['scale', 'Colour scale'], ['bars', 'Data bars']];
const RANGE = /^([A-Z]{1,2})(\d{1,4}):([A-Z]{1,2})(\d{1,4})$/;
const colNum = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function cleanRules(rules) {
  return (Array.isArray(rules) ? rules : [])
    .filter((r) => r && RANGE.test(r.range || '') && RULES.some(([k]) => k === r.kind))
    .slice(0, 50).map((r) => ({ range: r.range, kind: r.kind }));
}

/** Extra CSS per cell id from the rules, worked out from the shown values. */
export function ruleStyles(rules, values) {
  const out = {};
  for (const rule of cleanRules(rules)) {
    const m = RANGE.exec(rule.range);
    const top = Math.min(+m[2], +m[4]) - 1; const bottom = Math.max(+m[2], +m[4]) - 1;
    const left = Math.min(colNum(m[1]), colNum(m[3])); const right = Math.max(colNum(m[1]), colNum(m[3]));
    const ids = [];
    for (let r = top; r <= bottom; r += 1) for (let c = left; c <= right; c += 1) {
      let name = ''; let n = c + 1;
      while (n > 0) { const k = (n - 1) % 26; name = String.fromCharCode(65 + k) + name; n = Math.floor((n - 1) / 26); }
      const id = `${name}${r + 1}`;
      if (typeof values[id] === 'number') ids.push(id);
    }
    if (!ids.length) continue;
    const nums = ids.map((id) => values[id]);
    const lo = Math.min(...nums); const hi = Math.max(...nums);
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    for (const id of ids) {
      const v = values[id];
      const css = (out[id] = out[id] || {});
      if (rule.kind === 'negative' && v < 0) css.color = '#dc2626';
      if (rule.kind === 'above' && v > avg) { css.backgroundColor = 'rgba(16,185,129,0.25)'; }
      if (rule.kind === 'scale') {
        const t = hi === lo ? 1 : (v - lo) / (hi - lo);
        css.backgroundColor = `hsla(${Math.round(t * 120)}, 70%, 45%, 0.35)`;
      }
      if (rule.kind === 'bars') {
        const t = hi <= 0 ? 0 : Math.max(0, v) / hi;
        css.backgroundImage = `linear-gradient(90deg, rgba(99,102,241,0.45) ${Math.round(t * 100)}%, transparent ${Math.round(t * 100)}%)`;
      }
    }
  }
  return out;
}
