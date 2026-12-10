/* /swarm: several agents on one request, at the same time, in the panel.
 *
 * Before 2026-12-11 it handed the request to the SMARAN.AI app and printed
 * into an Output channel - with the app closed nothing happened at all. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');

const EXT_ROOT = path.resolve(__dirname, '..');
const swarm = require(path.join(EXT_ROOT, 'out', 'agent', 'swarm.js'));

test('a plan with separate files becomes separate parts', () => {
    const parts = swarm.parsePlan('Sure:\n{"parts":[{"title":"API","task":"Build api.js","files":["api.js"]},{"title":"UI","task":"Build ui.html","files":["ui.html"]}]}', 'req');
    assert.deepEqual(parts.map((p) => p.files), [['api.js'], ['ui.html']]);
});

test('two parts on one file, or an unreadable plan, run as one agent', () => {
    const shared = swarm.parsePlan('{"parts":[{"task":"a","files":["x.js"]},{"task":"b","files":["X.js"]}]}', 'req');
    assert.equal(shared.length, 1);
    assert.equal(shared[0].task, 'req');
    assert.equal(swarm.parsePlan('no json here', 'req').length, 1);
});

test('approvals are asked one at a time', async () => {
    let open = 0;
    let most = 0;
    const ask = swarm.oneAtATime(async () => {
        open += 1; most = Math.max(most, open);
        await new Promise((r) => setTimeout(r, 20));
        open -= 1;
        return true;
    });
    await Promise.all([ask(), ask(), ask()]);
    assert.equal(most, 1);
});

function loadPanel(config) {
    const originalLoad = Module._load;
    const mockVscode = {
        workspace: {
            workspaceFolders: [{ uri: { fsPath: config.root } }],
            getConfiguration: () => ({ get: (key) => config[key], update: async () => {} }),
        },
        window: {
            showWarningMessage() {}, showInformationMessage() {}, showErrorMessage() {},
            createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, clear() {}, dispose() {} }),
        },
        Uri: { file: (p) => ({ fsPath: p }), joinPath: (b, ...s) => ({ fsPath: path.join(b.fsPath, ...s) }) },
        ConfigurationTarget: { Global: 1, Workspace: 2 },
    };
    for (const key of Object.keys(require.cache)) {
        if (key.startsWith(path.join(EXT_ROOT, 'out'))) delete require.cache[key];
    }
    Module._load = function (request, parent, isMain) {
        if (request === 'vscode') return mockVscode;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require(path.resolve(EXT_ROOT, 'out', 'agentPanel.js'));
    } finally {
        Module._load = originalLoad;
    }
}

/** A local model: plans two parts, and each agent writes its own file. */
function fakeModel(stats) {
    let inFlight = 0;
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', async () => {
            res.setHeader('Content-Type', 'application/json');
            if (req.url.startsWith('/api/tags')) {
                res.end(JSON.stringify({ models: [{ name: 'fake:3b' }] }));
                return;
            }
            const messages = JSON.parse(body || '{}').messages || [];
            const system = messages[0]?.content || '';
            const firstUser = messages.find((m) => m.role === 'user')?.content || '';
            const last = messages[messages.length - 1]?.content || '';
            let content = 'Done.';
            if (system.includes('split one software request')) {
                content = JSON.stringify({ parts: [
                    { title: 'Greeting', task: 'Write hello.txt containing hello', files: ['hello.txt'] },
                    { title: 'Farewell', task: 'Write bye.txt containing bye', files: ['bye.txt'] },
                ] });
            } else if (firstUser.includes('YOUR PART')) {
                const file = firstUser.includes('hello.txt containing') ? 'hello.txt' : 'bye.txt';
                const wrote = messages.some((m) => m.role !== 'system' && /write_file|Wrote|wrote|written/i.test(m.content || '') && m !== messages[1]);
                if (!wrote) {
                    inFlight += 1; stats.most = Math.max(stats.most, inFlight);
                    await new Promise((r) => setTimeout(r, 150));
                    inFlight -= 1;
                    content = `<tool_call name="write_file"><path>${file}</path><content>${file === 'hello.txt' ? 'hello' : 'bye'}\n</content></tool_call>`;
                } else {
                    content = `Wrote ${file}.`;
                }
            } else if (firstUser.includes('agents just worked on this request')) {
                stats.verified = true;
            }
            void last;
            res.end(JSON.stringify({ message: { role: 'assistant', content }, done: true }));
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('/swarm runs the parts as agents side by side, then checks the whole', async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-swarm-'));
    const stats = { most: 0, verified: false };
    const model = await fakeModel(stats);
    t.after(() => { model.close(); fs.rmSync(root, { recursive: true, force: true }); });
    const url = `http://127.0.0.1:${model.address().port}`;
    const { AgentPanel } = loadPanel({ root, provider: '', model: 'fake:3b', ollamaUrl: url, reach: 'workspace', approval: 'never' });
    const sessions = { all: () => [], create: (t2) => ({ id: 's', title: t2, entries: [], history: [] }), getSyncState: () => 'idle', save: async () => {} };
    const keys = { get: async () => '', configured: async () => ({}) };
    const panel = new AgentPanel({ fsPath: EXT_ROOT }, keys, sessions, { get: () => undefined, update: async () => {} });
    const posted = [];
    panel.post = (m) => posted.push(m);
    panel.ask = async () => true;

    await panel.handle({ type: 'swarm', text: 'Write a greeting file and a farewell file' });

    const errors = posted.filter((m) => m.type === 'entry' && m.entry.kind === 'error');
    assert.deepEqual(errors.map((e) => e.entry.body), []);
    assert.equal(fs.readFileSync(path.join(root, 'hello.txt'), 'utf8').trim(), 'hello');
    assert.equal(fs.readFileSync(path.join(root, 'bye.txt'), 'utf8').trim(), 'bye');
    assert.equal(stats.most, 2, 'both agents were working at the same moment');
    assert.ok(stats.verified, 'the whole result was checked after the agents finished');
    const steps = posted.filter((m) => m.type === 'entry' && m.entry.kind === 'steps').pop();
    assert.deepEqual(steps.entry.steps.map((s) => s.state), ['done', 'done']);
    assert.match(steps.entry.steps[0].text, /^Agent 1 · Greeting/);
    assert.ok(posted.some((m) => m.type === 'finished'));
});
