import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  loadMentionCandidates, resolveMentionsForSend, workflowRunOptions, invalidateMentionCache, MENTION_SOURCE_TIMEOUT_MS,
} from '../src/utils/composerMentionsActions.js';

const json = (body) => ({ ok: true, json: async () => body });

test('each action changes the run, not only the words', () => {
  assert.deepEqual(workflowRunOptions('plan'), { agent: true, readOnly: true });
  assert.deepEqual(workflowRunOptions('goal'), { agent: true, autonomy: 'factory' });
  assert.equal(workflowRunOptions('teamwork').team, true);
  assert.equal(workflowRunOptions('swarm').team, true);
  assert.equal(workflowRunOptions('research').webSearch, true);
  assert.deepEqual(workflowRunOptions('nope'), {});
});

test('a mentioned MCP server or plugin is handed to the agent to use', async () => {
  const out = await resolveMentionsForSend({
    prompt: 'list my issues @[mcp:github]',
    attachedMentions: [{ kind: 'mcp', id: 'github', label: 'github', status: 'connected' },
      { kind: 'plugin', id: 'strix', label: 'Strix', status: 'active' }],
  });
  assert.deepEqual(out.toolSources, ['mcp:github', 'plugin:strix']);
  assert.match(out.augmentedPrompt, /use_integration\(source="mcp:github"/);
  assert.match(out.augmentedPrompt, /use_integration\(source="plugin:strix"/);
});

test('an @agent brings its instructions', async () => {
  const out = await resolveMentionsForSend({
    prompt: 'check this', attachedMentions: [{ kind: 'agent', id: '7', label: 'Reviewer', system_prompt: 'Only review security.' }],
  });
  assert.equal(out.agentSystemPrompt, 'Only review security.');
  assert.deepEqual(out.toolSources, []);
});

test('plugins are mentioned by their registry key', async () => {
  invalidateMentionCache();
  const fetchWithAuth = async (url) => {
    if (url.endsWith('/api/plugins')) return json({ plugins: { 'google-agents-cli': { name: 'Google Agents CLI', description: 'd' } } });
    return json(null);
  };
  const items = await loadMentionCandidates({ fetchWithAuth, force: true });
  const p = items.find((i) => i.kind === 'plugin');
  assert.equal(p.id, 'google-agents-cli');
  assert.equal(p.label, 'Google Agents CLI');
});

test('one slow source does not hold the whole list', async () => {
  invalidateMentionCache();
  const fetchWithAuth = (url, opts = {}) => {
    if (url.endsWith('/api/plugins')) {
      return new Promise((resolve, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    if (url.endsWith('/api/custom-agents')) return Promise.resolve(json({ agents: [{ id: 1, name: 'Helper' }] }));
    return Promise.resolve(json(null));
  };
  const t0 = Date.now();
  const items = await loadMentionCandidates({ fetchWithAuth, force: true });
  assert.ok(Date.now() - t0 < MENTION_SOURCE_TIMEOUT_MS + 1500);
  assert.ok(items.some((i) => i.label === 'Helper'));
});

test('Code mode sends the agent instructions and the plan-only flag', () => {
  const src = readFileSync(new URL('../src/components/ChatArea.jsx', import.meta.url), 'utf8');
  assert.match(src, /instructions: instructions \|\| undefined/);
  assert.match(src, /read_only: readOnly \|\| undefined/);
  assert.match(src, /wantsAgent = activeSection === 'code' \|\| runOpts\.agent \|\| \(resolvedMentions\.toolSources/);
  assert.match(src, /instructions: effectiveCustomInstructions/);
});

test('the category tabs do not squeeze into each other', () => {
  const src = readFileSync(new URL('../src/components/ComposerPalette.jsx', import.meta.url), 'utf8');
  assert.match(src, /`shrink-0 px-2 py-1 rounded-lg text-\[11px\]/);
});
