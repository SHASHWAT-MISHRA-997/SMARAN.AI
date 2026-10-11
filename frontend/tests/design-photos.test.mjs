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
  assert.match(out, /data-smaran-credits[^>]*>Photos via Openverse: <a href="https:\/\/flickr\.com\/p\/1"[^>]*>Croissants<\/a> by Ann \(CC BY\)/);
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
