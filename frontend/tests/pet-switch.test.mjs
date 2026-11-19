/**
 * Companion pet switching must never get stuck on a previous pet's video.
 *
 * Previously PetVideo tracked only the clip name ("idle") in showing.current
 * and never reset the <video> layers or faded state when `pet` changed. Since
 * Blaze and Fenn ship as idle.webp stills without WebM clips, switching from
 * Luna to Blaze/Fenn left Luna's faded-in <video> covering the new pet.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const petVideo = readFileSync(join(root, 'src', 'components', 'PetVideo.jsx'), 'utf8');
const desktopPet = readFileSync(join(root, 'src', 'components', 'DesktopPet.jsx'), 'utf8');
const buddyOverlay = readFileSync(join(root, 'src', 'components', 'BuddyOverlay.jsx'), 'utf8');

test('PetVideo resets video layers and faded state whenever the pet changes', () => {
  assert.match(petVideo, /setFaded\(false\)/, 'still image is never revealed again when switching pets');
  assert.match(petVideo, /el\.removeAttribute\('src'\)/, 'stale <video src> from previous pet is never cleared');
  assert.match(petVideo, /const target = `\$\{base\}\/\$\{clip\}\.webm`/,
    'showing.current must track the full pet+clip URL, not just clip name');
  assert.match(petVideo, /if \(cancelled\) return/, 'in-flight play() from an old pet could overwrite the new pet');
});

test('every declared AVAILABLE_CLIPS entry exists on disk and every pet has idle.webp', () => {
  for (const pet of ['luna', 'blaze', 'fenn']) {
    assert.ok(existsSync(join(root, 'public', 'pets', 'video', pet, 'idle.webp')),
      `missing idle.webp for ${pet}`);
  }
  const block = petVideo.match(/AVAILABLE_CLIPS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(block, 'AVAILABLE_CLIPS map missing from PetVideo.jsx');
  for (const match of block[1].matchAll(/(\w+):\s*new Set\(\[([^\]]*)\]\)/g)) {
    const [, pet, list] = match;
    for (const clipMatch of list.matchAll(/'([^']+)'/g)) {
      const clip = clipMatch[1];
      assert.ok(existsSync(join(root, 'public', 'pets', 'video', pet, `${clip}.webm`)),
        `declared clip ${pet}/${clip}.webm does not exist on disk`);
    }
  }
});

test('DesktopPet and BuddyOverlay stay synchronized on pet switches', () => {
  const dispatches = desktopPet.match(/smaran:pet-change/g) || [];
  assert.ok(dispatches.length >= 4, 'DesktopPet should both listen to and dispatch smaran:pet-change on picker & double-click');
  assert.doesNotMatch(buddyOverlay, /<PetAvatar\s+pet="luna"/, 'BuddyOverlay must not hardcode Luna');
  assert.match(buddyOverlay, /sm_pet_type/, 'BuddyOverlay must read the saved pet');
});
