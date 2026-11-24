import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) => fs.readFileSync(path.join(here, '..', rel), 'utf8');

function ensureStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

test('LiveVoiceSession handles live user and assistant transcripts and mute state', async () => {
  ensureStorage();
  const { LiveVoiceSession } = await import('../src/utils/liveVoice.js');
  const events = { states: [], user: [], assistant: [], turns: 0 };
  const session = new LiveVoiceSession({
    onStateChange: (s) => events.states.push(s),
    onUserTranscript: (t) => events.user.push(t),
    onText: (t) => events.assistant.push(t),
    onTurnComplete: () => { events.turns += 1; },
  });

  session._handleServerMessage({ data: JSON.stringify({ type: 'ready' }) });
  session._handleServerMessage({ data: JSON.stringify({ type: 'thinking' }) });
  session._handleServerMessage({ data: JSON.stringify({ type: 'user_transcript', text: 'hello myra' }) });
  session._handleServerMessage({ data: JSON.stringify({ type: 'assistant_transcript', text: 'Hi there!' }) });
  session._handleServerMessage({ data: JSON.stringify({ type: 'turn_complete' }) });

  assert.deepEqual(events.states, ['listening', 'thinking', 'listening']);
  assert.deepEqual(events.user, ['hello myra']);
  assert.deepEqual(events.assistant, ['Hi there!']);
  assert.equal(events.turns, 1);

  let enabled = true;
  session.micStream = { getAudioTracks: () => [{ get enabled() { return enabled; }, set enabled(v) { enabled = v; } }] };
  session.setMuted(true);
  assert.equal(session.muted, true);
  assert.equal(enabled, false);
  session.setMuted(false);
  assert.equal(session.muted, false);
  assert.equal(enabled, true);
});

test('Live Vision opens dedicated LiveVisionStudio rather than duplicating HackerVoiceAssistant', () => {
  const appSrc = readSrc('src/App.jsx');
  assert.match(appSrc, /RENDERABLE_VIEWS[\s\S]*'live-vision'/);
  assert.match(appSrc, /<LiveVisionStudio/);
  assert.doesNotMatch(appSrc, /if\s*\(\s*view\s*===\s*'live-vision'\s*\)\s*\{\s*setActiveView\(\s*'chat'\s*\)/);

  const agentsSrc = readSrc('src/components/AllAgentsView.jsx');
  assert.match(agentsSrc, /openStudio\('live-vision',\s*'Live Vision'\)/);
  assert.match(agentsSrc, /<LiveVisionStudio/);
});

test('HackerVoiceAssistant tracks liveActive states and avoids triple duplicate status labels', () => {
  const voiceSrc = readSrc('src/components/HackerVoiceAssistant.jsx');
  assert.match(voiceSrc, /if\s*\(\s*liveActive\s*\)/);
  assert.match(voiceSrc, /Hearing you…/);
  const matches = voiceSrc.match(/currentVoiceStatus\.label/g) || [];
  assert.equal(matches.length, 1, 'currentVoiceStatus.label should only render once in the header');
});

test('AllAgentsView allows all standalone mobile studios without Linked PC required blockers', () => {
  const agentsSrc = readSrc('src/components/AllAgentsView.jsx');
  assert.match(agentsSrc, /const COMPUTER_STUDIOS = new Set\(\s*\)/);
  const mediaSrc = readSrc('src/components/MediaToolsStudio.jsx');
  assert.doesNotMatch(mediaSrc, /Pair your phone with a SMARAN\.AI computer to generate and access media/);
});

test('phoneStudios persists specialist library and encodes valid PCM WAV headers', async () => {
  ensureStorage();
  const { listPhoneAgents, createPhoneAgent, deletePhoneAgent, encodeWavPcm16 } = await import('../src/utils/phoneStudios.js');

  const initial = listPhoneAgents();
  assert.ok(initial.some((a) => a.id === 'smartspend'));

  const created = createPhoneAgent({
    name: 'TestMobileAnalyst',
    tagline: 'Unit test specialist',
    system_prompt: 'Be concise.',
  });
  assert.ok(listPhoneAgents('TestMobileAnalyst').some((a) => a.id === created.id));
  deletePhoneAgent(created.id);
  assert.equal(listPhoneAgents('TestMobileAnalyst').length, 0);

  const left = new Float32Array([0, 0.5, -0.5, 0.25]);
  const right = new Float32Array([0, -0.5, 0.5, -0.25]);
  const wav = encodeWavPcm16([left, right], 44100);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(wav.byteLength, 44 + left.length * 2 * 2);
});
