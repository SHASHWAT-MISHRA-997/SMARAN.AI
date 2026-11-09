import assert from 'node:assert/strict';
import { test } from 'node:test';

import { moodOf } from '../src/utils/faceMood.js';

/* Amarya's face followed only what she was doing, never what she said, so
   every line wore the same face. */

test('what she says sets the face, in English, Hinglish and Hindi', () => {
  const cases = [
    ['Hello! How can I help you right now?', 'warm'],
    ['Namaste, kaise ho?', 'warm'],
    ['Congratulations on your new job, that is wonderful!', 'joyful'],
    ['Bahut badhiya, zabardast kaam kiya!', 'joyful'],
    ['Sorry, I could not find that file?', 'apologetic'],
    ['मुझे माफ़ कीजिए, यह नहीं हो पाया।', 'apologetic'],
    ['That is really sad news, I am sorry for your loss.', 'apologetic'],
    ['Unfortunately the shop is closed today.', 'sad'],
    ['Wow, that is amazing!', 'surprised'],
    ['Arre, sach mein?', 'surprised'],
    ['Haha, I was just kidding!', 'playful'],
    ['Hmm, let me think about that.', 'thoughtful'],
    ['Which city do you live in?', 'curious'],
    ['The capital of France is Paris.', 'neutral'],
    ['', 'neutral'],
  ];
  for (const [line, mood] of cases) assert.equal(moodOf(line), mood, line);
});

test('different lines get different faces, not one face everywhere', () => {
  const moods = new Set(['Hello there!', 'Sorry about that.', 'Wow!', 'Haha nice one', 'Where are you?'].map(moodOf));
  assert.ok(moods.size >= 4, [...moods].join(','));
});
