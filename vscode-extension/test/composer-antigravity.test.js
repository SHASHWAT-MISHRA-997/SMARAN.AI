const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');

const EXT_ROOT = path.resolve(__dirname, '..');

function loadAgentPanelWithMockVscode(rootHolder) {
    const originalLoad = Module._load;
    const mockVscode = {
        workspace: {
            get workspaceFolders() {
                return rootHolder.root ? [{ uri: { fsPath: rootHolder.root } }] : [];
            },
            getConfiguration() {
                return {
                    get(key) {
                        if (key === 'mcpServers') {
                            return [{ name: 'local-docs', target: 'npx local-docs-mcp' }];
                        }
                        return undefined;
                    },
                    async update() {},
                };
            },
        },
        window: {
            showWarningMessage() {},
            showInformationMessage() {},
            createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, clear() {}, dispose() {} }),
        },
        Uri: {
            file: (p) => ({ fsPath: p }),
            joinPath: (base, ...segs) => ({ fsPath: path.join(base.fsPath || String(base), ...segs) }),
        },
        ConfigurationTarget: { Global: 1, Workspace: 2 },
    };

    const targetOut = path.resolve(EXT_ROOT, 'out', 'agentPanel.js');
    const teamOut = path.resolve(EXT_ROOT, 'out', 'team.js');
    delete require.cache[targetOut];
    delete require.cache[teamOut];
    Module._load = function (request, parent, isMain) {
        if (request === 'vscode') return mockVscode;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require(targetOut);
    } finally {
        Module._load = originalLoad;
    }
}

test('VS Code composer has Antigravity UI markup and strict CSP without innerHTML', () => {
    execFileSync(process.execPath, [path.join(EXT_ROOT, 'test', 'ui', 'build-preview.cjs')], { cwd: EXT_ROOT });

    const previewHtml = fs.readFileSync(path.join(EXT_ROOT, 'test', 'ui', 'preview.html'), 'utf8');
    const generatedPreview = fs.readFileSync(path.join(EXT_ROOT, 'test', 'ui', 'preview.html'), 'utf8');
    const legacyPreview = fs.readFileSync(path.join(EXT_ROOT, 'test', 'preview.html'), 'utf8');
    const panelJs = fs.readFileSync(path.join(EXT_ROOT, 'media', 'panel.js'), 'utf8');
    const panelCss = fs.readFileSync(path.join(EXT_ROOT, 'media', 'panel.css'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, 'package.json'), 'utf8'));

    assert.equal(pkg.version, '2.35.1');
    // Always findable: a status bar item and a one-time reveal per version.
    const extSrc = fs.readFileSync(path.join(EXT_ROOT, 'src', 'extension.ts'), 'utf8');
    assert.match(extSrc, /createStatusBarItem\(/);
    assert.match(extSrc, /statusItem\.command = 'smaran\.startAgent'/);
    assert.match(extSrc, /workbench\.view\.extension\.smaran-ai-sidebar/);
    assert.match(extSrc, /smaran\.lastOpenedVersion/);
    for (const html of [previewHtml, generatedPreview, legacyPreview]) {
        assert.match(html, /id="composerCapsule"/);
        assert.match(html, /Ask anything, @ to mention, \/ for actions/);
        assert.match(html, /id="attach"/);
        assert.match(html, /id="modelChip"/);
        assert.match(html, /id="enhanceBtn"/);
        assert.match(html, /id="modeChip"/);
        assert.match(html, /id="send"/);
        assert.match(html, /id="stop"/);
    }
    assert.doesNotMatch(panelJs, /\.innerHTML\s*=/);
    assert.match(panelJs, /openPlusMenu/);
    assert.match(panelJs, /drawMentionsMenu/);
    assert.match(panelJs, /drawActionsMenu/);
    assert.match(panelCss, /\.composer-capsule/);
    assert.match(panelCss, /#composer #modeMenu\.agy-popover/);
});

test('AgentPanel handles listMentions, attachWorkspaceFile confinement, learnRule, and compactSession', async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-agy-ext-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'app.js'), 'console.log("ok");\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'AGENTS.md'), '# Agents\n', 'utf8');

    const rootHolder = { root: tmp };
    const { AgentPanel } = loadAgentPanelWithMockVscode(rootHolder);
    const saved = [];
    const posted = [];
    const sessions = {
        all: () => [],
        create: (title) => ({ id: 's0', title, createdAt: 1, updatedAt: 1, entries: [], history: [] }),
        getSyncState: () => 'idle',
        save: async (s) => { saved.push(s); },
    };
    const keys = {
        get: async () => '',
        configured: async () => ({}),
    };
    const panel = new AgentPanel({ fsPath: EXT_ROOT }, keys, sessions, { get: () => undefined, update: async () => {} });
    panel.post = (msg) => { posted.push(msg); };
    panel.folder = () => tmp;

    await panel.handle({ type: 'listMentions' });
    const mentionsMsg = posted.find((m) => m.type === 'mentionsList');
    assert.ok(mentionsMsg, 'expected mentionsList message');
    assert.ok(mentionsMsg.items.some((i) => i.kind === 'file' && i.label === 'src/app.js'));
    assert.ok(mentionsMsg.items.some((i) => i.kind === 'rule' && i.label === 'AGENTS.md'));
    assert.ok(mentionsMsg.items.some((i) => i.kind === 'mcp' && i.label === 'local-docs'));

    await panel.handle({ type: 'attachWorkspaceFile', path: '../escape.txt' });
    assert.ok(posted.some((m) => m.type === 'errorNotice' && /Refused path outside project folder/.test(m.message)));

    await panel.handle({ type: 'attachWorkspaceFile', path: 'src/app.js' });
    const attachMsg = [...posted].reverse().find((m) => m.type === 'attachments');
    assert.ok(attachMsg && attachMsg.files.includes('src/app.js'));

    await panel.handle({ type: 'learnRule', rule: 'always verify builds before tagging' });
    const rulesFile = path.join(tmp, '.smaran', 'instructions.md');
    assert.equal(fs.existsSync(rulesFile), true);
    assert.match(fs.readFileSync(rulesFile, 'utf8'), /- always verify builds before tagging/);
    assert.ok(posted.some((m) => m.type === 'learnDone' && m.rule === 'always verify builds before tagging'));

    panel.session = {
        id: 's1',
        title: 'Test session',
        createdAt: 1,
        updatedAt: 1,
        entries: [
            { kind: 'you', body: 'Inspect src/app.js' },
            { kind: 'says', body: 'Checked src/app.js and found no issues.' },
        ],
        history: [
            { role: 'user', content: 'u1' },
            { role: 'assistant', content: 'a1' },
            { role: 'user', content: 'u2' },
            { role: 'assistant', content: 'a2' },
            { role: 'user', content: 'u3' },
            { role: 'assistant', content: 'a3' },
        ],
    };
    await panel.handle({ type: 'compactSession' });
    const restoreMsg = [...posted].reverse().find((m) => m.type === 'restore');
    assert.ok(restoreMsg);
    assert.equal(restoreMsg.entries.length, 1);
    assert.equal(restoreMsg.entries[0].title, 'Compacted conversation context');
    assert.match(restoreMsg.entries[0].body, /Checked src\/app\.js/);
    assert.equal(saved.length > 0, true);
});
