const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const tools = require('../out/agent/tools');
const { decide } = require('../out/agent/modes');
const loop = require('../out/agent/loop');
const models = require('../out/agent/models');
const browser = require('../out/agent/browser');
const { MCP_PRESETS } = require('../out/agent/mcpRegistry');

function makeTempProject(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-ent-'));
    tools.confineToFolder(true);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}

test('read_file supports start_line and end_line windowing accurately', async (t) => {
    const root = makeTempProject(t);
    const lines = Array.from({ length: 10 }, (_, i) => `line-${i + 1}`);
    fs.writeFileSync(path.join(root, 'sample.txt'), lines.join('\n'), 'utf8');

    const slice = await tools.execute('read_file', { path: 'sample.txt', start_line: '3', end_line: '6' }, root);
    assert.match(slice, /^\s*3\s+line-3/m);
    assert.match(slice, /^\s*6\s+line-6/m);
    assert.doesNotMatch(slice, /line-2\b/);
    assert.doesNotMatch(slice, /line-7\b/);
    assert.match(slice, /Showing lines 3-6 of 10/);

    const pastEnd = await tools.execute('read_file', { path: 'sample.txt', start_line: '50' }, root);
    assert.match(pastEnd, /past end of file; total lines: 10/);
});

test('glob_files, repo_map, and grep_regex inspect codebase cleanly', async (t) => {
    const root = makeTempProject(t);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'app.py'), 'class AuthService:\n    def verify_token(self, tok):\n        return tok == "ok"\n', 'utf8');
    fs.writeFileSync(path.join(root, 'src', 'helper.ts'), 'export function computeTotal(a: number) {\n  return a * 2;\n}\n', 'utf8');
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'ignored.py'), 'def ignored_fn(): pass\n', 'utf8');

    const pyGlob = await tools.execute('glob_files', { pattern: '**/*.py' }, root);
    assert.match(pyGlob, /src\/app\.py/);
    assert.doesNotMatch(pyGlob, /node_modules/);

    const mapOut = await tools.execute('repo_map', {}, root);
    assert.match(mapOut, /src\/app\.py/);
    assert.match(mapOut, /class AuthService/);
    assert.match(mapOut, /def verify_token/);
    assert.match(mapOut, /src\/helper\.ts/);
    assert.match(mapOut, /fn computeTotal/);

    // AST + import/call-graph extraction verification
    fs.writeFileSync(path.join(root, 'src', 'caller.py'), 'import json\nfrom src.app import AuthService\ndef run_auth(tok):\n    return AuthService().verify_token(tok)\n', 'utf8');
    const graphOut = await tools.execute('repo_map', { include_graph: 'true' }, root);
    assert.match(graphOut, /imports:.*json/);
    assert.match(graphOut, /def run_auth -> calls: AuthService, verify_token/);

    const grepOut = await tools.execute('grep_regex', { pattern: 'verify_\\w+', file_pattern: '*.py', context_lines: '1' }, root);
    assert.match(grepOut, /src\/app\.py:2:/);
    assert.match(grepOut, /class AuthService/);

    const badRegex = await tools.execute('grep_regex', { pattern: '[unclosed' }, root);
    assert.match(badRegex, /Invalid regex/);
});

test('multi_edit applies atomic multiple edits, rejects partial failures, and supports undoLast', async (t) => {
    const root = makeTempProject(t);
    const target = path.join(root, 'config.js');
    const original = 'const HOST = "localhost";\nconst PORT = 3000;\nconst MODE = "dev";\n';
    fs.writeFileSync(target, original, 'utf8');

    const failRes = await tools.execute('multi_edit', {
        path: 'config.js',
        edits: JSON.stringify([
            { find: 'const HOST = "localhost";', replace: 'const HOST = "127.0.0.1";' },
            { find: 'DOES_NOT_EXIST', replace: 'NOOP' },
        ]),
    }, root);
    assert.match(failRes, /multi_edit failed/i);
    assert.equal(fs.readFileSync(target, 'utf8'), original);

    const okRes = await tools.execute('multi_edit', {
        path: 'config.js',
        edits: JSON.stringify([
            { find: 'const HOST = "localhost";', replace: 'const HOST = "127.0.0.1";' },
            { find: 'const PORT = 3000;', replace: 'const PORT = 8080;' },
        ]),
    }, root);
    assert.match(okRes, /127\.0\.0\.1/);
    assert.match(fs.readFileSync(target, 'utf8'), /127\.0\.0\.1[\s\S]*8080/);

    const undoMsg = tools.undoLast(root);
    assert.match(undoMsg, /Put .* back as it was/);
    assert.equal(fs.readFileSync(target, 'utf8'), original);
});

test('diagnostics detects syntax/JSON errors and passes on clean files', async (t) => {
    const root = makeTempProject(t);
    fs.writeFileSync(path.join(root, 'good.json'), '{"ok": true}\n', 'utf8');
    fs.writeFileSync(path.join(root, 'good.js'), 'const x = 1 + 2;\n', 'utf8');

    const cleanOut = await tools.execute('diagnostics', {}, root);
    assert.match(cleanOut, /No syntax or diagnostic issues found/);

    fs.writeFileSync(path.join(root, 'broken.json'), '{bad json', 'utf8');
    const badOut = await tools.execute('diagnostics', {}, root);
    assert.match(badOut, /Found diagnostic issues/);
    assert.match(badOut, /broken\.json/);
});

test('scaffold_project lists blueprints, scaffolds runnable project, and blocks path traversal', async (t) => {
    const root = makeTempProject(t);

    const listing = await tools.execute('scaffold_project', { template: 'list' }, root);
    assert.match(listing, /fastapi-react/);
    assert.match(listing, /node-api/);

    const scaffolded = await tools.execute('scaffold_project', {
        template: 'node-api',
        path: 'apps/my-svc',
        name: 'MySvc',
    }, root);
    assert.match(scaffolded, /Scaffolded 'node-api'/);
    assert.ok(fs.existsSync(path.join(root, 'apps', 'my-svc', 'package.json')));
    assert.ok(fs.existsSync(path.join(root, 'apps', 'my-svc', 'src', 'server.js')));
    assert.ok(fs.existsSync(path.join(root, 'apps', 'my-svc', 'Dockerfile')));
    assert.ok(fs.existsSync(path.join(root, 'apps', 'my-svc', '.github', 'workflows', 'ci.yml')));

    for (const [tpl, expectedFile] of [
        ['postgres-auth-saas', 'app/main.py'],
        ['expo-mobile', 'src/App.tsx'],
        ['electron-desktop', 'src/main.js'],
    ]) {
        const out = await tools.execute('scaffold_project', { template: tpl, path: `tpl-${tpl}`, name: tpl }, root);
        assert.match(out, new RegExp(`Scaffolded '${tpl}'`));
        assert.ok(fs.existsSync(path.join(root, `tpl-${tpl}`, expectedFile)));
    }
    assert.ok(Array.isArray(MCP_PRESETS) && MCP_PRESETS.some((p) => p.id === 'github'));

    const escaped = await tools.execute('scaffold_project', {
        template: 'static-web',
        path: '../../escape-dir',
        name: 'Bad',
    }, root);
    assert.match(escaped, /failed/i);
    assert.equal(fs.existsSync(path.resolve(root, '../../escape-dir/index.html')), false);
});

test('verify_app enforces loopback/SMARAN SSRF guards, runs test_command, and cleans up spawned server', async (t) => {
    const root = makeTempProject(t);

    const extErr = await tools.execute('verify_app', { url: 'https://example.com' }, root);
    assert.match(extErr, /failed/i);

    browser.protectLocalPort('3999');
    const protectedErr = await tools.execute('verify_app', { url: 'http://127.0.0.1:3999/health' }, root);
    assert.match(protectedErr, /failed|refused|SMARAN/i);

    const probeSrv = http.createServer((_req, res) => res.end('ok'));
    const freePort = await new Promise((resolve, reject) => {
        probeSrv.once('error', reject);
        probeSrv.listen(0, '127.0.0.1', () => {
            const addr = probeSrv.address();
            probeSrv.close(() => resolve(addr.port));
        });
    });

    const serverScript = `require('http').createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html'});r.end('<title>App</title>healthy-ok')}).listen(${freePort},'127.0.0.1')`;
    const report = await tools.execute('verify_app', {
        test_command: 'node -e "console.log(\'UNIT_OK\')"',
        start_command: `node -e "${serverScript}"`,
        url: `http://127.0.0.1:${freePort}/`,
        startup_wait: '6',
        browser_check: 'true',
    }, root);

    assert.match(report, /VERIFICATION REPORT/);
    assert.match(report, /TESTS:\s*exit code 0[\s\S]*UNIT_OK/);
    assert.match(report, new RegExp(`SERVER HEALTH \\(http://127\\.0\\.0\\.1:${freePort}/\\): HTTP 200[\\s\\S]*healthy-ok`));
    assert.match(report, /BROWSER QA/);

    // Verify child server process tree was terminated after verify_app returned
    await assert.rejects(async () => {
        const res = await fetch(`http://127.0.0.1:${freePort}/`);
        await res.text();
    });
});

test('modes.decide gates multi_edit, scaffold_project, and verify_app across policies', () => {
    for (const toolName of ['multi_edit', 'scaffold_project', 'verify_app']) {
        assert.equal(decide({ reach: 'read', approval: 'never' }, toolName, { command: 'npm test', url: 'http://127.0.0.1:8000' }).act, 'refuse');
        assert.equal(decide({ reach: 'workspace', approval: 'always' }, toolName, { command: 'npm test' }).act, 'ask');
    }
    assert.equal(decide({ reach: 'workspace', approval: 'commands' }, 'multi_edit', { path: 'a.js' }).act, 'run');
    assert.equal(decide({ reach: 'workspace', approval: 'commands' }, 'scaffold_project', { template: 'node-api' }).act, 'run');
    assert.equal(decide({ reach: 'workspace', approval: 'commands' }, 'verify_app', { start_command: 'npm start' }).act, 'ask');
    assert.equal(decide({ reach: 'workspace', approval: 'risky' }, 'verify_app', { start_command: 'rm -rf /' }).act, 'ask');
    assert.equal(decide({ reach: 'workspace', approval: 'risky' }, 'verify_app', { test_command: 'npm test' }).act, 'run');
});

test('isOptionalArg recognizes all optional params on enterprise coding tools', () => {
    assert.equal(loop.isOptionalArg('read_file', 'start_line'), true);
    assert.equal(loop.isOptionalArg('read_file', 'end_line'), true);
    assert.equal(loop.isOptionalArg('read_file', 'path'), false);
    assert.equal(loop.isOptionalArg('glob_files', 'path'), true);
    assert.equal(loop.isOptionalArg('glob_files', 'pattern'), false);
    assert.equal(loop.isOptionalArg('repo_map', 'path'), true);
    assert.equal(loop.isOptionalArg('diagnostics', 'path'), true);
    assert.equal(loop.isOptionalArg('grep_regex', 'file_pattern'), true);
    assert.equal(loop.isOptionalArg('grep_regex', 'context_lines'), true);
    assert.equal(loop.isOptionalArg('grep_regex', 'pattern'), false);
    assert.equal(loop.isOptionalArg('scaffold_project', 'name'), true);
    assert.equal(loop.isOptionalArg('verify_app', 'url'), true);
    assert.equal(loop.isOptionalArg('browser_key', 'times'), true);
    assert.equal(loop.isOptionalArg('browser_scroll', 'direction'), true);
});

test('loop.run factory mode triggers 1-time verification nudge and injects live steering mid-run', async (t) => {
    const root = makeTempProject(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });

    let step = 0;
    const promptsSeen = [];
    const steeringQueue = [];
    models.complete = async (messages) => {
        step += 1;
        promptsSeen.push(messages.map((m) => m.content).join('\n'));
        if (step === 1) {
            steeringQueue.push('Also include a version field in hello.txt');
            return models.NATIVE_CALL_PREFIX + JSON.stringify({
                name: 'write_file',
                args: { path: 'hello.txt', content: 'hi\n' },
            });
        }
        if (step === 2) {
            return 'Initial draft written.';
        }
        if (step === 3) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({
                name: 'diagnostics',
                args: {},
            });
        }
        return 'Verified cleanly.';
    };

    const events = [];
    for await (const ev of loop.run(
        'Write hello.txt and verify it.',
        root,
        [],
        { provider: '', model: 'test' },
        () => false,
        { reach: 'workspace', approval: 'never' },
        async () => true,
        undefined,
        undefined,
        false,
        { autonomy: 'factory', takeSteering: () => steeringQueue.splice(0) },
    )) {
        events.push(ev);
    }

    assert.ok(events.some((e) => e.type === 'note' && e.text.includes('Steered live: Also include a version field')));
    assert.ok(events.some((e) => e.type === 'tool_result' && e.name === 'diagnostics' && e.result.includes('No syntax or diagnostic issues found')));
    assert.ok(promptsSeen.some((p) => p.includes('SOFTWARE FACTORY AUTONOMY MODE')));
    assert.ok(promptsSeen.some((p) => p.includes('Before finishing in Software Factory mode')));
    assert.ok(events.some((e) => e.type === 'message' && e.text.includes('Verified cleanly.')));
});

test('panel.js toggles autonomyChip, sends live steer while busy, and coalesces scroll with rAF', () => {
    const posted = [];
    const elementsById = {};
    const docListeners = {};
    const winListeners = {};
    let rafQueue = [];

    function makeNode(tag) {
        return {
            tagName: String(tag || 'DIV').toUpperCase(),
            children: [],
            listeners: {},
            attributes: {},
            className: '',
            hidden: false,
            disabled: false,
            value: '',
            textContent: '',
            scrollTop: 0,
            scrollHeight: 240,
            style: {},
            _id: '',
            set id(val) { this._id = val; elementsById[val] = this; },
            get id() { return this._id; },
            classList: { add() {}, remove() {}, toggle() {} },
            appendChild(c) { this.children.push(c); return c; },
            prepend(c) { this.children.unshift(c); return c; },
            replaceChildren(...n) { this.children = [...n]; },
            addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
            dispatch(type, ev = {}) { for (const fn of this.listeners[type] || []) fn(ev); },
            setAttribute(k, v) { this.attributes[k] = String(v); },
            querySelectorAll() { return []; },
            querySelector() { return null; },
            contains() { return false; },
            closest() { return null; },
            focus() {},
            setSelectionRange() {},
            remove() {},
        };
    }

    for (const [id, hidden] of [
        ['log', false], ['history', true], ['setup', true], ['browserView', true],
        ['composer', false], ['task', false], ['attachments', false], ['modeMenu', true],
        ['tabBrowser', false], ['tabHistory', false], ['tabSetup', false], ['folder', false],
        ['modelChip', false], ['modeChip', false], ['autonomyChip', false], ['newSession', false],
        ['send', false], ['steer', true], ['stop', true], ['attach', false],
        ['beam', true], ['status', true], ['statusText', false], ['statusTime', false],
    ]) {
        const el = makeNode('div');
        el.id = id;
        el.hidden = hidden;
    }

    const panelSrc = fs.readFileSync(require.resolve('../media/panel.js'), 'utf8');
    vm.runInNewContext(panelSrc, {
        acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }),
        document: {
            getElementById: (id) => elementsById[id] || null,
            createElement: (tag) => makeNode(tag),
            createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
            addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
        },
        window: { addEventListener: (t, fn) => { (winListeners[t] ||= []).push(fn); } },
        Element: function Element() {},
        Event: function Event(t) { this.type = t; },
        navigator: { clipboard: { writeText: async () => {} } },
        requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
        setTimeout, clearTimeout, setInterval, clearInterval,
    });

    // Ready syncs autonomy label
    for (const fn of winListeners.message || []) {
        fn({ data: { type: 'ready', autonomy: 'factory', providers: [], mode: 'auto', models: [], model: { provider: 'openrouter', model: 'test' } } });
    }
    assert.equal(elementsById.autonomyChip.textContent, 'Factory 120');

    // Clicking autonomyChip toggles back to Standard and notifies extension
    elementsById.autonomyChip.dispatch('click');
    assert.equal(elementsById.autonomyChip.textContent, 'Standard');
    assert.ok(posted.some((m) => m.type === 'setAutonomy' && m.autonomy === 'standard'));

    // Busy mode ('started') reveals #steer, disables #send, and routes clicks/Enter to live steering
    for (const fn of winListeners.message || []) {
        fn({ data: { type: 'started' } });
    }
    assert.equal(elementsById.steer.hidden, false);
    assert.equal(elementsById.send.disabled, true);

    elementsById.task.value = 'Focus on unit tests now';
    elementsById.steer.dispatch('click');
    assert.ok(posted.some((m) => m.type === 'steer' && m.text === 'Focus on unit tests now'));
    assert.equal(elementsById.task.value, '');

    // Multiple rapid entry events coalesce into a single requestAnimationFrame scroll flush
    rafQueue = [];
    for (let i = 0; i < 5; i += 1) {
        for (const fn of winListeners.message || []) {
            fn({ data: { type: 'entry', entry: { kind: 'note', title: `step-${i}` } } });
        }
    }
    assert.equal(rafQueue.length, 1);
    rafQueue[0]();
    assert.equal(elementsById.log.scrollTop, elementsById.log.scrollHeight);
});

test('loop.run dualModel runs Architect plan, triggers 2-strike Planner hand-back, and enforces security review', async (t) => {
    const root = makeTempProject(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });

    let callIdx = 0;
    models.complete = async (messages) => {
        callIdx += 1;
        const sys = messages[0]?.content || '';
        if (sys.includes('Principal Architect')) {
            return '1. Inspect missing files\n2. Write clean code\n3. Run diagnostics';
        }
        if (sys.includes('Principal Planner')) {
            return 'Write safe.js with JSON.parse instead of eval and verify with diagnostics.';
        }
        if (callIdx === 2) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'read_file', args: { path: 'missing-1.js' } });
        }
        if (callIdx === 3) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'read_file', args: { path: 'missing-2.js' } });
        }
        if (callIdx === 5) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'write_file', args: { path: 'safe.js', content: 'eval("1+1");\n' } });
        }
        if (callIdx === 6) {
            return 'Initial file written.';
        }
        if (callIdx === 7) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'write_file', args: { path: 'safe.js', content: 'JSON.parse("1");\n' } });
        }
        if (callIdx === 8) {
            return models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'diagnostics', args: {} });
        }
        return 'Done with safe implementation.';
    };

    const events = [];
    for await (const ev of loop.run(
        'Create safe.js cleanly.',
        root,
        [],
        { provider: '', model: 'test' },
        () => false,
        { reach: 'workspace', approval: 'never' },
        async () => true,
        undefined,
        undefined,
        false,
        { autonomy: 'factory', dualModel: true },
    )) {
        events.push(ev);
    }

    const notes = events.filter((e) => e.type === 'note').map((e) => e.text);
    assert.ok(notes.some((n) => n.includes('Architect plan ready:')));
    assert.ok(notes.some((n) => n.includes('Planner hand-back #1:')));
    assert.ok(notes.some((n) => n.includes('Security review flagged') && n.includes('arbitrary-execution')));
    assert.ok(notes.some((n) => n.includes('Security review passed')));
    assert.ok(events.some((e) => e.type === 'message' && e.text.includes('Done with safe implementation.')));
});
