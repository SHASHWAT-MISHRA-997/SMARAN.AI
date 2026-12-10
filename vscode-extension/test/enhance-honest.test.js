/* Enhance with the SMARAN.AI app closed.
 *
 * Every failure used to be swallowed and the draft put back unchanged under
 * "Prompt enhanced" - so Enhance looked like it worked and did nothing
 * (2026-12-11). Now: a local model takes over, and when nothing can answer,
 * the reason is shown instead of a false success. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');

const EXT_ROOT = path.resolve(__dirname, '..');

function loadPanel(config) {
    const originalLoad = Module._load;
    const mockVscode = {
        workspace: {
            workspaceFolders: [],
            getConfiguration: () => ({ get: (key) => config[key], update: async () => {} }),
        },
        window: {
            showWarningMessage() {}, showInformationMessage() {}, showErrorMessage() {},
            createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, clear() {}, dispose() {} }),
        },
        Uri: { file: (p) => ({ fsPath: p }), joinPath: (b, ...s) => ({ fsPath: path.join(b.fsPath, ...s) }) },
        ConfigurationTarget: { Global: 1, Workspace: 2 },
    };
    for (const name of ['agentPanel.js', 'team.js', 'settings.js', path.join('agent', 'models.js')]) {
        delete require.cache[path.resolve(EXT_ROOT, 'out', name)];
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

function makePanel(AgentPanel) {
    const sessions = { all: () => [], create: (t) => ({ id: 's', title: t, entries: [], history: [] }), getSyncState: () => 'idle', save: async () => {} };
    const keys = { get: async () => '', configured: async () => ({}) };
    const panel = new AgentPanel({ fsPath: EXT_ROOT }, keys, sessions, { get: () => undefined, update: async () => {} });
    const posted = [];
    panel.post = (m) => posted.push(m);
    return { panel, posted };
}

/** A stand-in for Ollama: one model installed, rewrites anything it is sent. */
function fakeOllama() {
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            res.setHeader('Content-Type', 'application/json');
            if (req.url.startsWith('/api/tags')) {
                res.end(JSON.stringify({ models: [{ name: 'qwen2.5vl:3b' }] }));
                return;
            }
            res.end(JSON.stringify({ message: { role: 'assistant', content: 'Create README.md with install, run and test steps.' }, done: true }));
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const CLOSED_APP = 'http://127.0.0.1:9'; // nothing listens on the discard port

test('with the app closed, a model in Ollama does the enhancing', async (t) => {
    const ollama = await fakeOllama();
    t.after(() => ollama.close());
    const { AgentPanel } = loadPanel({
        backendUrl: CLOSED_APP, provider: 'smaran', model: 'auto',
        ollamaUrl: `http://127.0.0.1:${ollama.address().port}`,
    });
    const { panel, posted } = makePanel(AgentPanel);
    await panel.handle({ type: 'enhanceText', text: 'add a readme' });
    const done = posted.find((m) => m.type === 'enhancedText');
    assert.ok(done, 'expected an enhanced prompt, got ' + JSON.stringify(posted));
    assert.equal(done.text, 'Create README.md with install, run and test steps.');
});

test('with nothing to answer, Enhance says why instead of claiming success', async () => {
    const { AgentPanel } = loadPanel({
        backendUrl: CLOSED_APP, provider: 'smaran', model: 'auto', ollamaUrl: CLOSED_APP,
    });
    const { panel, posted } = makePanel(AgentPanel);
    await panel.handle({ type: 'enhanceText', text: 'add a readme' });
    assert.equal(posted.find((m) => m.type === 'enhancedText'), undefined, 'claimed an enhancement that never happened');
    const notice = posted.find((m) => m.type === 'errorNotice');
    assert.ok(notice, 'expected an error notice');
    assert.match(notice.message, /Enhance could not run: the SMARAN\.AI app is not running/);
});
