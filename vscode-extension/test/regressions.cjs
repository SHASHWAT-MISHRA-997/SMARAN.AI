const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tools = require('../out/agent/tools');
const { decide } = require('../out/agent/modes');
const loop = require('../out/agent/loop');
const models = require('../out/agent/models');
const { unified } = require('../out/agent/diff');

test('native provider tool calls preserve code and obey the same read-only policy', async t => {
    const root = project(t);
    const content = 'const tag = "</content>";\n';
    const reply = models.NATIVE_CALL_PREFIX + JSON.stringify({ name: 'write_file', args: { path: 'native.js', content } });
    assert.equal(loop.parseToolCall(reply).args.content, content);
    assert.equal(loop.proseBefore(reply), '');
    const original = models.complete;
    let calls = 0;
    models.complete = async () => ++calls === 1 ? reply : 'No change was made.';
    t.after(() => { models.complete = original; });
    const events = [];
    for await (const event of loop.run('write', root, [], { provider: '', model: 'test' }, () => false, { reach: 'read', approval: 'never' }, async () => true)) events.push(event);
    assert.ok(events.some(event => event.type === 'refused'));
    assert.equal(fs.existsSync(path.join(root, 'native.js')), false);
});

const scratch = path.resolve(__dirname, '../../.cache/audit/extension-tests');
fs.mkdirSync(scratch, { recursive: true });
test('LF edits match Windows CRLF while preserving unrelated bytes and indentation', async t => {
    const root = project(t);
    const file = path.join(root, 'windows.txt');
    fs.writeFileSync(file, 'prefix\r\n  first\r\n  second\r\nsuffix\n');
    await tools.execute('edit_file', {path:'windows.txt', find:'  first\n  second', replace:'  changed\n  second'}, root);
    assert.equal(fs.readFileSync(file, 'utf8'), 'prefix\r\n  changed\r\n  second\r\nsuffix\n');
    assert.throws(() => tools.prepareFileChange('edit_file', {path:'windows.txt', find:'changed\nsecond', replace:'bad'}, root), /no line-number prefixes/);
});
function project(t) {
    const root = fs.mkdtempSync(path.join(scratch, 'project-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    tools.confineToFolder(true);
    return root;
}

test('read-only and manual policy gate browser mutations', () => {
    for (const name of ['browser_click', 'browser_type']) {
        assert.equal(decide({ reach: 'read', approval: 'never' }, name, {}).act, 'refuse');
        assert.equal(decide({ reach: 'workspace', approval: 'always' }, name, {}).act, 'ask');
    }
});

test('parser preserves indentation, trailing newlines and literal replacements', async t => {
    const root = project(t);
    const find = '  old\n';
    const replace = '    $& $$ $` $\'\n';
    fs.writeFileSync(path.join(root, 'a.txt'), find);
    const call = loop.parseToolCall(`<toolcall name="edit_file"><path>a.txt</path><find>${find}</find><replace>${replace}</replace></tool>`);
    assert.equal(call.args.find, find);
    assert.equal(call.args.replace, replace);
    await tools.execute(call.name, call.args, root);
    assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), replace);
});

test('successful wrapped calls emit prose without leaking tags', async t => {
    const root = project(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const replies = ['Checking now <tool_calls><tool_call name="list_files"></tool_call></tool_calls>', 'Done'];
    models.complete = async () => replies.shift();
    const events = [];
    for await (const event of loop.run('inspect', root, [], {provider:'',model:'test'}, () => false, {reach:'read',approval:'never'}, async () => false)) events.push(event);
    assert.deepEqual(events.filter(e => e.type === 'message').map(e => e.text), ['Checking now', 'Done']);
});

test('preview is read-only and refuses to overwrite a file changed during review', t => {
    const root = project(t);
    const target = path.join(root, 'a.txt');
    fs.writeFileSync(target, 'before\n');
    const prepared = tools.prepareFileChange('write_file', {path:'a.txt',content:'after\n'}, root);
    assert.match(prepared.preview, /- before/);
    assert.match(prepared.preview, /\+ after/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'before\n');
    fs.writeFileSync(target, 'human edit\n');
    assert.throws(() => tools.applyFileChange(prepared, root), /changed while/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'human edit\n');
});

test('approval sees diff before the file changes and decline leaves it untouched', async t => {
    const root = project(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const replies = ['<tool_call name="write_file"><path>a.txt</path><content>after</content></tool_call>', 'Declined'];
    models.complete = async () => replies.shift();
    let asked = false;
    for await (const event of loop.run('edit', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'always'}, async call => {
        asked = true;
        assert.match(call.preview, /\+ after/);
        assert.equal(fs.existsSync(path.join(root, 'a.txt')), false);
        return false;
    })) { /* consume the real loop */ }
    assert.equal(asked, true);
    assert.equal(fs.existsSync(path.join(root, 'a.txt')), false);
});

test('nested paths under an outward junction cannot escape the workspace', async t => {
    const root = project(t);
    const outside = project(t);
    fs.symlinkSync(outside, path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    const result = await tools.execute('write_file', {path:'link/new/sub/file.txt',content:'escape'}, root);
    assert.match(result, /outside the open folder/);
    assert.equal(fs.existsSync(path.join(outside, 'new')), false);
});

test('search refuses a file symlink outside the workspace', async t => {
    const root = project(t);
    const outside = project(t);
    fs.writeFileSync(path.join(outside, 'private.txt'), 'sensitive-marker');
    try { fs.symlinkSync(path.join(outside, 'private.txt'), path.join(root, 'link.txt'), 'file'); }
    catch (error) { if (error.code === 'EPERM') return t.skip('Windows file symlink privilege unavailable'); throw error; }
    assert.doesNotMatch(await tools.execute('search', {query:'sensitive-marker'}, root), /1.*sensitive-marker/);
});

test('undo refuses a change belonging to another workspace', async t => {
    const root = project(t);
    const other = project(t);
    await tools.execute('write_file', {path:'same.txt',content:'a'}, root);
    fs.writeFileSync(path.join(other, 'same.txt'), 'a');
    assert.throws(() => tools.undoLast(other), /outside the open folder/);
    assert.equal(fs.readFileSync(path.join(other, 'same.txt'), 'utf8'), 'a');
    tools.undoLast(root);
    assert.equal(fs.existsSync(path.join(root, 'same.txt')), false);
});

test('missing file paths are rejected and no-change diffs stay empty', async t => {
    assert.match(await tools.execute('write_file', {content:'bad'}, project(t)), /needs path/);
    assert.equal(unified('same\n', 'same\n', 'a.txt'), '');
    assert.match(unified('same', 'same\n', 'a.txt'), /Final newline added/);
});

test('undo preserves a file deletion made after the agent edit', async t => {
    const root = project(t);
    const target = path.join(root, 'deleted.txt');
    fs.writeFileSync(target, 'original');
    await tools.execute('write_file', {path:'deleted.txt', content:'agent edit'}, root);
    fs.unlinkSync(target);
    assert.match(tools.undoLast(root), /has changed/);
    assert.equal(fs.existsSync(target), false);
});

test('a reply that only announces the work is asked to act, not taken as finished', async t => {
    const root = project(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const replies = ["Let's start by inspecting the folder. What files are present?",
        '<tool_call name="write_file"><path>stats.cjs</path><content>module.exports = 1;\n</content></tool_call>',
        'Created stats.cjs and checked it.'];
    models.complete = async () => replies.shift();
    const events = [];
    for await (const event of loop.run('build it', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.ok(!events.some(e => e.type === 'note' && /No tool ran yet/.test(e.text)));   // asked quietly
    assert.equal(fs.existsSync(path.join(root, 'stats.cjs')), true);
    assert.equal(events.at(-1).type, 'done');
});

test('an edit that changes nothing is refused, and a repeated failing call stops the run', async t => {
    const root = project(t);
    fs.writeFileSync(path.join(root, 'a.js'), 'x\nx\n');
    await assert.rejects(async () => tools.prepareFileChange('edit_file', {path:'a.js', find:'x', replace:'x'}, root), /change nothing/);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const same = '<tool_call name="edit_file"><path>a.js</path><find>x</find><replace>y</replace></tool_call>';
    let calls = 0;
    models.complete = async () => { calls += 1; return same; };
    const events = [];
    for await (const event of loop.run('fix', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.equal(events.at(-1).type, 'error');
    assert.match(events.at(-1).message, /repeated the same failing edit_file three times/);
    assert.equal(calls, 3);
});

test('a rate limit waits as long as the provider asks, within reason', () => {
    assert.equal(models.retryDelayMs('Rate limit reached... Please try again in 7.2s. Need more tokens?'), 7450);
    assert.equal(models.retryDelayMs('try again in 450ms'), 1000);
    assert.equal(models.retryDelayMs('try again in 2m10s'), 30000);
    assert.equal(models.retryDelayMs('server busy'), 3000);
});

test('files the task names are checked before a run calls itself finished', async t => {
    assert.deepEqual(loop.namedFiles('Create stats.cjs, a stats.test.cjs and a README.md. Do not touch ../x.js'), ['stats.cjs', 'stats.test.cjs', 'README.md']);
    const root = project(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const replies = ['<tool_call name="write_file"><path>stats.cjs</path><content>x\n</content></tool_call>',
        'All done.',
        '<tool_call name="write_file"><path>README.md</path><content># Stats\n</content></tool_call>',
        'Done: stats.cjs and README.md.'];
    models.complete = async () => replies.shift();
    const events = [];
    for await (const event of loop.run('Create stats.cjs and README.md', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.ok(events.some(e => e.type === 'note' && /README\.md/.test(e.text)));
    assert.equal(fs.existsSync(path.join(root, 'README.md')), true);
    assert.equal(events.at(-1).type, 'done');
});

test("Gemma's own tool-call syntax is read, commas and braces inside strings included", () => {
    const reply = 'Writing tests.\n<|tool_call>call:write_file{path:<|"|>stats.test.cjs<|"|>,content:<|"|>const a = {x: 1, y: [2, 3]};\n<|"|>}<tool_call|>';
    const call = loop.parseToolCall(reply);
    assert.equal(call.name, 'write_file');
    assert.equal(call.args.path, 'stats.test.cjs');
    assert.equal(call.args.content, 'const a = {x: 1, y: [2, 3]};\n');
    assert.equal(loop.proseBefore(reply), 'Writing tests.');
    const run = loop.parseToolCall('<|tool_call>call:run_command{command:<|"|>node --test stats.test.cjs<|"|>}<tool_call|>');
    assert.equal(run.args.command, 'node --test stats.test.cjs');
});

test('a bare content= after the path tag is still the file', () => {
    const call = loop.parseToolCall('<tool_call name="write_file">\n<path>stats.cjs</path>\ncontent=const a = 1;\nmodule.exports = a;\n</tool_call>');
    assert.equal(call.args.path, 'stats.cjs');
    assert.equal(call.args.content, 'const a = 1;\nmodule.exports = a;');
});

test('a long conversation is shortened to fit the window, oldest output first', () => {
    const big = 'x'.repeat(5000);
    const messages = [{role:'system',content:'rules'},{role:'user',content:'task'},
        {role:'assistant',content:big},{role:'user',content:'Result of read_file:\n'+big},
        {role:'assistant',content:'a'},{role:'user',content:'b'},{role:'assistant',content:'c'},{role:'user',content:'d'},
        {role:'assistant',content:'e'},{role:'user',content:big}];
    loop.fitToWindow(messages, 2000);
    assert.match(messages[2].content, /shortened to fit/);
    assert.match(messages[3].content, /shortened to fit/);
    assert.equal(messages[9].content.length, 5000);   // the latest is kept whole
    assert.equal(messages[1].content, 'task');
});

test("Gemma's mixed spelling - <|tool_call>call:name, tags, then content=`...` - is read", () => {
    const reply = '<|tool_call>call:write_file\n<path>stats.cjs</path>\ncontent=`const s = `${1}`;\nmodule.exports = { s };`\n</tool_call>';
    const call = loop.parseToolCall(reply);
    assert.equal(call.name, 'write_file');
    assert.equal(call.args.path, 'stats.cjs');
    assert.equal(call.args.content, 'const s = `${1}`;\nmodule.exports = { s };');
    const todo = loop.parseToolCall('<|tool_call>call:todo\n[ ] One\n[ ] Two\n</blockquote>');
    assert.equal(todo.name, 'todo');
    assert.equal(todo.args.items, '[ ] One\n[ ] Two');
});

test('native call arguments with raw newlines inside strings are read', () => {
    const models = require('../out/agent/models');
    const args = models.toolArguments('{"path":"a.js","content":"line 1\nline\t2\n"}');
    assert.equal(args.content, 'line 1\nline\t2\n');
    assert.throws(() => models.toolArguments('{"path": '), /Failed to parse tool call/);
});

test('an earlier native call keeps valid JSON when its file is shortened', () => {
    const { NATIVE_CALL_PREFIX } = require('../out/agent/models');
    const call = (n) => ({ role: 'assistant', content: NATIVE_CALL_PREFIX + JSON.stringify({ name: 'write_file', args: { path: `f${n}.js`, content: 'x'.repeat(9000) } }) });
    const messages = [{ role: 'system', content: 's' }, { role: 'user', content: 'task' },
        call(1), { role: 'user', content: 'ok' }, call(2), { role: 'user', content: 'ok' }];
    loop.fitToWindow(messages, 1000, 2);
    for (const m of messages.slice(2, 4)) {
        if (m.content.startsWith(NATIVE_CALL_PREFIX)) {
            const parsed = JSON.parse(m.content.slice(NATIVE_CALL_PREFIX.length));
            assert.equal(parsed.args.path, 'f1.js');
            assert.match(parsed.args.content, /shortened to fit/);
        }
    }
    assert.equal(messages[4].content.length > 9000, true);   // the latest call is whole
});

test("Gemini's 'Please retry in 43.4s' is waited out like Groq's wording", () => {
    const models = require('../out/agent/models');
    assert.equal(models.retryDelayMs('Quota exceeded ... Please retry in 43.416128366s.'), 30000);
    assert.equal(models.retryDelayMs('Please retry in 4.2s.'), 4450);
});

test("a call Groq refused as unparseable is salvaged from its failed_generation", () => {
    const models = require('../out/agent/models');
    const raw = '{"name": "write_file", "arguments": {"path": "a.js", "content": "const a = "x";\nmodule.exports = a;\n"}}';
    // The inner quotes make it invalid JSON; that one is honestly not salvageable.
    assert.equal(models.salvageCall(raw, ['write_file']), undefined);
    const newlines = '<|channel|>commentary to=functions.write_file <|constrain|>json<|message|>{"path":"a.js","content":"line 1\nline 2\n"}';
    const call = JSON.parse(models.salvageCall(newlines, ['write_file']).slice(models.NATIVE_CALL_PREFIX.length));
    assert.deepEqual(call, { name: 'write_file', args: { path: 'a.js', content: 'line 1\nline 2\n' } });
    const wrapped = '{"name":"run_command","arguments":{"command":"node --test"}}';
    assert.equal(JSON.parse(models.salvageCall(wrapped, ['run_command']).slice(models.NATIVE_CALL_PREFIX.length)).args.command, 'node --test');
    assert.equal(models.salvageCall('{"name":"rm_everything","arguments":{}}', ['write_file']), undefined);
});

test('"Node.js" in a task is a runtime, not a file the task asked for', () => {
    const names = loop.namedFiles('A Notes app with no dependencies (Node.js built-ins only): server.js, public/index.html and README.md.');
    assert.deepEqual(names, ['server.js', 'public/index.html', 'README.md']);
});

test("Gemma's call(key=\"value\") form is read, escapes and all", () => {
    const call = loop.parseToolCall('<|tool_call>call:write_file(path="stats.cjs", content="const a = \\"x\\";\nmodule.exports = a;\n")');
    assert.equal(call.name, 'write_file');
    assert.equal(call.args.path, 'stats.cjs');
    assert.equal(call.args.content, 'const a = "x";\nmodule.exports = a;\n');
    const list = loop.parseToolCall('<|tool_call>call:list_files(path=".")\n');
    assert.deepEqual([list.name, list.args.path], ['list_files', '.']);
    assert.equal(loop.parseToolCall('<|tool_call>call:write_file(path="a.js", content="cut off'), undefined);
});

test('Gemma naming a one-argument tool and then just the argument is read', () => {
    const call = loop.parseToolCall('<|tool_call>call:run_command\nnode --test stats.test.cjs\n');
    assert.deepEqual([call.name, call.args.command], ['run_command', 'node --test stats.test.cjs']);
});

test("Gemma's own quote marks inside call(...) are not part of the path", () => {
    const call = loop.parseToolCall('<|tool_call>call:write_file(path=<|"|>stats.cjs<|"|>, content=<|"|>a, b)\n<|"|>)<tool_call|>');
    assert.deepEqual([call.args.path, call.args.content], ['stats.cjs', 'a, b)\n']);
});

test('Gemma opening with ( and closing with } is still one call', () => {
    const call = loop.parseToolCall('<|tool_call>call:write_file(path:<|"|>a.js<|"|>, content:<|"|>x = {a: 1};\n<|"|>}<tool_call|>');
    assert.deepEqual([call.args.path, call.args.content], ['a.js', 'x = {a: 1};\n']);
});

test('a greeting is answered, not turned into work', () => {
    assert.equal(loop.asksForWork('Hi'), false);
    assert.equal(loop.asksForWork('hello, kaise ho'), false);
    assert.equal(loop.asksForWork('What does this project do?'), false);
    assert.equal(loop.asksForWork('Build a todo app'), true);
    assert.equal(loop.asksForWork('ek login page banao'), true);
    assert.equal(loop.asksForWork('look at server.js'), true);
});

test('"Hi" gets one reply and no tools; the same successful call three times stops', async t => {
    const root = project(t);
    const original = models.complete;
    t.after(() => { models.complete = original; });
    let replies = ['Hello! How can I assist you today?'];
    models.complete = async () => replies.shift();
    let events = [];
    for await (const event of loop.run('Hi', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.equal(events.filter(e => e.type === 'tool_call').length, 0);
    assert.equal(events.at(-1).type, 'done');
    const list = '<tool_call name="list_files"><path>.</path></tool_call>';
    replies = [list, list, list, list, list];
    models.complete = async () => replies.shift();
    events = [];
    for await (const event of loop.run('build the app', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.equal(events.filter(e => e.type === 'tool_call').length, 3);
    assert.match(events.at(-1).message, /same list_files three times/);
});

test('a write_file with the file in a ``` block beside it writes that file', () => {
    const reply = 'Here is the page.\n<tool_call name="write_file"><path>index.html</path></tool_call>\n```html\n<!DOCTYPE html>\n<p>snake</p>\n```';
    const call = loop.parseToolCall(reply);
    loop.fillContentFromFence(call, reply);
    assert.equal(call.args.content, '<!DOCTYPE html>\n<p>snake</p>\n');
    const kept = loop.parseToolCall('<tool_call name="write_file"><path>a.js</path><content>x\n</content></tool_call>\n```js\ny\n```');
    loop.fillContentFromFence(kept, '');
    assert.equal(kept.args.content, 'x\n');
});

test('open_browser opens a project page from disk, and leaves addresses alone', () => {
    const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'page-'));
    fs.writeFileSync(path.join(root, 'index.html'), '<p>x</p>');
    const url = tools.pageAddress('index.html', root);
    assert.match(url, /^file:\/\/\/.*index\.html$/);
    assert.equal(tools.pageAddress('localhost:3000', root), 'localhost:3000');
    assert.equal(tools.pageAddress('https://example.com', root), 'https://example.com');
    assert.equal(tools.pageAddress('../../secret.html', root), '../../secret.html');   // outside: not opened as a file
});

test('a cycle of the same calls stops, even when no two neighbours match; aliases are accepted', async t => {
    const root = project(t);
    fs.writeFileSync(path.join(root, 'a.txt'), 'x\n');
    const original = models.complete;
    t.after(() => { models.complete = original; });
    const read = '<tool_call name="read_file"><path>a.txt</path></tool_call>';
    const list = '<tool_call name="list_files"><path>.</path></tool_call>';
    const replies = [read, list, read, list, read, list, read, list];
    models.complete = async () => replies.shift();
    const events = [];
    for await (const event of loop.run('build the app', root, [], {provider:'',model:'test'}, () => false, {reach:'workspace',approval:'never'}, async () => true)) events.push(event);
    assert.ok(events.filter(e => e.type === 'tool_call').length <= 6);
    assert.equal(events.at(-1).type, 'error');
    assert.deepEqual(tools.normalizeArgs('open_browser', { path: 'index.html' }), { path: 'index.html', url: 'index.html' });
    assert.deepEqual(tools.normalizeArgs('run_command', { cmd: 'npm test' }), { cmd: 'npm test', command: 'npm test' });
});
