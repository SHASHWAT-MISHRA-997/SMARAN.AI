/**
 * What is running right now, so the panel can show it and stop it.
 *
 * A command the agent started ran out of sight: the transcript said "running
 * npm test" and then nothing until it ended, up to five minutes later, with no
 * way to see that it was still alive or to stop just that one thing without
 * stopping the whole run. Every long-lived piece of work registers here - the
 * agent run itself, each swarm agent, each shell command - and the panel's
 * Background tasks pane is drawn from this list.
 *
 * A job that has ended is kept for a short while, so a command that failed in
 * the background can still be read after the fact, then dropped.
 */

export type JobKind = 'run' | 'agent' | 'command';
export type JobState = 'running' | 'done' | 'failed' | 'stopped';

export interface Job {
    id: number;
    kind: JobKind;
    label: string;
    startedAt: number;
    endedAt?: number;
    state: JobState;
    /** The last lines it printed, for a command. */
    tail: string;
}

interface Live extends Job {
    stop?: () => void;
}

/** Finished jobs kept for the pane. */
const KEEP_FINISHED = 12;
const TAIL_CHARS = 2000;

const jobs = new Map<number, Live>();
let nextId = 1;
const listeners = new Set<() => void>();
let pending: NodeJS.Timeout | undefined;

/** Change notices are batched: a chatty command printing every millisecond
 *  would otherwise redraw the pane on every line. */
function changed(): void {
    if (pending) return;
    pending = setTimeout(() => {
        pending = undefined;
        for (const listener of listeners) {
            try { listener(); } catch { /* a broken listener must not stop the rest */ }
        }
    }, 150);
}

export function onJobsChanged(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function startJob(kind: JobKind, label: string, stop?: () => void): number {
    const id = nextId++;
    jobs.set(id, { id, kind, label: label.slice(0, 200), startedAt: Date.now(), state: 'running', tail: '', stop });
    changed();
    return id;
}

export function appendOutput(id: number, text: string): void {
    const job = jobs.get(id);
    if (!job) return;
    job.tail = (job.tail + text).slice(-TAIL_CHARS);
    changed();
}

export function endJob(id: number, state: Exclude<JobState, 'running'>): void {
    const job = jobs.get(id);
    if (!job || job.state !== 'running') return;
    job.state = state;
    job.endedAt = Date.now();
    job.stop = undefined;
    const finished = [...jobs.values()].filter((j) => j.state !== 'running');
    for (const old of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) {
        jobs.delete(old.id);
    }
    changed();
}

/** True when there was something running under that id to stop. */
export function stopJob(id: number): boolean {
    const job = jobs.get(id);
    if (!job || job.state !== 'running') return false;
    const stop = job.stop;
    endJob(id, 'stopped');
    try { stop?.(); } catch { /* already gone */ }
    return true;
}

/** Newest first, running before finished. Copies, so a caller cannot edit them. */
export function listJobs(): Job[] {
    return [...jobs.values()]
        .sort((a, b) => (a.state === 'running' ? 0 : 1) - (b.state === 'running' ? 0 : 1) || b.startedAt - a.startedAt)
        .map(({ id, kind, label, startedAt, endedAt, state, tail }) => ({ id, kind, label, startedAt, endedAt, state, tail }));
}

/** For tests. */
export function resetJobs(): void {
    jobs.clear();
    nextId = 1;
}
