import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Users, Loader2, Copy, Trash2, Send, Upload, Download, UserPlus, LogIn, ShieldCheck } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Team (backend: app/team.py): people on the same Wi-Fi with accounts of
 * their own, a shared board and shared files. The owner invites at this
 * computer; a teammate opens the link on their phone or laptop. A team
 * account reaches this space and nothing else on the owner's PC.
 *
 *   TeamView    the owner's screen, inside the app: invites, members, the space
 *   TeamPortal  what a teammate sees at http://<this PC>:<port>/?join=CODE or #team
 */

async function api(path, options = {}) {
  const isForm = options.body instanceof FormData;
  const res = await fetchWithAuth(`${API_BASE}${path}`, {
    ...options,
    headers: isForm ? options.headers : { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';
const primary = 'flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const ghost = 'flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-semibold dark:border-zinc-700 disabled:opacity-50';
const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

function TeamSpace({ space, onChange }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const act = async (what, fn) => { setBusy(what); setError(''); try { await fn(); onChange(); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const owner = space.me.role === 'owner';
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
        <p className="text-sm font-bold">Board</p>
        <div className="max-h-[45vh] space-y-2 overflow-y-auto">
          {space.board.slice().reverse().map((p) => (
            <div key={p.id} className="rounded-xl bg-zinc-50 p-2.5 text-sm dark:bg-zinc-900/60">
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span><b>{p.name}</b> · {new Date(p.ts * 1000).toLocaleString()}</span>
                {(owner || p.user_id === space.me.id) && (
                  <button type="button" aria-label="Remove post" onClick={() => act(p.id, () => api(`/api/team/board/${p.id}`, { method: 'DELETE' }))}
                          className="hover:text-rose-500"><Trash2 className="h-3 w-3" /></button>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words">{p.text}</p>
            </div>
          ))}
          {!space.board.length && <p className="text-xs text-zinc-600 dark:text-zinc-400">Nothing on the board yet.</p>}
        </div>
        {space.me.can_post ? (
          <div className="flex gap-2">
            <textarea className={field} rows={2} maxLength={4000} placeholder="Write to the team…" value={text} onChange={(e) => setText(e.target.value)} />
            <button type="button" className={primary} disabled={!text.trim() || !!busy} aria-label="Post to the board" title="Post"
                    onClick={() => act('post', async () => { await api('/api/team/board', { method: 'POST', body: JSON.stringify({ text }) }); setText(''); })}>
              <Send className="h-4 w-4" />
            </button>
          </div>
        ) : <p className="text-[11px] text-zinc-600 dark:text-zinc-400">You can read the board; your role does not post.</p>}
      </div>

      <div className="space-y-2 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">Shared files</p>
          {space.me.can_post && (
            <>
              <input ref={fileInput} type="file" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const form = new FormData();
                form.append('file', file);
                act('upload', () => api('/api/team/files', { method: 'POST', body: form }));
              }} />
              <button type="button" className={ghost} disabled={!!busy} onClick={() => fileInput.current?.click()}>
                {busy === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Add a file
              </button>
            </>
          )}
        </div>
        {space.files.map((f) => (
          <div key={f.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-2 text-xs dark:border-zinc-800">
            <span className="min-w-0 truncate"><b>{f.name}</b> · {size(f.size)} · {new Date(f.created * 1000).toLocaleDateString()}</span>
            <a href={`${API_BASE}/api/team/files/${f.id}?download=true`} className={ghost}><Download className="h-3.5 w-3.5" /></a>
          </div>
        ))}
        {!space.files.length && <p className="text-xs text-zinc-600 dark:text-zinc-400">{owner ? 'Share a file from the Drive (the people button on a file) and it appears here.' : 'No shared files yet.'}</p>}
        <p className="text-[11px] text-zinc-600 dark:text-zinc-400">Files up to 100 MB.</p>
      </div>
      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
}

function Admin({ admin, onChange }) {
  const [role, setRole] = useState('member');
  const [made, setMade] = useState(null);
  const [error, setError] = useState('');
  const act = async (fn) => { setError(''); try { await fn(); onChange(); } catch (e) { setError(e.message); } };
  const link = (code) => `${admin.join_base}${code}`;
  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <p className="flex items-center gap-1.5 text-sm font-bold"><UserPlus className="h-4 w-4" /> Invite someone</p>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">They must be on the same Wi-Fi as this computer. The code works once, for 24 hours. A team account sees this Team space only - never your chats, files, settings or computer.</p>
      <div className="flex flex-wrap gap-2">
        <select className={`${field} w-auto`} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="member">Member - reads, posts, adds files</option>
          <option value="viewer">Viewer - reads only</option>
        </select>
        <button type="button" className={primary}
                onClick={() => act(async () => setMade(await api('/api/team/invites', { method: 'POST', body: JSON.stringify({ role }) })))}>
          Make invite
        </button>
      </div>
      {made && (
        <div className="space-y-1 rounded-xl bg-indigo-500/5 p-3 text-sm">
          <p>Code: <b className="font-mono tracking-widest">{made.code}</b> ({made.role})</p>
          <p className="break-all text-xs">Link: <span className="font-mono">{link(made.code)}</span></p>
          <button type="button" className={ghost} onClick={() => navigator.clipboard?.writeText(link(made.code))}><Copy className="h-3.5 w-3.5" /> Copy link</button>
        </div>
      )}
      {admin.invites.filter((i) => i.code !== made?.code).map((i) => (
        <div key={i.code} className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
          <span>Open invite <span className="font-mono">{i.code}</span> ({i.role}), until {new Date(i.expires * 1000).toLocaleString()}</span>
          <button type="button" className="underline" onClick={() => act(() => api(`/api/team/invites/${i.code}`, { method: 'DELETE' }))}>Cancel</button>
        </div>
      ))}

      <p className="pt-2 text-sm font-bold">Team</p>
      {admin.members.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
          <span className="min-w-0"><b>{m.name}</b> · {m.email}{m.last_seen && ` · last seen ${new Date(m.last_seen).toLocaleString()}`}</span>
          <span className="flex gap-1.5">
            <select className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700" value={m.role}
                    onChange={(e) => act(() => api(`/api/team/members/${m.id}`, { method: 'PATCH', body: JSON.stringify({ role: e.target.value }) }))}>
              <option value="member">Member</option><option value="viewer">Viewer</option>
            </select>
            <button type="button" className="rounded-lg border border-zinc-300 px-2 hover:text-rose-500 dark:border-zinc-700"
                    onClick={() => window.confirm(`Remove ${m.name}? They are signed out at once and cannot sign in again.`)
                      && act(() => api(`/api/team/members/${m.id}`, { method: 'DELETE' }))}>Remove</button>
          </span>
        </div>
      ))}
      {!admin.members.length && <p className="text-xs text-zinc-600 dark:text-zinc-400">No one yet.</p>}
      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
}

export default function TeamView() {
  const [admin, setAdmin] = useState(null);
  const [space, setSpace] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => Promise.all([api('/api/team/admin').then(setAdmin), api('/api/team/space').then(setSpace)])
    .catch((e) => setError(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  return (
    <div className="h-full overflow-y-auto sm-cyber-grid">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-8">
        <div className="sm-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full sm-neon-badge text-[10px] font-black uppercase tracking-[0.18em] text-violet-600 dark:text-violet-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>LOCAL WI-FI MESH WORKSPACE · ZERO CLOUD</span>
            </div>
            <h2 className="flex items-center gap-2.5 text-xl sm:text-2xl font-black text-zinc-900 dark:text-white"><Users className="h-6 w-6 text-indigo-500" /> Team Mesh</h2>
            <p className="mt-1 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">Collaborate with teammates on your Wi-Fi with isolated accounts, a live shared board, and instant file sharing — hosted 100% on this computer.</p>
          </div>
          {admin && (
            <div className="px-3.5 py-2 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 text-xs font-black text-indigo-600 dark:text-indigo-300">
              {admin.members?.length || 0} Teammates · {space?.files?.length || 0} Shared Files
            </div>
          )}
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        {admin && <Admin admin={admin} onChange={load} />}
        {space && <TeamSpace space={space} onChange={load} />}
      </div>
    </div>
  );
}

/** What a teammate sees on their own device: join, sign in, the space. */
export function TeamPortal() {
  const params = new URLSearchParams(window.location.search);
  const [code, setCode] = useState((params.get('join') || '').toUpperCase());
  const [space, setSpace] = useState(null);
  const [mode, setMode] = useState('loading');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(() => api('/api/team/space').then((s) => { setSpace(s); setMode('space'); })
    .catch((e) => setMode(code ? 'join' : e.status === 401 || e.status === 403 ? 'signin' : 'error')), [code]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (code.length >= 8) api(`/api/team/invite/${code}`).then(setInvite).catch(() => setInvite(null)); }, [code]);
  useEffect(() => { if (mode !== 'space') return undefined; const t = setInterval(load, 10000); return () => clearInterval(t); }, [mode, load]);

  const submit = async (path, body) => {
    setBusy(true); setError('');
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) });
      window.history.replaceState(null, '', `${window.location.pathname}#team`);
      setCode('');
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="mx-auto max-w-2xl space-y-5 px-4 py-8">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold"><Users className="h-6 w-6 text-indigo-500" /> SMARAN.AI Team</h1>
        {mode === 'loading' && <Loader2 className="h-5 w-5 animate-spin" />}
        {mode === 'join' && (
          <div className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="text-sm">You were invited to a team on someone's SMARAN.AI. Make your account - it lives on their computer, and opens only this team space.</p>
            <input className={`${field} font-mono uppercase tracking-widest`} placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            {invite && <p className={`text-xs ${invite.valid ? 'text-emerald-600' : 'text-rose-500'}`}>{invite.valid ? `Valid - you will join as ${invite.role}.` : 'This code is used or expired. Ask for a new one.'}</p>}
            <input className={field} placeholder="Your name" value={form.name} onChange={set('name')} />
            <input className={field} type="email" placeholder="Email" value={form.email} onChange={set('email')} />
            <input className={field} type="password" placeholder="Password (long and unique)" value={form.password} onChange={set('password')} autoComplete="new-password" />
            <button type="button" className={`${primary} w-full`} disabled={busy || !code || !form.name || !form.email || form.password.length < 8}
                    onClick={() => submit('/api/team/join', { code, ...form })}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Join
            </button>
            <button type="button" className="text-xs underline" onClick={() => setMode('signin')}>I already have an account</button>
          </div>
        )}
        {mode === 'signin' && (
          <div className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="text-sm">Sign in to your team account.</p>
            <input className={field} type="email" placeholder="Email" value={form.email} onChange={set('email')} />
            <input className={field} type="password" placeholder="Password" value={form.password} onChange={set('password')} autoComplete="current-password" />
            <button type="button" className={`${primary} w-full`} disabled={busy || !form.email || !form.password}
                    onClick={() => submit('/api/auth/login', { email: form.email, password: form.password })}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />} Sign in
            </button>
            <button type="button" className="text-xs underline" onClick={() => setMode('join')}>I have an invite code</button>
          </div>
        )}
        {mode === 'space' && space && (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Signed in as <b>{space.me.name}</b> ({space.me.role}). Team: {space.members.map((m) => m.name).join(', ')}.</p>
            <TeamSpace space={space} onChange={load} />
            <button type="button" className="text-xs underline"
                    onClick={() => api('/api/auth/logout', { method: 'POST' }).finally(() => { setSpace(null); setMode('signin'); })}>Sign out</button>
          </>
        )}
        {mode === 'error' && <p className="text-sm text-rose-500">The SMARAN.AI computer did not answer. Check you are on the same Wi-Fi and it is running.</p>}
        {error && <p className="text-sm text-rose-500">{error}</p>}
      </div>
    </div>
  );
}
