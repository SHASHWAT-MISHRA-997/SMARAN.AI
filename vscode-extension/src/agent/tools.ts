/**
 * What the agent can do, inside the folder you have open and nowhere else.
 *
 * These are the same seven tools the desktop app has, written again here so
 * that the extension needs nothing else installed. That duplication is a real
 * cost and worth naming: the app's copy is in backend/app/agent/tools.py, and
 * a change to one is a change to both. It is the price of the extension
 * working on a machine that has only VS Code on it, which is the point.
 *
 * The boundary is the folder. Every path is resolved first and then checked to
 * still be inside the root - that order matters, because `root/link/../../etc`
 * looks perfectly fine as text and is not fine at all once resolved.
 */

import { delegate } from './delegate';
import { unified } from './diff';
import * as browser from './browser';
import { showPreview } from './preview';
import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/** Long enough to work with, short enough that one file cannot fill the context. */
const MAX_OUTPUT = 12000;

/** Reading a file into a prompt has to stop somewhere. */
const MAX_READ_BYTES = 400_000;

/** Large, generated, and never what somebody means by "my project". */
const SKIP = new Set([
    '.git', '.hg', '.svn', 'node_modules', '__pycache__', '.venv', 'venv',
    'env', 'dist', 'build', '.next', '.nuxt', 'target', '.gradle', '.idea',
    '.mypy_cache', '.pytest_cache', '.ruff_cache', '.tox', 'site-packages',
    '.terraform', 'vendor', 'Pods', '.cache', 'out',
]);

export class ToolError extends Error {}

function clip(text: string, limit = MAX_OUTPUT): string {
    if (text.length <= limit) {
        return text;
    }
    return `${text.slice(0, limit)}\n… (${text.length - limit} more characters not shown)`;
}

/**
 * A path inside the open folder - or anywhere, when reach says so.
 *
 * The check resolves symlinks first, so a link pointing out of the project is
 * refused for where it lands rather than allowed for where it sits. When reach
 * is set to Anywhere the check is skipped, which is what that setting means;
 * the path is still resolved, so what runs is a real absolute path and not
 * whatever relative string the model happened to write.
 */
let confined = true;

/** Set once per run, from the reach dial. */
export function confineToFolder(on: boolean): void {
    confined = on;
}

function resolveInside(root: string, relative: string): string {
    const candidate = path.resolve(root, relative || '.');
    if (!confined) {
        return candidate;
    }

    const realRoot = fs.realpathSync(root);
    let ancestor = candidate;
    const missing: string[] = [];
    // Resolve the nearest existing ancestor. A new nested directory under an
    // outward junction previously bypassed the check when realpath threw.
    while (!fs.existsSync(ancestor)) {
        if (fs.lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink()) {
            throw new ToolError(`${relative} contains a broken symbolic link.`);
        }
        missing.unshift(path.basename(ancestor));
        const parent = path.dirname(ancestor);
        if (parent === ancestor) throw new ToolError(`Cannot resolve ${relative}.`);
        ancestor = parent;
    }
    const real = path.join(fs.realpathSync(ancestor), ...missing);
    const fromRoot = path.relative(realRoot, real);
    if (fromRoot === '..' || fromRoot.startsWith('..' + path.sep) || path.isAbsolute(fromRoot)) {
        throw new ToolError(
            `${relative} is outside the open folder. Only files under ${root} can be read or changed.`,
        );
    }
    return real;
}

function walk(root: string, under: string): string[] {
    const found: string[] = [];
    const visit = (dir: string) => {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.isDirectory() && SKIP.has(entry.name)) {
                continue;
            }
            const full = path.join(dir, entry.name);
            const shown = path.relative(root, full).split(path.sep).join('/');
            if (entry.isDirectory()) {
                found.push(`${shown}/`);
                if (found.length < 2000) {
                    visit(full);
                }
            } else {
                found.push(shown);
            }
        }
    };
    visit(under);
    return found;
}

export const TOOLS: Record<string, { args: string[]; description: string; changes: boolean }> = {
    list_files: { args: ['path'], description: 'List files in the project. path is optional.', changes: false },
    read_file: { args: ['path'], description: 'Read a file. Returns it with line numbers.', changes: false },
    write_file: { args: ['path', 'content'], description: 'Create or completely replace a file.', changes: true },
    edit_file: {
        args: ['path', 'find', 'replace', 'replace_all'],
        description: 'Replace an exact piece of text in a file. The text must appear exactly once, unless replace_all is "true" - then every occurrence is replaced (for renaming something used in many places).',
        changes: true,
    },
    search: { args: ['query'], description: 'Find which files contain a piece of text.', changes: false },
    run_command: { args: ['command'], description: 'Run a shell command in the project and read its output.', changes: true },
    git: { args: ['subcommand'], description: 'Run a git command, for example: status, add -A, commit -m "...", push.', changes: true },
    /* Eyes.
     *
     * Without these the agent could build a page and never learn whether
     * it works: it wrote the code, said it was done, and the person
     * opened it themselves and found it broken. The loop that the agents
     * this one is compared to actually run is open it, look, fix, look
     * again - and there was nothing here to look with.
     *
     * Reading only. Clicking and typing are a larger surface and can be
     * added once reading has earned its place. */
    open_browser: {
        args: ['url'],
        description: 'Open a page in a real browser window and watch it. For a plain HTML page, pass its file name (index.html) and it is opened from disk - no server needed. For an app with a dev server, start the server with run_command first, then pass its address (localhost:3000).',
        changes: false,
    },
    browser_check: {
        args: [],
        description: 'Report what the open page says: uncaught errors, console errors and warnings, requests that failed, and the text it rendered. This is how you find out whether your change worked.',
        changes: false,
    },
    /* A second agent for the reading-heavy parts. See delegate.ts: the
     * reason is the context window, not cleverness. */
    delegate: {
        args: ['task'],
        description: 'Hand one self-contained question to a second agent that starts fresh, does its own reading, and replies with the answer. Use it when finding something out would mean reading many files - "which file decides the login redirect, and what does it check" - so those files do not fill this conversation. It knows nothing about what you are doing, so say everything it needs. It cannot delegate again.',
        changes: false,
    },
    browser_click: {
        args: ['text'],
        description: 'Click something by the words on it - the label a person would read, for example "Save" or "Sign in". Not a CSS selector. If more than one thing matches it clicks nothing and tells you what it saw.',
        changes: true,
    },
    browser_key: {
        args: ['keys', 'times'],
        description: 'Press keys on the open page, as a person would - for games, shortcuts and menus. keys: ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Enter, Space, Escape or a letter; several separated by spaces. times: how many rounds (default 1).',
        changes: true,
    },
    browser_type: {
        args: ['into', 'text', 'enter'],
        description: 'Type into a field, found by its label or placeholder. Replaces whatever is already in it. Set enter to yes to press Enter afterwards.',
        changes: true,
    },
    preview: {
        args: ['target'],
        description: 'Show a live preview beside the editor so the person can watch the page as you build it. target is an HTML file in the workspace (index.html) or a local dev server address (localhost:5173). It reloads by itself whenever files change. Open it as soon as there is a page to see.',
        changes: false,
    },
    browser_reload: {
        args: [],
        description: 'Reload the open page and report it again. Use this after editing a file, to see whether the problem is gone.',
        changes: false,
    },
    browser_scroll: {
        args: ['direction'],
        description: 'Scroll the open page "down" (default) or "up" and report what is in view.',
        changes: false,
    },
    /* The step list, published by the model and kept on screen.
     *
     * A long run was a scrolling column of tool calls: every step visible, the
     * shape of the work not. Watching it, you could not tell whether the agent
     * was on its second step of five or its fifth of five, or whether it had
     * quietly dropped the half of the task you cared about.
     *
     * Antigravity calls this a Task List and writes it before any code;
     * Claude Code keeps a todo list through the run. Same idea both times, and
     * the value is the same: the plan is stated where it can be checked
     * against what actually happens.
     *
     * It changes nothing on disk, so it is never gated by a mode. */
    todo: {
        args: ['items'],
        description: 'Publish or update your step list. items is one step per line, each '
            + 'starting with [ ] for not done, [~] for in progress, or [x] for done. '
            + 'Send the whole list every time, not just what changed. Use it at the '
            + 'start of anything with more than two steps, and again as each one is done.',
        changes: false,
    },
};

/** One published step. */
export interface TodoItem {
    state: 'todo' | 'doing' | 'done';
    text: string;
}

/**
 * Read the model's step list.
 *
 * Deliberately forgiving about the marker: models write `[ ]`, `[]`, `- [ ]`,
 * `1. [x]`, and a bullet with no box at all. A list that renders as nothing
 * because a dash was missing would be worse than no list, so anything with
 * text on the line becomes an item, and only the marker decides its state.
 */
export function parseTodo(text: string): TodoItem[] {
    const items: TodoItem[] = [];
    for (const line of String(text || '').split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const marked = /^(?:[-*]\s*|\d+[.)]\s*)?\[([ x~*-]?)\]\s*(.+)$/i.exec(trimmed);
        if (marked) {
            const mark = marked[1].toLowerCase();
            items.push({
                state: mark === 'x' ? 'done' : (mark === '~' || mark === '*') ? 'doing' : 'todo',
                text: marked[2].trim(),
            });
            continue;
        }
        const bare = /^(?:[-*]\s+|\d+[.)]\s+)(.+)$/.exec(trimmed);
        if (bare) {
            items.push({ state: 'todo', text: bare[1].trim() });
        }
    }
    return items;
}

export function describeTools(): string {
    return Object.entries(TOOLS)
        .map(([name, tool]) => `- ${name}(${tool.args.join(', ')}): ${tool.description}`)
        .join('\n');
}

function listFiles(root: string, args: Record<string, string>): string {
    const under = args.path ? resolveInside(root, args.path) : root;
    if (!fs.existsSync(under)) {
        return `There is nothing at ${args.path}.`;
    }
    const entries = walk(root, under);
    return entries.length ? clip(entries.join('\n')) : `Nothing found under ${args.path || '.'}.`;
}

function readFile(root: string, args: Record<string, string>): string {
    const target = resolveInside(root, args.path);
    if (!fs.existsSync(target)) {
        return `${args.path} does not exist.`;
    }
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
        return `${args.path} is a folder, not a file.`;
    }
    if (stat.size > MAX_READ_BYTES) {
        return `${args.path} is ${(stat.size / 1e6).toFixed(1)} MB, past the ${(MAX_READ_BYTES / 1e6).toFixed(1)} MB limit for reading.`;
    }
    const text = fs.readFileSync(target, 'utf8');
    if (!text) {
        return '(the file is empty)';
    }
    const numbered = text
        .split('\n')
        .map((line, index) => `${String(index + 1).padStart(5)}  ${line}`)
        .join('\n');
    return clip(numbered);
}

/* Every change, with what was there before it.
 *
 * Two reasons, and the second is the one that matters. A diff needs the old
 * text to compare against, and an agent that edits a file has destroyed the
 * only copy of it unless something kept one. Without this, "put that back"
 * had no answer except the version control the project may not have.
 *
 * Bounded, because a long run rewriting a large file would otherwise hold
 * every version of it in memory at once. The oldest is dropped first, which
 * is also the one least likely to be wanted.
 */
interface Recorded {
    path: string;
    before: string;
    after: string;
    existed: boolean;
    at: number;
}

const MAX_REMEMBERED = 40;
const history: Recorded[] = [];

function record(entry: Recorded): void {
    history.push(entry);
    if (history.length > MAX_REMEMBERED) history.shift();
}

/** The changes made so far, newest last. */
export function changes(): ReadonlyArray<Recorded> {
    return history;
}

/**
 * Put the most recent change back, and say what was undone.
 *
 * It refuses when the file has moved on since - somebody may have edited it
 * by hand, and silently throwing that away to restore an older version is
 * worse than the change being undone.
 */
export function undoLast(root: string): string {
    const last = history[history.length - 1];
    if (!last) { return "Nothing has been changed yet, so there is nothing to undo."; }

    const target = resolveInside(root, last.path);
    const now = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
    if (now !== last.after) {
        return last.path + " has changed since the agent wrote it, so it was left "
            + "alone rather than overwriting whatever that was.";
    }

    if (!last.existed) {
        if (now !== null) fs.unlinkSync(target);
        history.pop();
        return "Removed " + last.path + ", which the agent had created.";
    }
    fs.writeFileSync(target, last.before, "utf8");
    history.pop();
    return "Put " + last.path + " back as it was.";
}

export interface PreparedChange {
    target: string;
    label: string;
    before: string;
    after: string;
    existed: boolean;
    preview: string;
}

/**
 * The file a model meant, without the Markdown it wrapped it in.
 *
 * Models trained on chat answer "write this file" the way they answer a
 * question: a blank line, ```javascript, the code, ```. That went to disk
 * verbatim, so stats.cjs began with a fence and could not even be loaded -
 * and the result shown back to the model looked like success.
 *
 * Only a fence around the whole content is removed, only when nothing inside
 * it opens another, and never in a Markdown file, where a fenced block can be
 * exactly what was wanted.
 */
export function unwrapFence(content: string, filePath: string): string {
    /* Gemini wrapped a whole index.html as <![CDATA[ ... ]]> - the XML way
       to quote markup inside a tag - and the wrapper was saved with it, so
       the page began with "<![CDATA[". Only a wrapper round the entire
       content is removed; CDATA inside an XML or SVG file is left alone. */
    const cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(content);
    if (cdata && !/\.(xml|svg|xsl|xslt|rss|atom)$/i.test(filePath)) content = cdata[1].replace(/^\r?\n/, '');
    if (/\.(md|markdown|mdx)$/i.test(filePath)) return content;
    const lines = content.split(/\r?\n/);
    let first = 0;
    let last = lines.length - 1;
    while (first <= last && !lines[first].trim()) first += 1;
    while (last >= first && !lines[last].trim()) last -= 1;
    if (last - first < 1) return content;
    if (!/^\s*```[\w.+#-]*\s*$/.test(lines[first]) || !/^\s*```\s*$/.test(lines[last])) return content;
    const inner = lines.slice(first + 1, last);
    if (inner.some((line) => /^\s*```/.test(line))) return content;
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    return inner.join(eol) + eol;
}

/** Read and calculate only; approval sees the same bytes that will be saved. */
export function prepareFileChange(name: string, args: Record<string, string>, root: string): PreparedChange {
    if (!args.path?.trim()) throw new ToolError(`${name} needs path.`);
    const target = resolveInside(root, args.path);
    const existed = fs.existsSync(target);
    if (name === 'edit_file' && !existed) throw new ToolError(`${args.path} does not exist.`);
    const before = existed ? fs.readFileSync(target, 'utf8') : '';
    let after: string;
    if (name === 'write_file') {
        if (!('content' in args)) throw new ToolError('write_file needs content, in its own tags: <tool_call name="write_file"><path>a.js</path><content>...the whole file...</content></tool_call>');
        after = unwrapFence(args.content, args.path);
    } else {
        const find = args.find ?? '';
        if (!('replace' in args)) throw new ToolError('edit_file needs replace.');
        // A small model "removed a duplicate line" by replacing it with itself,
        // ten times over. Said plainly, so the next step is a different one.
        if (find && find === args.replace) throw new ToolError('find and replace are the same text, so this edit would change nothing. To delete lines, use an empty replace with enough surrounding lines in find to be unique, or write_file the whole corrected file.');
        // Models normally send LF even when a Windows editor saved CRLF.
        // Match newline styles without relaxing indentation or other bytes.
        const escaped = find.split(/\r?\n/).map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\r?\\n');
        const matches = find ? [...before.matchAll(new RegExp(escaped, 'g'))] : [];
        const count = matches.length;
        if (!count) throw new ToolError(`That exact text is not in ${args.path}. Do not repeat the same edit. Copy the exact indentation from this current content (no line-number prefixes):\n${clip(before)}`);
        // Every occurrence, when asked: a small model trying to rename
        // "expect" to "assert" in a test file was refused seven times over
        // ("appears 7 times") and never finished (2026-10-11).
        const everywhere = /^(true|yes|1)$/i.test(String(args.replace_all ?? '').trim());
        if (count !== 1 && !everywhere) throw new ToolError(`That text appears ${count} times in ${args.path}. Include more surrounding lines to make it unique, or set replace_all to "true" to change every one of them.`);
        const eolOf = (m: RegExpMatchArray) => (m[0].includes('\r\n') || (!m[0].includes('\n') && before.includes('\r\n')) ? '\r\n' : '\n');
        after = '';
        let from = 0;
        for (const match of matches) {
            const start = match.index!;
            after += before.slice(from, start) + args.replace.replace(/\r?\n/g, eolOf(match));
            from = start + match[0].length;
        }
        after += before.slice(from);
    }
    return { target, label: args.path, before, after, existed,
        preview: unified(before, after, args.path) || `${args.path}: no content change.` };
}

export function applyFileChange(change: PreparedChange, root: string): string {
    const target = resolveInside(root, change.label);
    const existed = fs.existsSync(target);
    const now = existed ? fs.readFileSync(target, 'utf8') : '';
    if (target !== change.target || existed !== change.existed || now !== change.before) {
        throw new ToolError(`${change.label} changed while the edit was being reviewed. Read it again and prepare a new edit.`);
    }
    if (existed && now === change.after) return `${change.label} is unchanged.`;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, change.after, 'utf8');
    record({ path: target, before: change.before, after: change.after, existed, at: Date.now() });
    return (existed ? '' : `Created ${change.label}.\n`) + change.preview;
}

function search(root: string, args: Record<string, string>): string {
    const under = args.path ? resolveInside(root, args.path) : root;
    const query = args.query ?? '';
    const hits: string[] = [];
    for (const shown of walk(root, under)) {
        if (shown.endsWith('/') || hits.length >= 80) {
            continue;
        }
        let text: string;
        try {
            const full = resolveInside(root, shown);
            if (fs.statSync(full).size > MAX_READ_BYTES) {
                continue;
            }
            text = fs.readFileSync(full, 'utf8');
        } catch {
            continue;
        }
        const lines = text.split('\n');
        for (let i = 0; i < lines.length; i += 1) {
            if (lines[i].includes(query)) {
                hits.push(`${shown}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
                break;
            }
        }
    }
    return hits.length ? clip(hits.join('\n')) : `No file contains ${JSON.stringify(query)}.`;
}

function runCommand(root: string, args: Record<string, string>): Promise<string> {
    return new Promise((resolve) => {
        exec(
            args.command ?? '',
            { cwd: root, timeout: 300_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
            (error, stdout, stderr) => {
                const output = `${stdout || ''}${stderr || ''}`.trim();
                if (error && (error as NodeJS.ErrnoException & { killed?: boolean }).killed) {
                    resolve('The command was still running after five minutes and was stopped.');
                    return;
                }
                // The exit code is part of the result. A command that failed
                // and a command that printed nothing have to look different,
                // or the model cannot tell whether its test passed.
                  const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
                  const failure = error ? `\nCommand failed: ${error.message}` : '';
                  resolve(clip(`exit code ${code}${failure}\n${output || '(no output)'}`));
            },
        );
    });
}

/** A file in the project opens from disk; anything else is an address.
 *  The agent opened http://localhost:8000/index.html with no server running
 *  for a page that was a file in the folder. */
export function pageAddress(url: string, root: string): string {
    const text = url.trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return text;
    if (/\.html?$/i.test(text) || /^[a-z]:[\\/]/i.test(text) || text.startsWith('/') || text.startsWith('./')) {
        try {
            const file = resolveInside(root, text);
            return 'file:///' + file.split(path.sep).join('/').replace(/^\/+/, '');
        } catch { return text; }
    }
    return text;
}

/* The names models use instead of the real ones. open_browser was called
   with "path" twelve times, refused as "needs url" each time, and the run
   ended at the step limit - over one word. */
const ALIASES: Record<string, string[]> = {
    url: ['path', 'href', 'link', 'address', 'page'],
    // preview was called with path: index.html three times by qwen2.5-coder
    // and refused as "needs target" each time.
    target: ['path', 'file', 'url', 'page', 'address', 'href'],
    command: ['cmd', 'script', 'shell', 'command_line', 'commandline', 'cmdline', 'shell_command', 'input'],
    path: ['file', 'filename', 'file_path', 'filepath'],
    content: ['text', 'code', 'contents', 'body'],
};

/** The call's arguments under the names the tool actually takes. */
export function normalizeArgs(name: string, args: Record<string, string>): Record<string, string> {
    const tool = TOOLS[name];
    if (!tool) return args;
    let out = args;
    for (const wanted of tool.args) {
        if (wanted in out) continue;
        const alias = (ALIASES[wanted] || []).find((a) => a in out && !tool.args.includes(a));
        if (alias) out = { ...out, [wanted]: out[alias] };
    }
    return out;
}

export async function execute(
    name: string,
    args: Record<string, string>,
    root: string,
): Promise<string> {
    const tool = TOOLS[name];
    args = normalizeArgs(name, args);
    if (!tool) {
        return `There is no tool called ${JSON.stringify(name)}. The ones that exist are: ${Object.keys(TOOLS).join(', ')}.`;
    }
    // Blank counts as missing: a run_command of "   " ran nothing and came
    // back "exit code 0", shown as a tick. Said as a failure, so it is one.
    const blankOk = new Set(['content', 'replace']);
    const missing = tool.args.filter((a) => !(a === 'path' && name === 'list_files') && !(a === 'enter' && name === 'browser_type') && !(a === 'times' && name === 'browser_key')
        && !(a === 'direction' && name === 'browser_scroll')
        && !(a === 'replace_all' && name === 'edit_file')
        && (!(a in args) || (!blankOk.has(a) && !String(args[a] ?? '').trim())));
    if (missing.length) {
        return `${name} failed: it needs ${missing.join(' and ')}.`;
    }

    try {
        switch (name) {
            case 'list_files': return listFiles(root, args);
            case 'read_file': return readFile(root, args);
            case 'write_file':
            case 'edit_file': return applyFileChange(prepareFileChange(name, args, root), root);
            case 'search': return search(root, args);
            case 'run_command': return await runCommand(root, args);
            case 'git': return await runCommand(root, { command: `git ${args.subcommand ?? ''}` });
            case 'open_browser': return await browser.open(pageAddress(String(args.url ?? ''), root));
            case 'delegate': return await delegate(String(args.task ?? ''));
            case 'browser_check': return await browser.check();
            case 'preview': return await showPreview(root, String(args.target ?? ''));
            case 'browser_click': return await browser.click(String(args.text ?? ''));
            case 'browser_key': return await browser.press(String(args.keys ?? ''), Number(args.times ?? 1));
            case 'browser_type': return await browser.type(
                String(args.into ?? ''), String(args.text ?? ''),
                /^(y|yes|true|1)$/i.test(String(args.enter ?? '')));
            case 'browser_reload': return await browser.reload();
            case 'browser_scroll': return await browser.scroll(String(args.direction || 'down') === 'up' ? 'up' : 'down');
            case 'todo': {
                /* The list is shown by the panel, from the event the loop
                   emits. What goes back to the model is the list as it was
                   understood - so a model whose formatting was not read the
                   way it meant can see that and correct it, instead of
                   ticking items in its head that nobody else can see. */
                const items = parseTodo(args.items);
                if (!items.length) {
                    return 'No steps were read from that. Put one step per line, each '
                        + 'starting with [ ], [~] or [x].';
                }
                const done = items.filter((i) => i.state === 'done').length;
                return `Step list updated - ${done} of ${items.length} done:\n`
                    + items.map((i) => `${i.state === 'done' ? '[x]'
                        : i.state === 'doing' ? '[~]' : '[ ]'} ${i.text}`).join('\n');
            }
            default: return `${name} is listed but not implemented.`;
        }
    } catch (error) {
        // The failure goes to the model as a result, not up as an exception:
        // being told the path was refused is how it corrects itself.
        return `${name} failed: ${(error as Error).message.slice(0, 300)}`;
    }
}
