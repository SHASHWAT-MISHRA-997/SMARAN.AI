import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageRequest, isVideoRequest } from '../src/utils/mediaRequest.js';

test('picture requests in English, Hinglish and Hindi', () => {
  for (const p of ['make an image of a red car', 'Ek cute cat ki photo banao', 'draw a dragon', 'craete a poster for diwali sale',
    'तस्वीर बनाओ एक पहाड़ की', '/image sunset', 'ek sunset beach photo bana', 'beach ki photo bana do']) assert.ok(isImageRequest(p), p);
});

test('video requests, and a video is not a picture', () => {
  for (const p of ['create a full ultrarealistic neon effect video', 'beach ka video banao', '/video waves']) {
    assert.ok(isVideoRequest(p), p);
    assert.ok(!isImageRequest(p), p);
  }
});

test('ordinary messages are not requests', () => {
  for (const p of ['how to make a photo collage', 'draw a conclusion from this', 'what is a photograph']) {
    assert.ok(!isImageRequest(p) && !isVideoRequest(p), p);
  }
});

test('a noun well before an ordinary "make" is not a request', () => {
  assert.ok(!isVideoRequest('I watched a long video about history yesterday, now make notes for me'));
});
