/**
 * The shapes open models write a tool call in, and what each must come out as.
 *
 * nemotron on NVIDIA wrote <tool_call name="run_command">{"command": ...}
 * </tool_call>. The tag reader found no tags inside, so the call had no
 * arguments; it was refused as "run_command failed: it needs command" three
 * times and the run stopped with nothing done. Each shape here was read as
 * either nothing or an empty call before 2.28.0.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseToolCall } = require('../out/agent/loop.js');
const { normalizeArgs } = require('../out/agent/tools.js');

const read = (text) => {
    const call = parseToolCall(text);
    assert.ok(call, `no call read from: ${text}`);
    return { name: call.name, command: normalizeArgs(call.name, call.args).command, raw: call.raw };
};

const shapes = {
    'tags inside a named call': '<tool_call name="run_command">\n<command>mkdir calc</command>\n</tool_call>',
    'JSON inside a named call (nemotron)': '<tool_call name="run_command">{"command": "mkdir calc"}</tool_call>',
    'a command as a list of words': '<tool_call name="run_command">{"command": ["mkdir", "calc"]}</tool_call>',
    'JSON wrapped in args': '<tool_call name="run_command">{"args": {"command": "mkdir calc"}}</tool_call>',
    'command_line for command': '<tool_call name="run_command">{"command_line": "mkdir calc"}</tool_call>',
    'input for command': '<tool_call name="run_command">{"input": "mkdir calc"}</tool_call>',
    'Qwen3-Coder / Nemotron 3 template': '<tool_call>\n<function=run_command>\n<parameter=command>\nmkdir calc\n</parameter>\n</function>\n</tool_call>',
    'the same without the wrapper': '<function=run_command>\n<parameter=command>\nmkdir calc\n</parameter>\n</function>',
    'Hermes: JSON in an unnamed tool_call': '<tool_call>\n{"name": "run_command", "arguments": {"command": "mkdir calc"}}\n</tool_call>',
    'arguments as a JSON string': '<tool_call>{"name": "run_command", "arguments": "{\\"command\\": \\"mkdir calc\\"}"}</tool_call>',
    'parameters for arguments': '<tool_call>{"name":"run_command","parameters":{"command":"mkdir calc"}}</tool_call>',
    'NeMo: a list in TOOLCALL': '<TOOLCALL>[{"name": "run_command", "arguments": {"command": "mkdir calc"}}]</TOOLCALL>',
    'attributes': '<tool_call name="run_command" command="mkdir calc"></tool_call>',
    'in a code fence, "<" dropped (qwen2.5-coder)': '```tool_call name="run_command">\n<command>mkdir calc</command>\n```',
    'in a code fence, complete': '```xml\n<tool_call name="run_command">{"command": "mkdir calc"}</tool_call>\n```',
    'invoke and parameter': '<invoke name="run_command"><parameter name="command">mkdir calc</parameter></invoke>',
};

for (const [name, text] of Object.entries(shapes)) {
    test(`read: ${name}`, () => {
        const call = read(`I'll make the folder.\n${text}`);
        assert.equal(call.name, 'run_command');
        assert.equal(call.command, 'mkdir calc');
        // What was said before the call stays prose; the call itself is cut.
        assert.ok(!call.raw.includes("I'll make the folder"));
    });
}

test('a file written as tags keeps its JSON content untouched', () => {
    const call = parseToolCall('<tool_call name="write_file"><path>a.json</path><content>{"a": 1}</content></tool_call>');
    assert.deepEqual(call.args, { path: 'a.json', content: '{"a": 1}' });
});

test('a fenced write_file with no ">" and no content tag writes the rest of the fence', () => {
    const call = parseToolCall('Step 1\n\n```tool_call name="write_file" <path>index.html</path>\n<!DOCTYPE html>\n<p>hi</p>\n```\n\nNext...');
    assert.equal(call.name, 'write_file');
    assert.equal(call.args.path, 'index.html');
    assert.equal(call.args.content, '<!DOCTYPE html>\n<p>hi</p>');
});

test('prose with braces in it is not a call', () => {
    assert.equal(parseToolCall('The config looks like {"name": "x", "arguments": 2}.'), undefined);
    assert.equal(parseToolCall('Use a function like f(x) = {x + 1}.'), undefined);
});

test('a file wrapped in CDATA is saved without the wrapper (Gemini)', () => {
    const { unwrapFence } = require('../out/agent/tools.js');
    assert.equal(unwrapFence('<![CDATA[<!DOCTYPE html>\n<p>x</p>\n]]>', 'index.html'), '<!DOCTYPE html>\n<p>x</p>\n');
    assert.equal(unwrapFence('<![CDATA[a]]>', 'feed.xml'), '<![CDATA[a]]>');
});
