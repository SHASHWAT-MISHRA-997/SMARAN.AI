import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAgentEvent, applyAgentMetaEvent, summarize } from '../src/utils/agentEvents.js';

test('enterprise coding tools produce human-readable summaries', () => {
  assert.equal(summarize('read_file', { path: 'src/app.py', start_line: '10', end_line: '50' }), 'Read src/app.py (L10-50)');
  assert.equal(summarize('multi_edit', { path: 'src/server.js' }), 'Multi-edit src/server.js');
  assert.equal(summarize('repo_map', { path: 'backend' }), 'Map symbols backend');
  assert.equal(summarize('glob_files', { pattern: '**/*.tsx' }), 'Find files "**/*.tsx"');
  assert.equal(summarize('grep_regex', { pattern: 'def\\s+run' }), 'Regex search /def\\s+run/');
  assert.equal(summarize('diagnostics', { path: 'frontend/src' }), 'Run diagnostics frontend/src');
  assert.equal(summarize('update_todo', {}), 'Update engineering checklist');
  assert.equal(summarize('scaffold_project', { template: 'fastapi-react', name: 'crm' }), 'Scaffold fastapi-react (crm)');
  assert.equal(summarize('verify_app', { url: 'http://127.0.0.1:8000/health' }), 'Verify app http://127.0.0.1:8000/health');
  assert.equal(summarize('delegate_subagent', { role: 'backend', instruction: 'Build REST routes' }), 'Subagent (backend): Build REST routes');
  assert.equal(summarize('parallel_subagents', {}), 'Run parallel specialist subagents');
  assert.equal(summarize('run_python', {}), 'Run Python verification script');
});

test('applyAgentMetaEvent tracks todo checklists, live steering notes, and compaction', () => {
  let meta = {};
  meta = applyAgentMetaEvent(meta, {
    type: 'todo',
    todos: [
      { id: '1', title: 'Scaffold backend', status: 'done' },
      { id: '2', title: 'Build React UI', status: 'in_progress' },
    ],
  });
  assert.equal(meta.todos.length, 2);
  assert.equal(meta.todos[1].status, 'in_progress');

  meta = applyAgentMetaEvent(meta, { type: 'steered', notes: ['Use SQLite WAL mode'] });
  assert.deepEqual(meta.steeredNotes, ['Use SQLite WAL mode']);

  meta = applyAgentMetaEvent(meta, { type: 'compacted', saved_chars: 18400 });
  meta = applyAgentMetaEvent(meta, { type: 'compacted', saved_chars: 1600 });
  assert.equal(meta.compactedChars, 20000);
});

test('sequential multi-tool steps keep distinct indices and statuses', () => {
  let steps = [];
  steps = applyAgentEvent(steps, { type: 'tool_call', step: 1, name: 'glob_files', arguments: { pattern: '*.py' } });
  steps = applyAgentEvent(steps, { type: 'tool_result', step: 1, result: 'app.py' });
  steps = applyAgentEvent(steps, { type: 'tool_call', step: 2, name: 'diagnostics', arguments: { path: 'app.py' } });
  steps = applyAgentEvent(steps, { type: 'tool_result', step: 2, result: 'No issues' });
  assert.equal(steps.length, 2);
  assert.equal(steps[0].status, 'done');
  assert.equal(steps[1].status, 'done');
});

test('plan, replan, and security_review events summarize and fold cleanly', () => {
  assert.equal(summarize('architect_plan', { model: 'claude-sonnet' }), 'Architect Plan (claude-sonnet)');
  assert.equal(summarize('planner_handback', { attempt: 2 }), 'Planner Hand-Back (Attempt #2)');
  assert.equal(summarize('security_audit', { passed: true, count: 0 }), 'Security Audit (Passed)');
  assert.equal(summarize('security_audit', { passed: false, count: 2 }), 'Security Audit (2 critical findings)');

  let steps = [];
  steps = applyAgentEvent(steps, { type: 'plan', model: 'opus', plan: '1. Build API\n2. Write tests' });
  steps = applyAgentEvent(steps, { type: 'replan', attempt: 1, model: 'opus', plan: 'Use parameterized SQL.' });
  steps = applyAgentEvent(steps, {
    type: 'security_review',
    passed: false,
    findings: [{ file: 'repo.py', line: 3, severity: 'critical', rule: 'sql-injection', explanation: 'Use ?' }],
  });
  assert.equal(steps.length, 3);
  assert.equal(steps[0].name, 'architect_plan');
  assert.equal(steps[1].name, 'planner_handback');
  assert.equal(steps[2].name, 'security_audit');
  assert.equal(steps[2].status, 'declined');

  let meta = {};
  meta = applyAgentMetaEvent(meta, { type: 'plan', plan: 'Arch plan' });
  meta = applyAgentMetaEvent(meta, { type: 'replan', attempt: 1, plan: 'Revised plan' });
  meta = applyAgentMetaEvent(meta, { type: 'security_review', passed: true, findings: [] });
  assert.equal(meta.architectPlan, 'Arch plan');
  assert.equal(meta.replans.length, 1);
  assert.equal(meta.securityReview.passed, true);
});
