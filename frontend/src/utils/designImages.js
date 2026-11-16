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
// And a sideways scrollbar from anything wider than the window (a wedding
// page had one): images never wider than their box, nothing past the edge.
/* Fit, rather than hide. overflow-x:hidden alone cut off whatever a design
   made too wide - headings, cards, table columns ("text cut", 2026-11-16, at
   360px: 127 elements past the edge of one mockup). Media and tables now shrink to the
   screen, long words wrap, and flex/grid children may get narrower than
   their content; the hidden overflow stays only as the last resort. */
const SAFETY = '<style data-smaran-safety>*,*::before,*::after{box-sizing:border-box}'
  + 'body{height:auto!important;min-height:100vh}html,body{overflow-x:hidden}'
  + 'img,video,canvas,svg,iframe,table{max-width:100%}img,video{height:auto}'
  + 'h1,h2,h3,h4,h5,h6,p,li,a,button,label,td,th,figcaption,blockquote{overflow-wrap:break-word;word-break:normal}'
  + 'pre,code{white-space:pre-wrap;overflow-wrap:anywhere}'
  + 'body :where(div,section,article,aside,main,header,footer,nav,li){min-width:0}'
  + '@media (max-width:600px){table{display:block;overflow-x:auto}}</style>';

function insertSafety(page) {
  // A design without a viewport tag renders 980px wide on a phone - a shrunk
  // desktop page with every card cut at the edge (a dashboard, 2026-11-16).
  if (!/<meta[^>]+name=["']?viewport/i.test(page)) {
    page = page.replace(/<head[^>]*>/i, (m) => m + '<meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  const head = page.search(/<head[^>]*>/i);
  if (head >= 0) {
    const at = page.indexOf('>', head) + 1;
    return page.slice(0, at) + SAFETY + page.slice(at);
  }
  return SAFETY + page;
}

/* A gallery hidden by the page's own CSS. A wedding portfolio put
   class="lightbox" on each gallery link and `.lightbox{display:none}` meant
   for the pop-up - every photo loaded, none showed, and "Wedding Gallery"
   sat over an empty space (2026-10-11). Something holding photos, hidden,
   inside a visible grid or row and not itself a pop-up (fixed or absolute)
   is shown. Pop-ups are left alone. */
const REVEAL = `<script data-smaran-reveal>(function () {
  function run() {
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function (el) {
      var cs = getComputedStyle(el);
      if (cs.display !== 'none' || !el.querySelector('img') && el.tagName !== 'IMG') return;
      if (cs.position === 'fixed' || cs.position === 'absolute') return;
      var parent = el.parentElement;
      if (!parent) return;
      var pcs = getComputedStyle(parent);
      if (pcs.display.indexOf('grid') < 0 && pcs.display.indexOf('flex') < 0) return;
      if (parent.offsetParent === null && parent !== document.body) return;
      el.style.setProperty('display', 'block', 'important');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();</script>`;

export function withImageFallback(html) {
  let page = String(html || '');
  if (!page) return page;
  if (/<(html|body|head)\b/i.test(page) && !page.includes('data-smaran-safety')) page = insertSafety(page);
  if (page.includes('data-smaran-images') || !/<img\b/i.test(page)) return page;
  const end = page.search(/<\/body>/i);
  const add = FALLBACK + REVEAL;
  return end >= 0 ? page.slice(0, end) + add + page.slice(end) : page + add;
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

// Remembered Unsplash photos used as CSS backgrounds - the hero of a wedding
// page was a stranger's portrait. They have no alt text; the page's own title
// (or first heading) says what they should show.
const BG_UNSPLASH = /url\(\s*(['"]?)((?:https?:\/\/(?:images\.unsplash\.com\/photo-|(?:www\.)?(?:via\.placeholder\.com|placeholder\.com|placehold\.co|placehold\.it|dummyimage\.com|picsum\.photos|source\.unsplash\.com|loremflickr\.com|fakeimg\.pl|example\.com|example\.org|example\.net)\/)[^'")\s]*)|(?![a-z][a-z0-9+.-]*:|\/\/|#)[^'")\s]+\.(?:jpe?g|png|webp|avif|gif))\1\s*\)/gi;
// Pictures that cannot load in a one-file page: placeholder services (a grey
// box with "Tea Gardens Kanchenjunga" printed on it was a hero once - their
// text says what the photo should be), example.com, and relative files such
// as "hero.jpg", which never exist beside a generated page.
const PLACEHOLDER = /^(?:https?:\/\/(?:www\.)?(?:via\.placeholder\.com|placeholder\.com|placehold\.co|placehold\.it|dummyimage\.com|picsum\.photos|source\.unsplash\.com|loremflickr\.com|fakeimg\.pl|example\.com|example\.org|example\.net)\/|(?![a-z][a-z0-9+.-]*:|\/\/|#)[^\s]+\.(?:jpe?g|png|webp|avif|gif)(?:[?#]|$))/i;
const placeholderText = (url) => {
  const m = String(url).match(/[?&]text=([^&#]+)/i);
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim(); } catch { return m[1].replace(/\+/g, ' '); }
};
const pageSubject = (text) => {
  const title = (text.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]
    || (text.match(/<h1[^>]*>([^<]*)<\/h1>/i) || [])[1] || '';
  // "Rohit Sharma – Wedding Photography": the part after the name says it.
  const parts = title.split(/\s[–—|-]\s/);
  return (parts.length > 1 ? parts.slice(1).join(' ') : title).trim();
};

/* What the page is about, in one word. From the request first ("ek wedding
   photographer ka portfolio banao" -> wedding), keeping only a word the page
   itself uses; otherwise the title word the page repeats most. The first
   title word was a name once - "Rahul & Priya Wedding Photography" gave
   "rahul", and every photo was of a government meeting with a Dr. Rahul. */
const NOT_TOPIC = /^(ek|ka|ki|ke|ko|se|liye|banao|bana|banado|do|karo|kar|for|a|an|the|my|me|make|build|create|design|generate|website|web|site|page|landing|portfolio|with|and|of|saath|gallery|photographer|photographers|photography|official|home|studio|simple|modern|beautiful|mera|meri|mere|apna|apni|ye|yeh|aur|in|on|to|your|our|by|professional)$/;
const words = (s) => String(s || '').toLowerCase().match(/[a-z]{3,}/g) || [];

export function pageTopic(text, hint = '') {
  const visible = String(text || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/gi, ' ').toLowerCase();
  const count = (w) => (visible.match(new RegExp(`\\b${w}`, 'g')) || []).length;
  const fromHint = words(hint).find((w) => !NOT_TOPIC.test(w) && count(w) > 0);
  if (fromHint) return fromHint;
  const title = (String(text || '').match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
  let best = '';
  words(title).filter((w) => !NOT_TOPIC.test(w)).forEach((w) => { if (!best || count(w) > count(best)) best = w; });
  return best;
}

export async function withMatchingPhotos(page, fetchPhotos, hint = '') {
  const text = String(page || '');
  if (text.includes('data-smaran-credits')) return text;
  const tags = text.match(IMG_TAG) || [];
  const altOf = (tag) => attr(tag, 'alt').trim() || placeholderText(attr(tag, 'src'));
  const wanted = tags.filter((tag) => (/^https?:\/\//i.test(attr(tag, 'src')) || PLACEHOLDER.test(attr(tag, 'src')))
    && altOf(tag)).slice(0, 24);
  const backgrounds = [...new Set([...text.matchAll(BG_UNSPLASH)].map((m) => m[2]))].slice(0, 4);
  const subject = pageSubject(text);
  // The request often says what the big picture is: "a full-width hero photo
  // of tea gardens". The title is a name ("Kanchenjunga Leaf") and found a
  // coffee chain's shop sign.
  const asked = (String(hint).match(/\b(?:photo|photos|image|images|picture|pictures|background|shot)\s+of\s+([a-z][a-z\s-]{2,40}?)(?=[,.;:]|\s+(?:and|with|for|in|on|at)\b|$)/i) || [])[1] || '';
  const bgQuery = (url) => placeholderText(url) || asked.trim() || subject;
  if (!wanted.length && !backgrounds.some(bgQuery)) return text;
  // The page's topic is sent with the photos, and every photo found must be
  // about it: on a wedding page "Family portrait" found LEGO figures and
  // "First look" a LEGO book cover (backend find(..., topic)).
  const topic = pageTopic(text, hint);
  let photos;
  try {
    photos = await fetchPhotos([
      ...wanted.map(altOf),
      ...backgrounds.map(bgQuery),
    ], topic);
  } catch {
    return text;
  }
  if (!Array.isArray(photos)) return text;
  let out = text;
  const credits = [];
  {
    backgrounds.forEach((url, j) => {
      const photo = photos[wanted.length + j];
      if (!bgQuery(url) || !photo?.url || !String(photo.url).startsWith('https://')) return;
      out = out.split(url).join(photo.url.replace(/["'()\s]/g, encodeURIComponent));
      credits.push(`<a href="${escapeHtml(photo.page || photo.url)}" target="_blank" rel="noopener">${escapeHtml(photo.title)}</a> by ${escapeHtml(photo.creator)} (${escapeHtml(photo.license)})`);
    });
  }
  wanted.forEach((tag, i) => {
    const photo = photos[i];
    if (!photo?.url || !String(photo.url).startsWith('https://')) {
      // No match for a photo the model only remembered: a labelled
      // placeholder (FALLBACK above) beats biryani on a bakery's page.
      const src = attr(tag, 'src');
      if (/images\.unsplash\.com\/photo-/i.test(src) || PLACEHOLDER.test(src)) {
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
  // The same remembered photo used again without alt text - the pop-up
  // ("lightbox") copy of each gallery photo - gets the same new photo; any
  // remembered photo still left is a labelled placeholder, not a stranger.
  const swapped = {};
  wanted.forEach((tag, i) => {
    const id = (attr(tag, 'src').match(/images\.unsplash\.com\/(photo-[\w-]+)/i) || [])[1];
    if (id && photos[i]?.url && String(photos[i].url).startsWith('https://')) swapped[id] = photos[i].url;
  });
  out = out.replace(/https:\/\/images\.unsplash\.com\/(photo-[\w-]+)[^"'\s)]*/gi,
    (whole, id) => (swapped[id] ? escapeHtml(swapped[id]) : 'smaran-photo-not-found.jpg'));
  const footer = `<footer data-smaran-credits style="padding:12px 16px;font:12px/1.5 system-ui,sans-serif;color:#666;border-top:1px solid #ddd">Photos: ${credits.join(' · ')}</footer>`;
  const end = out.search(/<\/body>/i);
  return end >= 0 ? out.slice(0, end) + footer + out.slice(end) : out;
}
