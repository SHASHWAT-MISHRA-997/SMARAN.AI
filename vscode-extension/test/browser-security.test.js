const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const { checkUrlAllowed } = require('../out/agent/browser');

test('checkUrlAllowed normalizes valid web and dev URLs', () => {
    assert.equal(checkUrlAllowed('example.com'), 'https://example.com/');
    assert.equal(checkUrlAllowed('https://example.com/docs'), 'https://example.com/docs');
    assert.equal(checkUrlAllowed('localhost:3000'), 'http://localhost:3000/');
    assert.equal(checkUrlAllowed('127.0.0.1:5173/app'), 'http://127.0.0.1:5173/app');
    assert.equal(checkUrlAllowed('file:///C:/temp/index.html'), 'file:///C:/temp/index.html');
});

test('checkUrlAllowed blocks dangerous schemes, internal SMARAN/CDP ports, and private IPs', () => {
    for (const bad of [
        '',
        '   ',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'chrome://settings',
        'edge://settings',
        'about:blank',
        'http://localhost:3003/api/privacy/audit',
        'http://[::1]:3003/',
        'http://127.0.0.1:9222/json',
        'http://localhost:9232/',
        'http://0.0.0.0:3000',
        'http://169.254.169.254/latest/meta-data/',
        'http://192.168.1.1/admin',
        'http://10.0.0.1/',
        'http://172.16.0.1/',
        'http://100.64.0.1/',
    ]) {
        assert.throws(() => checkUrlAllowed(bad, 45678), (err) => err && err.name === 'Error', `Expected throw for ${bad}`);
    }
    assert.throws(() => checkUrlAllowed('http://127.0.0.1:45678/json/list', 45678), /debugging|SMARAN/);
});

test('panel.js Browser tab renders immediately on click and tracks Opening state', () => {
    const posted = [];
    const elementsById = {};
    const docListeners = {};
    const winListeners = {};

    function makeNode(tag) {
        const node = {
            tagName: String(tag || 'DIV').toUpperCase(),
            children: [],
            listeners: {},
            attributes: {},
            className: '',
            hidden: false,
            disabled: false,
            value: '',
            textContent: '',
            _id: '',
            set id(val) {
                this._id = val;
                elementsById[val] = this;
            },
            get id() {
                return this._id;
            },
            classList: {
                add() {},
                remove() {},
                toggle() {},
            },
            appendChild(child) {
                this.children.push(child);
                return child;
            },
            prepend(child) {
                this.children.unshift(child);
                return child;
            },
            replaceChildren(...nodes) {
                this.children = [...nodes];
            },
            addEventListener(type, fn) {
                (this.listeners[type] ||= []).push(fn);
            },
            dispatch(type, event = {}) {
                for (const fn of this.listeners[type] || []) fn(event);
            },
            setAttribute(k, v) {
                this.attributes[k] = String(v);
            },
            querySelectorAll(sel) {
                const results = [];
                const match = (n) => {
                    if (sel.startsWith('.')) {
                        return (n.className || '').split(/\s+/).includes(sel.slice(1));
                    }
                    return n.tagName.toLowerCase() === sel.toLowerCase();
                };
                const walk = (n) => {
                    for (const c of n.children || []) {
                        if (match(c)) results.push(c);
                        walk(c);
                    }
                };
                walk(this);
                return results;
            },
            querySelector(sel) {
                return this.querySelectorAll(sel)[0] || null;
            },
            contains() {
                return false;
            },
            closest() {
                return null;
            },
            focus() {},
            setSelectionRange() {},
            remove() {},
        };
        return node;
    }

    for (const [id, hidden] of [
        ['log', false],
        ['history', true],
        ['setup', true],
        ['browserView', true],
        ['composer', false],
        ['task', false],
        ['attachments', false],
        ['modeMenu', true],
        ['tabBrowser', false],
        ['tabHistory', false],
        ['tabSetup', false],
        ['folder', false],
        ['modelChip', false],
        ['modeChip', false],
        ['newSession', false],
        ['send', false],
        ['stop', true],
        ['attach', false],
        ['beam', true],
        ['status', true],
        ['statusText', false],
        ['statusTime', false],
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
            addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
        },
        window: {
            addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); },
        },
        Element: function Element() {},
        Event: function Event(t) { this.type = t; },
        navigator: { clipboard: { writeText: async () => {} } },
        requestAnimationFrame: () => 0,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
    });

    // Click Browser tab -> immediately renders browserView & sends browserStatus
    elementsById.tabBrowser.dispatch('click');
    assert.equal(elementsById.browserView.hidden, false);
    assert.equal(elementsById.log.hidden, true);
    assert.equal(elementsById.composer.hidden, true);
    assert(posted.some((m) => m.type === 'browserStatus'));

    const urlInput = elementsById.browserView.querySelector('input');
    const openBtn = elementsById.browserView.querySelectorAll('button').find((b) => b.textContent === 'Open');
    assert.ok(urlInput, 'Browser URL input should render immediately');
    assert.ok(openBtn, 'Open button should render immediately');

    // Clicking Open puts button in disabled "Opening..." state and posts browserOpen
    urlInput.value = 'https://example.com';
    openBtn.dispatch('click');
    assert.equal(openBtn.disabled, true);
    assert.equal(openBtn.textContent, 'Opening…');
    assert(posted.some((m) => m.type === 'browserOpen' && m.url === 'https://example.com'));

    // Receiving browserState resets Opening state and updates title/URL
    for (const fn of winListeners.message || []) {
        fn({
            data: {
                type: 'browserState',
                open: true,
                url: 'https://example.com/',
                title: 'Example Domain',
                screenshot: '',
                elements: ['More information...'],
                errors: [],
                text: 'Example Domain',
                error: '',
            },
        });
    }
    const updatedOpenBtn = elementsById.browserView.querySelectorAll('button').find((b) => b.textContent === 'Open');
    assert.ok(updatedOpenBtn, 'Open button should return to Open after browserState arrives');
    assert.equal(updatedOpenBtn.disabled, false);
});

test('the project\'s own dev server on 8000 opens; the app\'s own port never does', () => {
    const { protectLocalPort } = require('../out/agent/browser');
    // python -m http.server, Django and uvicorn all serve the project here
    assert.equal(checkUrlAllowed('localhost:8000'), 'http://localhost:8000/');
    assert.equal(checkUrlAllowed('http://127.0.0.1:8000/index.html'), 'http://127.0.0.1:8000/index.html');
    // wherever smaran.backendUrl says the app answers is added to the refused ports
    assert.equal(checkUrlAllowed('http://127.0.0.1:4455/'), 'http://127.0.0.1:4455/');
    protectLocalPort('4455');
    assert.throws(() => checkUrlAllowed('http://127.0.0.1:4455/api/chat/sessions'));
    assert.throws(() => checkUrlAllowed('http://localhost:3003/'));
    protectLocalPort('not a port');
    assert.equal(checkUrlAllowed('localhost:5173'), 'http://localhost:5173/');
});
