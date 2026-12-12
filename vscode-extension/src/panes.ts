/**
 * What the panel's side panes show: the project's uncommitted changes, its
 * files, and a search through past conversations.
 *
 * Kept apart from the panel so each can be tested on a real folder without a
 * VS Code window, and so the panel only has to post what these return.
 */

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { Session } from './sessions';

export interface ChangedFile {
    path: string;
    /** git's two-letter status, trimmed: M, A, D, R, ?? ... */
    status: string;
    added: number;
    removed: number;
    /** A binary file has no line counts. */
    binary: boolean;
}

export interface Changes {
    isRepo: boolean;
    branch: string;
    files: ChangedFile[];
    added: number;
    removed: number;
    /** Said when git itself could not be run. */
    problem?: string;
}

function git(root: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile('git', args, { cwd: root, windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 },
            (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
    });
}

/** Lines in a text file, for an untracked file git gives no count for. */
function countLines(file: string): { lines: number; binary: boolean } {
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return { lines: 0, binary: true };
        const data = fs.readFileSync(file);
        if (data.subarray(0, 8000).includes(0)) return { lines: 0, binary: true };
        const text = data.toString('utf8');
        if (!text) return { lines: 0, binary: false };
        return { lines: text.split('\n').length - (text.endsWith('\n') ? 1 : 0), binary: false };
    } catch {
        return { lines: 0, binary: false };
    }
}

/** Uncommitted changes against HEAD, with line counts, staged or not. */
export async function readChanges(root: string, limit = 400): Promise<Changes> {
    const empty: Changes = { isRepo: false, branch: '', files: [], added: 0, removed: 0 };
    try {
        const inside = (await git(root, ['rev-parse', '--is-inside-work-tree'])).trim();
        if (inside !== 'true') return empty;
    } catch (error) {
        const message = (error as Error).message || '';
        if (/ENOENT/.test(message)) return { ...empty, problem: 'git is not installed or not on PATH.' };
        return empty;
    }

    const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '')).trim();
    const status = await git(root, ['status', '--porcelain=v1', '-uall', '-z']).catch(() => '');
    const numstat = await git(root, ['diff', 'HEAD', '--numstat', '-z']).catch(() => '');

    const counts = new Map<string, { added: number; removed: number; binary: boolean }>();
    // -z numstat: "a\tr\tpath\0" or, for renames, "a\tr\t\0old\0new\0".
    const tokens = numstat.split('\0');
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (!token) continue;
        const match = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(token);
        if (!match) continue;
        let file = match[3];
        if (!file) { file = tokens[i + 2] || ''; i += 2; }
        const binary = match[1] === '-';
        counts.set(file, { added: binary ? 0 : Number(match[1]), removed: binary ? 0 : Number(match[2]), binary });
    }

    const files: ChangedFile[] = [];
    const entries = status.split('\0');
    for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.length < 4) continue;
        const code = entry.slice(0, 2);
        const file = entry.slice(3);
        if (code[0] === 'R' || code[0] === 'C') i += 1; // the old name follows
        let count = counts.get(file);
        if (!count && code === '??') {
            const measured = countLines(path.join(root, file));
            count = { added: measured.lines, removed: 0, binary: measured.binary };
        }
        files.push({
            path: file,
            status: code.trim() || code,
            added: count?.added ?? 0,
            removed: count?.removed ?? 0,
            binary: count?.binary ?? false,
        });
    }
    files.sort((a, b) => a.path.localeCompare(b.path));
    const added = files.reduce((n, f) => n + f.added, 0);
    const removed = files.reduce((n, f) => n + f.removed, 0);
    return { isRepo: true, branch, files: files.slice(0, limit), added, removed };
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '__pycache__', '.venv', 'venv', '.gradle', 'target', 'coverage']);

/** Project files whose path contains every word of the query, best first. */
export function findFiles(root: string, query: string, limit = 300): string[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found: string[] = [];
    let visited = 0;
    const walk = (dir: string, depth: number) => {
        if (found.length >= limit * 4 || depth > 8 || visited > 20000) return;
        let names: fs.Dirent[] = [];
        try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        names.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of names) {
            visited += 1;
            if (entry.name.startsWith('.') && entry.name !== '.env.example' && entry.name !== '.github') continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
            } else if (entry.isFile()) {
                const rel = path.relative(root, full).replace(/\\/g, '/');
                const lower = rel.toLowerCase();
                if (words.every((w) => lower.includes(w))) found.push(rel);
            }
        }
    };
    walk(root, 0);
    if (words.length) {
        // A match in the file's own name ranks above one in a folder name.
        const score = (rel: string) => {
            const base = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase();
            return words.filter((w) => base.includes(w)).length * 10 - rel.split('/').length;
        };
        found.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
    }
    return found.slice(0, limit);
}

export interface SessionHit {
    id: string;
    title: string;
    updatedAt: number;
    /** The text around the first match, for the list to show. */
    snippet: string;
}

/** Past conversations that mention every word of the query, newest first. */
export function searchSessions(sessions: Session[], query: string, limit = 50): SessionHit[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hits: SessionHit[] = [];
    for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
        const texts = [session.title, ...session.entries.map((e) => `${e.title || ''} ${e.body || ''}`)];
        const all = texts.join('\n').toLowerCase();
        if (!words.every((w) => all.includes(w))) continue;
        let snippet = '';
        for (const text of texts) {
            const at = text.toLowerCase().indexOf(words[0]);
            if (at >= 0) {
                const start = Math.max(0, at - 40);
                snippet = `${start ? '…' : ''}${text.slice(start, at + 80).replace(/\s+/g, ' ').trim()}`;
                break;
            }
        }
        hits.push({ id: session.id, title: session.title, updatedAt: session.updatedAt, snippet });
        if (hits.length >= limit) break;
    }
    return hits;
}
