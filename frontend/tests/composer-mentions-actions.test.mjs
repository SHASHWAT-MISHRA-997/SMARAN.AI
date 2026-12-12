import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPOSER_ACTIONS,
  applyTriggerSelection,
  buildCompactSummary,
  buildWorkflowPrompt,
  detectComposerTrigger,
  filterComposerActions,
  filterMentionCandidates,
  formatMentionToken,
  parseMentionTokens,
  parseSlashCommand,
  resolveMentionsForSend,
} from '../src/utils/composerMentionsActions.js';

test('detectComposerTrigger distinguishes @mentions, /actions, emails, and completed tokens', () => {
  assert.deepEqual(detectComposerTrigger('/', 1), { mode: 'action', query: '', start: 0, end: 1 });
  assert.deepEqual(detectComposerTrigger('/pl', 3), { mode: 'action', query: 'pl', start: 0, end: 3 });
  assert.equal(detectComposerTrigger('/plan add dark mode', 19), null);
  assert.equal(detectComposerTrigger('hello /plan', 11), null);

  assert.deepEqual(detectComposerTrigger('@', 1), { mode: 'mention', query: '', start: 0, end: 1 });
  assert.deepEqual(detectComposerTrigger('inspect @App', 12), { mode: 'mention', query: 'App', start: 8, end: 12 });
  assert.equal(detectComposerTrigger('email user@example.com please', 22), null);
  assert.equal(detectComposerTrigger('@[file:src/App.jsx] hi', 22), null);
});

test('filterComposerActions and parseSlashCommand handle aliases and search queries', () => {
  const matched = filterComposerActions('vis');
  assert.equal(matched[0]?.id, 'vision');

  const teamAlias = parseSlashCommand('/team audit the build pipeline');
  assert.equal(teamAlias?.action.id, 'teamwork');
  assert.equal(teamAlias?.args, 'audit the build pipeline');

  const clearAlias = parseSlashCommand('/clear');
  assert.equal(clearAlias?.action.id, 'new');
  assert.ok(COMPOSER_ACTIONS.some((a) => a.id === 'learn'));
  assert.ok(COMPOSER_ACTIONS.some((a) => a.id === 'compact'));
});

test('filterMentionCandidates filters accurately across categories', () => {
  const candidates = [
    { kind: 'file', id: 'src/App.jsx', label: 'App.jsx', subtitle: 'src/App.jsx' },
    { kind: 'folder', id: 'backend/app', label: 'app/', subtitle: 'backend/app' },
    { kind: 'agent', id: 'smartspend', label: 'SmartSpend', subtitle: 'Expense Tracker' },
    { kind: 'plugin', id: 'google-agents-cli', label: 'Google Agents Cli', subtitle: 'Bridge' },
    { kind: 'mcp', id: 'github', label: 'GitHub', subtitle: 'MCP' },
    { kind: 'doc', id: 'p1', label: 'Architecture Notes', subtitle: 'Second Brain' },
  ];
  assert.equal(filterMentionCandidates(candidates, '', 'file').length, 2);
  assert.equal(filterMentionCandidates(candidates, '', 'plugin').length, 2);
  assert.equal(filterMentionCandidates(candidates, 'smart', 'all')[0]?.id, 'smartspend');
  assert.equal(filterMentionCandidates(candidates, 'arch', 'doc').length, 1);
});

test('applyTriggerSelection replaces active trigger cleanly and preserves trailing text', () => {
  const trig = detectComposerTrigger('check @App please', 10);
  const res = applyTriggerSelection('check @App please', trig, '@[file:src/App.jsx]');
  assert.equal(res.text, 'check @[file:src/App.jsx] please');
  assert.equal(formatMentionToken({ kind: 'file', id: 'src/App.jsx' }), '@[file:src/App.jsx]');
  assert.deepEqual(parseMentionTokens(res.text), [
    { kind: 'file', id: 'src/App.jsx', token: '@[file:src/App.jsx]' },
  ]);
});

test('resolveMentionsForSend fetches real workspace file, doc, plugin, and agent instructions', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      async json() {
        return { path: 'src/App.jsx', text: 'export default function App() { return "SMARAN"; }' };
      },
    };
  };
  const fakePagesApi = async (path) => ({
    title: 'Release Checklist',
    content: `Checklist body for ${path}`,
  });

  const out = await resolveMentionsForSend({
    prompt: '@[file:src/App.jsx] summarize this with @[doc:p1]',
    attachedMentions: [
      { kind: 'file', id: 'src/App.jsx', label: 'App.jsx' },
      { kind: 'agent', id: 'smartspend', label: 'SmartSpend', system_prompt: 'Act as SmartSpend advisor.' },
      { kind: 'plugin', id: 'google-agents-cli', label: 'Google Agents Cli', status: 'active', description: 'Google Agents CLI', capabilities: ['workspace'] },
    ],
    apiBase: 'http://127.0.0.1:3011',
    fetchWithAuth: fakeFetch,
    pagesApi: fakePagesApi,
    noBackend: false,
  });

  assert.equal(calls.length, 1);
  assert.match(calls[0], /\/api\/workspace\/file\?path=src%2FApp\.jsx/);
  assert.match(out.augmentedPrompt, /<mentioned_file path="src\/App\.jsx">/);
  assert.match(out.augmentedPrompt, /export default function App/);
  assert.match(out.augmentedPrompt, /<mentioned_document title="Release Checklist">/);
  assert.match(out.augmentedPrompt, /<mentioned_extension source="plugin:google-agents-cli"/);
  assert.deepEqual(out.toolSources, ["plugin:google-agents-cli"]);
  assert.equal(out.agentSystemPrompt, 'Act as SmartSpend advisor.');
  assert.ok(!out.displayPrompt.includes('@[file:'));
  assert.ok(out.displayPrompt.includes('@App.jsx'));
  assert.equal(out.resolvedCount, 4);
});

test('buildWorkflowPrompt and buildCompactSummary produce non-empty structured output', () => {
  const planned = buildWorkflowPrompt('plan', 'Add caching');
  assert.match(planned, /\[PLAN MODE\]/);
  assert.match(planned, /Add caching/);

  const summary = buildCompactSummary([
    { role: 'user', content: 'How do mentions work?' },
    { role: 'assistant', content: 'They attach real files, docs, plugins, and agents.' },
  ]);
  assert.match(summary, /Conversation Compacted/);
  assert.match(summary, /Condensed \*\*2 messages\*\*/);
});
