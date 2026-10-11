import test from 'node:test';
import assert from 'node:assert/strict';
import { withMatchingPhotos } from '../src/utils/designImages.js';

const page = '<html><body><h1>Bakery</h1>'
  + '<img src="https://images.unsplash.com/photo-1?w=400" alt="Fresh croissants">'
  + '<img src="logo.svg" alt="logo">'
  + '<img src="https://images.unsplash.com/photo-2" alt="" srcset="x 2x">'
  + '</body></html>';

test('photos are replaced by their alt text, credited, and nothing else changes', async () => {
  const asked = [];
  const out = await withMatchingPhotos(page, async (alts) => {
    asked.push(...alts);
    return [{ url: 'https://live.staticflickr.com/1/croissant.jpg', title: 'Croissants', creator: 'Ann', license: 'CC BY', page: 'https://flickr.com/p/1' }];
  });
  assert.deepEqual(asked, ['Fresh croissants']);                 // only real photos with an alt text
  assert.match(out, /src="https:\/\/live\.staticflickr\.com\/1\/croissant\.jpg" alt="Fresh croissants"/);
  assert.match(out, /src="logo\.svg"/);
  assert.match(out, /data-smaran-credits[^>]*>Photos: <a href="https:\/\/flickr\.com\/p\/1"[^>]*>Croissants<\/a> by Ann \(CC BY\)/);
  assert.ok(out.indexOf('data-smaran-credits') < out.indexOf('</body>'));
});

test('a failed lookup leaves the page exactly as it was', async () => {
  assert.equal(await withMatchingPhotos(page, async () => { throw new Error('offline'); }), page);
  assert.equal(await withMatchingPhotos(page, async () => [null]), page);
});

test('credit text from the search is escaped, not run', async () => {
  const out = await withMatchingPhotos(page, async () => [{
    url: 'https://x.org/a.jpg', title: '<script>alert(1)</script>', creator: 'Bob', license: 'CC0', page: 'https://x.org' }]);
  assert.ok(!out.includes('<script>alert(1)</script>'));
  assert.match(out, /&lt;script&gt;/);
});

test('a remembered background photo is replaced by one of the page subject', async () => {
  const html = '<html><head><title>Rohit Sharma – Wedding Photography</title></head><body>'
    + '<section style="background:url(\'https://images.unsplash.com/photo-9?w=1600\') center/cover"></section></body></html>';
  const asked = [];
  const out = await withMatchingPhotos(html, async (alts) => { asked.push(...alts); return [{ url: 'https://x.org/wedding.jpg', title: 'Wedding', creator: 'C', license: 'CC BY', page: 'https://x.org' }]; });
  assert.deepEqual(asked, ['Wedding Photography']);
  assert.ok(out.includes("url('https://x.org/wedding.jpg')") && !out.includes('unsplash'));
  assert.match(out, /data-smaran-credits/);
});

test('the pop-up copy of a gallery photo gets the same new photo, and none of the remembered ones survive', async () => {
  const html = '<html><body>'
    + '<a href="#p1"><img src="https://images.unsplash.com/photo-111-aa?w=400" alt="Ring exchange"></a>'
    + '<div class="lightbox"><img src="https://images.unsplash.com/photo-111-aa?w=1600"></div>'
    + '<div class="lightbox"><img src="https://images.unsplash.com/photo-222-bb?w=1600"></div>'
    + '</body></html>';
  const out = await withMatchingPhotos(html, async () => [{ url: 'https://x.org/ring.jpg', title: 'Ring', creator: 'C', license: 'CC BY', page: 'https://x.org' }]);
  assert.equal(out.split('https://x.org/ring.jpg').length - 1, 2);
  assert.ok(!out.includes('images.unsplash.com'));
  assert.ok(out.includes('smaran-photo-not-found.jpg'));
});

test('the topic comes from the request, never from a name in the title', async () => {
  const { pageTopic } = await import('../src/utils/designImages.js');
  const page = '<html><head><title>Rahul &amp; Priya Wedding Photography</title></head><body>'
    + '<h1>Rahul &amp; Priya</h1><p>Wedding stories, wedding films, wedding albums.</p></body></html>';
  assert.equal(pageTopic(page, 'ek wedding photographer ka portfolio website banao'), 'wedding');
  assert.equal(pageTopic(page, ''), 'wedding');                     // the word the page repeats, not the name
  assert.equal(pageTopic('<title>Sweet Crust Bakery</title><p>bakery bread</p>', 'ek bakery ke liye landing page banao'), 'bakery');
});

test('placeholder services become real photos, searched by their own text', async () => {
  // As generated for a tea estate: the hero was a grey via.placeholder box.
  const tea = '<html><head><title>Kanchenjunga Leaf</title></head><body>'
    + "<section style=\"background: url('https://via.placeholder.com/1920x1080?text=Tea+Gardens+Kanchenjunga') center/cover\"><h1>Welcome</h1></section>"
    + '<img src="https://placehold.co/600x400?text=Darjeeling+First+Flush">'
    + '</body></html>';
  const asked = [];
  const out = await withMatchingPhotos(tea, async (alts) => {
    asked.push(...alts);
    return alts.map((a, i) => ({ url: `https://live.staticflickr.com/${i}/tea.jpg`, title: a, creator: 'Tara', license: 'CC BY', page: `https://flickr.com/p/${i}` }));
  }, 'Himalayan tea estate');
  assert.deepEqual(asked, ['Darjeeling First Flush', 'Tea Gardens Kanchenjunga']);
  assert.doesNotMatch(out, /placeholder\.com|placehold\.co/);
  assert.match(out, /url\('https:\/\/live\.staticflickr\.com\/1\/tea\.jpg'\)/);
  assert.match(out, /<img src="https:\/\/live\.staticflickr\.com\/0\/tea\.jpg">/);
});

test('example.com and relative pictures, which cannot load in a one-file page, get photos', async () => {
  const tea = '<html><head><title>Kanchenjunga Leaf</title></head><body>'
    + "<style>.hero{background-image:url('https://example.com/hero-photo.jpg')}</style>"
    + '<img src="images/green-tea.png" alt="Green tea in a glass cup">'
    + '<img src="logo.svg" alt="Logo">'
    + '<div style="background:url(data:image/png;base64,AAAA)"></div>'
    + '</body></html>';
  const asked = [];
  const out = await withMatchingPhotos(tea, async (alts) => {
    asked.push(...alts);
    return alts.map((a, i) => ({ url: `https://live.staticflickr.com/${i}/t.jpg`, title: a, creator: 'Tara', license: 'CC BY', page: `https://flickr.com/p/${i}` }));
  }, 'Himalayan tea estate');
  assert.deepEqual(asked, ['Green tea in a glass cup', 'Kanchenjunga Leaf']);   // no "photo of" in the hint
  const asked2 = [];
  await withMatchingPhotos(tea, async (alts) => { asked2.push(...alts); return []; },
    "A landing page for Kanchenjunga Leaf: a full-width hero photo of tea gardens, the estate's story");
  assert.deepEqual(asked2, ['Green tea in a glass cup', 'tea gardens']);
  assert.doesNotMatch(out, /example\.com|images\/green-tea\.png/);
  assert.match(out, /src="logo\.svg"/);                       // not a photo slot
  assert.match(out, /data:image\/png;base64,AAAA/);           // embedded pictures are left alone
});
