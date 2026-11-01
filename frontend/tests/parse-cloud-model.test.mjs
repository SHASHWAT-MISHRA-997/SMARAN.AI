// The one reading of a cloud pick. Design sent only `model` for a pick that
// was not in its ranked list, and a different model wrote the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCloudModel } from '../src/utils/providerKinds.js';

test('a cloud pick splits into provider and model', () => {
  assert.deepEqual(parseCloudModel('cloud:gemini:gemini-3.8-flash'), { provider: 'gemini', model: 'gemini-3.8-flash' });
});

test('colons in the model name are kept', () => {
  assert.deepEqual(parseCloudModel('cloud:openrouter:meta/llama-3:free'), { provider: 'openrouter', model: 'meta/llama-3:free' });
});

test('anything else is not a cloud pick', () => {
  for (const id of ['auto', 'llama3.2:3b', '', null, undefined, 'cloud:', 'cloud:gemini']) {
    assert.equal(parseCloudModel(id), null, String(id));
  }
});
