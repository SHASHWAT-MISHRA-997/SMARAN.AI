const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const jobs = require('../out/agent/jobs.js');
const context = require('../out/agent/context.js');
const panes = require('../out/panes.js');
const tools = require('../out/agent/tools.js');

test('context meter adds the parts and flags compaction at the threshold', () => {
    const report = context.measure({
        system: 'x'.repeat(4000),
        tools: 'y'.repeat(400),
        mcp: '',
        instructions: 'z'.repeat(40),
        messages: [{ content: 'a'.repeat(4000) }, { content: 'b'.repeat(4000) }],
        attachments: [],
    }, 3000, 80);
    assert.equal(report.used, 1000 + 100 + 10 + 2000);
    assert.equal(report.percent, 100);
    assert.equal(report.shouldCompact, true);
    const parts = Object.fromEntries(report.parts.map((p) => [p.id, p.tokens]));
    assert.equal(parts.messages, 2000);
    assert.equal(parts.system, 1000);

    const light = context.measure({ system: 'x', tools: '', mcp: '', instructions: '', messages: [], attachments: [] }, 128000);
    assert.equal(light.shouldCompact, false);
    assert.equal(light.compactAt, 80);
});

test('context window: a host-reported size wins, then the model name, then the provider', () => {
    assert.equal(context.windowFor({ provider: 'ollama', model: 'qwen' }, 16384), 16384);
    assert.equal(context.windowFor({ provider: 'openrouter', model: 'google/gemini-2.5-flash' }), 1000000);
    assert.equal(context.windowFor({ provider: 'groq', model: 'some-model' }), 128000);
    assert.equal(context.windowFor({ provider: 'unknown', model: '' }), 32000);
});

test('background jobs: a shell command is listed while running and can be stopped', async () => {
    jobs.resetJobs();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-jobs-'));
    const slow = process.platform === 'win32' ? 'ping -n 30 127.0.0.1' : 'sleep 30';
    const pending = tools.execute('run_command', { command: slow }, root);
    await new Promise((r) => setTimeout(r, 400));
    const running = jobs.listJobs().find((j) => j.kind === 'command');
    assert.ok(running, 'the command is registered');
    assert.equal(running.state, 'running');
    const started = Date.now();
    assert.equal(jobs.stopJob(running.id), true);
    const result = await pending;
    assert.ok(Date.now() - started < 10000, 'stopping ends the command promptly');
    assert.match(result, /stopped this command/);
    assert.equal(jobs.listJobs().find((j) => j.id === running.id).state, 'stopped');
    assert.equal(jobs.stopJob(running.id), false, 'a stopped job cannot be stopped twice');
});

test('background jobs: a finished command is kept as done with its output', async () => {
    jobs.resetJobs();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-jobs-'));
    const result = await tools.execute('run_command', { command: 'echo hello-jobs' }, root);
    assert.match(result, /hello-jobs/);
    const job = jobs.listJobs()[0];
    assert.equal(job.state, 'done');
    assert.match(job.tail, /hello-jobs/);
});

function hasGit() {
    try { execFileSync('git', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}

test('changes pane: counts added and removed lines, including new files', { skip: !hasGit() }, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-changes-'));
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'Test');
    fs.writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\nthree\n');
    git('add', '.');
    git('commit', '-q', '-m', 'init');
    fs.writeFileSync(path.join(root, 'a.txt'), 'one\nTWO\nthree\nfour\n');
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'new.js'), 'x\ny\n');

    const changes = await panes.readChanges(root);
    assert.equal(changes.isRepo, true);
    const a = changes.files.find((f) => f.path === 'a.txt');
    assert.deepEqual([a.status, a.added, a.removed], ['M', 2, 1]);
    const added = changes.files.find((f) => f.path === 'src/new.js');
    assert.deepEqual([added.status, added.added], ['??', 2]);
    assert.equal(changes.added, 4);
    assert.equal(changes.removed, 1);
});

test('changes pane: a folder outside git says so instead of failing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-nogit-'));
    const changes = await panes.readChanges(root);
    assert.equal(changes.isRepo, false);
    assert.deepEqual(changes.files, []);
});

test('files pane: every word must match, file names rank first, node_modules is skipped', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-files-'));
    fs.mkdirSync(path.join(root, 'src', 'panel'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'panel', 'index.ts'), '');
    fs.writeFileSync(path.join(root, 'src', 'panelView.ts'), '');
    fs.writeFileSync(path.join(root, 'node_modules', 'x', 'panel.js'), '');
    const found = panes.findFiles(root, 'panel ts');
    assert.equal(found[0], 'src/panelView.ts');
    assert.ok(found.includes('src/panel/index.ts'));
    assert.ok(!found.some((f) => f.includes('node_modules')));
});

test('history search finds words in the transcript, not only the title', () => {
    const sessions = [
        { id: '1', title: 'Fix login', updatedAt: 1, entries: [{ kind: 'says', body: 'The token refresh was broken' }], history: [] },
        { id: '2', title: 'Add README', updatedAt: 2, entries: [{ kind: 'says', body: 'Wrote setup steps' }], history: [] },
    ];
    const hits = panes.searchSessions(sessions, 'token refresh');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, '1');
    assert.match(hits[0].snippet, /token refresh/);
    assert.deepEqual(panes.searchSessions(sessions, '   '), []);
});

test('panel html loads the panes script and glass styles under the nonce', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'agentPanel.ts'), 'utf8');
    assert.match(source, /<script nonce="\$\{nonce\}" src="\$\{asset\('panes\.js'\)\}"><\/script>/);
    assert.match(source, /asset\('glass\.css'\)/);
    for (const id of ['pane-changes', 'pane-files', 'pane-terminal', 'pane-side', 'pane-tasks', 'pane-environment', 'ctxMeter', 'panesBtn']) {
        assert.ok(source.includes(`id="${id}"`), `${id} is in the panel`);
    }
    const panesJs = fs.readFileSync(path.join(__dirname, '..', 'media', 'panes.js'), 'utf8');
    assert.ok(!/\.innerHTML\s*=/.test(panesJs), 'panes.js never assigns innerHTML');
});

test('the folder picked for the agent is remembered per workspace, not globally', () => {
    // QA: VS Code open on a git repository, and Changes said "not a git
    // repository" - a folder picked once in another window had followed it.
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'agentPanel.ts'), 'utf8');
    assert.match(source, /smaran\.agentFolder:\$\{open\.toLowerCase\(\)\}/);
    assert.match(source, /this\.state\?\.get<string>\(this\.folderKey\(\)\)/);
    assert.match(source, /update\(this\.folderKey\(\), picked\[0\]\.fsPath\)/);
});

test('restricted mode explains why the extension needs a trusted folder', () => {
    const pkg = require('../package.json');
    assert.equal(pkg.capabilities.untrustedWorkspaces.supported, false);
    assert.match(pkg.capabilities.untrustedWorkspaces.description, /trust/i);
});
