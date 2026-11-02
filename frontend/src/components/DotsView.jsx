import React, { useCallback, useEffect, useState } from 'react';
import { CircleDot, Plus, Play, Trash2, Send, Check, X, Loader2, Power, OctagonX } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Dots: always-on agents, each with one standing goal (backend: app/dots.py).
 *
 * What the screen promises is what the backend does: a dot checks in on its
 * schedule on this computer while SMARAN is open, works in Smart approval
 * mode, and anything that would change or send something waits here for you.
 */

const CHANNEL = { app: 'This app', telegram: 'Telegram', phone: 'Paired phone' };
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
    <div className="space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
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

      {last && (
        <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 p-3 text-xs">
          <p className="mb-1 text-[11px] text-zinc-500">Last report · {when(last.ts)} · {last.seconds}s{last.status === 'error' ? ' · failed' : ''}</p>
          <p className="whitespace-pre-wrap">{last.report}</p>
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
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-extrabold"><CircleDot className="h-6 w-6 text-indigo-500" /> Dots</h2>
            <p className="mt-1 max-w-xl text-sm text-zinc-600 dark:text-zinc-400">
              Always-on agents, each with one goal. A dot checks in on its own, remembers what it did, follows
              your rules, and asks you before anything that changes or sends something.
            </p>
          </div>
          <div className="flex gap-2">
            {dots?.length > 0 && (
              <button type="button" onClick={stopAll} className="flex items-center gap-1.5 rounded-xl border border-rose-500/50 px-3 py-2 text-xs font-bold text-rose-500">
                <OctagonX className="h-4 w-4" /> Stop all
              </button>
            )}
            <NewDot onMade={load} catalogue={catalogue} />
          </div>
        </div>
        <p className="rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-[11px] text-zinc-500">
          Dots run on this computer, with your own models and keys, and only while SMARAN is running - there is no
          cloud computer behind them. In Settings → General (Desktop), turn on Keep running when the window is closed
          (closing then leaves SMARAN in the notification area) and Keep computer awake, so check-ins are not
          missed. They work in Smart mode whatever SMARAN Code is set to: reading, web searches, read-only
          integrations, notes in the dot's own folder and known-safe commands run on their own; everything else
          waits here for you.
        </p>
        {error && <p className="text-sm text-rose-500">{error}</p>}
        {dots === null && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
        {dots?.length === 0 && <p className="text-sm text-zinc-500">No dots yet. Make one with a single clear goal.</p>}
        {dots?.map((dot) => <Dot key={dot.id} dot={dot} onChange={load} catalogue={catalogue} />)}
      </div>
    </div>
  );
}
