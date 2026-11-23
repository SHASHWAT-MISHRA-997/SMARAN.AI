import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

test('noise is recognised as noise, speech as speech', async () => {
  const context = vm.createContext({ console, Date, Math });
  const dep = new vm.SyntheticModule(['registerPlugin'], function () { this.setExport('registerPlugin', () => ({})); }, { context });
  const mod = new vm.SourceTextModule(await readFile(new URL('../src/utils/nativeSpeech.js', import.meta.url), 'utf8'), { context });
  await mod.link(() => dep);
  await mod.evaluate();
  const { isNoise } = mod.namespace;
  assert.equal(isNoise('hmm', 0.9), true);
  assert.equal(isNoise('umm uh', 0.9), true);
  assert.equal(isNoise('Thank you for watching', 0.8), true);
  assert.equal(isNoise('the', 0.1), true);
  assert.equal(isNoise('open the settings', 0.1), false);
  assert.equal(isNoise('yes', -1), false);
});
