import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TerminalSquare, X, Loader2, ShieldAlert } from 'lucide-react';
import { API_BASE } from '../context/AuthContext';

/**
 * A terminal.
 *
 * There was not one before. What looked like one on the extensions screen -
 * "PowerShell & Terminal Executor", listed as Running - was a name in a
 * hardcoded array with nothing behind it.
 *
 * What you type runs: your machine, your shell, no allowlist and no
 * confirmation, because an allowlist would defeat the reason you opened a
 * terminal. What the model produces does not run - it arrives as a block with
 * an Approve button, because a model can be wrong and it reads pages and
 * documents that can carry instructions written to be obeyed.
 */
const TerminalPanel = ({ isOpen, onClose }) => {
  const [lines, setLines] = useState([]);
  const [command, setCommand] = useState('');
  const [running, setRunning] = useState(false);
  const [context, setContext] = useState(null);

  /* The prompt, and the example, belong to the shell that is actually
     running.
     The prompt was a hardcoded ">" everywhere, and the placeholder suggested
     `git status` whatever the machine was - so a Windows terminal and a Linux
     one looked identical and neither looked like itself. The backend already
     reports which shell it started; this uses it rather than guessing from
     the browser, because the shell is the backend's fact and on a phone
     paired to a PC the two are different machines. */
  const shellName = String(context?.shell || '').toLowerCase();
  const shellStyle = shellName.startsWith('pwsh') || shellName.startsWith('powershell')
    ? { prompt: 'PS>', example: 'Get-ChildItem' }
    : shellName.startsWith('cmd')
      ? { prompt: 'C:>', example: 'dir' }
      : shellName
        ? { prompt: '$', example: 'ls -la' }
        // Nothing known yet. A neutral mark rather than a wrong one.
        : { prompt: '>', example: 'git status' };
  const [pending, setPending] = useState(null);
  /* Where commands run: this computer, or a saved SSH host. Key-based login
     only - there is nowhere here to type a password, and none is stored. */
  const [profiles, setProfiles] = useState([]);
  const [target, setTarget] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', user: '', host: '', port: '22', key: '' });
  const [profileError, setProfileError] = useState('');
  const loadProfiles = useCallback(() => fetch(`${API_BASE}/api/terminal/ssh-profiles`, { credentials: 'include' })
    .then((r) => (r.ok ? r.json() : { profiles: [] }))
    .then((d) => setProfiles(d.profiles || []))
    .catch(() => setProfiles([])), []);
  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileError('');
    const res = await fetch(`${API_BASE}/api/terminal/ssh-profiles`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setProfileError(data.detail || 'Not saved.'); return; }
    await loadProfiles();
    setTarget(data.profile.id);
    setAdding(false);
    setDraft({ name: '', user: '', host: '', port: '22', key: '' });
  };
  const removeProfile = async () => {
    await fetch(`${API_BASE}/api/terminal/ssh-profiles/${target}`, { method: 'DELETE', credentials: 'include' }).catch(() => null);
    setTarget('');
    loadProfiles();
  };
  // Up and down through what you have typed, like any other shell.
  const [history, setHistory] = useState([]);
  const [historyAt, setHistoryAt] = useState(-1);

  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/terminal/context`, { credentials: 'include' });
        if (res.ok) setContext(await res.json());
      } catch  { /* the header just stays quiet */ }
    })();
    loadProfiles();
    inputRef.current?.focus();
  }, [isOpen, loadProfiles]);

  // Escape closes it, as every other dialog in the app does (2026-11-22).
  useEffect(() => {
    if (!isOpen) return undefined;
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [isOpen, onClose]);

  useEffect(() => {
    // Follow the output, the way a terminal does.
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const send = useCallback(async (text, source = 'user') => {
    const trimmed = (text || '').trim();
    if (!trimmed || running) return;
    setRunning(true);
    setPending(null);
    setLines((previous) => [...previous, { kind: 'command', text: trimmed }]);

    try {
      const res = await fetch(`${API_BASE}/api/terminal/run`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: trimmed, source, ssh_profile: target || undefined }),
      });
      if (!res.ok || !res.body) {
        const detail = await res.json().catch(() => null);
        setLines((p) => [...p, { kind: 'error', text: detail?.detail || `HTTP ${res.status}` }]);
        return;
      }

      // Output is streamed line by line rather than buffered, so a long build
      // shows progress instead of sitting blank until it ends.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let carry = '';
      for (;;) {
        const { value, done } = await reader.read();
        // The last line may come without a newline - the whole of a
        // "needs_approval" reply does - and was left in `carry` unread, so
        // SMARAN's own commands asked for approval that never appeared.
        if (!done) carry += decoder.decode(value, { stream: true });
        const parts = carry.split('\n');
        carry = done ? '' : (parts.pop() || '');
        for (const part of parts) {
          if (!part.trim()) continue;
          let event;
          try { event = JSON.parse(part); } catch  { continue; }
          if (event.type === 'needs_approval') {
            setPending(event);
          } else if (event.type === 'output') {
            setLines((p) => [...p, { kind: 'output', text: event.text }]);
          } else if (event.type === 'error') {
            setLines((p) => [...p, { kind: 'error', text: event.text }]);
          } else if (event.type === 'exit') {
            setLines((p) => [...p, { kind: event.code === 0 ? 'exit' : 'error', text: event.text }]);
          }
        }
        if (done) break;
      }
    } catch (err) {
      setLines((p) => [...p, { kind: 'error', text: String(err).slice(0, 200) }]);
    } finally {
      setRunning(false);
      inputRef.current?.focus();
    }
  }, [running, target]);

  const submit = (event) => {
    event.preventDefault();
    const text = command.trim();
    if (!text) return;
    setHistory((h) => [text, ...h.filter((x) => x !== text)].slice(0, 100));
    setHistoryAt(-1);
    setCommand('');
    send(text, 'user');
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl sm:h-[70vh] sm:rounded-2xl transition-colors">

        <header className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 bg-zinc-50 dark:bg-zinc-950">
          <TerminalSquare className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black text-zinc-900 dark:text-white">Terminal</p>
            <p className="truncate font-mono text-[10px] text-zinc-600 dark:text-zinc-400">
              {target
                ? `ssh · ${profiles.find((p) => p.id === target)?.name || ''}`
                : context ? `${context.shell} · ${context.cwd}` : 'Asking where commands will run…'}
            </p>
          </div>
          <select
            aria-label="Run commands on"
            value={adding ? '__add' : target}
            onChange={(e) => {
              if (e.target.value === '__add') { setAdding(true); return; }
              setAdding(false);
              setTarget(e.target.value);
            }}
            className="max-w-[40%] shrink rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-bold text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <option value="">This computer</option>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} (SSH)</option>)}
            <option value="__add">+ Add an SSH host…</option>
          </select>
          {target && !adding && (
            <button type="button" onClick={removeProfile} title="Forget this host"
                    className="shrink-0 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-bold text-zinc-600 dark:text-zinc-400 dark:border-zinc-700">
              Forget
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close terminal"
            className="shrink-0 rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white cursor-pointer transition">
            <X className="h-4 w-4" />
          </button>
        </header>

        {adding && (
          <form onSubmit={saveProfile} className="grid grid-cols-2 gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3 text-[11px] dark:border-zinc-800 dark:bg-zinc-950 sm:grid-cols-5">
            {[['name', 'Name (optional)'], ['user', 'User'], ['host', 'Host or IP'], ['port', 'Port'], ['key', 'Key file (optional)']].map(([field, label]) => (
              <input key={field} aria-label={label} placeholder={label} value={draft[field]}
                     onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))}
                     className="min-w-0 rounded-lg border border-zinc-300 bg-white px-2 py-1 font-mono dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
            ))}
            <p className="col-span-2 text-zinc-600 dark:text-zinc-400 sm:col-span-4">
              Logs in with your SSH key (ssh-agent or the key file) - no passwords. Each command runs as one ssh call.
              {profileError && <span className="ml-1 text-rose-500">{profileError}</span>}
            </p>
            <div className="flex gap-2">
              <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-1 font-bold text-white">Save</button>
              <button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-zinc-300 px-3 py-1 font-bold dark:border-zinc-700">Cancel</button>
            </div>
          </form>
        )}

        {/* Terminal Screen Body */}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono text-[12px] leading-relaxed bg-[#0c0d10] text-zinc-200">
          {lines.length === 0 && (
            <p className="text-zinc-600 dark:text-zinc-400">
              Type a command. It runs in {context?.shell || 'your shell'}, as you, with no
              allowlist — this is your machine.
            </p>
          )}
          {lines.map((line, index) => (
            <pre key={index} className={`whitespace-pre-wrap break-words ${
              line.kind === 'command' ? 'mt-2 font-bold text-cyan-300'
                : line.kind === 'error' ? 'text-rose-400'
                : line.kind === 'exit' ? 'text-zinc-500'
                : 'text-zinc-300'
            }`}>
              {line.kind === 'command' ? `> ${line.text}` : line.text}
            </pre>
          ))}
          {running && (
            <p className="mt-1 flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
              <Loader2 className="h-3 w-3 animate-spin" /> running…
            </p>
          )}
        </div>

        {/* A command the model wrote. It has not run and will not until you
            say so - shown in full, because approving something you cannot
            read is not approval. */}
        {pending && (
          <div className="border-t border-amber-700/50 bg-amber-950/30 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" /> SMARAN.AI wants to run this
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded-lg bg-black/40 px-2.5 py-2 font-mono text-[11px] text-amber-100">
              {pending.command}
            </pre>
            <p className="mt-1.5 text-[10px] leading-4 text-amber-200/70">
              It runs as you and can change anything you can change. Read it first.
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => send(pending.command, 'user')}
                className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-[11px] font-black text-amber-200 hover:bg-amber-500/30 cursor-pointer">
                Approve and run
              </button>
              <button type="button" onClick={() => setPending(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-white cursor-pointer">
                No
              </button>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex items-center gap-2 border-t border-zinc-200 dark:border-zinc-800 px-4 py-3 bg-zinc-50 dark:bg-zinc-950">
          <span className="shrink-0 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">{shellStyle.prompt}</span>
          <input
            ref={inputRef}
            aria-label="Terminal command"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                const next = Math.min(historyAt + 1, history.length - 1);
                if (next >= 0) { setHistoryAt(next); setCommand(history[next]); }
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                const next = historyAt - 1;
                setHistoryAt(next);
                setCommand(next >= 0 ? history[next] : '');
              }
            }}
            disabled={running}
            spellCheck={false}
            autoComplete="off"
            placeholder={running ? 'waiting for the command to finish…' : shellStyle.example}
            className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-zinc-900 dark:text-zinc-100 outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-500 disabled:opacity-50"
          />
        </form>
      </div>
    </div>
  );
};

export default TerminalPanel;
