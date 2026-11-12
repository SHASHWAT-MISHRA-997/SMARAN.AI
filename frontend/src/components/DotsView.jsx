import React, { useCallback, useEffect, useState } from 'react';
import { CircleDot, Plus, Play, Trash2, Send, Check, X, Loader2, Power, OctagonX, Webhook, Mail, Copy, Monitor, Hand, FolderOpen, Undo2 } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { ReplyText } from './PageInline';

/**
 * Dots: always-on agents, each with one standing goal (backend: app/dots.py).
 *
 * What the screen promises is what the backend does: a dot checks in on its
 * schedule on this computer while SMARAN is open, works in Smart approval
 * mode, and anything that would change or send something waits here for you.
 * Each dot has a computer of its own here - a browser that keeps its sign-ins,
 * and its folder - which you can watch and take over.
 */

const CHANNEL = { app: 'This app', telegram: 'Telegram', slack: 'Slack', phone: 'Paired phone' };
const EVERY = [[15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour'], [180, 'Every 3 hours'],
  [360, 'Every 6 hours'], [720, 'Twice a day'], [1440, 'Once a day'], [10080, 'Once a week']];

async function api(path, options = {}) {
  const res = await fetchWithAuth(`${API_BASE}/api/dots${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

function when(ts) {
  if (!ts) return 'never';
  return new Date(ts * 1000).toLocaleString();
}

/**
 * What a dot is (a specialist role) and what it may use. Choosing a role
 * picks its usual tools; any can then be ticked or unticked. The backend
 * refuses every tool outside the list (app/dots.py, app/agent/loop.py).
 */
function ToolPicker({ catalogue, value, onChange }) {
  if (!catalogue) return null;
  const tools = value.tools ?? catalogue.roles[value.role]?.tools ?? [];
  const toggle = (group) => onChange({ ...value, tools: tools.includes(group) ? tools.filter((t) => t !== group) : [...tools, group] });
  return (
    <div className="space-y-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Role</span>
        <select value={value.role} aria-label="Role" onChange={(e) => onChange({ role: e.target.value, tools: catalogue.roles[e.target.value].tools })}
                className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900">
          {Object.entries(catalogue.roles).map(([id, r]) => <option key={id} value={id}>{r.label}</option>)}
        </select>
      </label>
      {catalogue.roles[value.role]?.brief && <p className="text-[11px] text-zinc-500">{catalogue.roles[value.role].brief}</p>}
      <fieldset>
        <legend className="mb-1 text-xs font-semibold">It may use (reading its own folder always):</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(catalogue.tools).map(([group, label]) => (
            <label key={group} className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={tools.includes(group)} onChange={() => toggle(group)} className="accent-indigo-500" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/**
 * What wakes this dot besides its schedule (backend: app/dot_triggers.py): a
 * secret webhook URL, and new email in a mailbox it reads but never changes.
 */
function DotTriggers({ dot, act, busy }) {
  const blank = { host: '', port: 993, user: '', password: '', folder: 'INBOX', from_filter: '', subject_filter: '' };
  const [mailForm, setMailForm] = useState(null);
  const [copied, setCopied] = useState(false);
  const field = 'rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900';
  const fullUrl = dot.hook_url ? `${window.location.origin}${dot.hook_url}` : '';
  const set = (k) => (e) => setMailForm({ ...mailForm, [k]: k === 'port' ? Number(e.target.value) : e.target.value });
  return (
    <div className="space-y-2 rounded-xl border border-zinc-200 p-3 text-xs dark:border-zinc-800">
      <p className="font-bold">Also wake it when…</p>
      <div className="flex flex-wrap items-center gap-2">
        <Webhook className="h-3.5 w-3.5 text-indigo-500" />
        {dot.hook_url ? (
          <>
            <code className="max-w-full truncate rounded bg-zinc-100 px-1.5 py-0.5 dark:bg-zinc-800">{fullUrl}</code>
            <button type="button" title="Copy" onClick={() => { navigator.clipboard?.writeText(fullUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button type="button" disabled={!!busy} onClick={() => act('hook', () => api(`/${dot.id}/hook`, { method: 'POST' }))} className="underline">New URL</button>
            <button type="button" disabled={!!busy} onClick={() => act('hook', () => api(`/${dot.id}/hook`, { method: 'DELETE' }))} className="text-rose-500 underline">Remove</button>
          </>
        ) : (
          <button type="button" disabled={!!busy} onClick={() => act('hook', () => api(`/${dot.id}/hook`, { method: 'POST' }))} className="font-semibold text-indigo-600 underline dark:text-indigo-300">
            a webhook is called (make a secret URL)
          </button>
        )}
      </div>
      {dot.hook_url && <p className="text-[11px] text-zinc-500">POST JSON or text to it, from this PC or your network. Keep it secret: anyone with it can wake this dot.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Mail className="h-3.5 w-3.5 text-indigo-500" />
        {dot.email ? (
          <>
            <span>new mail to <b>{dot.email.user}</b> ({dot.email.folder}){dot.email.from ? ` from “${dot.email.from}”` : ''}{dot.email.subject ? ` with “${dot.email.subject}” in the subject` : ''}</span>
            <button type="button" disabled={!!busy} onClick={() => act('mail', () => api(`/${dot.id}/email`, { method: 'DELETE' }))} className="text-rose-500 underline">Remove</button>
          </>
        ) : !mailForm && (
          <button type="button" onClick={() => setMailForm(blank)} className="font-semibold text-indigo-600 underline dark:text-indigo-300">an email arrives (read-only)</button>
        )}
      </div>
      {dot.email?.error && <p className="text-[11px] text-rose-500">{dot.email.error}</p>}
      {dot.email?.last_check > 0 && !dot.email.error && <p className="text-[11px] text-zinc-500">Last checked {when(dot.email.last_check)}.</p>}
      {mailForm && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input className={field} placeholder="Mail server, e.g. imap.gmail.com" value={mailForm.host} onChange={set('host')} aria-label="Mail server" />
            <input className={`${field} w-20`} type="number" value={mailForm.port} onChange={set('port')} aria-label="Port" />
            <input className={field} placeholder="Your address" value={mailForm.user} onChange={set('user')} aria-label="Email address" />
            <input className={field} type="password" placeholder="App password" value={mailForm.password} onChange={set('password')} aria-label="App password" autoComplete="new-password" />
            <input className={field} placeholder="Folder" value={mailForm.folder} onChange={set('folder')} aria-label="Folder" />
            <input className={field} placeholder="Only from (optional)" value={mailForm.from_filter} onChange={set('from_filter')} aria-label="Only from" />
            <input className={field} placeholder="Subject contains (optional)" value={mailForm.subject_filter} onChange={set('subject_filter')} aria-label="Subject contains" />
          </div>
          <p className="text-[11px] text-zinc-500">Use an app password (Gmail, Outlook: Security → App passwords). It is kept encrypted on this PC. SMARAN only reads: nothing is marked read, moved, deleted or sent, and mail already there is not reported.</p>
          <div className="flex gap-2">
            <button type="button" disabled={!!busy || !mailForm.host || !mailForm.user || !mailForm.password}
                    onClick={() => act('mail', async () => { await api(`/${dot.id}/email`, { method: 'PUT', body: JSON.stringify(mailForm) }); setMailForm(null); })}
                    className="rounded-lg bg-indigo-600 px-3 py-1 font-bold text-white disabled:opacity-50">{busy === 'mail' ? 'Checking…' : 'Save and check'}</button>
            <button type="button" onClick={() => setMailForm(null)} className="rounded-lg border border-zinc-300 px-3 py-1 dark:border-zinc-700">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function NewDot({ onMade, catalogue }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', goal: '', rules: '', every_minutes: 60, channel: 'app', role: 'general', tools: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'every_minutes' ? Number(e.target.value) : e.target.value });

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      await api('', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', goal: '', rules: '', every_minutes: 60, channel: 'app', role: 'general', tools: null });
      setOpen(false);
      onMade();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500">
        <Plus className="h-4 w-4" /> New dot
      </button>
    );
  }
  const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';
  return (
    <div className="w-full space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
      <input className={field} placeholder="Name, e.g. News watcher" value={form.name} onChange={set('name')} maxLength={60} />
      <textarea className={field} rows={3} placeholder="One clear goal, e.g. Every morning, find what changed in AI coding tools and tell me the 3 most important things."
                value={form.goal} onChange={set('goal')} maxLength={2000} />
      <textarea className={field} rows={2} placeholder="Your rules (optional), e.g. Never post anything. Ask me before writing to Notion."
                value={form.rules} onChange={set('rules')} maxLength={2000} />
      <div className="flex flex-wrap gap-3">
        <select className={`${field} w-auto`} value={form.every_minutes} onChange={set('every_minutes')} aria-label="How often">
          {EVERY.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <select className={`${field} w-auto`} value={form.channel} onChange={set('channel')} aria-label="Report to">
          {Object.entries(CHANNEL).map(([v, label]) => <option key={v} value={v}>Report to: {label}</option>)}
        </select>
      </div>
      <ToolPicker catalogue={catalogue} value={form} onChange={(v) => setForm({ ...form, ...v })} />
      {error && <p className="text-xs text-rose-500">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy || !form.name.trim() || form.goal.trim().length < 3} onClick={make}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {busy ? 'Making…' : 'Make it'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-4 py-2 text-sm">Cancel</button>
      </div>
    </div>
  );
}

/**
 * The dot's own computer (backend: app/dot_computer.py): its browser - with a
 * profile of its own whose sign-ins it keeps - its folder, and Take over.
 * Taking over opens the browser in a window and pauses the dot until you hand
 * it back; while you have it, the picture here follows what you do.
 */
function DotComputer({ dot }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const watching = open || dot.running || state?.taken;

  const refresh = useCallback(() => api(`/${dot.id}/computer`).then((s) => { setState(s); setError(''); })
    .catch((e) => setError(e.message)), [dot.id]);

  useEffect(() => {
    if (!watching) return undefined;
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [watching, refresh]);

  const act = async (what, fn) => {
    setBusy(what);
    setError('');
    try {
      const out = await fn();
      if (out && 'taken' in out) setState((s) => ({ ...s, ...out }));
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const taken = !!state?.taken;
  return (
    <div className={`rounded-xl border p-3 text-xs ${taken ? 'border-amber-500/60 bg-amber-500/5' : 'border-zinc-200 dark:border-zinc-800'}`}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 font-bold">
        <span className="flex items-center gap-1.5"><Monitor className="h-3.5 w-3.5" /> Its computer
          <span className="font-normal text-zinc-500">
            {taken ? '· you have it - the dot is paused' : state?.open ? `· ${state.action || 'browsing'}` : dot.running ? '· working' : ''}
          </span>
        </span>
        <span className="text-zinc-500">{open ? 'Hide' : 'Show'}</span>
      </button>
      {(open || taken) && (
        <div className="mt-2 space-y-2">
          {state?.screenshot ? (
            <div>
              <img src={state.screenshot} alt={`What ${dot.name}'s browser shows`} className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800" />
              <p className="mt-1 truncate text-[11px] text-zinc-500" title={state.url}>{state.title || state.url}</p>
            </div>
          ) : (
            <p className="text-[11px] text-zinc-500">
              Its browser is closed. It opens, with no window, when the dot browses - or in a window when you take over.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {taken ? (
              <button type="button" disabled={!!busy} onClick={() => act('back', () => api(`/${dot.id}/computer/hand-back`, { method: 'POST' }))}
                      className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white disabled:opacity-50">
                <Undo2 className="h-3.5 w-3.5" /> Hand back
              </button>
            ) : (
              <button type="button" disabled={!!busy} onClick={() => act('take', () => api(`/${dot.id}/computer/take-over`, { method: 'POST' }))}
                      className="flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 font-bold text-black disabled:opacity-50">
                {busy === 'take' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hand className="h-3.5 w-3.5" />}
                {dot.running ? 'Take over' : 'Open its browser'}
              </button>
            )}
            <button type="button" disabled={!!busy} onClick={() => act('folder', () => api(`/${dot.id}/computer/open-folder`, { method: 'POST' }))}
                    className="flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1.5">
              <FolderOpen className="h-3.5 w-3.5" /> Its folder
            </button>
            {state?.open && !taken && (
              <button type="button" disabled={!!busy} onClick={() => act('close', () => api(`/${dot.id}/computer/close`, { method: 'POST' }))}
                      className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1.5">Close browser</button>
            )}
            {state?.signed_in_data && !taken && (
              <button type="button" disabled={!!busy || dot.running}
                      onClick={() => window.confirm(`Delete ${dot.name}'s browser data? Every site it was signed in to will need signing in again.`)
                        && act('forget', () => api(`/${dot.id}/computer/browser-data`, { method: 'DELETE' }))}
                      className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1.5 hover:text-rose-500 disabled:opacity-40">Forget sign-ins</button>
            )}
          </div>
          <p className="text-[11px] text-zinc-500">
            {taken
              ? 'The browser window is yours. Sign in, pay, or press what the dot left for you - it waits and carries on when you hand back.'
              : `A browser of its own: sign in to a site there once and ${dot.name} stays signed in - your own browser and other dots are out of its reach. It never types passwords or card details and never presses pay, send or delete.`}
          </p>
          {error && <p className="text-rose-500">{error}</p>}
        </div>
      )}
    </div>
  );
}

function Dot({ dot, onChange, catalogue }) {
  const [text, setText] = useState('');
  const [editingTools, setEditingTools] = useState(null);   // { role, tools } while open
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const last = (dot.log || []).slice(-1)[0];

  const act = async (what, fn) => {
    setBusy(what);
    setError('');
    try {
      await fn();
      onChange();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
      {editingTools && (
        <div className="space-y-2">
          <ToolPicker catalogue={catalogue} value={editingTools} onChange={setEditingTools} />
          <button type="button" disabled={!!busy}
                  onClick={() => act('tools', async () => { await api(`/${dot.id}`, { method: 'PUT', body: JSON.stringify(editingTools) }); setEditingTools(null); })}
                  className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Save role and tools</button>
        </div>
      )}
      <DotTriggers dot={dot} act={act} busy={busy} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CircleDot className={`h-4 w-4 ${dot.enabled ? 'text-emerald-500' : 'text-zinc-400'}`} />
            <span className="font-bold">{dot.name}</span>
            <span className="text-[11px] text-zinc-500">
              {dot.running ? 'checking in now…' : dot.enabled ? `next check-in ${when(dot.next_run)}` : 'off'}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{dot.goal}</p>
          {dot.rules && <p className="mt-1 text-[11px] text-zinc-500">Your rules: {dot.rules}</p>}
          <p className="mt-1 text-[11px] text-zinc-500">
            {(EVERY.find(([v]) => v === dot.every_minutes) || [0, `Every ${dot.every_minutes} minutes`])[1]} · reports to {CHANNEL[dot.channel]}
          </p>
          {catalogue && (
            <p className="mt-1 text-[11px] text-zinc-500">
              {catalogue.roles[dot.role || 'general']?.label || 'General'} · may use: {(dot.tools ?? Object.keys(catalogue.tools)).map((g) => catalogue.tools[g]).filter(Boolean).join(', ') || 'only its own folder'}
              {' '}<button type="button" className="font-semibold text-indigo-600 underline dark:text-indigo-300"
                           onClick={() => setEditingTools(editingTools ? null : { role: dot.role || 'general', tools: dot.tools ?? Object.keys(catalogue.tools) })}>
                {editingTools ? 'Close' : 'Change'}
              </button>
            </p>
          )}
        </div>
        <div className="flex gap-1.5">
          <button type="button" title="Check in now" disabled={!dot.enabled || dot.running || !!busy}
                  onClick={() => act('run', () => api(`/${dot.id}/run`, { method: 'POST' }))}
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-2 disabled:opacity-40"><Play className="h-4 w-4" /></button>
          <button type="button" title={dot.enabled ? 'Switch off' : 'Switch on'} disabled={!!busy}
                  onClick={() => act('power', () => api(`/${dot.id}`, { method: 'PUT', body: JSON.stringify({ enabled: !dot.enabled }) }))}
                  className={`rounded-lg border p-2 ${dot.enabled ? 'border-emerald-500/50 text-emerald-500' : 'border-zinc-300 dark:border-zinc-700'}`}><Power className="h-4 w-4" /></button>
          <button type="button" title="Delete" disabled={!!busy}
                  onClick={() => window.confirm(`Delete ${dot.name}? Its memory and history go with it.`) && act('delete', () => api(`/${dot.id}`, { method: 'DELETE' }))}
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-2 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
      {!dot.enabled && (
        <p className="text-[11px] font-semibold text-amber-500">Off: it does not check in, research or ask for anything until you switch it on. Its memory is kept.</p>
      )}

      {(dot.pending || []).length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="text-xs font-bold">Waiting for you</p>
          {dot.pending.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 break-words font-mono">{p.summary}</span>
              <span className="flex shrink-0 gap-1">
                <button type="button" disabled={!!busy} onClick={() => act(p.id, () => api(`/${dot.id}/requests/${p.id}`, { method: 'POST', body: JSON.stringify({ approve: true }) }))}
                        className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 font-bold text-white"><Check className="h-3 w-3" /> Allow once</button>
                <button type="button" disabled={!!busy} onClick={() => act(p.id, () => api(`/${dot.id}/requests/${p.id}`, { method: 'POST', body: JSON.stringify({ approve: false }) }))}
                        className="flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-1"><X className="h-3 w-3" /> Decline</button>
              </span>
            </div>
          ))}
          <p className="text-[11px] text-zinc-500">Allow once lets the next check-in do exactly that, one time.</p>
        </div>
      )}

      <DotComputer dot={dot} />

      {last && (
        <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 p-3 text-xs">
          <p className="mb-1 text-[11px] text-zinc-500">Last report · {when(last.ts)} · {last.seconds}s{last.status === 'error' ? ' · failed' : ''}</p>
          <ReplyText text={last.report} />
        </div>
      )}

      <div className="flex gap-2">
        <input className="min-w-0 flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm"
               placeholder={`Message ${dot.name}…`} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) { act('send', () => api(`/${dot.id}/message`, { method: 'POST', body: JSON.stringify({ text }) })); setText(''); } }} />
        <button type="button" disabled={!text.trim() || !!busy}
                onClick={() => { act('send', () => api(`/${dot.id}/message`, { method: 'POST', body: JSON.stringify({ text }) })); setText(''); }}
                className="rounded-xl bg-indigo-600 px-3 text-white disabled:opacity-50"><Send className="h-4 w-4" /></button>
      </div>
      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
}

export default function DotsView() {
  const [dots, setDots] = useState(null);
  const [error, setError] = useState('');
  const [catalogue, setCatalogue] = useState(null);
  useEffect(() => { api('/roles').then(setCatalogue).catch(() => {}); }, []);

  const load = useCallback(() => api('').then((d) => { setDots(d.dots || []); setError(''); })
    .catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const stopAll = async () => {
    if (!window.confirm('Switch every dot off and stop any check-in that is running?')) return;
    await api('/stop-all', { method: 'POST' }).catch((e) => setError(e.message));
    load();
  };

  return (
    <div className="h-full overflow-y-auto sm-cyber-grid">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-8">
        <div className="sm-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full sm-neon-badge text-[10px] font-black uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
              <span className="h-2 w-2 rounded-full bg-emerald-400 -ml-4" />
              <span>24/7 AUTONOMOUS AGENT SWARM</span>
            </div>
            <h2 className="flex items-center gap-2.5 text-xl sm:text-2xl font-black text-zinc-900 dark:text-white"><CircleDot className="h-6 w-6 text-indigo-500" /> Dots</h2>
            <p className="mt-1 max-w-xl text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Always-on autonomous agents, each with its own dedicated browser profile, private workspace folder, webhook/email triggers, and human-in-the-loop safety gates.
            </p>
          </div>
          {/* items-start + wrap: the open form goes below, instead of
              stretching Stop all into a tall red bar beside it. */}
          <div className="flex flex-wrap items-start gap-2">
            {dots?.length > 0 && (
              <button type="button" onClick={stopAll} className="flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-black text-rose-500 cursor-pointer">
                <OctagonX className="h-4 w-4" /> Stop all
              </button>
            )}
            <NewDot onMade={load} catalogue={catalogue} />
          </div>
        </div>
        <p className="sm-glass-card rounded-2xl px-4 py-3 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Dots run on this computer, with your own models and keys, and only while SMARAN is running - there is no
          cloud computer behind them. In Settings → General (Desktop), turn on Keep running when the window is closed
          (closing then leaves SMARAN in the notification area) and Keep computer awake, so check-ins are not
          missed. They work in Smart mode whatever SMARAN Code is set to: reading, web searches, read-only
          integrations, notes in the dot's own folder and known-safe commands run on their own; everything else
          waits here for you.
        </p>
        {error && <p className="text-sm text-rose-500">{error}</p>}
        {dots === null && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
        {dots?.length === 0 && (
          <div className="space-y-3">
            <p className="text-sm font-bold text-zinc-500">No dots yet. Make one with a single clear goal — or deploy a 1-click autonomous template below:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  name: 'AI & Tech Breakthrough Sentinel',
                  badge: 'RESEARCHER',
                  every_minutes: 180,
                  role: 'researcher',
                  goal: 'Check top AI engineering releases, GitHub trending repos, and model announcements, and summarize the top 3 actionable updates.',
                  rules: 'Never post or send anything externally. Save concise bullet points.',
                },
                {
                  name: 'Morning Executive Briefing',
                  badge: 'DAILY BRIEF',
                  every_minutes: 1440,
                  role: 'general',
                  goal: 'Compile a daily morning executive briefing covering major global tech/market news and key priorities stored in my workspace.',
                  rules: 'Keep the report under 250 words with clear headings.',
                },
              ].map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={async () => {
                    try {
                      await api('', {
                        method: 'POST',
                        body: JSON.stringify({
                          name: preset.name,
                          goal: preset.goal,
                          rules: preset.rules,
                          every_minutes: preset.every_minutes,
                          channel: 'app',
                          role: preset.role,
                          tools: null,
                        }),
                      });
                      load();
                    } catch (e) {
                      setError(e.message);
                    }
                  }}
                  className="sm-portal-card rounded-2xl p-4 text-left cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs sm:text-sm font-black text-zinc-900 dark:text-white group-hover:text-emerald-400 transition">{preset.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 border border-emerald-500/30">{preset.badge}</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">{preset.goal}</p>
                </button>
              ))}
            </div>
          </div>
        )}
        {dots?.map((dot) => <Dot key={dot.id} dot={dot} onChange={load} catalogue={catalogue} />)}
      </div>
    </div>
  );
}
