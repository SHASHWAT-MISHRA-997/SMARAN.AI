import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Loader2, RefreshCw, Search, Trash2, Reply, Send, Sparkles, Paperclip, Plus, X, ExternalLink } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Mail (backend: app/mail_client.py): your inbox over IMAP/SMTP with any
 * provider, signed in with an app password. Messages are shown as text -
 * remote images are never loaded. A reply can be drafted by the model; it is
 * only ever sent by the Send button, after a last look.
 */

async function api(path, options = {}) {
  const res = await fetchWithAuth(`${API_BASE}/api/mail${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

const field = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';
const primary = 'flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const ghost = 'flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-semibold dark:border-zinc-700 disabled:opacity-50';

function AddAccount({ onAdded, onCancel }) {
  const [form, setForm] = useState({ address: '', password: '', name: '', imap_host: '', imap_port: 993,
    smtp_host: '', smtp_port: 465, smtp_security: 'ssl' });
  const [preset, setPreset] = useState(undefined);
  const [help, setHelp] = useState('');
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: ['imap_port', 'smtp_port'].includes(k) ? Number(e.target.value) : e.target.value });

  useEffect(() => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.address)) { setPreset(undefined); return; }
    let current = true;
    const timer = setTimeout(() => {
      api(`/preset?address=${encodeURIComponent(form.address)}`).then((d) => {
        if (current) { setPreset(d.preset); setHelp(d.help || ''); }
      }).catch(() => { if (current) { setPreset(undefined); setHelp(''); } });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [form.address]);

  const startGoogleOAuth = async () => {
    setOauthBusy(true); setError('');
    try {
      const start = await api('/oauth/google/start', { method: 'POST', body: '{}' });
      window.open(start.url, '_blank', 'noopener,noreferrer');
      const deadline = Date.now() + 5 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, (start.interval || 2) * 1000));
        const poll = await api('/oauth/google/poll', { method: 'POST', body: JSON.stringify({ ticket: start.ticket }) });
        if (poll.status === 'complete' && poll.account) {
          onAdded(poll.account);
          return;
        }
      }
      setError('Google sign-in timed out. Please try again or paste a 16-letter App Password below.');
    } catch (e) {
      setError(e.message);
    } finally {
      setOauthBusy(false);
    }
  };

  const add = async () => {
    setBusy(true); setError('');
    try { onAdded(await api('/accounts', { method: 'POST', body: JSON.stringify(form) })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold">Add a mail account</p>
        <button
          type="button"
          onClick={startGoogleOAuth}
          disabled={oauthBusy || busy}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
        >
          {oauthBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
          {oauthBusy ? 'Waiting for Google browser sign-in…' : 'Sign in with Google (1-Click Gmail)'}
        </button>
      </div>
      <p className="text-xs text-zinc-500">For Gmail, click <b>Sign in with Google (1-Click Gmail)</b> above — or enter an <b>app password</b> below (a separate 16-letter password your provider makes for apps, not your normal password).</p>
      <input className={field} type="email" aria-label="Mail address" placeholder="you@gmail.com" value={form.address} onChange={set('address')} autoComplete="off" />
      {preset && <p className="text-[11px] text-emerald-600">Servers found: {preset.imap_host} and {preset.smtp_host}.{help && <> Get an app password: <a href={help} target="_blank" rel="noreferrer" className="underline">{help}</a></>}</p>}
      {preset?.imap_host === 'imap.gmail.com' && <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs leading-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>Gmail setup (16-letter App Password required)</b>
          <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500">
            Open Google App Passwords <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <ol className="mt-1 list-decimal pl-4"><li>Enable 2-Step Verification in your Google account (<a href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer" className="underline">turn on here</a>).</li><li>Click <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="underline font-semibold">Google App passwords</a>, type <b>SMARAN.AI</b>, and click <b>Create</b>.</li><li>Copy the <b>16-letter yellow code</b> Google shows you and paste it into the App password box below.</li></ol>
        <p className="mt-1 text-amber-500">Your normal Gmail password will ALWAYS be refused by Google IMAP. You must paste the 16-letter App Password.</p>
      </div>}
      <input className={field} aria-label="Mail app password" type="password" placeholder={preset?.imap_host === 'imap.gmail.com' ? 'Paste 16-letter Google App Password (xxxx xxxx xxxx xxxx)' : 'App password'} value={form.password} onChange={set('password')} autoComplete="new-password" />
      {preset?.imap_host === 'imap.gmail.com' && form.password && form.password.replace(/[\s-]+/g, '').length !== 16 && (
        <p className="text-[11px] text-amber-500">
          You entered {form.password.replace(/[\s-]+/g, '').length} characters — that looks like your normal password. Google requires a <b>16-letter App Password</b> from <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="underline">myaccount.google.com/apppasswords</a>.
        </p>
      )}
      <input className={field} placeholder="Your name, as it appears on mail you send (optional)" value={form.name} onChange={set('name')} />
      {preset === null && (
        <div className="grid grid-cols-2 gap-2">
          <input className={field} placeholder="IMAP server (imap.example.com)" value={form.imap_host} onChange={set('imap_host')} />
          <input className={field} type="number" value={form.imap_port} onChange={set('imap_port')} />
          <input className={field} placeholder="SMTP server (smtp.example.com)" value={form.smtp_host} onChange={set('smtp_host')} />
          <input className={field} type="number" value={form.smtp_port} onChange={set('smtp_port')} />
          <select className={field} value={form.smtp_security} onChange={set('smtp_security')}>
            <option value="ssl">SSL (port 465)</option><option value="starttls">STARTTLS (port 587)</option>
          </select>
        </div>
      )}
      {error && <p className="text-xs text-rose-500">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={primary} disabled={busy || !form.address || !form.password} onClick={add}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Sign in and add
        </button>
        {onCancel && <button type="button" className={ghost} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}

function Compose({ account, draft, onClose, onSent }) {
  const [form, setForm] = useState(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const send = async () => {
    if (!window.confirm(`Send this email to ${form.to}${form.cc ? ` (cc ${form.cc})` : ''} from ${account.address}?`)) return;
    setBusy(true); setError('');
    try { await api(`/${account.id}/send`, { method: 'POST', body: JSON.stringify(form) }); onSent(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-2xl border border-indigo-500/40 p-4">
      <div className="flex items-center justify-between"><p className="text-sm font-bold">{form.in_reply_to ? 'Reply' : 'New email'}</p>
        <button type="button" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button></div>
      <input className={field} placeholder="To" value={form.to} onChange={set('to')} />
      <input className={field} placeholder="Cc (optional)" value={form.cc || ''} onChange={set('cc')} />
      <input className={field} placeholder="Subject" value={form.subject} onChange={set('subject')} />
      <textarea className={field} rows={10} value={form.body} onChange={set('body')} />
      {draft.drafted && <p className="text-[11px] text-amber-600">Drafted by the model - read it before you send.</p>}
      {error && <p className="text-xs text-rose-500">{error}</p>}
      <button type="button" className={primary} disabled={busy || !form.to.trim()} onClick={send}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send
      </button>
    </div>
  );
}

function Reader({ account, folder, uid, onCompose, onChanged }) {
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState('');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    setMsg(null); setError('');
    api(`/${account.id}/message?folder=${encodeURIComponent(folder)}&uid=${uid}`).then(setMsg).catch((e) => setError(e.message));
  }, [account.id, folder, uid]);
  const act = async (what, fn) => { setBusy(what); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  if (error) return <p className="text-xs text-rose-500">{error}</p>;
  if (!msg) return <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" /> Opening…</p>;
  const replyBase = { to: (msg.from.match(/<([^>]+)>/) || [0, msg.from])[1], cc: '', subject: msg.subject.toLowerCase().startsWith('re:') ? msg.subject : `Re: ${msg.subject}`,
    body: `\n\nOn ${msg.date}, ${msg.from} wrote:\n${msg.body.split('\n').map((l) => `> ${l}`).join('\n')}`, in_reply_to: msg.message_id,
    references: `${msg.references} ${msg.message_id}`.trim() };
  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div>
        <p className="text-lg font-bold">{msg.subject}</p>
        <p className="text-xs text-zinc-500">From {msg.from}</p>
        <p className="text-xs text-zinc-500">To {msg.to}{msg.cc && ` · Cc ${msg.cc}`} · {msg.date}</p>
      </div>
      <pre className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-words font-sans text-sm">{msg.body}</pre>
      {msg.attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {msg.attachments.map((a) => (
            <button key={a.index} type="button" className={ghost} disabled={!!busy}
                    onClick={() => act(`a${a.index}`, async () => { await api(`/${account.id}/attachment`, { method: 'POST', body: JSON.stringify({ folder, uid, index: a.index }) }); window.alert(`${a.name} saved to your Drive.`); })}>
              <Paperclip className="h-3.5 w-3.5" /> {a.name} → Drive
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <button type="button" className={ghost} onClick={() => onCompose(replyBase)}><Reply className="h-3.5 w-3.5" /> Reply</button>
        <input className={`${field} min-w-0 flex-1 py-1.5 text-xs`} placeholder="What should the reply say? (optional)" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        <button type="button" className={ghost} disabled={!!busy}
                onClick={() => act('draft', async () => {
                  const d = await api(`/${account.id}/draft`, { method: 'POST', body: JSON.stringify({ folder, uid, instruction }) });
                  onCompose({ ...d, cc: '', body: `${d.body}${replyBase.body}`, drafted: true });
                })}>
          {busy === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Draft reply
        </button>
        <button type="button" className={`${ghost} hover:text-rose-500`} disabled={!!busy}
                onClick={() => window.confirm('Move this message to the Trash?') && act('trash', async () => { await api(`/${account.id}/trash`, { method: 'POST', body: JSON.stringify({ folder, uid }) }); onChanged(); })}>
          <Trash2 className="h-3.5 w-3.5" /> Trash
        </button>
      </div>
    </div>
  );
}

export default function MailView() {
  const [accounts, setAccounts] = useState(null);
  const [account, setAccount] = useState(null);
  const [adding, setAdding] = useState(false);
  const [folders, setFolders] = useState(['INBOX']);
  const [folder, setFolder] = useState('INBOX');
  const [query, setQuery] = useState('');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [compose, setCompose] = useState(null);

  const loadAccounts = useCallback(() => api('/accounts').then((d) => {
    setAccounts(d.accounts);
    setAccount((cur) => d.accounts.find((a) => a.id === cur?.id) || d.accounts[0] || null);
  }).catch((e) => setError(e.message)), []);
  useEffect(() => { loadAccounts(); }, [loadAccounts]);

  const loadList = useCallback(() => {
    if (!account) return;
    setLoading(true); setError('');
    api(`/${account.id}/messages?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(query)}`)
      .then((d) => setList(d.messages)).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [account, folder, query]);
  useEffect(() => { loadList(); }, [account, folder]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (account) api(`/${account.id}/folders`).then((d) => setFolders(d.folders)).catch(() => {}); }, [account]);

  return (
    <div className="h-full overflow-y-auto sm-cyber-grid">
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-8">
        <div className="sm-glass-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full sm-neon-badge text-[10px] font-black uppercase tracking-[0.18em] text-rose-600 dark:text-rose-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>NEURAL INBOX · XOAUTH2 &amp; IMAP/SMTP</span>
            </div>
            <h2 className="flex items-center gap-2.5 text-xl sm:text-2xl font-black text-zinc-900 dark:text-white"><Mail className="h-6 w-6 text-indigo-500" /> Mail</h2>
            <p className="mt-1 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">Gmail (1-Click Google Sign-In), Outlook, Yahoo, Zoho, iCloud or any IMAP mail. Safe plain-text reader with AI reply drafting.</p>
          </div>
          {accounts?.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select className={`${field} w-auto`} value={account?.id || ''} onChange={(e) => { setAccount(accounts.find((a) => a.id === e.target.value)); setOpen(null); }}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.address}</option>)}
              </select>
              <button type="button" className={ghost} onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> Account</button>
              <button type="button" className={primary} onClick={() => setCompose({ to: '', cc: '', subject: '', body: '' })}><Send className="h-3.5 w-3.5" /> Write</button>
            </div>
          )}
        </div>
        {(adding || accounts?.length === 0) && (
          <AddAccount onAdded={(a) => { setAdding(false); loadAccounts().then(() => setAccount(a)); }} onCancel={accounts?.length ? () => setAdding(false) : null} />
        )}
        {error && <p className="text-xs text-rose-500">{error}</p>}
        {compose && account && <Compose account={account} draft={compose} onClose={() => setCompose(null)} onSent={() => { setCompose(null); window.alert('Sent.'); }} />}
        {account && !adding && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="space-y-2">
              <div className="flex gap-1.5">
                <select className={`${field} w-auto max-w-[45%] py-1.5 text-xs`} value={folder} onChange={(e) => { setFolder(e.target.value); setOpen(null); }}>
                  {folders.map((f) => <option key={f}>{f}</option>)}
                </select>
                <input className={`${field} min-w-0 flex-1 py-1.5 text-xs`} placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') loadList(); }} />
                <button type="button" className={ghost} onClick={loadList} aria-label="Refresh">{loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : query ? <Search className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}</button>
              </div>
              {list.map((m) => (
                <button key={m.uid} type="button" onClick={() => setOpen(m.uid)}
                        className={`block w-full rounded-xl border p-2.5 text-left text-xs ${open === m.uid ? 'border-indigo-500 bg-indigo-500/5' : 'border-zinc-200 dark:border-zinc-800'}`}>
                  <p className={`truncate ${m.seen ? '' : 'font-bold'}`}>{m.from}</p>
                  <p className={`truncate ${m.seen ? 'text-zinc-600 dark:text-zinc-400' : 'font-semibold'}`}>{m.subject}</p>
                  <p className="truncate text-[10px] text-zinc-400">{m.date}</p>
                </button>
              ))}
              {!list.length && !loading && <p className="py-6 text-center text-xs text-zinc-500">No messages here.</p>}
              {account.help && <p className="text-[10px] text-zinc-400">App passwords: <a className="underline" href={account.help} target="_blank" rel="noreferrer">{account.help} <ExternalLink className="inline h-2.5 w-2.5" /></a></p>}
              <button type="button" className="text-[11px] text-rose-500 underline"
                      onClick={() => window.confirm(`Remove ${account.address} from SMARAN? Your mail stays with your provider.`)
                        && api(`/accounts/${account.id}`, { method: 'DELETE' }).then(loadAccounts).catch((e) => setError(e.message))}>
                Remove this account from SMARAN
              </button>
            </div>
            <div>
              {open ? <Reader account={account} folder={folder} uid={open} onCompose={setCompose} onChanged={() => { setOpen(null); loadList(); }} />
                : <p className="py-12 text-center text-sm text-zinc-500">Choose a message to read it.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
