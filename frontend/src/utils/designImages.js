/* Pictures a generated page names but nobody has.

   Models write <img src="wedding1.jpg"> for files that do not exist, and the
   page arrived with a row of broken-image icons and alt text where its gallery
   should be. Each picture that fails to load is replaced with a soft
   placeholder of a sensible shape, labelled with its alt text, so the layout
   reads as intended until real photos are dropped in. Nothing is fetched from
   anywhere: the placeholder is drawn in the page itself. */

const FALLBACK = `<script data-smaran-images>(function () {
  function placeholder(img) {
    img.onerror = null;
    var label = String(img.alt || 'Image').replace(/[<>&"]/g, '').slice(0, 40);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">'
      + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#cbd5e1"/></linearGradient></defs>'
      + '<rect width="600" height="400" fill="url(#g)"/>'
      + '<text x="300" y="200" text-anchor="middle" dominant-baseline="middle" '
      + 'font-family="system-ui,sans-serif" font-size="22" fill="#475569">' + label + '</text></svg>';
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    img.style.objectFit = 'cover';
    if (!img.getAttribute('height') && !img.style.height) img.style.aspectRatio = '3 / 2';
    if (!img.getAttribute('width') && !img.style.width) img.style.width = '100%';
  }
  function watch(img) {
    if (img.complete && img.naturalWidth === 0) placeholder(img);
    else img.addEventListener('error', function () { placeholder(img); });
  }
  function run() { Array.prototype.forEach.call(document.images, watch); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();</script>`;

/* Two layout mistakes generated pages make again and again:
   - `body { height: 100vh; justify-content: center }` centres a page that is
     taller than the window, pushing its top above the screen where no scroll
     reaches - the heading and gallery of a portfolio simply vanished;
   - `width: 100%` plus padding without border-box sizing, which pushes the
     page wider than the window and adds a sideways scrollbar.
   Box sizing goes first so the page's own rules can still change it; the
   height fix has to win over them. */
const SAFETY = '<style data-smaran-safety>*,*::before,*::after{box-sizing:border-box}'
  + 'body{height:auto!important;min-height:100vh}</style>';

function insertSafety(page) {
  const head = page.search(/<head[^>]*>/i);
  if (head >= 0) {
    const at = page.indexOf('>', head) + 1;
    return page.slice(0, at) + SAFETY + page.slice(at);
  }
  return SAFETY + page;
}

export function withImageFallback(html) {
  let page = String(html || '');
  if (!page) return page;
  if (/<(html|body|head)\b/i.test(page) && !page.includes('data-smaran-safety')) page = insertSafety(page);
  if (page.includes('data-smaran-images') || !/<img\b/i.test(page)) return page;
  const end = page.search(/<\/body>/i);
  return end >= 0 ? page.slice(0, end) + FALLBACK + page.slice(end) : page + FALLBACK;
}

/* Photos that match the page (backend app/design_photos.py).

   Models remember Unsplash photo ids and use them for anything: a circuit
   board on a photographer's portfolio, a video call on a bakery's page. Each
   photo is looked up by its alt text on Openverse (Creative Commons) and
   replaced, and the page credits the photographers as their licences ask.
   `fetchPhotos(alts)` returns one {url,title,creator,license,page} or null
   per alt text. Pages without photos, and anything that fails, are left as
   they were. */
const IMG_TAG = /<img\b[^>]*>/gi;
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[2] ?? m[3] ?? '') : '';
};
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function withMatchingPhotos(page, fetchPhotos) {
  const text = String(page || '');
  if (text.includes('data-smaran-credits')) return text;
  const tags = text.match(IMG_TAG) || [];
  const wanted = tags.filter((tag) => /^https?:\/\//i.test(attr(tag, 'src')) && attr(tag, 'alt').trim()).slice(0, 24);
  if (!wanted.length) return text;
  let photos;
  try {
    photos = await fetchPhotos(wanted.map((tag) => attr(tag, 'alt')));
  } catch {
    return text;
  }
  if (!Array.isArray(photos)) return text;
  let out = text;
  const credits = [];
  wanted.forEach((tag, i) => {
    const photo = photos[i];
    if (!photo?.url || !/^https:\/\//.test(photo.url)) {
      // No match for a photo the model only remembered: a labelled
      // placeholder (FALLBACK above) beats biryani on a bakery's page.
      const src = attr(tag, 'src');
      if (/images\.unsplash\.com\/photo-/i.test(src)) {
        out = out.replace(tag, tag.replace(src, 'smaran-photo-not-found.jpg'));
      }
      return;
    }
    const src = attr(tag, 'src');
    const fresh = tag.replace(src, escapeHtml(photo.url)).replace(/\s+srcset\s*=\s*("[^"]*"|'[^']*')/i, '');
    out = out.replace(tag, fresh);
    credits.push(`<a href="${escapeHtml(photo.page || photo.url)}" target="_blank" rel="noopener">${escapeHtml(photo.title)}</a> by ${escapeHtml(photo.creator)} (${escapeHtml(photo.license)})`);
  });
  if (!credits.length) return text;
  const footer = `<footer data-smaran-credits style="padding:12px 16px;font:12px/1.5 system-ui,sans-serif;color:#666;border-top:1px solid #ddd">Photos via Openverse: ${credits.join(' · ')}</footer>`;
  const end = out.search(/<\/body>/i);
  return end >= 0 ? out.slice(0, end) + footer + out.slice(end) : out;
}
