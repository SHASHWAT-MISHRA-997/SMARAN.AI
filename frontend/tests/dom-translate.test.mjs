import test from 'node:test';
import assert from 'node:assert/strict';

// import.meta.glob is a Vite feature; give it a stub for node.
const { readFileSync } = await import('node:fs');
const src = readFileSync(new URL('../src/utils/domTranslate.js', import.meta.url), 'utf8')
  .replace("import.meta.glob('../i18n-data/*.json', { import: 'default' })", '{}')
  .replace("import { getDisplayLanguage, langCode } from './i18n';", 'const getDisplayLanguage = () => "English"; const langCode = () => "en";');
const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const { lookup } = mod.__test;

test('exact text is swapped and its spaces are kept', () => {
  assert.equal(lookup({ Save: 'सहेजें' }, ' Save '), ' सहेजें ');
});

test('text with values in it follows the pattern', () => {
  const t = { 'Found {0} files in {1}': '{1} में {0} फ़ाइलें मिलीं' };
  assert.equal(lookup(t, 'Found 12 files in src'), 'src में 12 फ़ाइलें मिलीं');
});

test('text that is not the app\'s own stays as it is', () => {
  assert.equal(lookup({ Save: 'सहेजें' }, 'Save the file'), null);
  assert.equal(lookup({ Save: 'सहेजें' }, '1234'), null);
});
