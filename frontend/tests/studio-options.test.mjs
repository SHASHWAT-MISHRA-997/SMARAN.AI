import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studioOptions } from '../src/utils/studioOptions.js';
test('explicit vertical output and seconds survive a long structured prompt', () => {
  assert.deepEqual(studioOptions('Mother and son. **Output:** Exactly 15 seconds, vertical 9:16, 1080×1920. No watermark.'), {aspect:'9:16',duration:15,videoResolution:'1080p'});
});
test('story descriptions are not output metadata', () => {
  assert.deepEqual(studioOptions('A portrait of a woman beside a square table in a mountain landscape.'), {aspect:undefined,duration:undefined});
});

test('output resolution is mapped to supported Google request fields',()=>{
 const video=studioOptions('Exactly 15 seconds. 1080×1920, vertical 9:16.');
 assert.equal(video.videoResolution,'1080p'); assert.equal(video.aspect,'9:16');
 assert.equal(studioOptions('A detailed village photograph, 4K.').imageSize,'4K');
});
