import test from 'node:test';
import assert from 'node:assert/strict';
import { liveVoiceForPersona, REFERENCE_LIVE_VOICES } from '../src/utils/liveVoicePersona.js';
import { voicePersonaRule } from '../src/utils/voicePersona.js';

test('the selected character introduces itself by name in voice mode', () => {
  assert.match(voicePersonaRule('amarya'), /your name in this call is Amarya/i);
  assert.match(voicePersonaRule('myra'), /your name in this call is Myra/i);
  assert.match(voicePersonaRule('core'), /your name in this call is Energy Core/i);
  assert.match(voicePersonaRule('amarya'), /कर सकती हूँ/);
  assert.match(voicePersonaRule('myra'), /समझ गई/);
  assert.match(voicePersonaRule('core'), /कर सकता हूँ/);
  assert.doesNotMatch(voicePersonaRule(null), /Amarya|Myra|Energy Core/);
});

test('reference characters keep the recovered Gemini voice', () => {
  assert.equal(liveVoiceForPersona('myra'), 'Aoede');
  assert.equal(liveVoiceForPersona('myraa'), 'Aoede');
  assert.equal(liveVoiceForPersona('amarya'), 'Aoede');
  assert.equal(liveVoiceForPersona('evelyn'), 'Aoede');
  assert.equal(liveVoiceForPersona('core'), 'Orus');
});

test('unknown personas fail closed to the female reference voice', () => {
  assert.equal(liveVoiceForPersona('other'), 'Aoede');
  assert.deepEqual(Object.keys(REFERENCE_LIVE_VOICES).sort(), ['amarya', 'core', 'evelyn', 'myra', 'myraa']);
});

