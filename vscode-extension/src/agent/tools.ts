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
import * as jobs from './jobs';
import { ChildProcess, exec, execFileSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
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
    glob_files: { args: ['pattern', 'path'], description: 'Find files matching a glob pattern such as **/*.ts or *route*.py. path is optional.', changes: false },
    repo_map: { args: ['path', 'include_graph'], description: 'AST/symbol, import, and call-graph map of classes, functions, and line numbers across the repository. path and include_graph are optional.', changes: false },
    read_file: { args: ['path', 'start_line', 'end_line'], description: 'Read a file (optional 1-based start_line and end_line). Returns it with line numbers.', changes: false },
    write_file: { args: ['path', 'content'], description: 'Create or completely replace a file.', changes: true },
    edit_file: {
        args: ['path', 'find', 'replace', 'replace_all'],
        description: 'Replace an exact piece of text in a file. The text must appear exactly once, unless replace_all is "true" - then every occurrence is replaced (for renaming something used in many places).',
        changes: true,
    },
    multi_edit: {
        args: ['path', 'edits'],
        description: 'Apply multiple find/replace blocks to one file atomically; edits is a JSON array of [{"find": "...", "replace": "..."}].',
        changes: true,
    },
    search: { args: ['query'], description: 'Find which files contain a piece of text.', changes: false },
    grep_regex: {
        args: ['pattern', 'path', 'context_lines', 'file_pattern'],
        description: 'Search files using a regular expression with optional file_pattern glob and context_lines (0-5).',
        changes: false,
    },
    diagnostics: {
        args: ['path'],
        description: 'Run fast syntax, JSON, Python AST, Node --check, and TypeScript (tsc --noEmit) checks across the project or target path.',
        changes: false,
    },
    scaffold_project: {
        args: ['template', 'path', 'name'],
        description: 'Scaffold a complete starter project template (fastapi-react, nextjs-saas, python-service, node-api, static-web, postgres-auth-saas, expo-mobile, electron-desktop, or list).',
        changes: true,
    },
    verify_app: {
        args: ['start_command', 'url', 'test_command', 'startup_wait', 'browser_check'],
        description: 'Run tests and/or temporarily boot a local dev server, probe its loopback URL (optional browser_check="true"), read logs, and cleanly shut it down.',
        changes: true,
    },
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
    const lines = text.split('\n');
    const sRaw = String(args.start_line ?? '').trim();
    const eRaw = String(args.end_line ?? '').trim();
    if (sRaw || eRaw) {
        const start = sRaw ? Math.max(1, parseInt(sRaw, 10) || 1) : 1;
        const end = eRaw ? Math.min(lines.length, parseInt(eRaw, 10) || lines.length) : lines.length;
        if (start > lines.length) {
            return `(start_line ${start} is past end of file; total lines: ${lines.length})`;
        }
        const safeEnd = Math.max(start, end);
        const numberedSlice = lines
            .slice(start - 1, safeEnd)
            .map((line, idx) => `${String(start + idx).padStart(5)}  ${line}`)
            .join('\n');
        return `${clip(numberedSlice)}\n\n(Showing lines ${start}-${safeEnd} of ${lines.length})`;
    }
    const numbered = lines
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
    if ((name === 'edit_file' || name === 'multi_edit') && !existed) throw new ToolError(`${args.path} does not exist.`);
    const before = existed ? fs.readFileSync(target, 'utf8') : '';
    let after: string;
    if (name === 'write_file') {
        if (!('content' in args)) throw new ToolError('write_file needs content, in its own tags: <tool_call name="write_file"><path>a.js</path><content>...the whole file...</content></tool_call>');
        after = unwrapFence(args.content, args.path);
    } else if (name === 'multi_edit') {
        let items: unknown;
        try {
            items = typeof args.edits === 'string' ? JSON.parse(args.edits) : args.edits;
        } catch (err) {
            throw new ToolError(`edits must be a valid JSON array of {find, replace}: ${(err as Error).message}`);
        }
        if (!Array.isArray(items) || !items.length) {
            throw new ToolError('Provide a non-empty JSON list of {find, replace} objects.');
        }
        let updated = before;
        items.forEach((raw, idx) => {
            const item = raw as Record<string, unknown>;
            if (!item || typeof item !== 'object' || !('find' in item) || !('replace' in item)) {
                throw new ToolError(`Edit #${idx + 1} is missing find or replace.`);
            }
            const findStr = String(item.find ?? '');
            const repStr = String(item.replace ?? '');
            const everywhere = /^(true|yes|1)$/i.test(String(item.replace_all ?? '').trim());
            const escaped = findStr.split(/\r?\n/).map((line) => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\r?\\n');
            const matches = findStr ? [...updated.matchAll(new RegExp(escaped, 'g'))] : [];
            if (!matches.length) {
                throw new ToolError(`Edit #${idx + 1} failed: exact text not found in ${args.path}.`);
            }
            if (matches.length !== 1 && !everywhere) {
                throw new ToolError(`Edit #${idx + 1} failed: text appears ${matches.length} times in ${args.path}.`);
            }
            const eolOf = (m: RegExpMatchArray) => (m[0].includes('\r\n') || (!m[0].includes('\n') && updated.includes('\r\n')) ? '\r\n' : '\n');
            let rebuilt = '';
            let from = 0;
            for (const match of matches) {
                const start = match.index!;
                rebuilt += updated.slice(from, start) + repStr.replace(/\r?\n/g, eolOf(match));
                from = start + match[0].length;
            }
            updated = rebuilt + updated.slice(from);
        });
        after = updated;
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

function globToRegExp(pattern: string): RegExp {
    const clean = pattern.replace(/\\/g, '/').trim();
    const esc = clean
        .replace(/[.+^${}()|[\]]/g, '\\$&')
        .replace(/\*\*\//g, '\u0001')
        .replace(/\*/g, '\u0002')
        .replace(/\?/g, '\u0003')
        .replace(/\u0001/g, '(?:.+/)?')
        .replace(/\u0002/g, '[^/]*')
        .replace(/\u0003/g, '[^/]');
    return new RegExp(`^${esc}$`, 'i');
}

function globFiles(root: string, args: Record<string, string>): string {
    const under = args.path ? resolveInside(root, args.path) : root;
    if (!fs.existsSync(under)) return `Nothing found under ${args.path || '.'}.`;
    const pat = String(args.pattern || '*').trim() || '*';
    const rx = globToRegExp(pat);
    const baseRx = !pat.includes('/') ? globToRegExp(`**/${pat}`) : rx;
    const matches: string[] = [];
    for (const entry of walk(root, under)) {
        if (entry.endsWith('/')) continue;
        if (rx.test(entry) || baseRx.test(entry)) {
            matches.push(entry);
            if (matches.length >= 200) {
                return clip(`${matches.join('\n')}\n... (stopped at 200 matches)`);
            }
        }
    }
    return matches.length ? clip(matches.join('\n')) : `No files matched ${JSON.stringify(pat)}.`;
}

function grepRegex(root: string, args: Record<string, string>): string {
    const rawPat = String(args.pattern ?? '');
    if (!rawPat) throw new ToolError('grep_regex needs pattern.');
    let rx: RegExp;
    try {
        rx = new RegExp(rawPat);
    } catch (err) {
        return `Invalid regex ${JSON.stringify(rawPat)}: ${(err as Error).message}`;
    }
    const ctxN = Math.max(0, Math.min(5, parseInt(String(args.context_lines ?? '2'), 10) || 2));
    const filePat = String(args.file_pattern ?? '').trim();
    const fileRx = filePat ? globToRegExp(filePat.includes('/') ? filePat : `**/${filePat}`) : null;
    const under = args.path ? resolveInside(root, args.path) : root;

    try {
        const rgArgs = ['--line-number', '--no-heading', '--color', 'never', '--max-filesize', '400K', '--max-count', '60'];
        if (ctxN > 0) rgArgs.push('-C', String(ctxN));
        for (const d of SKIP) rgArgs.push('-g', `!${d}/**`);
        if (filePat) rgArgs.push('-g', filePat);
        rgArgs.push('-e', rawPat, path.relative(root, under) || '.');
        const outText = execFileSync('rg', rgArgs, { cwd: root, windowsHide: true, timeout: 10000, encoding: 'utf8' });
        const lines = outText.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.replace(/\\/g, '/'));
        return lines.length ? clip(`Matches for /${rawPat}/ (ripgrep):\n\n${lines.slice(0, 200).join('\n')}`) : `No matches for /${rawPat}/.`
    } catch (err) {
        const execErr = err as { status?: number };
        if (execErr && execErr.status === 1) return `No matches for /${rawPat}/.`
        // rg absent or errored: fall back cleanly to built-in Node walker below
    }

    const out: string[] = [];
    let matchCount = 0;

    const scanFile = (rel: string, full: string) => {
        if (matchCount >= 60) return;
        let text: string;
        try {
            if (fs.statSync(full).size > MAX_READ_BYTES) return;
            text = fs.readFileSync(full, 'utf8');
        } catch {
            return;
        }
        const lines = text.split('\n');
        for (let idx = 0; idx < lines.length; idx += 1) {
            if (rx.test(lines[idx])) {
                matchCount += 1;
                const start = Math.max(0, idx - ctxN);
                const end = Math.min(lines.length, idx + ctxN + 1);
                const block: string[] = [];
                for (let pos = start; pos < end; pos += 1) {
                    const sep = pos === idx ? ':' : '-';
                    block.push(`${rel}${sep}${pos + 1}${sep} ${lines[pos].slice(0, 200)}`);
                }
                out.push(block.join('\n'));
                if (matchCount >= 60) break;
            }
        }
    };

    if (fs.existsSync(under) && fs.statSync(under).isFile()) {
        scanFile(path.relative(root, under).split(path.sep).join('/'), under);
    } else if (fs.existsSync(under)) {
        for (const shown of walk(root, under)) {
            if (shown.endsWith('/') || matchCount >= 60) continue;
            if (fileRx && !fileRx.test(shown) && !fileRx.test(path.basename(shown))) continue;
            try {
                scanFile(shown, resolveInside(root, shown));
            } catch { /* skip escaping link */ }
        }
    }
    if (!out.length) return `No matches for /${rawPat}/.`
    return clip(`Found ${matchCount} match(es):\n\n${out.join('\n--\n')}`);
}

function repoMap(root: string, args: Record<string, string>): string {
    const under = args.path ? resolveInside(root, args.path) : root;
    if (!fs.existsSync(under)) return `Nothing found under ${args.path || '.'}.`;
    const wantGraph = !/^(false|0|no)$/i.test(String(args.include_graph ?? 'true').trim());
    const pyImpRx = /^\s*(?:import\s+([A-Za-z0-9_.,\s]+)|from\s+([A-Za-z0-9_.]+)\s+import)/;
    const pyRx = /^\s*(?:async\s+)?(def|class)\s+([A-Za-z0-9_]+)/;
    const jsImpRx = /^\s*import\s+.*?\s+from\s+['"]([^'"]+)['"]/;
    const jsRx = /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+([A-Za-z0-9_$]+)|class\s+([A-Za-z0-9_$]+)|(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>)/;
    const callRx = /\b([A-Za-z_][A-Za-z0-9_]{2,})\s*\(/g;
    const callIgnore = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'await', 'require', 'console', 'len', 'str', 'int', 'float', 'bool', 'list', 'dict', 'print', 'range', 'super', 'isinstance']);
    const otherRx = /^\s*(?:pub\s+)?(?:fn|func|class|interface|struct|enum)\s+([A-Za-z0-9_]+)/;
    const blocks: string[] = [];

    const extractCalls = (lines: string[], startIdx: number, ownName: string): string => {
        if (!wantGraph) return '';
        const window = lines.slice(startIdx, startIdx + 16).join('\n');
        const callees: string[] = [];
        for (const cm of window.matchAll(callRx)) {
            const c = cm[1];
            if (c !== ownName && !callIgnore.has(c) && !callees.includes(c)) {
                callees.push(c);
                if (callees.length >= 6) break;
            }
        }
        return callees.length ? ` -> calls: ${callees.join(', ')}` : '';
    };

    for (const shown of walk(root, under)) {
        if (shown.endsWith('/') || blocks.length >= 60) continue;
        const ext = path.extname(shown).toLowerCase();
        if (!['.py', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.go', '.rs', '.java'].includes(ext)) continue;
        let text: string;
        try {
            const full = resolveInside(root, shown);
            if (fs.statSync(full).size > 200_000) continue;
            text = fs.readFileSync(full, 'utf8');
        } catch { continue; }
        const symbols: string[] = [];
        const imports: string[] = [];
        const lines = text.split('\n');
        lines.forEach((line, i) => {
            if (ext === '.py') {
                if (wantGraph) {
                    const im = pyImpRx.exec(line);
                    const mod = (im?.[1] || im?.[2] || '').trim();
                    if (mod && !imports.includes(mod)) imports.push(mod);
                }
                const m = pyRx.exec(line);
                if (m) {
                    const edge = m[1] === 'def' ? extractCalls(lines, i + 1, m[2]) : '';
                    symbols.push(`  L${i + 1} ${m[1]} ${m[2]}${edge}`);
                }
            } else if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].includes(ext)) {
                if (wantGraph) {
                    const im = jsImpRx.exec(line);
                    if (im && !imports.includes(im[1])) imports.push(im[1]);
                }
                const m = jsRx.exec(line);
                if (m) {
                    const sym = m[1] || m[2] || m[3];
                    const kind = m[2] ? 'class' : 'fn';
                    const edge = kind === 'fn' ? extractCalls(lines, i + 1, sym) : '';
                    symbols.push(`  L${i + 1} ${kind} ${sym}${edge}`);
                }
            } else {
                const m = otherRx.exec(line);
                if (m) symbols.push(`  L${i + 1} ${m[0].trim()}`);
            }
        });
        if (symbols.length || imports.length) {
            const body: string[] = [];
            if (imports.length) body.push(`  imports: ${imports.slice(0, 8).join(', ')}`);
            body.push(...symbols.slice(0, 25));
            blocks.push(`${shown}:\n${body.join('\n')}`);
        }
    }
    return blocks.length ? clip(blocks.join('\n\n')) : `No code symbols found under ${args.path || '.'}.`;
}

async function runDiagnostics(root: string, args: Record<string, string>): Promise<string> {
    const under = args.path ? resolveInside(root, args.path) : root;
    if (!fs.existsSync(under)) return `Nothing found under ${args.path || '.'}.`;
    const candidates: string[] = fs.statSync(under).isFile()
        ? [path.relative(root, under).split(path.sep).join('/')]
        : walk(root, under).filter((e) => !e.endsWith('/')).slice(0, 250);

    const issues: string[] = [];
    let checked = 0;
    const jsFiles: string[] = [];
    const pyFiles: string[] = [];

    for (const rel of candidates) {
        const ext = path.extname(rel).toLowerCase();
        let full: string;
        try { full = resolveInside(root, rel); } catch { continue; }
        if (ext === '.json' && !rel.endsWith('package-lock.json')) {
            checked += 1;
            try { JSON.parse(fs.readFileSync(full, 'utf8')); }
            catch (err) { issues.push(`${rel}: JSON error: ${(err as Error).message}`); }
        } else if (ext === '.py') {
            pyFiles.push(rel);
        } else if (['.js', '.mjs', '.cjs'].includes(ext)) {
            jsFiles.push(rel);
        }
    }

    for (const rel of jsFiles.slice(0, 20)) {
        checked += 1;
        const res = await runCommand(root, { command: `node --check "${rel}"` });
        if (!res.startsWith('exit code 0')) issues.push(`${rel}:\n${res.slice(0, 500)}`);
    }

    if (pyFiles.length) {
        for (const rel of pyFiles.slice(0, 25)) {
            checked += 1;
            const pyBin = process.platform === 'win32' ? 'python' : 'python3';
            try {
                execFileSync(pyBin, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1],"r",encoding="utf-8").read(), sys.argv[1])', resolveInside(root, rel)], { cwd: root, windowsHide: true, timeout: 5000 });
            } catch (err) {
                issues.push(`${rel}: Python syntax error: ${(err as Error & { stderr?: Buffer }).stderr?.toString() || (err as Error).message}`);
            }
        }
    }

    const hasTsc = fs.existsSync(path.join(root, 'tsconfig.json'))
        && (fs.existsSync(path.join(root, 'node_modules', '.bin', 'tsc'))
            || fs.existsSync(path.join(root, 'node_modules', '.bin', 'tsc.cmd')));
    if (hasTsc) {
        checked += 1;
        const tscRes = await runCommand(root, { command: 'npx --no-install tsc --noEmit --pretty false' });
        if (!tscRes.startsWith('exit code 0')) issues.push(`tsc:\n${tscRes.slice(0, 2500)}`);
    }

    const hasEslintCfg = ['.eslintrc', '.eslintrc.js', '.eslintrc.json', '.eslintrc.cjs', 'eslint.config.js', 'eslint.config.mjs']
        .some((cfg) => fs.existsSync(path.join(root, cfg)));
    const hasEslintBin = fs.existsSync(path.join(root, 'node_modules', '.bin', 'eslint'))
        || fs.existsSync(path.join(root, 'node_modules', '.bin', 'eslint.cmd'));
    if (hasEslintCfg && hasEslintBin && jsFiles.length) {
        checked += 1;
        const lintRes = await runCommand(root, { command: `npx --no-install eslint --format compact ${jsFiles.slice(0, 20).map((f) => `"${f}"`).join(' ')}` });
        if (!lintRes.startsWith('exit code 0')) issues.push(`eslint:\n${lintRes.slice(0, 2500)}`);
    }

    if (pyFiles.length) {
        try {
            execFileSync('pyright', ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 3000 });
            const prRes = await runCommand(root, { command: `pyright ${pyFiles.slice(0, 25).map((f) => `"${f}"`).join(' ')}` });
            if (!prRes.startsWith('exit code 0')) issues.push(`pyright:\n${prRes.slice(0, 2500)}`);
        } catch {
            /* pyright optional */
        }
    }

    return issues.length
        ? clip(`Found diagnostic issues (${issues.length} report block(s)):\n\n${issues.join('\n\n')}`)
        : `No syntax or diagnostic issues found across ${checked} checked file(s).`;
}

function scaffoldProject(root: string, args: Record<string, string>): string {
    const tpl = String(args.template ?? '').trim().toLowerCase();
    const descriptions: Record<string, string> = {
        'fastapi-react': 'Full-stack FastAPI backend + React/Vite frontend + Docker/CI',
        'nextjs-saas': 'Next.js 14 App Router + TypeScript SaaS starter + Docker/CI',
        'python-service': 'Zero-dependency Python HTTP service + tests + Docker/CI',
        'node-api': 'Modern Node.js ESM REST API with node:test suite + Docker/CI',
        'static-web': 'Responsive static HTML5/CSS/JS web app',
        'postgres-auth-saas': 'FastAPI + Postgres/SQLite repo + scrypt auth + tests + Docker/CI',
        'expo-mobile': 'React Native + Expo TypeScript starter + tests + CI',
        'electron-desktop': 'Hardened Electron desktop starter (contextIsolation + sandbox) + tests + CI',
    };
    if (!tpl || tpl === 'list' || tpl === 'help') {
        return `Available project blueprints:\n${Object.entries(descriptions).map(([id, desc]) => `- ${id}: ${desc}`).join('\n')}`;
    }
    if (!(tpl in descriptions)) {
        throw new ToolError(`Unknown template ${JSON.stringify(tpl)}. Available: ${Object.keys(descriptions).join(', ')}`);
    }
    const appName = String(args.name ?? 'SMARAN App').trim() || 'SMARAN App';
    const slug = appName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'smaran-app';
    const prefix = String(args.path ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/^\.$/, '');

    const files: Record<string, string> = {};
    if (tpl === 'node-api') {
        files['package.json'] = JSON.stringify({ name: slug, version: '1.0.0', type: 'module', scripts: { start: 'node src/server.js', test: 'node --test tests/api.test.mjs' } }, null, 2) + '\n';
        files['src/server.js'] = `import http from 'node:http';\nexport function createServer() {\n  return http.createServer((req, res) => {\n    if (req.method === 'GET' && req.url === '/health') {\n      res.writeHead(200, { 'Content-Type': 'application/json' });\n      res.end(JSON.stringify({ status: 'ok', service: '${slug}' }));\n      return;\n    }\n    res.writeHead(404);\n    res.end();\n  });\n}\n`;
        files['tests/api.test.mjs'] = `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { createServer } from '../src/server.js';\ntest('GET /health', async () => {\n  const srv = createServer();\n  await new Promise((r) => srv.listen(0, '127.0.0.1', r));\n  try {\n    const res = await fetch(\`http://127.0.0.1:\${srv.address().port}/health\`);\n    assert.equal(res.status, 200);\n  } finally {\n    await new Promise((r) => srv.close(r));\n  }\n});\n`;
    } else if (tpl === 'python-service') {
        const mod = slug.replace(/-/g, '_');
        files['requirements.txt'] = 'pytest>=8.0.0\n';
        files[`src/${mod}/__init__.py`] = 'from .service import health_payload\n__all__ = ["health_payload"]\n';
        files[`src/${mod}/service.py`] = `def health_payload() -> dict:\n    return {"status": "ok", "service": "${slug}"}\n`;
        files['tests/test_app.py'] = `import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))\nfrom ${mod}.service import health_payload\n\ndef test_health():\n    assert health_payload()["status"] == "ok"\n`;
    } else if (tpl === 'fastapi-react') {
        files['README.md'] = `# ${appName}\n\nFastAPI + React starter.\n`;
        files['backend/requirements.txt'] = 'fastapi>=0.115.0\nuvicorn[standard]>=0.30.0\npytest>=8.0.0\nhttpx>=0.27.0\n';
        files['backend/app/main.py'] = `from fastapi import FastAPI\napp = FastAPI(title="${appName}")\n@app.get("/api/health")\ndef health():\n    return {"status": "ok", "service": "${slug}"}\n`;
        files['frontend/package.json'] = JSON.stringify({ name: `${slug}-frontend`, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' } }, null, 2) + '\n';
        files['frontend/src/App.jsx'] = `export default function App() {\n  return <main><h1>${appName}</h1></main>;\n}\n`;
    } else if (tpl === 'nextjs-saas') {
        files['package.json'] = JSON.stringify({ name: slug, private: true, scripts: { dev: 'next dev', build: 'next build' }, dependencies: { next: '^14.2.0', react: '^18.3.1', 'react-dom': '^18.3.1' } }, null, 2) + '\n';
        files['src/app/page.tsx'] = `export default function HomePage() {\n  return <main><h1>${appName}</h1></main>;\n}\n`;
        files['src/app/api/health/route.ts'] = `export async function GET() {\n  return Response.json({ status: 'ok', app: '${slug}' });\n}\n`;
    } else if (tpl === 'postgres-auth-saas') {
        files['requirements.txt'] = 'fastapi>=0.115.0\nuvicorn[standard]>=0.30.0\npydantic>=2.7.0\npytest>=8.0.0\nhttpx>=0.27.0\n';
        files['.env.example'] = `DATABASE_URL=postgresql://user:pass@localhost:5432/${slug.replace(/-/g, '_')}\n`;
        files['app/__init__.py'] = '';
        files['app/main.py'] = `import os\nimport sqlite3\nfrom fastapi import FastAPI\napp = FastAPI(title="${appName}")\n@app.get("/api/health")\ndef health():\n    return {"status": "ok", "service": "${slug}", "db": os.environ.get("SQLITE_DB_PATH", "${slug}.db")}\n`;
        files['tests/test_app.py'] = 'from fastapi.testclient import TestClient\nfrom app.main import app\ndef test_health():\n    assert TestClient(app).get("/api/health").status_code == 200\n';
    } else if (tpl === 'expo-mobile') {
        files['package.json'] = JSON.stringify({ name: slug, version: '1.0.0', private: true, scripts: { start: 'expo start', test: 'node --test tests/*.test.mjs' }, dependencies: { expo: '~51.0.0', react: '18.2.0', 'react-native': '0.74.0' } }, null, 2) + '\n';
        files['app.json'] = JSON.stringify({ expo: { name: appName, slug, version: '1.0.0' } }, null, 2) + '\n';
        files['src/App.tsx'] = `import React from 'react';\nimport { SafeAreaView, Text } from 'react-native';\nexport default function App() { return <SafeAreaView><Text>${appName}</Text></SafeAreaView>; }\n`;
        files['tests/mobile.test.mjs'] = `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('expo config', () => { assert.equal(JSON.parse(fs.readFileSync('app.json', 'utf8')).expo.slug, '${slug}'); });\n`;
    } else if (tpl === 'electron-desktop') {
        files['package.json'] = JSON.stringify({ name: slug, version: '1.0.0', private: true, main: 'src/main.js', scripts: { start: 'electron .', test: 'node --test tests/*.test.mjs' }, devDependencies: { electron: '^31.0.0' } }, null, 2) + '\n';
        files['src/main.js'] = "const path = require('node:path');\nconst { app, BrowserWindow } = require('electron');\nfunction createWindow(){ const w = new BrowserWindow({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } }); w.loadFile(path.join(__dirname, 'index.html')); }\napp.whenReady().then(createWindow);\n";
        files['src/preload.js'] = "const { contextBridge } = require('electron');\ncontextBridge.exposeInMainWorld('desktopApi', { ready: true });\n";
        files['src/index.html'] = `<!doctype html><html><body><h1>${appName}</h1></body></html>\n`;
        files['tests/desktop.test.mjs'] = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('electron security flags', () => { const s = fs.readFileSync('src/main.js', 'utf8'); assert.match(s, /contextIsolation:\\s*true/); assert.match(s, /sandbox:\\s*true/); });\n";
    } else {
        files['index.html'] = `<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><title>${appName}</title><link rel="stylesheet" href="styles.css"></head><body><main class="shell"><h1>${appName}</h1><p id="status">Ready</p></main><script src="app.js"></script></body></html>\n`;
        files['styles.css'] = 'body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#09090b;color:#f4f4f5;}\n';
        files['app.js'] = `document.getElementById('status').textContent = '${appName} loaded';\n`;
    }
    if (tpl !== 'static-web') {
        const isPy = tpl === 'fastapi-react' || tpl === 'python-service' || tpl === 'postgres-auth-saas';
        files['.github/workflows/ci.yml'] = `name: CI\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${isPy ? 'python -m pytest -q' : 'npm test'}\n`;
        if (isPy || tpl === 'nextjs-saas' || tpl === 'node-api') {
            files['Dockerfile'] = isPy
                ? 'FROM python:3.12-slim\nWORKDIR /app\nCOPY . .\nCMD ["python", "-m", "pytest", "-q"]\n'
                : 'FROM node:20-alpine\nWORKDIR /app\nCOPY . .\nCMD ["npm", "test"]\n';
            files['.dockerignore'] = '__pycache__\n.venv\nnode_modules\ndist\n.git\n.env\n';
        }
    }

    const written: string[] = [];
    for (const [rel, content] of Object.entries(files)) {
        const targetRel = prefix ? `${prefix}/${rel}` : rel;
        const prepared = prepareFileChange('write_file', { path: targetRel, content }, root);
        applyFileChange(prepared, root);
        written.push(targetRel);
    }
    return clip(`Scaffolded '${tpl}' (${appName}) with ${written.length} files:\n${written.map((f) => `- ${f}`).join('\n')}`);
}

function killProcessTree(proc: ChildProcess | undefined): void {
    if (!proc || !proc.pid) return;
    try {
        if (process.platform === 'win32') {
            execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        } else {
            try { process.kill(-proc.pid, 'SIGKILL'); } catch { proc.kill('SIGKILL'); }
        }
    } catch {
        try { proc.kill('SIGKILL'); } catch { /* already exited */ }
    }
}

async function verifyApp(root: string, args: Record<string, string>): Promise<string> {
    const startCmd = String(args.start_command ?? '').trim();
    const testCmd = String(args.test_command ?? '').trim();
    const rawUrl = String(args.url ?? '').trim();
    let targetUrl = '';
    if (rawUrl) {
        targetUrl = browser.checkUrlAllowed(rawUrl);
        const parsed = new URL(targetUrl);
        const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
        if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && !/^127\./.test(host)) {
            throw new ToolError('verify_app may only probe localhost / 127.0.0.1 servers.');
        }
    }

    const report: string[] = ['=== VERIFICATION REPORT ==='];
    if (testCmd) {
        const testRes = await runCommand(root, { command: testCmd });
        report.push(`TESTS:\n${testRes.slice(0, 4000)}`);
    }

    if (startCmd || targetUrl) {
        let proc: ChildProcess | undefined;
        let output = '';
        const waitMs = Math.max(1000, Math.min(20000, (parseFloat(String(args.startup_wait ?? '5')) || 5) * 1000));
        try {
            if (startCmd) {
                proc = spawn(startCmd, {
                    cwd: root,
                    shell: true,
                    detached: process.platform !== 'win32',
                    windowsHide: true,
                    stdio: ['ignore', 'pipe', 'pipe'],
                });
                proc.stdout?.on('data', (chunk) => { output = (output + String(chunk)).slice(-4000); });
                proc.stderr?.on('data', (chunk) => { output = (output + String(chunk)).slice(-4000); });
            }

            if (targetUrl) {
                const deadline = Date.now() + waitMs;
                let status: number | undefined;
                let preview = '';
                let lastErr = '';
                while (Date.now() < deadline) {
                    if (proc && proc.exitCode !== null) {
                        lastErr = `server exited with code ${proc.exitCode}`;
                        break;
                    }
                    try {
                        const hit = await new Promise<{ status: number; body: string }>((resolve, reject) => {
                            const req = http.get(targetUrl, { timeout: 2000 }, (res) => {
                                let body = '';
                                res.on('data', (c) => { if (body.length < 1500) body += String(c); });
                                res.on('end', () => resolve({ status: res.statusCode || 200, body }));
                            });
                            req.on('timeout', () => req.destroy(new Error('timeout')));
                            req.on('error', reject);
                        });
                        status = hit.status;
                        preview = hit.body;
                        break;
                    } catch (err) {
                        lastErr = (err as Error).message;
                        await new Promise((r) => setTimeout(r, 200));
                    }
                }
                report.push(status !== undefined
                    ? `SERVER HEALTH (${targetUrl}): HTTP ${status}\n${preview.slice(0, 1500)}`
                    : `SERVER HEALTH (${targetUrl}): UNREACHABLE (${lastErr || 'timeout'})`);
                if (status !== undefined && /^(true|yes|1)$/i.test(String(args.browser_check ?? '').trim())) {
                    const titleMatch = /<title[^>]*>([^<]*)<\/title>/i.exec(preview);
                    const hasErrorText = /(traceback|referenceerror|syntaxerror|unhandled rejection)/i.test(preview);
                    let qaSummary = `BROWSER QA (${targetUrl}): title=${JSON.stringify(titleMatch?.[1]?.trim() || '(none)')}, bytes=${preview.length}, bodyErrors=${hasErrorText}`;
                    if (!/^test$/i.test(process.env.SMARAN_NO_BROWSER_SPAWN || '')) {
                        try {
                            await browser.open(targetUrl);
                            qaSummary += `\n${(await browser.check()).slice(0, 1500)}`;
                        } catch (brErr) {
                            qaSummary += ` (live check skipped: ${(brErr as Error).message.slice(0, 120)})`;
                        } finally {
                            await browser.close().catch(() => {});
                        }
                    }
                    report.push(qaSummary);
                }
            } else if (proc) {
                await new Promise((r) => setTimeout(r, Math.min(2000, waitMs)));
            }
            if (proc) {
                report.push(`SERVER LOGS (stopped cleanly):\n${output.trim() || '(no output)'}`);
            }
        } finally {
            killProcessTree(proc);
        }
    }

    if (report.length === 1) {
        report.push('Nothing to verify. Pass test_command and/or start_command + url.');
    }
    return clip(report.join('\n\n'));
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
        /* Registered, so the Background tasks pane shows it while it runs,
           with its output as it arrives, and can stop this one command
           without stopping the whole run. */
        let job = 0;
        let stoppedByPerson = false;
        const proc = exec(
            args.command ?? '',
            { cwd: root, timeout: 300_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
            (error, stdout, stderr) => {
                const output = `${stdout || ''}${stderr || ''}`.trim();
                jobs.endJob(job, error ? 'failed' : 'done');
                if (stoppedByPerson) {
                    resolve(clip(`The person stopped this command from the Background tasks pane.\n${output || '(no output)'}`));
                    return;
                }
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
        job = jobs.startJob('command', String(args.command ?? ''), () => {
            stoppedByPerson = true;
            killProcessTree(proc);
        });
        proc.stdout?.on('data', (chunk) => jobs.appendOutput(job, String(chunk)));
        proc.stderr?.on('data', (chunk) => jobs.appendOutput(job, String(chunk)));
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
    const isOpt = (arg: string) =>
        (arg === 'path' && ['list_files', 'glob_files', 'repo_map', 'grep_regex', 'diagnostics', 'scaffold_project'].includes(name))
        || (name === 'repo_map' && arg === 'include_graph')
        || (name === 'read_file' && ['start_line', 'end_line'].includes(arg))
        || (name === 'grep_regex' && ['context_lines', 'file_pattern'].includes(arg))
        || (name === 'scaffold_project' && arg === 'name')
        || (name === 'verify_app' && ['start_command', 'url', 'test_command', 'startup_wait', 'browser_check'].includes(arg))
        || (arg === 'enter' && name === 'browser_type')
        || (arg === 'times' && name === 'browser_key')
        || (arg === 'direction' && name === 'browser_scroll')
        || (arg === 'replace_all' && name === 'edit_file');
    const missing = tool.args.filter((a) => !isOpt(a)
        && (!(a in args) || (!blankOk.has(a) && !String(args[a] ?? '').trim())));
    if (missing.length) {
        return `${name} failed: it needs ${missing.join(' and ')}.`;
    }

    try {
        switch (name) {
            case 'list_files': return listFiles(root, args);
            case 'glob_files': return globFiles(root, args);
            case 'repo_map': return repoMap(root, args);
            case 'read_file': return readFile(root, args);
            case 'write_file':
            case 'edit_file':
            case 'multi_edit': return applyFileChange(prepareFileChange(name, args, root), root);
            case 'search': return search(root, args);
            case 'grep_regex': return grepRegex(root, args);
            case 'diagnostics': return await runDiagnostics(root, args);
            case 'scaffold_project': return scaffoldProject(root, args);
            case 'verify_app': return await verifyApp(root, args);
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
