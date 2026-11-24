import React, { memo, useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Cpu,
  FileText,
  FolderPlus,
  FolderTree,
  GitBranch,
  Layers,
  ListChecks,
  Loader2,
  Pencil,
  Play,
  Send,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { API_BASE } from '../context/AuthContext';
import { summarize } from '../utils/agentEvents.js';

/**
 * What SMARAN Code did, step by step — enterprise agent timeline with live
 * engineering checklist, multi-edit diff previews, mid-run steering & stop,
 * explicit Allow/Deny approvals, and 1-click checkpoint Undo.
 */

const ICONS = {
  read_file: FileText,
  write_file: Pencil,
  edit_file: Pencil,
  multi_edit: Layers,
  create_folder: FolderPlus,
  run_command: Terminal,
  run_python: Terminal,
  git: GitBranch,
  search: Search,
  grep_regex: Search,
  glob_files: FolderTree,
  list_files: FolderTree,
  repo_map: FolderTree,
  diagnostics: Activity,
  update_todo: ListChecks,
  scaffold_project: FolderPlus,
  verify_app: Play,
  delegate_subagent: Cpu,
  parallel_subagents: Cpu,
  search_memory: Brain,
  save_memory: Brain,
  snapshot: Camera,
  restore_snapshot: Camera,
  create_skill: Brain,
  architect_plan: Brain,
  planner_handback: Brain,
  security_audit: ShieldCheck,
};

function Detail({ name, args }) {
  if (name === 'edit_file') {
    return (
      <div className="space-y-1">
        <pre className="overflow-x-auto rounded-lg bg-rose-500/10 p-2 text-[11px] text-rose-200 whitespace-pre-wrap">- {args.find}</pre>
        <pre className="overflow-x-auto rounded-lg bg-emerald-500/10 p-2 text-[11px] text-emerald-200 whitespace-pre-wrap">+ {args.replace}</pre>
      </div>
    );
  }
  if (name === 'multi_edit') {
    let list = [];
    try {
      list = typeof args.edits === 'string' ? JSON.parse(args.edits) : (Array.isArray(args.edits) ? args.edits : []);
    } catch {
      list = [];
    }
    if (!Array.isArray(list) || !list.length) {
      return <pre className="max-h-48 overflow-auto rounded-lg bg-zinc-950 p-2 text-[11px] text-zinc-300 whitespace-pre-wrap">{String(args.edits || '')}</pre>;
    }
    return (
      <div className="space-y-1.5">
        {list.slice(0, 8).map((ed, idx) => (
          <div key={idx} className="space-y-1 rounded-lg border border-zinc-800/80 p-1.5">
            <pre className="overflow-x-auto rounded bg-rose-500/10 p-1.5 text-[11px] text-rose-200 whitespace-pre-wrap">- {ed.find}</pre>
            <pre className="overflow-x-auto rounded bg-emerald-500/10 p-1.5 text-[11px] text-emerald-200 whitespace-pre-wrap">+ {ed.replace}</pre>
          </div>
        ))}
      </div>
    );
  }
  if (name === 'write_file' || name === 'run_python') {
    const body = name === 'write_file' ? args.content : args.code;
    return <pre className="max-h-64 overflow-auto rounded-lg bg-zinc-950 p-2 text-[11px] text-zinc-300 whitespace-pre-wrap">{String(body || '').slice(0, 6000)}</pre>;
  }
  if (name === 'run_command' || name === 'git' || name === 'verify_app') {
    const line = name === 'git'
      ? `git ${args.subcommand || ''}`
      : name === 'verify_app'
        ? [args.test_command && `tests: ${args.test_command}`, args.start_command && `serve: ${args.start_command}`, args.url && `probe: ${args.url}`].filter(Boolean).join(' · ')
        : args.command;
    return <pre className="rounded-lg bg-zinc-950 p-2 font-mono text-[11px] text-amber-200 whitespace-pre-wrap">$ {line}</pre>;
  }
  if (name === 'delegate_subagent' || name === 'parallel_subagents') {
    return (
      <pre className="max-h-44 overflow-auto rounded-lg bg-zinc-950 p-2 text-[11px] text-cyan-200 whitespace-pre-wrap">
        {String(args.instruction || args.tasks || '').slice(0, 3000)}
      </pre>
    );
  }
  if (name === 'scaffold_project') {
    return (
      <div className="rounded-lg bg-zinc-950 px-2.5 py-1.5 text-[11px] text-cyan-200">
        Template: <span className="font-mono font-bold">{args.template}</span> · App: <span className="font-mono">{args.name || 'app'}</span>
        {args.path ? <> · Folder: <span className="font-mono">{args.path}</span></> : null}
      </div>
    );
  }
  return null;
}

function formatElapsed(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

const TodoBoard = memo(function TodoBoard({ todos, steps, live }) {
  const [collapsed, setCollapsed] = useState(false);
  const [startedAt] = useState(() => Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!live) return undefined;
    const tick = () => setElapsedSec(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [live, startedAt]);

  const items = Array.isArray(todos) && todos.length
    ? todos
    : (Array.isArray(steps) ? steps.map((s) => ({
      id: s.step,
      title: summarize(s.name, s.arguments),
      status: s.status === 'running' ? 'in_progress' : s.status === 'declined' ? 'failed' : s.status,
    })) : []);

  if (!items.length) return null;
  const doneCount = items.filter((t) => t.status === 'done').length;
  const r = 5.2;
  const circumference = 2 * Math.PI * r;
  const ratio = items.length ? doneCount / items.length : 0;
  const offset = circumference * (1 - ratio);

  return (
    <div className="mb-2.5" aria-label="Engineering checklist">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="mb-1.5 flex w-full items-center gap-2 text-left text-[12px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
      >
        <span className="font-medium">
          {elapsedSec > 0 ? `Worked for ${formatElapsed(elapsedSec)}` : (live ? 'Working…' : 'Steps')}
        </span>
        {collapsed ? <ChevronRight className="h-3.5 w-3.5 opacity-70" /> : <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
        <svg width="14" height="14" viewBox="0 0 16 16" className="shrink-0 -rotate-90" aria-hidden="true">
          <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.8" />
          <circle
            cx="8"
            cy="8"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray={circumference.toFixed(2)}
            strokeDashoffset={offset.toFixed(2)}
            strokeLinecap="round"
          />
        </svg>
        <span className="font-mono text-[12px] text-zinc-600 dark:text-zinc-300">
          {doneCount}/{items.length} steps
        </span>
      </button>
      {!collapsed && (
        <div className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-[#121318] px-3.5 py-2.5 shadow-sm">
          <ul className="space-y-1.5 text-[12px]">
            {items.map((t, idx) => (
              <li key={t.id || idx} className="flex items-center gap-2.5">
                {t.status === 'done' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />}
                {t.status === 'in_progress' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-900 dark:text-white" />}
                {t.status === 'failed' && <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />}
                {(!t.status || t.status === 'pending') && <Circle className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-600" />}
                <span
                  className={
                    t.status === 'done'
                      ? 'text-zinc-500 dark:text-zinc-400'
                      : t.status === 'in_progress'
                        ? 'font-semibold text-zinc-950 dark:text-white'
                        : t.status === 'failed'
                          ? 'text-rose-400'
                          : 'text-zinc-600 dark:text-zinc-400'
                  }
                >
                  {t.title}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});

const Step = memo(function Step({ item, runId }) {
  const [open, setOpen] = useState(item.status === 'waiting');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const Icon = item.name === 'security_audit' && item.arguments?.passed === false
    ? ShieldAlert
    : (ICONS[item.name] || Terminal);
  const waiting = item.status === 'waiting';

  useEffect(() => {
    if (waiting) {
      setOpen(true);
      setBusy(false);
    }
  }, [waiting]);

  const decide = async (approve) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/agent/approve`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ run_id: runId, step: item.step, approve, note: note.trim() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`);
      setNote('');
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const state = {
    running: <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />,
    waiting: <ShieldQuestion className="h-3.5 w-3.5 text-amber-400" />,
    done: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />,
    declined: <XCircle className="h-3.5 w-3.5 text-rose-400" />,
  }[item.status];

  return (
    <div className={`rounded-xl border ${waiting ? 'border-amber-500/50 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900/40'}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        {open ? <ChevronDown className="h-3.5 w-3.5 text-zinc-500" /> : <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />}
        <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-zinc-200">{summarize(item.name, item.arguments)}</span>
        {state}
      </button>
      {open && (
        <div className="space-y-2 border-t border-zinc-800 px-3 py-2">
          <Detail name={item.name} args={item.arguments || {}} />
          {item.result != null && (
            <pre className="max-h-56 overflow-auto rounded-lg bg-black/40 p-2 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap">{String(item.result).slice(0, 8000)}</pre>
          )}
        </div>
      )}
      {item.status === 'declined' && item.reason && (
        <p className="border-t border-rose-500/20 px-3 py-1.5 text-[11px] text-rose-300">{item.reason}</p>
      )}
      {waiting && (
        <div className="flex flex-wrap items-center gap-2 border-t border-amber-500/30 px-3 py-2">
          <span className="w-full text-[11px] font-bold text-amber-300">SMARAN Code wants to do this. Allow it?{item.reason ? ` (${item.reason})` : ''}</span>
          <input
            type="text"
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && runId) {
                e.preventDefault();
                decide(!e.shiftKey);
              }
            }}
            placeholder="Optional note (Enter = Allow, Shift+Enter = Deny / do instead)…"
            aria-label="Instructions to send with your decision"
            className="min-w-0 flex-1 rounded-lg border border-amber-500/30 bg-black/30 px-2.5 py-1.5 text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
          />
          <button type="button" disabled={busy || !runId} onClick={() => decide(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-black text-white hover:bg-emerald-500 disabled:opacity-50">{note.trim() ? 'Allow + note' : 'Allow'}</button>
          <button type="button" disabled={busy || !runId} onClick={() => decide(false)} className="rounded-lg border border-rose-500/50 px-3 py-1.5 text-[11px] font-black text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-50">{note.trim() ? 'Do this instead' : 'Deny'}</button>
          {error && <span className="w-full text-[11px] text-rose-400">{error}</span>}
          {!runId && <span className="w-full text-[11px] text-rose-400">Waiting for run handshake…</span>}
        </div>
      )}
      {item.note && (
        <p className="border-t border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-300">You said: {item.note}</p>
      )}
    </div>
  );
});

const LiveSteerBar = memo(function LiveSteerBar({ runId }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  if (!runId) return null;

  const steer = async (e) => {
    e.preventDefault();
    if (!note.trim() || busy) return;
    setBusy(true);
    setStatus('');
    try {
      const res = await fetch(`${API_BASE}/api/agent/runs/${encodeURIComponent(runId)}/steer`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: note.trim() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`);
      setNote('');
      setStatus('Sent to agent — applies before next step.');
    } catch (err) {
      setStatus(err.message || 'Could not steer run');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await fetch(`${API_BASE}/api/agent/runs/${encodeURIComponent(runId)}/cancel`, {
        method: 'POST',
        credentials: 'include',
      });
      setStatus('Stopping after current step…');
    } catch {
      setStatus('Stop request failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={steer} className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-950/20 px-2.5 py-2" aria-label="Steer running agent">
      <input
        type="text"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Steer live while it works (e.g. 'Use SQLite + Tailwind dark mode')…"
        className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-black/40 px-2.5 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
      />
      <button type="submit" disabled={busy || !note.trim()} className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-cyan-500 disabled:opacity-40">
        <Send className="h-3 w-3" /> Steer
      </button>
      <button type="button" onClick={stop} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 px-2.5 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-40">
        <Square className="h-3 w-3" /> Stop
      </button>
      {status && <span className="w-full text-[10px] text-cyan-300">{status}</span>}
    </form>
  );
});

/** After a run that changed files: what changed, and one click to put it all back. */
function UndoRun({ runId }) {
  const [info, setInfo] = useState(null);
  const [state, setState] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`${API_BASE}/api/agent/runs/${encodeURIComponent(runId)}/changes`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => {});
  }, [runId]);

  const undo = async () => {
    if (!window.confirm('Put back every file this run wrote or edited, and delete the files it created?')) return;
    setState('working');
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/agent/runs/${encodeURIComponent(runId)}/undo`, { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setState(`Undone: ${data.restored.length} restored, ${data.removed.length} removed${data.errors.length ? `, ${data.errors.length} could not be undone` : ''}.`);
    } catch (e) {
      setError(e.message);
      setState('');
    }
  };

  if (!info?.exists) return null;
  const done = info.undone || state.startsWith('Undone');
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-[11px]">
      <span className="text-zinc-300">
        {info.files.length} file{info.files.length === 1 ? '' : 's'} changed:{' '}
        <span className="font-mono text-zinc-400">{info.files.map((f) => `${f.path}${f.created ? ' (new)' : ''}`).join(', ')}</span>
      </span>
      {done ? (
        <span className="ml-auto font-bold text-emerald-300">{state || 'Already undone.'}</span>
      ) : (
        <button type="button" onClick={undo} disabled={state === 'working'}
                className="ml-auto rounded-lg border border-zinc-600 px-2.5 py-1 font-bold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50">
          {state === 'working' ? 'Undoing…' : 'Undo this run'}
        </button>
      )}
      <span className="w-full text-[10px] text-zinc-500">Covers files SMARAN Code created, scaffolded, wrote, or edited.</span>
      {error && <span className="w-full text-rose-400">{error}</span>}
    </div>
  );
}

const AgentSteps = memo(function AgentSteps({ steps, runId, live, checkpoint, todos }) {
  if (!steps?.length && !todos?.length) {
    return live
      ? <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> SMARAN Code is planning and reading the workspace…</p>
      : null;
  }
  return (
    <div className="mb-3 space-y-1.5" aria-label="SMARAN Code steps">
      <TodoBoard todos={todos} steps={steps} live={live} />
      {(steps || []).map((item) => <Step key={item.step} item={item} runId={runId} />)}
      {live && <LiveSteerBar runId={runId} />}
      {checkpoint && !live && <UndoRun runId={checkpoint} />}
    </div>
  );
});

export default AgentSteps;
