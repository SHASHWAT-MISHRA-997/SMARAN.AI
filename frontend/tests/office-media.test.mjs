import assert from 'node:assert/strict';
import { test } from 'node:test';

test('a picture must be about the subject, not share one word with it', async () => {
  const { relevant, subjectOf } = await import('../src/utils/officeMedia.js');
  const topic = 'A 5 slide deck on AGV vs AMR in warehouses with pictures, a gif, a video and a flowchart';
  assert.equal(subjectOf(topic), 'AGV vs AMR in warehouses');
  assert.ok(!relevant('1981 Northern Constabulary Off-road vehicles (ATV Mountain) Snow Trac', 'Which Vehicle Fits Your Operation', topic));
  assert.ok(relevant('Automated guided vehicle carrying pallets in a warehouse', 'AGV carrying pallets', topic));
});

test('cleanText drops Markdown, list signs, ticks and table bars', async () => {
  const { cleanText } = await import('../src/utils/officeMedia.js');
  assert.equal(cleanText('- **Cost:** lower'), 'Cost: lower');
  assert.equal(cleanText('* ✅ Reliable on fixed routes'), 'Reliable on fixed routes');
  assert.equal(cleanText('| Navigation | Fixed | Free |'), 'Navigation – Fixed – Free');
});

test('a car or a snow tractor is not a picture of AGVs', async () => {
  const { relevant } = await import('../src/utils/officeMedia.js');
  const topic = 'A 5 slide deck on AGV vs AMR in warehouses with pictures';
  assert.ok(!relevant('PACKARD 120 CONVERTIBLE COUPE (1939) classic motor vehicle', 'Head-to-Head: Which Vehicle Fits Your Operation', topic));
  assert.ok(relevant('Jungheinrich ERC 213a Automated Guided Vehicle in a warehouse', 'AGV following the map', topic));
  assert.ok(relevant('Vector3DHD autonomous mobile robot and wireless charging', 'AMR thinking on the fly', topic));
});
