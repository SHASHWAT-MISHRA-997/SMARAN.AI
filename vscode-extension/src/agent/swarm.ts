/**
 * /swarm: one request, several agents working on it at the same time.
 *
 * Before this, /swarm handed the request to the SMARAN.AI app's orchestrator
 * and printed its progress in an Output channel - with the app closed it did
 * nothing, and with it open the work happened in another window. Agents
 * working side by side, each on its own part, visible as they go, is what
 * the word promises (and what Antigravity's agent manager does), so that is
 * what this does, inside the panel, with the model already chosen here:
 *
 *   1. A planner splits the request into 2-4 parts that touch different
 *      files. A request that does not split runs as one part.
 *   2. Each part gets its own agent, all started at once. The panel's step
 *      list shows one row per agent: waiting, working (and on what), done.
 *   3. When they have all finished, the ordinary agent takes the request
 *      again with what each one did, checks the whole and fixes the seams.
 *
 * Agents share one folder, so the planner is told to give each a separate
 * set of files, and each agent is told which files are its own. Approvals are
 * asked one at a time - two dialogs racing each other is how a person ends
 * up approving the wrong command.
 */

import type { AgentEvent } from './loop';
import type { Choice, Message } from './models';

export interface SwarmPart {
    title: string;
    task: string;
    files: string[];
}

export interface SwarmAgent extends SwarmPart {
    id: number;
    state: 'todo' | 'doing' | 'done';
    now: string;
    failed?: string;
    summary?: string;
}

/** Most agents at once. More than four on a free tier is mostly rate limits. */
export const MAX_AGENTS = 4;
/** Steps each agent gets: room to build its part, not to wander. */
export const AGENT_STEPS = 30;

const PLANNER = `You split one software request into parts that separate agents will build AT THE SAME TIME in the same project folder.

Rules:
- 2 to ${MAX_AGENTS} parts. If the request cannot be split without two parts editing the same file, return exactly 1 part.
- Each part must be complete on its own and must name the files it will create or change. No two parts may share a file.
- Do not add a "test everything" or "review" part: that happens after all parts finish.
- Write each task as a full instruction for an agent that has not seen the request.

Reply with JSON only, no prose, in this shape:
{"parts":[{"title":"short name","task":"full instruction","files":["path/one","path/two"]}]}`;

/** The parts, from the planner's reply. Anything unusable becomes one part. */
export function parsePlan(reply: string, request: string): SwarmPart[] {
    const one = [{ title: 'Whole request', task: request, files: [] as string[] }];
    const start = reply.indexOf('{');
    const end = reply.lastIndexOf('}');
    if (start < 0 || end <= start) return one;
    let parsed: unknown;
    try {
        parsed = JSON.parse(reply.slice(start, end + 1));
    } catch {
        return one;
    }
    const raw = (parsed as { parts?: unknown })?.parts;
    if (!Array.isArray(raw)) return one;
    const parts: SwarmPart[] = [];
    const claimed = new Set<string>();
    for (const item of raw.slice(0, MAX_AGENTS)) {
        const p = item as Partial<SwarmPart>;
        const task = String(p?.task || '').trim();
        if (!task) continue;
        const files = (Array.isArray(p.files) ? p.files : []).map((f) => String(f).trim().replace(/\\/g, '/')).filter(Boolean);
        // Two agents on one file overwrite each other: a plan that does it is
        // not a parallel plan, whatever it says.
        if (files.some((f) => claimed.has(f.toLowerCase()))) return one;
        files.forEach((f) => claimed.add(f.toLowerCase()));
        parts.push({ title: String(p.title || task).trim().slice(0, 60), task, files });
    }
    return parts.length ? parts : one;
}

export async function plan(
    request: string,
    complete: (messages: Message[], choice: Choice) => Promise<string>,
    choice: Choice,
    projectFiles: string[],
): Promise<SwarmPart[]> {
    const listing = projectFiles.length
        ? `\n\nFiles in the project now (first ${projectFiles.length}):\n${projectFiles.join('\n')}`
        : '\n\nThe project folder is empty.';
    try {
        const reply = await complete([
            { role: 'system', content: PLANNER },
            { role: 'user', content: `Request:\n${request}${listing}` },
        ], choice);
        return parsePlan(reply, request);
    } catch {
        return parsePlan('', request);
    }
}

/** What one agent is told: its part, its files, and that others are working beside it. */
export function agentTask(part: SwarmPart, request: string, others: SwarmPart[]): string {
    const mine = part.files.length ? part.files.join(', ') : 'the files this part needs';
    const theirs = others.flatMap((o) => o.files);
    return `You are one of ${others.length + 1} agents working on the same project at the same time.

The whole request: ${request}

YOUR PART - ${part.title}:
${part.task}

Your files: ${mine}.${theirs.length ? `\nOther agents are writing these right now - do not edit them: ${theirs.join(', ')}.` : ''}
Build your part completely, check it works as far as you can on its own, then finish with a short summary of what you made and anything the other parts must know (names, routes, exports).`;
}

/** The one line a row shows while its agent works. */
export function describe(event: AgentEvent): string {
    switch (event.type) {
        case 'tool_call': {
            const args = (event as { args?: Record<string, unknown> }).args || {};
            const target = String(args.path ?? args.command ?? args.url ?? args.pattern ?? '').slice(0, 70);
            return `${(event as { name: string }).name}${target ? ` ${target}` : ''}`;
        }
        case 'thinking':
            return 'thinking';
        case 'error':
            return `stopped: ${String((event as { message?: string }).message || '').slice(0, 80)}`;
        case 'done':
            return 'finished';
        default:
            return '';
    }
}

/** The step-list rows for the agents as they stand. */
export function rows(agents: SwarmAgent[]): { state: 'todo' | 'doing' | 'done'; text: string }[] {
    return agents.map((a) => ({
        state: a.state,
        text: `Agent ${a.id} · ${a.title}${a.failed ? ` - stopped: ${a.failed.slice(0, 80)}`
            : a.state === 'doing' && a.now ? ` - ${a.now}` : a.state === 'done' ? ' - done' : ''}`,
    }));
}

/** One approval at a time, in the order they were asked. */
export function oneAtATime<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
    let queue: Promise<unknown> = Promise.resolve();
    return (...args: A) => {
        const next = queue.then(() => fn(...args));
        queue = next.catch(() => undefined);
        return next;
    };
}

/** What the checking run is asked, after every agent has finished. */
export function verifyTask(request: string, agents: SwarmAgent[]): string {
    const report = agents.map((a) => `- Agent ${a.id} (${a.title})${a.failed ? ` STOPPED: ${a.failed}` : ''}: ${a.summary || 'no summary'}`).join('\n');
    return `${agents.length} agents just worked on this request in parallel:\n\n${request}\n\nWhat each reported:\n${report}\n\n`
        + 'Now check the whole result as one project: read what they wrote, make the parts fit together (imports, names, routes), '
        + 'finish anything an agent left undone or stopped on, run the build or tests, and fix what fails. Then say plainly what works and what does not.';
}
