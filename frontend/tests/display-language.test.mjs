import test from 'node:test';
import assert from 'node:assert/strict';

import { DISPLAY_LANGUAGES, getDisplayLanguage, setDisplayLanguage, translate } from '../src/utils/i18n.js';

test('display language persists and translates core UI strings cleanly', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  globalThis.document = { documentElement: { lang: 'en', dataset: {} } };
  const dispatched = [];
  globalThis.window = {
    dispatchEvent: (ev) => { dispatched.push(ev?.type || 'event'); },
  };
  globalThis.CustomEvent = class {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };

  assert.equal(getDisplayLanguage(), 'English');
  assert.ok(DISPLAY_LANGUAGES.includes('Hindi'));
  assert.ok(DISPLAY_LANGUAGES.includes('Hinglish'));

  setDisplayLanguage('Hindi');
  assert.equal(getDisplayLanguage(), 'Hindi');
  assert.equal(globalThis.document.documentElement.lang, 'hi');
  assert.equal(dispatched.includes('smaran:language-change'), true);
  assert.equal(translate('Hindi', 'display_language', 'Display Language'), 'प्रदर्शन भाषा');
  assert.equal(translate('Hinglish', 'new_conversation', 'New Conversation'), 'Nayi Baatcheet');
  assert.equal(translate('English', 'display_language', 'Display Language'), 'Display Language');
});
