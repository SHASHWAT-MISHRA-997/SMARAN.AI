import assert from 'node:assert/strict';
import { test } from 'node:test';

test('every way of asking who made SMARAN is recognised, other requests are not', async () => {
  const { asksAboutMaker, makerAnswer } = await import('../src/utils/selfFacts.js');
  for (const q of ['Who is the developer of SMARAN.AI and tell me about Shashwat Mishra?', 'tell me about Shashwat Mishra', 'Who is the developer of smaran.ai', 'who is the founder of SMARAN', 'Who created you?', 'who made this app',
    'Who maintains Smaran AI?', 'who designed you', 'smaran ko kisne banaya', 'tumhe kisne banaya', 'Who is the owner of Smaran?', 'Who built SMARAN.AI?']) {
    assert.equal(asksAboutMaker(q), true, q);
  }
  for (const q of ['Make me a resume', 'Create a presentation on robots', 'who is the founder of Tesla', 'design a logo for my shop']) {
    assert.equal(asksAboutMaker(q), false, q);
  }
  assert.match(makerAnswer(), /Shashwat Mishra/);
});
