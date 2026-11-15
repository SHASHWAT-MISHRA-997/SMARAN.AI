/**
 * A real browser the agent can open, look at, and be told the truth by.
 *
 * WHY THIS EXISTS
 *
 * The agent could read files, write files and run commands, and that is enough
 * to build a web page and never once find out whether it works. It was asked
 * to behave like the agents people compare it to - open the thing, look at it,
 * see the error, fix it, look again - and it had no way to open anything. So
 * it wrote code, said it was done, and the person opened the page themselves
 * and found it broken. Every time.
 *
 * What was missing is not cleverness. It is eyes.
 *
 * HOW IT WORKS
 *
 * Chrome and Edge speak the Chrome DevTools Protocol when started with
 * --remote-debugging-port. That is the same mechanism Puppeteer and Playwright
 * use, and it needs no driver and no download: the browser is already on the
 * machine. A short HTTP request lists the open targets, and a websocket to one
 * of them carries the commands and, more importantly, the events - every
 * console message, every uncaught exception, every request that failed.
 *
 * A separate profile directory is used deliberately. Attaching to the person's
 * everyday browser would mean their tabs, their cookies and their logins are
 * in reach of a model, and there is no reason for that. This window starts
 * empty and is thrown away.
 *
 * CLICKING AND TYPING
 *
 * This module first said it would not do either, on the grounds that reading
 * closes the loop and cannot break anything. That was true and it was not
 * enough: half of what a page does only happens after somebody presses
 * something, and an agent that cannot press anything can never see a form
 * reject its input, a menu fail to open, or a route it just added actually
 * load. So it clicks and types now, and that earlier caution is written here
 * rather than quietly deleted, because it names the real risk.
 *
 * The risk is handled by aim rather than by refusal. Elements are found by
 * the words a person would read on them, so "click Save" fails loudly when
 * there is no Save rather than pressing whatever happens to be nearby; when
 * several things match, it says which and presses none of them.
 */

import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import WebSocket from 'ws';

/** Where a Chromium browser usually is on each platform, in order of preference. */
const CANDIDATES: Record<string, string[]> = {
    win32: [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ],
    darwin: [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ],
    linux: [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
    ],
};

export class BrowserError extends Error {}

function findBrowser(): string {
    for (const candidate of CANDIDATES[process.platform] ?? []) {
        try {
            if (fs.statSync(candidate).isFile()) return candidate;
        } catch {
            // Not there. The next one might be.
        }
    }
    throw new BrowserError(
        'No Chrome, Edge or Brave was found on this machine, so there is '
        + 'nothing to open the page in. Any one of them installs this ability; '
        + 'nothing is downloaded by the extension itself.');
}

interface Collected {
    /** console.error and console.warn, newest last. */
    console: string[];
    /** Uncaught exceptions, with the message and where it came from. */
    exceptions: string[];
    /** Requests the page asked for and did not get. */
    failedRequests: string[];
}

let child: ChildProcess | null = null;
let socket: WebSocket | null = null;
let port = 0;
let nextId = 1;
let currentUrl = '';
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
const collected: Collected = { console: [], exceptions: [], failedRequests: [] };
/** Ordinary console.log lines, and dialogs the page opened (answered). */
const logged: string[] = [];
const dialogs: string[] = [];
/** A fingerprint of each canvas at the last check, to say whether it changed. */
let lastCanvasPrints: string[] = [];

/** Keep a bounded amount: a page in a reload loop would otherwise fill memory. */
const MAX_KEPT = 60;

function remember(list: string[], line: string): void {
    list.push(line);
    if (list.length > MAX_KEPT) list.shift();
}

function getJson(url: string, timeoutMs = 4000): Promise<any> {
    return new Promise((resolve, reject) => {
        const request = http.get(url, { timeout: timeoutMs }, (response) => {
            let body = '';
            response.on('data', (chunk) => { body += chunk; });
            response.on('end', () => {
                try { resolve(JSON.parse(body)); } catch (error) { reject(error as Error); }
            });
        });
        request.on('timeout', () => { request.destroy(new Error('timed out')); });
        request.on('error', reject);
    });
}

async function freePort(): Promise<number> {
    const net = await import('net');
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const chosen = (server.address() as any).port as number;
            server.close(() => resolve(chosen));
        });
    });
}

function send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    if (!socket) throw new BrowserError('The browser is not open. Use open_browser first.');
    const id = nextId++;
    return new Promise((resolve, reject) => {
        // A command that never comes back would hang the whole agent run.
        const timer = setTimeout(() => {
            if (pending.delete(id)) reject(new BrowserError(`${method} did not answer in 20s.`));
        }, 20000);
        pending.set(id, { resolve, reject, timer });
        try {
            socket!.send(JSON.stringify({ id, method, params }), (error) => {
                if (error && pending.delete(id)) {
                    clearTimeout(timer);
                    reject(new BrowserError(error.message));
                }
            });
        } catch (error) {
            pending.delete(id);
            clearTimeout(timer);
            reject(error);
        }
    });
}

/** Turn a CDP console argument list into something readable. */
function describeArgs(args: any[]): string {
    return (args ?? [])
        .map((a) => a?.value ?? a?.description ?? a?.unserializableValue ?? a?.type ?? '')
        .join(' ')
        .trim();
}

function listen(message: any): void {
    if (message.id !== undefined) {
        const waiting = pending.get(message.id);
        if (!waiting) return;
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        if (message.error) waiting.reject(new BrowserError(message.error.message ?? 'protocol error'));
        else waiting.resolve(message.result);
        return;
    }

    switch (message.method) {
        case 'Runtime.consoleAPICalled': {
            const level = message.params?.type;
            const text = describeArgs(message.params?.args);
            // Problems are counted as problems. Ordinary logs are kept apart
            // and shown after them: an agent that adds console.log to debug
            // was told "nothing logged" and never saw its own lines.
            if (level !== 'error' && level !== 'warning' && level !== 'assert') {
                if (text) remember(logged, text.slice(0, 300));
                return;
            }
            if (text) remember(collected.console, `${level}: ${text}`);
            break;
        }
        case 'Page.javascriptDialogOpening': {
            /* An alert() stops the page until someone clicks OK. A game that
               said "Game over!" froze, the next check timed out after 20 s,
               and the agent took a working game for a crashed one. Answered
               at once, and reported in its own words. */
            const kind = message.params?.type || 'alert';
            remember(dialogs, `${kind}: ${String(message.params?.message ?? '').slice(0, 200)}`);
            void send('Page.handleJavaScriptDialog', { accept: true }).catch(() => undefined);
            return;
        }
        case 'Runtime.exceptionThrown': {
            const details = message.params?.exceptionDetails ?? {};
            const text = details.exception?.description
                ?? details.text
                ?? 'an exception with no description';
            const where = details.url
                ? ` (${details.url}:${(details.lineNumber ?? 0) + 1})`
                : '';
            remember(collected.exceptions, `${String(text).split('\n')[0]}${where}`);
            break;
        }
        case 'Network.loadingFailed': {
            const reason = message.params?.errorText ?? 'failed';
            const kind = message.params?.type ?? '';
            remember(collected.failedRequests, `${kind} request failed: ${reason}`);
            break;
        }
        case 'Network.responseReceived': {
            const status = message.params?.response?.status ?? 0;
            /* The browser asks for /favicon.ico on its own. Reported, a model
               "fixed" it by writing an HTML comment into favicon.ico - a step
               spent on nothing the page needs. */
            const asked = String(message.params?.response?.url ?? '');
            if (status === 404 && /\/favicon\.ico(?:[?#]|$)/i.test(asked)) {
                break;
            }
            if (status >= 400) {
                remember(collected.failedRequests,
                    `${status} for ${message.params?.response?.url ?? 'a request'}`);
            }
            break;
        }
        default:
            break;
    }
}

async function attach(): Promise<void> {
    const targets: any[] = await getJson(`http://127.0.0.1:${port}/json/list`);
    const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!page) throw new BrowserError('The browser started but exposed no page to attach to.');

    socket = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
    await new Promise<void>((resolve, reject) => {
        socket!.once('open', () => resolve());
        socket!.once('error', (e) => reject(new BrowserError(String(e))));
    });
    socket.on('message', (raw) => {
        try { listen(JSON.parse(String(raw))); } catch { /* not JSON we understand */ }
    });
    const attached = socket;
    socket.on('close', () => {
        if (socket !== attached) return;
        socket = null;
        rejectPending();
    });

    // Events first, so nothing that happens during the very first load is missed.
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');
    await send('Network.enable');
}

/**
 * Ports on this computer the agent's browser must never open: where the
 * SMARAN.AI app itself answers. 3003 is its usual port; the panel adds the
 * one in the `smaran.backendUrl` setting.
 *
 * 8000 was listed here too and is not: it is where `python -m http.server`,
 * Django and uvicorn serve the project being worked on, so blocking it
 * stopped the agent looking at the very page it had just been asked to build.
 */
const BLOCKED_LOCAL_PORTS = new Set([3003]);

/** Also keep the agent's browser away from this port (the app's own address). */
export function protectLocalPort(value: number | string): void {
    const n = Number(value);
    if (Number.isInteger(n) && n > 0 && n < 65536) BLOCKED_LOCAL_PORTS.add(n);
}

export function checkUrlAllowed(rawUrl: string, debugPort: number = port): string {
    let s = String(rawUrl ?? '').trim();
    if (!s) {
        throw new BrowserError('No URL was given.');
    }
    if (/^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1)(?::\d+)?(?:\/|$)/i.test(s)) {
        s = 'http://' + s;
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[a-z0-9.-]+:\d+(?:\/|$)/i.test(s)) {
        s = 'https://' + s;
    }
    let parsed: URL;
    try {
        parsed = new URL(s);
    } catch {
        throw new BrowserError(`Invalid URL: ${rawUrl}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
        throw new BrowserError(
            `Only http:, https:, and file: addresses may be opened, not ${parsed.protocol}`,
        );
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
        if (!host) {
            throw new BrowserError('That URL has no host.');
        }
        const effectivePort = parsed.port
            ? Number(parsed.port)
            : (parsed.protocol === 'https:' ? 443 : 80);
        if (host === '0.0.0.0') {
            throw new BrowserError('Refused: 0.0.0.0 cannot be opened.');
        }
        const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || /^127\./.test(host);
        if (isLoopback) {
            const isCdpPort = (effectivePort >= 9222 && effectivePort <= 9232)
                || (debugPort > 0 && effectivePort === debugPort);
            if (BLOCKED_LOCAL_PORTS.has(effectivePort) || isCdpPort) {
                throw new BrowserError(
                    `Refused: port ${effectivePort} belongs to SMARAN.AI or browser debugging.`,
                );
            }
        }
        const isPrivateOrMetadata = /^10\./.test(host)
            || /^192\.168\./.test(host)
            || /^169\.254\./.test(host)
            || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
            || /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host)
            || /^fe80:/i.test(host)
            || /^f[cd][0-9a-f]{2}:/i.test(host);
        if (isPrivateOrMetadata) {
            throw new BrowserError(
                'Refused: private network and cloud metadata addresses cannot be opened.',
            );
        }
    }
    return parsed.toString();
}

/** Open a page, replacing whatever was open before. */
export async function open(url: string): Promise<string> {
    url = checkUrlAllowed(url, port);

    if (!socket || !child || child.exitCode !== null) {
        await close();
        const executable = findBrowser();
        port = await freePort();
        const profile = path.join(os.tmpdir(), `smaran-codex-browser-${process.pid}`);
        child = spawn(executable, [
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${profile}`,
            '--no-first-run',
            '--no-default-browser-check',
            // A window the person can actually watch. Headless would be easier
            // and would defeat the point: they asked to see it working.
            '--new-window',
            'about:blank',
        ], { detached: false, stdio: 'ignore' });

        // The port is not open the instant the process starts.
        const deadline = Date.now() + 15000;
        for (;;) {
            try {
                await getJson(`http://127.0.0.1:${port}/json/version`, 1000);
                break;
            } catch {
                if (Date.now() > deadline) {
                    throw new BrowserError('The browser did not start listening within 15 seconds.');
                }
                await new Promise((r) => setTimeout(r, 300));
            }
        }
        await attach();
    }

    // A fresh page means a fresh set of problems; keeping the previous ones
    // would report an error that has already been fixed.
    collected.console.length = 0;
    collected.exceptions.length = 0;
    collected.failedRequests.length = 0;

    await send('Page.navigate', { url });
    currentUrl = url;

    // Settle, so that check() straight afterwards sees a loaded page rather
    // than an empty one. Two seconds is enough for a local dev server and
    // short enough not to feel like a hang.
    await new Promise((r) => setTimeout(r, 2000));
    return `Opened ${url}. Use browser_check to see what the page reports.`;
}

/** What the page says about itself right now. */
export async function check(): Promise<string> {
    if (!socket) {
        throw new BrowserError('No page is open. Use open_browser first.');
    }

    let title = '';
    let text = '';
    let ok = true;
    let canvases: { id: string; w: number; h: number; shown: boolean; painted: number | null; colours: number | null; print: string }[] = [];
    try {
        const result = await send('Runtime.evaluate', {
            // Canvases too: a game draws, it does not write. "The page
            // rendered no text" was read as broken, and a working snake game
            // was "debugged" for twenty steps. Each canvas is sampled for how
            // much of it is painted and in how many colours.
            expression: `(() => ({
                title: document.title,
                text: (document.body ? document.body.innerText : '').slice(0, 4000),
                canvases: [...document.querySelectorAll('canvas')].slice(0, 4).map((c) => {
                    const box = c.getBoundingClientRect();
                    let painted = null, colours = null, print = '';
                    try {
                        const g = c.getContext('2d');
                        if (g && c.width && c.height) {
                            const d = g.getImageData(0, 0, c.width, c.height).data;
                            const seen = new Set(); let n = 0, total = 0;
                            for (let i = 0; i < d.length; i += 4 * 97) {
                                total++;
                                if (d[i + 3] > 0) { n++; seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); }
                            }
                            painted = Math.round(100 * n / Math.max(1, total)); colours = seen.size;
                            let h = 0;
                            for (let i = 0; i < d.length; i += 4 * 13) h = (h * 31 + d[i] * 7 + d[i + 1] * 3 + d[i + 2]) | 0;
                            print = String(h);
                        }
                    } catch (e) { painted = null; }
                    return { id: c.id, w: c.width, h: c.height, shown: box.width > 0 && box.height > 0, painted, colours, print };
                })
            }))()`,
            returnByValue: true,
        });
        title = result?.result?.value?.title ?? '';
        text = result?.result?.value?.text ?? '';
        canvases = result?.result?.value?.canvases ?? [];
    } catch (error) {
        ok = false;
        text = `The page could not be read: ${(error as Error).message}`;
    }

    const lines: string[] = [];
    lines.push(`URL: ${currentUrl}`);
    if (title) lines.push(`Title: ${title}`);

    const problems = collected.exceptions.length
        + collected.console.length
        + collected.failedRequests.length;

    if (!problems && ok) {
        lines.push('No errors, no failed requests, nothing logged as a warning.');
    }
    if (collected.exceptions.length) {
        lines.push('', 'Uncaught errors:');
        collected.exceptions.forEach((e) => lines.push(`  ${e}`));
    }
    if (collected.console.length) {
        lines.push('', 'Console:');
        collected.console.forEach((e) => lines.push(`  ${e}`));
    }
    if (collected.failedRequests.length) {
        lines.push('', 'Requests that failed:');
        collected.failedRequests.forEach((e) => lines.push(`  ${e}`));
    }

    // The text last, because when something is broken the errors are what
    // matters and a wall of page copy pushes them out of view.
    if (dialogs.length) {
        lines.push('', 'Dialogs the page opened (answered with OK):');
        dialogs.splice(0).forEach((d) => lines.push(`  ${d}`));
    }
    if (logged.length) {
        lines.push('', 'Logged (console.log, newest last):');
        logged.slice(-15).forEach((l) => lines.push(`  ${l}`));
        logged.length = 0;
    }
    if (canvases.length) {
        lines.push('', 'Canvases:');
        canvases.forEach((c, i) => {
            const before = lastCanvasPrints[i];
            const change = !c.print || before === undefined ? '' : before === c.print ? ' - unchanged since the last check' : ' - changed since the last check';
            lines.push(`  <canvas${c.id ? ` id="${c.id}"` : ''}> ${c.w}x${c.h}, ${c.shown ? 'on screen' : 'not visible'}, `
                + (c.painted === null ? 'not a 2D canvas (WebGL or unreadable)' : c.painted === 0 ? 'nothing drawn on it'
                    : `${c.painted}% painted in ${c.colours} colour${c.colours === 1 ? '' : 's'}`) + change);
        });
        lastCanvasPrints = canvases.map((c) => c.print);
    }
    if (text.trim()) {
        lines.push('', 'What the page shows:', text.trim());
    } else if (ok && canvases.some((c) => c.painted)) {
        lines.push('', 'No text on the page - it draws on its canvas, which is normal for a game. '
            + 'To try it, use browser_key (arrow keys, Space) and check again to see the canvas change.');
    } else if (ok) {
        lines.push('', 'The page rendered no text at all, which usually means it '
            + 'failed before drawing anything.');
    }

    return lines.join('\n');
}

/* Finding a thing by the words on it.
 *
 * Not by CSS selector. A model writing ".btn-primary > span:nth-child(2)" is
 * guessing at markup it cannot see, and the guess is wrong often enough that
 * the failure becomes the task. A person says "click Save", and the words on
 * the button are the one part of a page a model can actually know about,
 * because it just read them out of browser_check.
 *
 * Runs in the page, and returns a box rather than a handle: the click itself
 * is dispatched as a real mouse event at those coordinates, so hover, focus
 * and anything listening for a genuine press all behave as they would for a
 * person. element.click() skips all of that and is the reason scripted clicks
 * so often "work" while the page does not respond. */
const FIND = `(() => {
    const wanted = %TEXT%;
    // Two backslashes: this lives in a template literal, where a single one
    // collapses and the expression becomes /s+/g - which replaced the letter
    // s. "Shashwat" was reported back as "sha hwat", which is how this was
    // found.
    const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const target = norm(wanted);
    const nodes = Array.from(document.querySelectorAll(
        'button, a, input, select, textarea, [role=button], [role=link], [role=tab], label'));
    const described = (el) => norm(
        el.getAttribute('aria-label') || el.value || el.placeholder ||
        el.getAttribute('title') || el.innerText || el.textContent);
    let hits = nodes.filter((el) => described(el) === target);
    if (!hits.length) hits = nodes.filter((el) => described(el).includes(target));
    const visible = hits.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    });
    if (!visible.length) {
        return { ok: false, reason: 'nothing on the page reads like that',
                 seen: nodes.map(described).filter(Boolean).slice(0, 25) };
    }
    if (visible.length > 1) {
        return { ok: false, reason: 'more than one thing matches',
                 seen: visible.map(described).slice(0, 10) };
    }
    const el = visible[0];
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2,
             what: described(el), tag: el.tagName.toLowerCase() };
})()`;

async function locate(text: string): Promise<any> {
    if (!socket) throw new BrowserError('No page is open. Use open_browser first.');
    const result = await send('Runtime.evaluate', {
        expression: FIND.replace('%TEXT%', () => JSON.stringify(text)),
        returnByValue: true,
    });
    const found = result?.result?.value;
    if (!found) throw new BrowserError('The page could not be searched.');
    if (!found.ok) {
        const seen = (found.seen ?? []).filter(Boolean);
        throw new BrowserError(
            `Could not click "${text}": ${found.reason}.`
            + (seen.length ? ` What is on the page: ${seen.join(", ")}` : ''));
    }
    return found;
}

/** Press something, by the words on it. */
export async function click(text: string): Promise<string> {
    const found = await locate(text);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', {
            type, x: found.x, y: found.y, button: 'left', clickCount: 1,
        });
    }
    // A click often navigates or opens something; give the page a moment so
    // browser_check straight afterwards describes the result and not the
    // half-second before it.
    await new Promise((r) => setTimeout(r, 900));
    return `Clicked the ${found.tag} that reads "${found.what}". `
        + 'Use browser_check to see what happened.';
}

/** Put text into a field, found the same way. */
export async function type(into: string, text: string, enter = false): Promise<string> {
    const found = await locate(into);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', {
            type, x: found.x, y: found.y, button: 'left', clickCount: 3,
        });
    }
    // Three clicks select whatever is in there, so this replaces rather than
    // appends - typing into a field that already has a value is otherwise a
    // silent way to send nonsense.
    await send('Input.insertText', { text });
    if (enter) {
        for (const type of ['keyDown', 'keyUp']) {
            await send('Input.dispatchKeyEvent', {
                type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
            });
        }
        await new Promise((r) => setTimeout(r, 900));
    }
    return `Typed into the ${found.tag} that reads "${found.what}"`
        + (enter ? ', then pressed Enter. ' : '. ')
        + 'Use browser_check to see what happened.';
}

/** Keys a page listens for, with the codes a browser sends for them. */
const KEYS: Record<string, [string, number]> = {
    arrowup: ['ArrowUp', 38], arrowdown: ['ArrowDown', 40], arrowleft: ['ArrowLeft', 37], arrowright: ['ArrowRight', 39],
    enter: ['Enter', 13], space: [' ', 32], ' ': [' ', 32], escape: ['Escape', 27], esc: ['Escape', 27],
    tab: ['Tab', 9], backspace: ['Backspace', 8], w: ['w', 87], a: ['a', 65], s: ['s', 83], d: ['d', 68], p: ['p', 80], r: ['r', 82],
};

/**
 * Press keys on the page, as a person playing it would.
 *
 * A snake game was built and opened, and then could not be tried: "ArrowUp"
 * was sent to browser_click and browser_type, which look for something on
 * the page that reads "ArrowUp", and there is nothing. Keyboard games,
 * shortcuts and menus need the key itself.
 */
export async function press(keys: string, times = 1): Promise<string> {
    if (!socket) throw new BrowserError('No page is open. Use open_browser first.');
    const wanted = keys.split(/[\s,]+/).filter(Boolean);
    if (!wanted.length) throw new BrowserError('Say which key: ArrowUp, ArrowLeft, Enter, Space, Escape, or a letter.');
    const count = Math.max(1, Math.min(20, Math.floor(times) || 1));
    for (let round = 0; round < count; round += 1) {
        for (const name of wanted) {
            const known = KEYS[name.toLowerCase()];
            const [key, code] = known || [name, name.length === 1 ? name.toUpperCase().charCodeAt(0) : 0];
            const domCode = key.startsWith('Arrow') || key.length > 1 ? key : `Key${key.toUpperCase()}`;
            for (const type of ['keyDown', 'keyUp']) {
                await send('Input.dispatchKeyEvent', {
                    type, key, code: key === ' ' ? 'Space' : domCode, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code,
                    ...(type === 'keyDown' && key.length === 1 ? { text: key } : {}),
                });
            }
            await new Promise((r) => setTimeout(r, 120));
        }
    }
    await new Promise((r) => setTimeout(r, 500));
    return `Pressed ${wanted.join(', ')}${count > 1 ? ` ${count} times` : ''}. Use browser_check to see what changed.`;
}

/** Reload and report, which is the whole loop after a fix. */
export async function reload(): Promise<string> {
    if (!socket) throw new BrowserError('No page is open. Use open_browser first.');
    collected.console.length = 0;
    collected.exceptions.length = 0;
    collected.failedRequests.length = 0;
    await send('Page.reload', { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 2000));
    return check();
}

function rejectPending(): void {
    // Clearing the map alone left each awaiting promise unresolved forever:
    // its timeout saw no entry and also declined to reject it.
    for (const waiting of pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new BrowserError('The browser was closed before the command finished.'));
    }
    pending.clear();
}

export async function close(): Promise<void> {
    try { socket?.close(); } catch { /* already gone */ }
    socket = null;
    rejectPending();
    if (child && child.exitCode === null) {
        try { child.kill(); } catch { /* already gone */ }
    }
    child = null;
    currentUrl = '';
}

/** Scroll up or down and report what is now in view. */
export async function scroll(direction: 'up' | 'down' = 'down'): Promise<string> {
    if (!socket) throw new BrowserError('No page is open. Use open_browser first.');
    const delta = direction === 'up' ? -500 : 500;
    await send('Runtime.evaluate', {
        expression: `window.scrollBy(0, ${delta})`,
        returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 350));
    return check();
}

/** Live snapshot (title, URL, text, screenshot, clickable elements & errors) for the in-built Browser tab. */
export async function snapshot(): Promise<{
    open: boolean;
    url: string;
    title: string;
    screenshot: string;
    elements: string[];
    errors: string[];
    text: string;
}> {
    if (!socket) {
        return { open: false, url: '', title: '', screenshot: '', elements: [], errors: [], text: '' };
    }
    let url = currentUrl;
    let title = '';
    let text = '';
    let elements: string[] = [];
    let screenshot = '';
    try {
        const res = await send('Runtime.evaluate', {
            expression: `(() => {
                const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
                const nodes = Array.from(document.querySelectorAll(
                    'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab]'
                ));
                const seen = new Set();
                const els = [];
                for (const el of nodes) {
                    const r = el.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0) continue;
                    const label = norm(el.getAttribute('aria-label') || el.value || el.placeholder || el.getAttribute('title') || el.innerText || el.textContent);
                    if (!label || seen.has(label)) continue;
                    seen.add(label);
                    els.push(label.slice(0, 80));
                    if (els.length >= 35) break;
                }
                return {
                    url: location.href || '',
                    title: document.title || '',
                    text: (document.body ? document.body.innerText : '').slice(0, 1500),
                    elements: els,
                };
            })()`,
            returnByValue: true,
        });
        const v = res?.result?.value;
        if (v) {
            url = String(v.url || url);
            title = String(v.title || '');
            text = String(v.text || '');
            elements = Array.isArray(v.elements) ? v.elements : [];
        }
    } catch { /* page may be navigating */ }
    try {
        const cap = await send('Page.captureScreenshot', { format: 'jpeg', quality: 65 });
        if (cap?.data) screenshot = `data:image/jpeg;base64,${cap.data}`;
    } catch { /* headless capture optional */ }
    const errors = [
        ...collected.exceptions,
        ...collected.console,
        ...collected.failedRequests,
    ].slice(-12);
    return { open: true, url, title, screenshot, elements, errors, text };
}

/** True when a window is open, so the panel can say so. */
export function isOpen(): boolean {
    return Boolean(socket);
}
