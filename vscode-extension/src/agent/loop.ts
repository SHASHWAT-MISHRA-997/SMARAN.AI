/**
 * The loop that makes this an agent rather than a chat box.
 *
 *     ask the model
 *       -> it asks for a tool
 *       -> run the tool
 *       -> give it the result
 *       -> ask again
 *     until it stops asking, or the step limit is reached
 *
 * Version 1.5.0 had no arrow going back: it scanned one reply with two regular
 * expressions and stopped, so the model never learned whether the file was
 * written or the test passed. Everything else here is detail; that arrow is
 * the difference.
 *
 * OpenRouter can return native function calls. Other providers and routes
 * without native tools use text tags. Both pass through the same parser,
 * workspace boundaries and approval policy before an action executes.
 */

import * as path from 'path';
import * as fs from 'fs';
import { canDelegate, setDelegator, summarise, DELEGATE_STEPS, DELEGATE_SYSTEM } from './delegate';
import { decide, Policy } from './modes';
import { Choice, complete, contextWindow, Message, NativeTool, NATIVE_CALL_PREFIX, toolArguments } from './models';
import { McpRegistry } from './mcpRegistry';
import { showPreview } from './preview';
import { readInstructions } from '../instructions';
import {
    confineToFolder, describeTools, execute, normalizeArgs, parseTodo, TodoItem, TOOLS,
    prepareFileChange, applyFileChange, PreparedChange,
} from './tools';

/** Not a guess at how much work a task needs — a stop, so a model repeating
 *  itself cannot run forever on somebody's machine. Reaching it is reported. */
/* 24 ended "build me a scientific calculator" halfway: reading the folder,
   a plan, a few files and a test run is already twenty steps. The guards
   against looping (the same call three times, a cycle in the last twelve)
   are what stop a stuck model, not this number. */
export const MAX_STEPS = 60;

/** Roughly how many tokens a text is: about 3.5 characters each. */
const tokensIn = (text: string) => Math.ceil((text || '').length / 3.5);

/** Shrink the conversation to fit `budget` tokens, oldest first: long tool
 *  output and long file bodies in earlier steps are shortened to their start;
 *  the instructions, the task and the last six messages are never touched. */
export function fitToWindow(messages: Message[], budget: number, keepLast = 6): void {
    const total = () => messages.reduce((sum, m) => sum + tokensIn(m.content), 0);
    if (total() <= budget) return;
    const note = "\n...[earlier output shortened to fit the model's context]";
    const keepFrom = Math.max(2, messages.length - keepLast);
    for (let i = 2; i < keepFrom && total() > budget; i += 1) {
        const m = messages[i];
        if (m.content.length <= 700) continue;
        if (m.content.startsWith(NATIVE_CALL_PREFIX)) {
            /* The model's own earlier call - often a whole file it wrote. It
               has to stay valid JSON to be sent back, so the long argument is
               shortened inside it, not the text around it. */
            try {
                const call = JSON.parse(m.content.slice(NATIVE_CALL_PREFIX.length));
                for (const [key, value] of Object.entries(call.args || {})) {
                    if (typeof value === 'string' && value.length > 350) call.args[key] = value.slice(0, 350) + note;
                }
                m.content = NATIVE_CALL_PREFIX + JSON.stringify(call);
            } catch { /* left as it is */ }
            continue;
        }
        m.content = m.content.slice(0, 350) + note;
    }
}

/** File names the task spells out ("stats.cjs", "README.md"), for checking
 *  that they exist before a run calls itself finished. Plain names and
 *  relative paths only - nothing with ".." or a drive. */
const PRODUCT_NAMES = new Set(['node.js', 'vue.js', 'next.js', 'nuxt.js', 'react.js', 'express.js', 'nest.js',
    'three.js', 'd3.js', 'chart.js', 'ember.js', 'backbone.js', 'alpine.js', 'solid.js', 'deno.js', 'bun.js',
    'p5.js', 'anime.js', 'socket.io', 'moment.js', 'day.js', 'vite.js', 'svelte.js', 'angular.js', 'knockout.js']);

/** A write_file with its file beside the call, not inside it.
 *
 *  qwen2.5-coder wrote <tool_call name="write_file"><path>index.html</path>
 *  </tool_call> and then the page in a ```html block - three files running,
 *  each refused as "needs content", and nothing reached the disk. When the
 *  call has no content and the reply has exactly one fenced block (or one
 *  right after the call), that block is the file. */
export function fillContentFromFence(call: ToolCall, reply: string): void {
    if (call.name !== 'write_file' || (call.args.content ?? '').trim()) return;
    const text = reply || '';
    const fence = /```[\w.+-]*[ \t]*\n([\s\S]*?)\n?```/g;
    const blocks: { at: number; body: string }[] = [];
    let found = fence.exec(text);
    while (found) {
        blocks.push({ at: found.index, body: found[1] });
        found = fence.exec(text);
    }
    if (!blocks.length) return;
    const callAt = call.raw ? text.indexOf(call.raw) : -1;
    const after = callAt >= 0 ? blocks.find((b) => b.at >= callAt + call.raw.length) : undefined;
    const chosen = after || (blocks.length === 1 ? blocks[0] : undefined);
    if (chosen && chosen.body.trim()) call.args.content = chosen.body.endsWith('\n') ? chosen.body : chosen.body + '\n';
}

/** Whether the message asks for work on the project, rather than being a
 *  greeting or a question. Only then is a reply with no tool call pushed to
 *  act. English and Hinglish verbs, or a file name. */
export function asksForWork(task: string): boolean {
    const t = String(task || '').trim().toLowerCase();
    if (!t) return false;
    const words = t.split(/\s+/).length;
    if (words <= 6 && /^(hi+|hello|hey|namaste|namaskar|thanks|thank you|ok|okay|good (morning|afternoon|evening|night)|how are you|who are you|what can you do|kaise ho|kya haal)\b/.test(t)) return false;
    if (/\b(create|build|make|write|add|fix|implement|refactor|update|change|edit|delete|remove|rename|run|test|install|set ?up|generate|convert|migrate|debug|deploy|scaffold|rewrite|improve|optimi[sz]e|bana|banao|likho|karo|kar do|chalao|sudharo|hatao)\b/.test(t)) return true;
    return /(^|[\s`'"(])[\w./-]+\.(md|txt|js|cjs|mjs|ts|tsx|jsx|py|json|html|css|yml|yaml|toml|sh|go|rs|java|kt|c|cpp|h)\b/.test(t);
}

export function namedFiles(task: string): string[] {
    const found = String(task || '').match(/(?:^|[\s`'"(])((?:[\w-]+\/)*[\w.-]+\.(?:md|txt|js|cjs|mjs|ts|tsx|jsx|py|json|html|css|yml|yaml|toml|sh|go|rs|java|kt|c|cpp|h))(?=[\s`'",.;:)]|$)/g) || [];
    const names = found.map((m) => m.replace(/^[\s`'"(]/, ''))
        .filter((name) => !name.includes('..') && !/^[a-z]:/i.test(name) && !name.startsWith('/'))
        // Products spelled like files: "Node.js built-ins only" names no file.
        .filter((name) => !PRODUCT_NAMES.has(name.toLowerCase()));
    return [...new Set(names)];
}

const SYSTEM = `You are SMARAN.AI's coding agent, working inside a real folder \
on this machine. You can read and change files and run commands, and you see \
the result of everything you do.

Work like an engineer, not like a chat reply:

- Look before you change. Read the files you are about to edit. Do not assume \
what is in them.
- Make the change with a tool. Writing code into your message is not doing it; \
the person asked for the work, not a description of it.
- Check what you did. Run the tests, run the file, read it back. If something \
failed, the output will say so - fix it and try again.
- Treat every requirement the task lists as a checklist item and meet each \
one - every file it names, every endpoint, every status code. When it asks \
for tests of named cases, write a test for each named case, not a sample.
- Write it as it would ship: complete files, real error handling, no \
placeholders or "TODO" left for later.
- Never claim what you did not check. "Verified", "tested" or "works" only \
for what a tool result in this conversation showed; for anything else say \
plainly that you did not test it. Never fix a failing check by removing the \
rule it tests (a wall that ends the game, a validation, an assertion).
- Stop when it is actually done, and say what you changed.

If the work is something a person would look at - a page, a site, an app \
with a screen - do not stop at writing the code. Start it, open it with \
open_browser, and read it back with browser_check. That tells you about \
errors thrown, console messages and requests that failed, which is how you \
learn whether it works rather than assuming. Fix what it reports and use \
browser_reload to see whether the fix took. Half of what a page does only \
happens after something is pressed, so use browser_click and browser_type \
to try it the way somebody would - fill the form, submit it, open the menu \
- and browser_key for anything played or driven from the keyboard (a game: \
ArrowUp, Space), then read it back. A plain HTML page opens from its file \
name; start a server only when the app needs one. Saying a page is finished \
without ever having looked at it is the thing to avoid.

To use a tool, emit exactly this and nothing after it in that message:

<tool_call name="read_file">
<path>src/main.py</path>
</tool_call>

One tool per message. You will be given the result and can then continue.

If the task needs more than two steps, call the todo tool first with the \nsteps you intend to take, and call it again as each one is finished. The \nperson watching sees that list; it is how they know what you are doing and \nwhat is left.

%TOOLS%

When the work is complete, reply normally with no tool call, and summarise \
what you changed and what you verified.`;

const PLAN_SYSTEM = `You are SMARAN.AI's coding agent. Before doing anything, \
say what you intend to do.

Give a short numbered plan: which files you will read, what you will change, \
and how you will check it worked. Name real files where you can. Do not write \
the code yet and do not use any tools - this is the plan the person will agree \
to or correct.

Keep it under ten lines.`;

/* Read what models actually send, not only what they were asked for.
 *
 * The prompt asks for <tool_call name="x">...</tool_call>. nemotron-3-super
 * sends
 *
 *     <toolcall name="read_file">
 *     <path>src/main.py</path>
 *     </tool>
 *
 * - no underscore in the opening tag, and a closing tag that matches
 * nothing. This pattern required both to be exact, so every call failed,
 * the loop said "that tool call did not arrive in a form it could run" and
 * asked again, and the model sent the same thing again. The agent did
 * nothing at all, for the entire run, while looking busy.
 *
 * Being strict here buys nothing. There is no other thing a message shaped
 * like that could be, and refusing it does not make the model write the
 * other spelling - it only makes the tool useless with that model. So the
 * underscore is optional, and the close may be </tool_call>, </toolcall>,
 * </tool>, or absent because the reply ran out.
 */
const TOOL_CALL = /<tool[_-]?call\s+name=["']([a-z_]+)["']\s*>([\s\S]*?)(?:<\/tool[_-]?call>|<\/tool>|$)/i;
const ARGUMENT = /<([a-z_]+)>([\s\S]*?)<\/\1>/gi;

/**
 * The other syntax models use to call a tool.
 *
 * The prompt asks for `<tool_call name="…">`, and most models do as they are
 * asked. Some do not: a model fine-tuned on its own calling format emits that
 * format whatever the prompt says. dots-3 replied with
 *
 *     <dots_function_call><invoke name="list_files"></invoke></dots_function_call>
 *
 * which matched nothing here, so it was treated as ordinary prose and the raw
 * XML was printed at the person as the answer. It was never an answer - it was
 * a tool call in a spelling this parser did not know.
 *
 * The wrapper is whatever the model calls it; the part that matters is the
 * `<invoke name="…">` inside, with `<parameter name="…">` arguments. Both are
 * read now, so a model's own habit is understood instead of leaking on screen.
 */
const INVOKE = /<invoke\s+name=["']([A-Za-z0-9_.-]+)["']\s*>([\s\S]*?)<\/invoke>/i;
const NAMED_ARGUMENT = /<parameter\s+name=["']([A-Za-z0-9_.-]+)["']\s*>([\s\S]*?)<\/parameter>/gi;
/** The wrapper some models put around an invoke, so it goes with it. */
const WRAPPER = /<([a-z0-9_]*function_call|tool_use|function_calls)>\s*$/i;

export interface ToolCall {
    name: string;
    args: Record<string, string>;
    raw: string;
    preview?: string;
}

/**
 * A tool call that started and never finished.
 *
 * The model's reply can be cut off mid-call - it runs into max_tokens, or it
 * simply stops. TOOL_CALL needs the closing tag, so a truncated call does not
 * match, and the whole reply was then treated as ordinary prose: the raw
 * `<tool_call name="read_file"><path>...` was printed at the person as if it
 * were an answer, and the run ended there.
 *
 * It is not an answer. It is a step that did not survive the trip.
 */
export function looksTruncated(text: string): boolean {
    const body = text || '';
    // The same spellings the parser accepts. Left strict here, a call the
    // parser can read was still called truncated and asked for again.
    if (/<tool[_-]?call\s+name=/i.test(body)
        && !/<\/(?:tool[_-]?call|tool)>/i.test(body)) return true;
    return /<invoke\s+name=/i.test(body) && !/<\/invoke>/i.test(body);
}

/**
 * The call is missing only its closing tag: the last argument it opened was
 * closed, and nothing follows.
 *
 * qwen2.5-coder:7b writes a whole file, closes </content>, and then stops
 * without </tool_call> - three times running, on the same file. The content
 * was complete every time, but the rule against running a cut-off write
 * refused it, and the run ended as "unusable tool calls". A reply that was
 * really cut off mid-file ends inside the content, not on its closing tag,
 * so it is still refused - and so is one that closed <path> but never sent
 * the content at all: every argument the tool takes has to be there.
 */
export function endsOnClosedArgument(text: string, name: string, args: Record<string, string>): boolean {
    const end = (text || '').trimEnd().match(/<\/([a-z_]+)>$/i);
    if (!end || !Object.prototype.hasOwnProperty.call(args, end[1].toLowerCase())) return false;
    const needed = (TOOLS[name]?.args || []).filter((arg) => !isOptionalArg(name, arg));
    return needed.every((arg) => Object.prototype.hasOwnProperty.call(args, arg));
}

/** Arguments a call may leave out. */
export function isOptionalArg(name: string, argument: string): boolean {
    if (name === 'list_files' || name === 'glob_files' || name === 'diagnostics') {
        return argument === 'path';
    }
    if (name === 'repo_map') {
        return argument === 'path' || argument === 'include_graph';
    }
    if (name === 'read_file') {
        return argument === 'start_line' || argument === 'end_line';
    }
    if (name === 'grep_regex') {
        return argument === 'path' || argument === 'file_pattern' || argument === 'context_lines';
    }
    if (name === 'edit_file') {
        return argument === 'replace_all';
    }
    if (name === 'scaffold_project') {
        return argument === 'path' || argument === 'name';
    }
    if (name === 'verify_app') {
        return argument === 'start_command' || argument === 'url' || argument === 'test_command' || argument === 'startup_wait' || argument === 'browser_check';
    }
    return (name === 'browser_type' && argument === 'enter')
        || (name === 'browser_key' && argument === 'times')
        || (name === 'browser_scroll' && argument === 'direction');
}

/** Where a tool call starts, in either spelling, or -1. */
function callStarts(text: string): number {
    if ((text || '').startsWith(NATIVE_CALL_PREFIX)) return 0;
    const starts = [
        (text || '').search(/<tool[_-]?call\s+name=/i),
        (text || '').search(/<(?:[a-z0-9_]*function_call|function_calls|tool_calls|tool_use)>/i),
        (text || '').search(/<invoke\s+name=/i),
        (text || '').indexOf('<|tool_call>'),   // Gemma's own syntax
    ].filter((at) => at >= 0);
    return starts.length ? Math.min(...starts) : -1;
}

/** Whatever the model said before it started calling a tool. */
/* Markup is not something the model said.
 *
 * Several models wrap their call in a container - <tool_calls>, or
 * <function_calls> - and put the call this parser understands inside it.
 * The parser finds the inner call and everything before it is treated as
 * prose, so the opening tag was printed to the person as though the model
 * had said it. On screen it read
 *
 *     <tool_calls>
 *
 * in the middle of the transcript, which is not an answer and not English,
 * and is the kind of thing that makes a tool look broken even while it is
 * working perfectly - the call itself ran.
 *
 * A line that is nothing but a tag is dropped. A line with a tag and words
 * in it is kept whole: the model may well be talking about markup.
 */
export function proseBefore(text: string): string {
    const start = callStarts(text);
    const said = (start >= 0 ? text.slice(0, start) : text || '');
    return said
        .split('\n')
        .filter((line) => !/^\s*<\/?[a-z_][a-z0-9_-]*\s*\/?>\s*$/i.test(line))
        .join('\n')
        .trim();
}

/** Argument values: code must survive exactly, a path must not keep a newline. */
function keep(key: string, value: string): string {
    return ['content', 'find', 'replace', 'edits'].includes(key) ? value : value.trim();
}

/* Arguments written as JSON.
 *
 * Asked for <tool_call name="run_command"> with the arguments as tags,
 * nemotron on NVIDIA wrote the arguments as JSON instead -
 * {"command": "mkdir calc"} - which the tag reader saw as no arguments at
 * all. Every call was refused as "run_command failed: it needs command", the
 * same call came back three times, and the run stopped having done nothing.
 * JSON is what most models are trained to put in a tool call, so it is read:
 * bare, or wrapped as {"name", "arguments" | "parameters" | "args" | "input"},
 * the wrapper itself as a JSON string, or the first item of a list. A command
 * given as a list of words is joined back into one line. */
function jsonCall(text: string): { name?: string; args: Record<string, string> } | undefined {
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (start < 0 || end <= start) return undefined;
    let value: unknown;
    try {
        value = toolArguments(text.slice(start, end + 1));
    } catch {
        return undefined;
    }
    if (Array.isArray(value)) value = value[0];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    let fields = value as Record<string, unknown>;
    const name = typeof fields.name === 'string' ? fields.name : undefined;
    for (const wrapper of ['arguments', 'parameters', 'args', 'input']) {
        let inner = fields[wrapper];
        if (typeof inner === 'string' && /^\s*\{/.test(inner)) {
            try { inner = JSON.parse(inner); } catch { /* a plain string, kept as is */ }
        }
        if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
            fields = inner as Record<string, unknown>;
            break;
        }
    }
    const args: Record<string, string> = {};
    for (const [key, argument] of Object.entries(fields)) {
        if (fields === value && key === 'name' && name) continue;
        const k = key.toLowerCase();
        args[k] = keep(k, typeof argument === 'string' ? argument
            : Array.isArray(argument) && argument.every((a) => typeof a === 'string') ? argument.join(' ')
                : JSON.stringify(argument));
    }
    return { name, args };
}

/* Three more shapes seen from open models, none of them the one asked for:
 *   <function=run_command><parameter=command>mkdir calc</parameter></function>
 *     (Qwen3-Coder, and the Nemotron 3 family trained on the same template)
 *   <tool_call>{"name": "run_command", "arguments": {...}}</tool_call>
 *     and <TOOLCALL>[{...}]</TOOLCALL>  (the Hermes and NeMo templates)
 *   <tool_call name="run_command" command="mkdir calc"/>  (attributes)
 * Each is read only when it names a tool; prose with braces in it is not a call. */
const FUNCTION_EQ = /<function=([A-Za-z0-9_.-]+)>([\s\S]*?)(?:<\/function>|$)/i;
const PARAMETER_EQ = /<parameter=([A-Za-z0-9_.-]+)>\n?([\s\S]*?)\n?<\/parameter>/gi;
const JSON_WRAPPED = /<(tool[_-]?call|function[_-]?call)>\s*([\s\S]*?)(?:<\/\1>|$)/i;
const ATTRIBUTE_CALL = /<tool[_-]?call\s+name=["']([a-z_]+)["']((?:\s+[a-z_]+=(?:"[^"]*"|'[^']*'))+)\s*\/?>(?:\s*<\/tool[_-]?call>)?/i;

function otherShapes(body: string): ToolCall | undefined {
    const fn = FUNCTION_EQ.exec(body);
    if (fn) {
        const args: Record<string, string> = {};
        PARAMETER_EQ.lastIndex = 0;
        for (let p = PARAMETER_EQ.exec(fn[2]); p; p = PARAMETER_EQ.exec(fn[2])) {
            args[p[1].toLowerCase()] = keep(p[1].toLowerCase(), p[2]);
        }
        // The <tool_call> around it, when there is one, goes with it.
        const at = body.indexOf(fn[0]);
        const open = /<tool[_-]?call>\s*$/i.exec(body.slice(0, at));
        const close = /^\s*<\/tool[_-]?call>/i.exec(body.slice(at + fn[0].length));
        const raw = (open ? open[0] : '') + fn[0] + (close ? close[0] : '');
        return { name: fn[1].toLowerCase(), args, raw };
    }
    const attrs = ATTRIBUTE_CALL.exec(body);
    if (attrs) {
        const args: Record<string, string> = {};
        for (const a of attrs[2].matchAll(/([a-z_]+)=(?:"([^"]*)"|'([^']*)')/gi)) {
            args[a[1].toLowerCase()] = keep(a[1].toLowerCase(), a[2] ?? a[3] ?? '');
        }
        return { name: attrs[1].toLowerCase(), args, raw: attrs[0] };
    }
    const wrapped = JSON_WRAPPED.exec(body);
    if (wrapped) {
        const call = jsonCall(wrapped[2]);
        if (call?.name) return { name: call.name.toLowerCase(), args: call.args, raw: wrapped[0] };
    }
    return undefined;
}

/** Gemma's own call syntax, as LM Studio passes it through:
 *
 *     <|tool_call>call:write_file{path:<|"|>a.js<|"|>,content:<|"|>...<|"|>}<tool_call|>
 *
 *  Strings sit between <|"|> marks and may hold commas and braces, so they are
 *  read mark to mark rather than split. It was shown as chat text instead of
 *  run: Gemma 4 "wrote" stats.test.cjs and nothing reached the disk. */
export function parseGemmaCall(body: string): ToolCall | undefined {
    const QUOTE = '<|"|>';
    const start = body.indexOf('<|tool_call>');
    if (start < 0) return undefined;
    const head = /^<\|tool_call>\s*call:([A-Za-z_][\w-]*)\s*\{/.exec(body.slice(start));
    if (!head) return parseGemmaMixed(body.slice(start));
    const args: Record<string, string> = {};
    let i = start + head[0].length;
    while (i < body.length) {
        while (i < body.length && /[\s,]/.test(body[i])) i += 1;
        if (body[i] === '}' || i >= body.length) break;
        const colon = body.indexOf(':', i);
        if (colon < 0) return undefined;
        const key = body.slice(i, colon).trim().toLowerCase();
        i = colon + 1;
        let value: string;
        if (body.startsWith(QUOTE, i)) {
            const end = body.indexOf(QUOTE, i + QUOTE.length);
            if (end < 0) return undefined;           // cut off mid-string
            value = body.slice(i + QUOTE.length, end);
            i = end + QUOTE.length;
        } else {
            let j = i;
            while (j < body.length && body[j] !== ',' && body[j] !== '}') j += 1;
            value = body.slice(i, j).trim();
            i = j;
        }
        if (key) args[key] = keep(key, value);
    }
    const close = body.indexOf('<tool_call|>', i);
    return { name: head[1].toLowerCase(), args, raw: body.slice(start, close >= 0 ? close + '<tool_call|>'.length : i + 1) };
}

/** Gemma 4 through LM Studio also mixes the two spellings:
 *
 *     <|tool_call>call:write_file
 *     <path>stats.cjs</path>
 *     content=`...the file...`
 *     </tool_call>
 *
 *  and for todo, just the list. All three writes of a real run came back as
 *  "unusable" and the task ended with nothing on disk. */
function parseGemmaMixed(body: string): ToolCall | undefined {
    const called = parseGemmaParens(body);
    if (called) return called;
    const head = /^<\|tool_call>\s*call:([A-Za-z_][\w-]*)[ \t]*\n?/.exec(body);
    if (!head) return undefined;
    const name = head[1].toLowerCase();
    const rest = body.slice(head[0].length);
    const closeAt = rest.search(/<\/tool_call>|<tool_call\|>|<\/blockquote>/i);
    const inner = closeAt >= 0 ? rest.slice(0, closeAt) : rest;
    const args: Record<string, string> = {};
    const tag = /<([a-z_]+)>([\s\S]*?)<\/\1>/gi;
    let found = tag.exec(inner);
    while (found) {
        args[found[1].toLowerCase()] = keep(found[1].toLowerCase(), found[2]);
        found = tag.exec(inner);
    }
    const loose = inner.replace(/<([a-z_]+)>[\s\S]*?<\/\1>/gi, '');
    const bare = /(?:^|\n)\s*([a-z_]+)\s*[=:]\s*([\s\S]*)$/i.exec(loose);
    if (bare && (TOOLS[name]?.args || []).includes(bare[1].toLowerCase()) && !(bare[1].toLowerCase() in args)) {
        let value = bare[2].replace(/\s+$/, '');
        const fenced = /^`([\s\S]*)`$/.exec(value);
        if (fenced) value = fenced[1];
        args[bare[1].toLowerCase()] = keep(bare[1].toLowerCase(), value);
    } else if (name === 'todo' && !args.items && loose.trim()) {
        args.items = loose.trim();
    } else if (!Object.keys(args).length && loose.trim() && (TOOLS[name]?.args || []).length === 1) {
        // "call:run_command" and the command on the next line: a tool that
        // takes one thing was given one thing.
        const only = TOOLS[name].args[0];
        args[only] = keep(only, loose.trim().replace(/^`+|`+$/g, ''));
    }
    if (!Object.keys(args).length) return undefined;
    const end = closeAt >= 0 ? head[0].length + closeAt + (rest.slice(closeAt).match(/^<[^>]*>/)?.[0].length || 0) : body.length;
    return { name, args, raw: body.slice(0, end) };
}

/** And a third: a function call, arguments as keywords with quoted,
 *  escaped strings -
 *
 *     <|tool_call>call:write_file(path="stats.cjs", content="line\n...")
 *
 *  The same Gemma wrote this on another day, and the run ended with
 *  "unusable tool calls" three times on a file it had written in full. */
function parseGemmaParens(body: string): ToolCall | undefined {
    const head = /^<\|tool_call>\s*call:([A-Za-z_][\w-]*)\s*\(/.exec(body);
    if (!head) return undefined;
    const args: Record<string, string> = {};
    let i = head[0].length;
    while (i < body.length) {
        while (i < body.length && /[\s,]/.test(body[i])) i += 1;
        if (body[i] === ')' || body[i] === '}' || i >= body.length) break;
        const key = /^([A-Za-z_]\w*)\s*[=:]\s*/.exec(body.slice(i));
        if (!key) return undefined;
        i += key[0].length;
        let value: string;
        const quote = body[i];
        if (body.startsWith('<|"|>', i)) {
            // Gemma's own quote marks, inside the parentheses as well.
            const close = body.indexOf('<|"|>', i + 5);
            if (close < 0) return undefined;
            value = body.slice(i + 5, close);
            i = close + 5;
        } else if (quote === '"' || quote === "'") {
            let j = i + 1;
            while (j < body.length && body[j] !== quote) j += body[j] === '\\' ? 2 : 1;
            if (j >= body.length) return undefined;           // cut off mid-string
            const literal = body.slice(i + 1, j);
            try {
                value = JSON.parse('"' + (quote === "'" ? literal.replace(/\\'/g, "'").replace(/"/g, '\\"') : literal)
                    .replace(/[\u0000-\u001f]/g, (c) => c === '\n' ? '\\n' : c === '\t' ? '\\t' : '') + '"');
            } catch {
                value = literal;
            }
            i = j + 1;
        } else {
            let j = i;
            while (j < body.length && body[j] !== ',' && body[j] !== ')' && body[j] !== '}') j += 1;
            value = body.slice(i, j).trim();
            i = j;
        }
        args[key[1].toLowerCase()] = keep(key[1].toLowerCase(), value);
    }
    // Opened with "(" and closed with either: "(path:...}" came back too.
    if (body[i] !== ')' && body[i] !== '}') return undefined;
    const end = body.indexOf('<tool_call|>', i);
    return { name: head[1].toLowerCase(), args, raw: body.slice(0, end >= 0 ? end + '<tool_call|>'.length : i + 1) };
}

export function parseToolCall(text: string): ToolCall | undefined {
    const body = text || '';
    if (body.startsWith(NATIVE_CALL_PREFIX)) {
        try {
            const value = JSON.parse(body.slice(NATIVE_CALL_PREFIX.length));
            if (typeof value.name !== 'string' || !value.args || typeof value.args !== 'object' || Array.isArray(value.args)) return undefined;
            const args: Record<string, string> = {};
            for (const [key, argument] of Object.entries(value.args)) {
                args[key] = typeof argument === 'string' ? argument : JSON.stringify(argument);
            }
            return { name: value.name.toLowerCase(), args, raw: body };
        } catch { return undefined; }
    }
    const match = TOOL_CALL.exec(body);
    if (match) {
        const args: Record<string, string> = {};
        ARGUMENT.lastIndex = 0;
        let found = ARGUMENT.exec(match[2]);
        while (found) {
            const key = found[1].toLowerCase();
            args[key] = keep(key, found[2]);
            found = ARGUMENT.exec(match[2]);
        }
        /* A bare "content=..." after the tags. Gemma wrote <path>a.js</path>
           and then content= and the file, so the file was lost and the same
           call came back three times. The rest of the call is the value. */
        for (const key of ['content', 'find', 'replace', 'command']) {
            if (args[key] !== undefined) continue;
            const bare = new RegExp(`(?:^|\\n)${key}\\s*[=:]\\s*\\n?([\\s\\S]*)$`, 'i').exec(
                match[2].replace(/<([a-z_]+)>[\s\S]*?<\/\1>/gi, ''));
            if (bare && bare[1].trim()) {
                args[key] = keep(key, bare[1].replace(/\n$/, ''));
                break;
            }
        }
        // Nothing as tags: the arguments may be JSON instead.
        if (!Object.keys(args).length) {
            const json = jsonCall(match[2]);
            if (json) Object.assign(args, json.args);
        }
        return { name: match[1].toLowerCase(), args, raw: match[0] };
    }

    const other = otherShapes(body);
    if (other) {
        return other;
    }

    /* A call written inside a code fence, its "<" dropped:
     *     ```tool_call name="preview">
     *     <target>index.html</target>
     *     ```
     * qwen2.5-coder:7b ended a run like this. Nothing was read, the reply
     * counted as the final answer, and the preview it asked for never opened. */
    /* And in LM Studio the same model dropped the ">" too, and wrote the file
     * straight after its path with no <content> tag:
     *     ```tool_call name="write_file" <path>index.html</path>
     *     <!DOCTYPE html> ...
     *     ```
     * Three files were shown that way and none written. The rest of the
     * fence after the path is the file. */
    const fenced = /```[a-z_]*[ \t]*\n?[ \t]*<?tool[_-]?call\s+name=["']([a-z_]+)["']\s*>?([\s\S]*?)\n?[ \t]*```/i.exec(body);
    if (fenced) {
        const inside = fenced[2].replace(/<\/tool[_-]?call>\s*$/i, '');
        const inner = parseToolCall(`<tool_call name="${fenced[1]}">${inside}</tool_call>`);
        if (inner) {
            if (inner.name === 'write_file' && inner.args.path && inner.args.content === undefined) {
                const file = inside.replace(/^\s*<path>[\s\S]*?<\/path>[ \t]*\n?/i, '');
                if (file.trim()) inner.args.content = file;
            }
            return { ...inner, raw: fenced[0] };
        }
    }

    const gemma = parseGemmaCall(body);
    if (gemma) {
        return gemma;
    }

    const invoked = INVOKE.exec(body);
    if (!invoked) {
        return undefined;
    }

    const args: Record<string, string> = {};
    NAMED_ARGUMENT.lastIndex = 0;
    let named = NAMED_ARGUMENT.exec(invoked[2]);
    while (named) {
        const key = named[1].toLowerCase();
        args[key] = keep(key, named[2]);
        named = NAMED_ARGUMENT.exec(invoked[2]);
    }
    // Some write <path>…</path> inside the invoke instead. Read those too,
    // but never over a <parameter> of the same name, which is the explicit one.
    ARGUMENT.lastIndex = 0;
    let plain = ARGUMENT.exec(invoked[2]);
    while (plain) {
        const key = plain[1].toLowerCase();
        if (key !== 'parameter' && !(key in args)) {
            args[key] = keep(key, plain[2]);
        }
        plain = ARGUMENT.exec(invoked[2]);
    }

    /* The wrapper, if there is one, is part of the call and not part of what
       the model said - otherwise `<dots_function_call>` is left behind on
       screen as the prose before the call. */
    const at = body.indexOf(invoked[0]);
    const before = body.slice(0, at);
    const wrapper = WRAPPER.exec(before.trimEnd());
    let raw = invoked[0];
    if (wrapper) {
        const from = before.trimEnd().length - wrapper[0].length;
        const closing = new RegExp(`^\\s*</${wrapper[1]}>`, 'i')
            .exec(body.slice(at + invoked[0].length));
        raw = body.slice(from, at + invoked[0].length + (closing ? closing[0].length : 0));
    }

    return { name: invoked[1].toLowerCase(), args, raw };
}

/** The fixed part of the system prompt, without the tool list, for the
 *  context meter to count. The same text run() sends. */
export function systemPromptText(choice: Choice, autonomy: 'standard' | 'factory' = 'standard'): string {
    return SYSTEM.replace('%TOOLS%', '') + identify(choice) + (autonomy === 'factory' ? FACTORY_DIRECTIVE : '');
}

export type AgentEvent =
    | { type: 'workspace'; root: string }
    | { type: 'message'; text: string }
    /* Said before every request to the model. Without it the panel sat still
       for the whole wait, which on a slow free model is most of the run. */
    | { type: 'thinking'; step: number }
    | { type: 'note'; text: string }
    | { type: 'tool_call'; name: string; args: Record<string, string>; step: number }
    | { type: 'tool_result'; name: string; result: string; step: number }
    /* The step list, as the model last published it. Sent as its own
       event rather than as a tool result, because the panel replaces
       the list in place instead of adding another copy of it. */
    | { type: 'todo'; items: TodoItem[] }
    | { type: 'refused'; name: string; because: string; step: number }
    | { type: 'done'; steps: number; toolsUsed: string[]; text: string }
    | { type: 'error'; message: string };

/** Asked before anything that changes something, when the mode says to ask. */
export type Approver = (
    call: ToolCall,
    because: string | undefined,
) => Promise<boolean>;

/**
 * What is answering, in its own words.
 *
 * Asked "which model are you using?", the agent said GPT-4. It is not, and it
 * had no way to know - nothing in the prompt told it, so it guessed from what
 * models generally say about themselves. Anyone asking that question is asking
 * because the answer matters to them, and a confident wrong one is worse than
 * no feature at all. It is told now, and repeats what it is told.
 */
export function identify(choice: Choice): string {
    const where = choice.provider
        ? `the ${choice.provider} API`
        : 'Ollama, on this machine';
    return `

You are running as the model "${choice.model}", served by `
        + `${where}. If you are asked which model you are, say exactly that and `
        + `nothing more - do not guess a name from your training.`;
}

export async function plan(task: string, choice: Choice): Promise<string> {
    return complete(
        [
            { role: 'system', content: PLAN_SYSTEM + identify(choice) },
            { role: 'user', content: task },
        ],
        choice,
    );
}

/**
 * A reply that types out a tool result instead of calling the tool.
 *
 * Small models learn the shape of the results they are shown - "Created
 * stats.test.cjs." then "stats.test.cjs: +25 -0" then the diff - and, a few
 * steps in, start writing that shape themselves in place of a call. Nothing
 * runs, no file appears, and because the reply has no tool call in it the loop
 * took it as the final answer and reported "Finished". qwen2.5-coder:7b did
 * exactly this on its third step of a four-file task.
 *
 * Judged against the disk rather than the wording, so a true summary that
 * repeats a real result line is never mistaken for one: it is an imitation
 * only if a file it claims to have made or changed does not exist.
 */
export function imitatedResultPaths(reply: string, root: string): string[] {
    const claimed = new Set<string>();
    for (const match of reply.matchAll(/^\s*[+>]?\s*([^\s:`*]+\.[\w]+): \+\d+ -\d+\s*$/gm)) claimed.add(match[1]);
    for (const match of reply.matchAll(/^\s*(?:Created|Updated|Wrote|Edited) ([^\s`*]+\.[\w]+)\.\s*$/gm)) claimed.add(match[1]);
    const missing: string[] = [];
    for (const name of claimed) {
        try {
            if (!fs.existsSync(path.resolve(root, name))) missing.push(name);
        } catch {
            missing.push(name);
        }
    }
    return missing;
}

/**
 * A reply that shows a file instead of writing it.
 *
 * "Here's the initial content for `stats.cjs`:" and a code block, then the
 * same for the tests - and no call. The loop saw no tool call, printed the
 * code as the answer and reported the task finished, with nothing on disk.
 *
 * Deliberately narrow. The reply has to say it is creating something, has to
 * contain code, and has to name a file that does not exist - so "here is an
 * example of a debounce function" is still an answer, and a summary of files
 * that really were written is not caught.
 */
export function describedButUnwritten(reply: string, root: string): string[] {
    if (!/```/.test(reply)) return [];
    if (!/\b(let'?s (create|write|add|make)|let me (create|write)|i'?ll (create|write|add|make)|creating|here'?s the (initial |full |complete |updated )?(content|code|file) for|create (the|a|an) (file|new file)?)/i.test(reply)) return [];
    const named = new Set<string>();
    for (const match of reply.matchAll(/`([\w./-]+\.[A-Za-z][\w]{0,9})`/g)) named.add(match[1]);
    for (const match of reply.matchAll(/^\s*(?:\/\/|#|<!--)\s*([\w./-]+\.[A-Za-z][\w]{0,9})\s*(?:-->)?\s*$/gm)) named.add(match[1]);
    const missing: string[] = [];
    for (const name of named) {
        if (/^(node|npm|README)$/i.test(name) || /^https?:/i.test(name)) continue;
        try {
            if (!fs.existsSync(path.resolve(root, name))) missing.push(name);
        } catch {
            missing.push(name);
        }
    }
    return missing;
}

const STATIC_SECURITY_RULES: Array<{ rule: string; severity: 'critical' | 'high'; rx: RegExp; note: string }> = [
    { rule: 'arbitrary-execution', severity: 'critical', rx: /\b(?:eval|exec)\s*\(|\bnew\s+Function\s*\(/, note: 'Avoid dynamic code evaluation (eval/exec/new Function).' },
    { rule: 'shell-injection', severity: 'critical', rx: /\bos\.(?:system|popen)\s*\(|subprocess\.\w+\([^)]*shell\s*=\s*True/s, note: 'Avoid shell execution with interpolated input.' },
    { rule: 'sql-injection', severity: 'critical', rx: /(?:execute|executemany)\s*\(\s*f['"]/, note: 'Use parameterized SQL queries instead of f-strings.' },
    { rule: 'unsafe-deserialisation', severity: 'high', rx: /\byaml\.load\s*\((?![^)]*(?:SafeLoader|CSafeLoader))/, note: 'Use yaml.safe_load instead of yaml.load.' },
    { rule: 'hardcoded-secret', severity: 'high', rx: /\b(?:sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{30,})\b/, note: 'Move credentials to environment variables.' },
    { rule: 'xss', severity: 'high', rx: /\.innerHTML\s*=(?!=)/, note: 'Avoid direct innerHTML assignment with untrusted content.' },
];

function scanTouchedSecurity(root: string, relPaths: Set<string>): Array<{ file: string; line: number; rule: string; severity: string; note: string }> {
    const findings: Array<{ file: string; line: number; rule: string; severity: string; note: string }> = [];
    for (const rel of relPaths) {
        if (!rel) continue;
        try {
            const full = path.resolve(root, rel);
            if (!fs.existsSync(full) || fs.statSync(full).size > 250_000) continue;
            const lines = fs.readFileSync(full, 'utf8').split('\n');
            for (const item of STATIC_SECURITY_RULES) {
                for (let idx = 0; idx < lines.length; idx += 1) {
                    if (item.rx.test(lines[idx])) {
                        findings.push({ file: rel, line: idx + 1, rule: item.rule, severity: item.severity, note: item.note });
                        break;
                    }
                }
            }
        } catch {
            /* skip unreadable path */
        }
    }
    return findings;
}

const FACTORY_DIRECTIVE = `

[SOFTWARE FACTORY AUTONOMY MODE]
You are operating in Software Factory mode (extended budget) for end-to-end engineering:
1. Explore first: call list_files, repo_map, glob_files, grep_regex, or read_file (using start_line/end_line for large files) before editing.
2. Track milestones with the todo tool and keep them up to date as you finish each part.
3. Prefer scaffold_project when bootstrapping a new app, use multi_edit for multi-block edits, and write complete production-grade code with real error handling and tests.
4. Always run diagnostics, tests (run_command), or verify_app before finishing to prove your code works.`;

export interface RunOptions {
    autonomy?: 'standard' | 'factory';
    /** Steps for this run, when not the default for its kind (a /swarm agent). */
    maxSteps?: number;
    takeSteering?: () => string[];
    dualModel?: boolean;
    plannerModel?: Choice;
}

export async function* run(
    task: string,
    root: string,
    history: Message[],
    choice: Choice,
    stopped: () => boolean,
    policy: Policy,
    approve: Approver,
    /* Optional, so every existing caller and test keeps working and the agent
       behaves exactly as before when no server is configured. */
    mcp?: McpRegistry,
    /* Pictures attached to this turn. They ride on the first user message and
       nowhere else: repeating them on every step would resend the same
       megabytes for every tool call. */
    images?: { data: string; mime: string }[],
    /* Set only by a delegated run. It gets fewer steps and is told what it
       is, because a sub-agent that ends by asking a follow-up question has
       asked it of a conversation that is already gone. */
    asDelegate = false,
    options?: RunOptions,
): AsyncGenerator<AgentEvent> {
    const preamble = policy.reach === 'read'
        // Told, as well as enforced. Refusing a write the model did not know
        // was forbidden wastes a step; refusing one it was warned about is a
        // backstop rather than the mechanism.
        ? '\n\nYou are in Plan mode. You may read and search, but you cannot change '
          + 'any file or run any command - those tools will refuse. Look at the real '
          + 'code, then say what you would change, in which files, and how you would '
          + 'check it.'
        : '';

    /* Tools from MCP servers are listed alongside the built-in ones, in the
       same shape, so the model has nothing new to learn. They are named
       mcp_<server>_<tool> so two servers offering `search` stay distinct. */
    const extra = mcp?.describe() || '';
    const toolList = extra
        ? `${describeTools()}

From connected MCP servers:
${extra}`
        : describeTools();

    /* What the project itself says. Read here rather than passed in, so it is
       whatever is on disk at the moment the run starts - somebody who corrects
       these instructions because the agent got something wrong expects the
       next run to know, not the next window. */
    const house = readInstructions(root);
    if (house.from.length) {
        yield { type: 'note', text: `Following ${house.from.join(' and ')}` };
    }

    const autonomy = options?.autonomy === 'factory' ? 'factory' : 'standard';

    const messages: Message[] = [
        {
            role: 'system',
            content: SYSTEM.replace('%TOOLS%', toolList) + preamble + identify(choice)
                + (autonomy === 'factory' ? FACTORY_DIRECTIVE : '')
                + (asDelegate ? `

${DELEGATE_SYSTEM}` : '')
                + (house.text ? `\n\n${house.text}` : ''),
        },
        ...history,
        { role: 'user', content: task, images: images?.length ? images : undefined },
    ];

    // What was actually done, so a claim of completion can be checked against
    // it. A small model will write one file and announce it wrote three.
    const performed: string[] = [];
    let windowTokens: number | null = null;   // the model's context, once known
    let keepWhole = 6;                          // messages never shortened; 2 once a request was refused as too large
    const nativeTools: NativeTool[] = Object.entries(TOOLS).map(([name, tool]) => ({
        type: 'function',
        function: { name, description: tool.description, parameters: {
            type: 'object',
            properties: Object.fromEntries(tool.args.map(argument => [argument, { type: 'string' as const }])),
            required: tool.args.filter(argument => !isOptionalArg(name, argument)),
        } },
    }));
    if (choice.provider === 'openrouter') messages[0].content += '\n\nUse the supplied native function tools for built-in actions. Emit one tool call per step. Text tool tags remain available for MCP tools.';

    /* The reach dial, applied where the paths are resolved. Set per run, so
       changing it takes effect on the next question rather than on the next
       window. */
    confineToFolder(policy.reach !== 'full');

    yield { type: 'workspace', root };

    /* A second agent, for the parts whose reading is long and whose answer
       is short. Registered here rather than imported by the tools, because
       the loop already imports the tools and the other direction would be a
       cycle.

       Only the outermost run registers one. A delegate finds no handler,
       is told so, and does the work itself - which is the depth limit, and
       it is enforced here rather than trusted to a sentence in a prompt. */
    const outermost = !asDelegate && !canDelegate();
    if (outermost) {
        /* Named, so it can put itself back.

           It removes the handler for the duration of the delegated run and
           restores it afterwards. Removing it is the depth limit; restoring it
           is what lets the main run delegate a second time. */
        const delegator = async (subTask: string): Promise<string> => {
            /* The depth limit was meant to be "only the outermost run registers
               a handler", and it did not hold: the handler stays registered
               while the sub-agent runs, so a sub-agent calling delegate found
               it and spawned another. Measured before this line existed - a
               sub-agent told to delegate again nested five levels deep and was
               still going when the step budget stopped it, which is exactly the
               runaway described in delegate.ts.

               With no handler registered, delegate answers "there is no second
               agent here, do it yourself", which is what a sub-agent should
               hear. */
            setDelegator(null);
            const collected: AgentEvent[] = [];
            try {
                for await (const event of run(
                    subTask, root, [], choice, stopped,
                    // The same reach: a delegate that could write where its
                    // caller could not would be a way around the mode.
                    { ...policy },
                    approve, mcp,
                    undefined,   // no images: a delegate starts with words only
                    true,        // and knows it is one
                )) {
                    collected.push(event);
                    if (collected.length > 400) { break; }
                }
            } finally {
                setDelegator(delegator);
            }
            return summarise(collected, subTask);
        };
        setDelegator(delegator);
    }

    try {

    const limit = options?.maxSteps || (asDelegate ? DELEGATE_STEPS : (autonomy === 'factory' ? 120 : MAX_STEPS));
    const useDual = Boolean(options?.dualModel) && !asDelegate && policy.reach !== 'read';
    let malformedReplies = 0;
    let nudges = 0;   // "act, do not describe" reminders used
    let verifyNudges = 0;
    let replanCount = 0;
    let consecutiveFailures = 0;
    let editedSinceVerify = false;
    let securityCheckedForEdit = false;
    const filesWritten = new Set<string>();
    let callsTried = 0;     // tool calls the model made, run or not
    let declinedAny = false; // the person said no, or a call was refused
    let checkedAsked = 0;     // times the task's named files were checked before "done"
    let declinedWrite = false; // a file write the person said no to
    let repeats = 0;          // the same failing call, back to back
    let lastSignature = "";
    const recentSignatures: string[] = [];   // the last twelve calls, for cycles
    let previewShown = false;
    let filesChanged = 0;        // successful writes, so a look after one is not a repeat

    if (useDual) {
        try {
            const archPlan = (await complete([
                { role: 'system', content: 'You are the Principal Architect. Produce a concise file-by-file architecture, edge cases, and verification plan before coding starts. Do not call tools.' },
                { role: 'user', content: task },
            ], options?.plannerModel || choice)).trim();
            if (archPlan) {
                yield { type: 'note', text: `Architect plan ready:\n${archPlan.slice(0, 1200)}` };
                messages.push({ role: 'user', content: `[ARCHITECT PLAN — follow this architecture and verify edge cases]\n${archPlan.slice(0, 3000)}` });
            }
        } catch {
            /* non-fatal: executor proceeds directly */
        }
    }

    for (let step = 1; step <= limit; step += 1) {
        if (stopped()) {
            return;
        }

        const steering = options?.takeSteering?.() || [];
        if (steering.length) {
            yield { type: 'note', text: `Steered live: ${steering.join(' · ')}` };
            messages.push({
                role: 'user',
                content: steering.map((s) => `THE PERSON SAID WHILE YOU WORKED (follow it from now on): ${s}`).join('\n'),
            });
        }

        yield { type: 'thinking', step };

        let reply: string;
        try {
            if (windowTokens === null) {
                windowTokens = (await contextWindow(choice)) ?? 0;
                if (windowTokens) choice = { ...choice, maxTokens: Math.min(4096, Math.floor(windowTokens / 3)) };
            }
            // Kept inside the model's window: LM Studio ran Gemma at 8K, and
            // a few steps in the reply had no room ("ran out of room").
            fitToWindow(messages, windowTokens ? windowTokens - (choice.maxTokens || 4096) - 300 : 60000, keepWhole);
            try {
                reply = await complete(messages, choice, nativeTools);
            } catch (error) {
                /* Groq's free tier caps one request at its per-minute limit
                   ("TPM: Limit 8000, Requested 8139"), reply room included.
                   The web-app task stopped on that halfway. Shrink what is
                   sent - older output first - and the reply room, and ask
                   once more. */
                const size = /Limit (\d+), Requested (\d+)/i.exec((error as Error).message);
                if (!size) throw error;
                const limit = Number(size[1]);
                const room = Math.max(1024, Math.min(choice.maxTokens || 4096, Math.floor(limit / 3)));
                choice = { ...choice, maxTokens: room };
                windowTokens = limit;
                keepWhole = 2;
                // Only the latest exchange is kept whole this time: the steps
                // before it were whole files, written and already on disk.
                fitToWindow(messages, limit - room - 1200, keepWhole);
                let fitted: string | undefined;
                for (let tries = 0; fitted === undefined; tries += 1) {
                    try {
                        fitted = await complete(messages, choice, nativeTools);
                    } catch (again) {
                        const still = /Limit (\d+), Requested (\d+)/i.exec((again as Error).message);
                        if (!still || tries >= 4) {
                            if (!still) throw again;
                            throw new Error(`This step is larger than ${choice.provider}'s per-minute limit for ${choice.model} (${still[1]} tokens a request, on its free tier): the file being worked on no longer fits beside the instructions. Files written so far are kept. Carry on with a provider that allows more, such as Gemini or OpenRouter, or a paid ${choice.provider} tier.`);
                        }
                        // Still over: the difference comes out of the reply
                        // room while that leaves enough to write with, then
                        // out of the newest output as well.
                        const over = Number(still[2]) - Number(still[1]) + 400;
                        const smaller = (choice.maxTokens || room) - over;
                        if (smaller >= 1536) {
                            choice = { ...choice, maxTokens: smaller };
                        } else {
                            keepWhole = 1;
                            fitToWindow(messages, Number(still[1]) - (choice.maxTokens || room) - 1200 - over, keepWhole);
                        }
                    }
                }
                reply = fitted;
            }
        } catch (error) {
            yield { type: 'error', message: (error as Error).message };
            return;
        }

        if (stopped()) {
            return;
        }

        let call = parseToolCall(reply);
        if (call) call.args = normalizeArgs(call.name, call.args);
        if (call) fillContentFromFence(call, reply);

        /* A call that was cut off may be read, but must not be run if it
           writes.

           The parser now accepts a call whose closing tag never arrived,
           because a model that stops one tag short should not cost the whole
           run. For read_file that is harmless - the path is already there.
           For write_file it is not: the content is exactly the part that got
           cut off, and running it would put half a file on disk and report
           success. So a truncated call that changes something is treated as
           no call at all, and asked for again. */
        if (call && looksTruncated(reply) && changesThings(call.name)
                && !endsOnClosedArgument(reply, call.name, call.args)) {
            call = undefined;
        }

        if (!call) {
            /* Cut off mid-call. Ask for it again rather than printing the
               half-written tag and stopping - the person did not ask for XML,
               and the work was not finished. */
            /* Either it stopped mid-call, or it called in a spelling that
               could not be read. Both look the same from here and both have
               the same answer: show what it said in words, keep the XML off
               the screen, and ask for the call again in the one form this
               understands. What must never happen is the tag itself being
               printed as though it were the reply. */
            if (looksTruncated(reply) || callStarts(reply) >= 0) {
                malformedReplies += 1;
                if (malformedReplies >= 3) {
                    yield { type: 'error', message: 'The model returned unusable tool calls three times in a row. The task is incomplete. Try a different coding model; files already written are preserved.' };
                    return;
                }
                const said = proseBefore(reply);
                if (said) yield { type: 'message', text: said };
                yield {
                    type: 'note',
                    text: 'That tool call did not arrive in a form it could run. Asking again.',
                };
                messages.push({ role: 'assistant', content: reply });
                messages.push({
                    role: 'user',
                    content: 'That tool call could not be run - it was either cut off or '
                        + 'written in another format. Send exactly one call, in this form '
                        + 'and no other, with nothing after it:\n\n'
                        + '<tool_call name="read_file">\n<path>src/main.py</path>\n'
                        + '</tool_call>',
                });
                continue;
            }
            // Only where writing is allowed: in read-only (Plan) a reply that
            // shows the code is exactly the right answer.
            const imitated = policy.reach === 'read' ? [] : [...new Set([
                ...imitatedResultPaths(reply, root),
                ...describedButUnwritten(reply, root),
            ])];
            if (imitated.length) {
                malformedReplies += 1;
                if (malformedReplies >= 3) {
                    yield { type: 'error', message: `The model kept describing changes instead of making them - ${imitated.join(', ')} ${imitated.length === 1 ? 'was' : 'were'} never written. The task is incomplete. Try a stronger coding model; files already written are preserved.` };
                    return;
                }
                const said = proseBefore(reply.split(/^\s*(?:Created|Updated|Wrote|Edited) /m)[0]);
                if (said) yield { type: 'message', text: said };
                yield {
                    type: 'note',
                    text: `That reply showed ${imitated.join(', ')} but did not write ${imitated.length === 1 ? 'it' : 'them'} - no tool ran. Asking for the real call.`,
                };
                messages.push({ role: 'assistant', content: reply });
                messages.push({
                    role: 'user',
                    content: `Nothing was written: ${imitated.join(', ')} does not exist. Showing code or `
                        + 'describing a result does not create a file - only calling write_file does, and '
                        + 'results come from the tool, never from you. Write the first file now - one call, '
                        + 'in this form, with nothing after it:\n\n'
                        + `<tool_call name="write_file">\n<path>${imitated[0]}</path>\n<content>...the whole file...</content>\n</tool_call>`,
                });
                continue;
            }
            /* Words about the work instead of the work. A small local model
               answered "Let's start by inspecting the folder. What files are
               present?" - no tool call - and the run ended there as finished,
               with nothing built. When nothing has been done yet, or the reply
               only says what it is about to do, it is asked to act (twice at
               most; then it is taken as the answer). */
            const announces = /^\s*(let'?s|let me|i('| wi)ll|i am going to|first,|next,|now,? i|i need to|to (do|start) this)\b/i.test(reply)
                || /\?\s*$/.test(reply.trim());
            // Not after a refusal or a "no" from the person: then stopping is right.
            // And only when work was asked for: "Hi" was answered "Hello! How
            // can I assist you today?", pushed to act anyway, and the model
            // listed the project 24 times until the step limit.
            if (policy.reach !== 'read' && nudges < 2 && asksForWork(task) && (callsTried === 0 || announces) && !declinedAny) {
                nudges += 1;
                const said = proseBefore(reply);
                if (said) yield { type: 'message', text: said };
                messages.push({ role: 'assistant', content: reply });
                messages.push({
                    role: 'user',
                    content: 'Do not describe or ask - act. Nothing has run yet. Call the tool for the next '
                        + 'step now (list_files to look, write_file to create, run_command to test), one call '
                        + 'in this form with nothing after it:\n\n'
                        + '<tool_call name="list_files">\n<path>.</path>\n</tool_call>\n\n'
                        + 'Reply without a tool call only when the whole task is done and checked.',
                });
                continue;
            }
            /* Files the task named that are not there. Asked for stats.cjs, its
               tests and a README.md, a model wrote the first two, ran them and
               said it was finished - with no README. Checked against the disk
               once before "done" is accepted. */
            /* Twice, not once, and a declined command does not excuse a
               missing file - only a declined write does. A Notes app came
               back "finished" with no index.html: one check had been spent
               on "Node.js" (a runtime, not a file) and a declined mkdir had
               switched the check off. */
            if (policy.reach !== 'read' && checkedAsked < 2 && !declinedWrite) {
                checkedAsked += 1;
                const missing = namedFiles(task).filter((name) => {
                    try { return !fs.existsSync(path.join(root, name)); } catch { return false; }
                });
                if (missing.length) {
                    const said = proseBefore(reply);
                    if (said) yield { type: 'message', text: said };
                    yield { type: 'note', text: `The task asked for ${missing.join(', ')}, which ${missing.length === 1 ? 'does' : 'do'} not exist yet - asking the model to finish.` };
                    messages.push({ role: 'assistant', content: reply });
                    messages.push({ role: 'user', content: `Not finished: the task asked for ${missing.join(', ')}, and ${missing.length === 1 ? 'it does' : 'they do'} not exist. Create ${missing.length === 1 ? 'it' : 'them'} now with write_file, then check and summarise.` });
                    continue;
                }
            }
            if (autonomy === 'factory' && policy.reach !== 'read' && filesWritten.size && !securityCheckedForEdit) {
                securityCheckedForEdit = true;
                const sec = scanTouchedSecurity(root, filesWritten);
                const crit = sec.filter((s) => s.severity === 'critical');
                yield {
                    type: 'note',
                    text: crit.length
                        ? `Security review flagged ${crit.length} critical issue(s) (${crit.map((c) => `${c.file}:${c.line} ${c.rule}`).slice(0, 4).join(', ')}).`
                        : `Security review passed on ${filesWritten.size} modified file(s).`,
                };
                if (crit.length && verifyNudges < 2 && !declinedAny) {
                    verifyNudges += 1;
                    messages.push({ role: 'assistant', content: reply });
                    messages.push({
                        role: 'user',
                        content: `Security review flagged critical issue(s):\n${crit.map((c) => `- ${c.file}:${c.line} [${c.rule}]: ${c.note}`).join('\n')}\nFix them, then run diagnostics and tests.`,
                    });
                    continue;
                }
            }
            if (autonomy === 'factory' && policy.reach !== 'read' && editedSinceVerify && verifyNudges < 2 && !declinedAny) {
                verifyNudges += 1;
                messages.push({ role: 'assistant', content: reply });
                messages.push({
                    role: 'user',
                    content: 'Before finishing in Software Factory mode, run diagnostics and tests (run_command or verify_app) to verify your latest changes pass cleanly.',
                });
                continue;
            }
            yield { type: 'message', text: reply };
            yield { type: 'done', steps: step, toolsUsed: performed, text: reply };
            return;
        }

        malformedReplies = 0;
        // The successful-call path used to bypass proseBefore, leaking the
        // enclosing <tool_calls> tag even though malformed calls were clean.
        const spoken = proseBefore(reply);
        if (spoken) {
            yield { type: 'message', text: spoken };
        }

        callsTried += 1;
        yield { type: 'tool_call', name: call.name, args: call.args, step };

        // The mode is applied here, where the tool would run, rather than left
        // to the model to respect.
        const decision = decide(policy, call.name, call.args);
        let result: string;
        let prepared: PreparedChange | undefined;
        let preparationError: string | undefined;
        if (decision.act !== 'refuse' && ['write_file', 'edit_file', 'multi_edit'].includes(call.name)) {
            try {
                prepared = prepareFileChange(call.name, call.args, root);
                call.preview = prepared.preview;
                yield { type: 'note', text: `Proposed edit:\n${prepared.preview}` };
            } catch (error) {
                preparationError = `${call.name} failed: ${(error as Error).message}`;
            }
        }

        if (preparationError) {
            result = preparationError;
            yield { type: 'tool_result', name: call.name, result, step };
        } else if (decision.act === 'refuse') {
            yield { type: 'refused', name: call.name, because: decision.because, step };
            declinedAny = true;
            if (['write_file', 'edit_file', 'multi_edit', 'scaffold_project'].includes(call.name)) declinedWrite = true;
            result = decision.because;
        } else if (decision.act === 'ask' && !(await approve(call, decision.because))) {
            const declined = 'The person declined that. Do not repeat it - either '
                + 'do the work another way, or stop and say what you would have done.';
            yield { type: 'refused', name: call.name, because: 'You said no.', step };
            declinedAny = true;
            if (['write_file', 'edit_file', 'multi_edit', 'scaffold_project'].includes(call.name)) declinedWrite = true;
            result = declined;
        } else {
            if (stopped()) {
                return;
            }
            try {
                result = prepared ? applyFileChange(prepared, root)
                    : mcp?.has(call.name) ? await mcp.call(call.name, call.args)
                    : await execute(call.name, call.args, root);
            } catch (error) {
                result = `${call.name} failed: ${(error as Error).message}`;
            }
            // The first page written in a run opens beside the editor on its own,
            // the way Claude Code and Codex show what they are building. It then
            // reloads itself on every later write, so nothing more is asked of
            // the model - it only has to keep working.
            if (!previewShown && call.name === 'write_file' && /\.html?$/i.test(String(call.args.path || ''))
                    && !String(result).includes('failed')) {
                previewShown = true;
                try {
                    result = `${result}\n${await showPreview(root, String(call.args.path))}`;
                } catch {
                    /* a preview that cannot open never fails the write */
                }
            }
            performed.push(call.name);
            // A click or a keypress changes the page as much as a write
            // changes the file: Gemini clicked 7, x, 8, = between checks.
            if (/^(write_file|edit_file|multi_edit|scaffold_project|browser_click|browser_type|browser_key)$/.test(call.name)
                    && !/^[a-z_]+ failed:/.test(String(result))) {
                filesChanged += 1;
            }
            if (/^(write_file|edit_file|multi_edit|scaffold_project)$/.test(call.name)
                    && !/^[a-z_]+ failed:/.test(String(result))) {
                editedSinceVerify = true;
                securityCheckedForEdit = false;
                if (call.args.path && call.name !== 'scaffold_project') filesWritten.add(String(call.args.path));
            } else if (/^(diagnostics|verify_app|run_command|browser_check)$/.test(call.name)) {
                editedSinceVerify = false;
            }
            if (call.name === 'todo') {
                // The list itself, for the panel to draw in place. The result
                // still goes to the model in the normal way below.
                const items = parseTodo(call.args.items);
                if (items.length) {
                    yield { type: 'todo', items };
                }
            }
            yield { type: 'tool_result', name: call.name, result, step };
        }

        /* The same failing call again. A small model sent one edit_file ten
           times - identical, failing identically ("appears 2 times") - until
           the step limit ended the run. Twice: it is told to change approach.
           Three times: the run stops and says why, instead of burning steps. */
        /* Looking again after a file changed is checking the change, not
           looping: LM Studio's qwen opened the page, wrote the missing CSS,
           opened it again, wrote the JS, opened it again - and was stopped
           for "the same open_browser three times". Calls that only look are
           counted as repeats only when nothing was written in between. */
        const looks = !changesThings(call.name) || /^(open_browser|browser_check|browser_reload|preview)$/.test(call.name);
        const signature = `${call.name}\u0000${JSON.stringify(call.args)}\u0000${String(result)}${looks ? `\u0000${filesChanged}` : ''}`;
        // The words of a failure, not the word "error" anywhere: "No errors,
        // no failed requests" from browser_check was counted as a failure.
        const failed = /(^|\n)[a-z_]+ failed:|(^|\n)error\b|not found|appears \d+ times|could not|does not exist|^exit code [1-9]/i
            .test(String(result).replace(/no errors[^\n]*/gi, ''));
        consecutiveFailures = failed ? consecutiveFailures + 1 : 0;
        // Any identical call with an identical result, not only a failing one:
        // list_files ran 24 times in a row with the same answer each time.
        // And not only back to back: a model cycled open_browser,
        // open_browser, read_file, write_file (unchanged) for twenty steps,
        // so no two neighbours matched. Counted over the last twelve calls.
        recentSignatures.push(signature);
        if (recentSignatures.length > 12) recentSignatures.shift();
        repeats = recentSignatures.filter((s) => s === signature).length - 1;
        lastSignature = signature;
        // A write's diff is for the person; the model wrote the file and needs
        // only to know it landed. Echoing a 250-line file back doubled every
        // later request, and Groq refused one as too large (HTTP 413).
        let told = String(result);
        if (call.name === 'write_file' || call.name === 'edit_file' || call.name === 'multi_edit') {
            const lines = told.split('\n');
            if (lines.length > 42) {
                told = lines.slice(0, 40).join('\n') + `\n...(${lines.length - 40} more diff lines shown to the person, not repeated here)`;
            }
        }
        let feedback = `Result of ${call.name}:\n${told}`;
        /* Code in the message, and a different tool called. qwen2.5-coder in
           LM Studio showed the whole index.html in a fence and called preview
           on it, three times; the file was never written because the check
           above only looks at replies with no call in them. */
        /* "404 for http://127.0.0.1:62075/app.js", read by a 7B model as a
           broken script tag: it edited index.html to the same text three
           times. The file was simply never written. Said in those words. */
        if (/^browser_(check|reload)$|^open_browser$/.test(call.name) && policy.reach !== 'read') {
            const absent = [...String(result).matchAll(/404 for https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/([^\s?#]+)/g)]
                .map((m) => decodeURIComponent(m[1]))
                .filter((file, i, all) => all.indexOf(file) === i && !fs.existsSync(path.resolve(root, file)));
            if (absent.length) {
                feedback += `\n\nThe page asks for ${absent.join(', ')}, which ${absent.length === 1 ? 'does' : 'do'} not exist in the workspace. `
                    + `Nothing is wrong with the tag that loads ${absent.length === 1 ? 'it' : 'them'}: create ${absent[0]} with write_file.`;
            }
        }
        if (call.name !== 'write_file' && call.name !== 'edit_file' && policy.reach !== 'read') {
            const unwritten = describedButUnwritten(reply, root);
            if (unwritten.length) {
                feedback += `\n\nNote: your message showed code for ${unwritten.join(', ')}, but that was not saved - `
                    + 'showing code does not create a file. Call write_file for '
                    + `${unwritten[0]} now, with the whole file as content.`;
            }
        }
        if (repeats === 1) {
            feedback += failed
                ? '\n\nYou sent exactly this call before and it failed the same way. Do not repeat it. '
                    + 'Change approach: read_file the file first to see its current text, then either edit a '
                    + 'unique, larger block, or write_file the whole corrected file.'
                : '\n\nYou already ran exactly this and got exactly this result. Do not run it again: use it, '
                    + 'take the next step, or - if the task is done or was only a question - reply to the '
                    + 'person with no tool call.';
        } else if (repeats >= 2) {
            yield { type: 'error', message: failed
                ? `The model repeated the same failing ${call.name} three times (${String(result).slice(0, 160)}). Stopped so it does not loop; files written so far are kept. A stronger model usually gets past this.`
                : `The model ran the same ${call.name} three times with the same result. Stopped so it does not loop; nothing was lost. A stronger model usually gets past this.` };
            return;
        }

        if ((autonomy === 'factory' || useDual) && consecutiveFailures >= 2 && replanCount < 2) {
            replanCount += 1;
            consecutiveFailures = 0;
            try {
                const revised = (await complete([
                    { role: 'system', content: 'You are the Principal Planner reviewing two consecutive failures. Identify the root cause and propose a concrete recovery strategy without calling tools.' },
                    { role: 'user', content: `Task: ${task}\n\nLatest failure:\n${String(result).slice(0, 2000)}` },
                ], options?.plannerModel || choice)).trim();
                if (revised) {
                    yield { type: 'note', text: `Planner hand-back #${replanCount}:\n${revised.slice(0, 900)}` };
                    feedback += `\n\n[PLANNER HAND-BACK REVIEW #${replanCount} — follow this revised approach]\n${revised.slice(0, 2000)}`;
                }
            } catch {
                /* proceed with raw feedback */
            }
        }

        // The arrow back. Without these two lines this is 1.5.0 again.
        messages.push({ role: 'assistant', content: reply });
        messages.push({ role: 'user', content: feedback });
    }

    yield {
        type: 'error',
        message: `Stopped after ${limit} steps without finishing. The work so far has been done; ask again to carry on.`,
    };

    } finally {
        /* However this ended - finished, stopped, thrown, or abandoned
           part-way because the caller stopped consuming the generator - the
           handler goes. Left registered, the next run would find one already
           there, believe itself to be a delegate, and quietly lose the
           ability to delegate for the rest of the session. */
        if (outermost) { setDelegator(null); }
    }
}

/** Whether a tool changes anything, for callers that treat those differently. */
export const changesThings = (name: string): boolean => Boolean(TOOLS[name]?.changes);
