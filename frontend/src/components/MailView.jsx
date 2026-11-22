import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckSquare,
  ExternalLink,
  FileText,
  Folder,
  Forward,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  Menu,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Gmail-style Mail workspace (backend: app/mail_client.py).
 * Supports 1-Click Google Sign-In (XOAUTH2) and IMAP/SMTP app passwords,
 * folders (Inbox, Starred, Sent, Drafts, All Mail, Spam, Trash),
 * bulk delete, Empty Trash/Spam, star, read/unread, archive, reply, forward,
 * and AI reply drafting.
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

const AVATAR_COLORS = [
  'bg-indigo-600',
  'bg-emerald-600',
  'bg-rose-600',
  'bg-amber-600',
  'bg-sky-600',
  'bg-violet-600',
  'bg-teal-600',
  'bg-fuchsia-600',
];

function parseSender(raw = '') {
  const m = String(raw).match(/^\s*"?([^"<]+?)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim() || m[2].trim(), email: m[2].trim() };
  const cleaned = String(raw).replace(/[<>]/g, '').trim();
  return { name: cleaned || 'Unknown', email: cleaned };
}

function avatarColor(seed = '') {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function formatShortDate(raw = '') {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
}

function folderMeta(name = '') {
  const low = name.toLowerCase();
  if (low === 'inbox') return { label: 'Inbox', icon: Inbox, order: 1, isTrash: false, isSpam: false };
  if (low.includes('starred') || low.includes('flagged')) return { label: 'Starred', icon: Star, order: 2, isTrash: false, isSpam: false };
  if (low.includes('sent')) return { label: 'Sent', icon: Send, order: 3, isTrash: false, isSpam: false };
  if (low.includes('draft')) return { label: 'Drafts', icon: FileText, order: 4, isTrash: false, isSpam: false };
  if (low.includes('all mail') || low === 'archive') return { label: 'All Mail', icon: Archive, order: 5, isTrash: false, isSpam: false };
  if (low.includes('spam') || low.includes('junk')) return { label: 'Spam', icon: ShieldAlert, order: 6, isTrash: false, isSpam: true };
  if (low.includes('trash') || low.includes('bin') || low.includes('deleted')) return { label: 'Trash', icon: Trash2, order: 7, isTrash: true, isSpam: false };
  const clean = name.replace(/^\[Gmail\]\//i, '');
  return { label: clean, icon: Folder, order: 20, isTrash: false, isSpam: false };
}

const fieldCls =
  'w-full rounded-xl border border-white/10 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none';

function AddAccount({ onAdded, onCancel }) {
  const [form, setForm] = useState({
    address: '',
    password: '',
    name: '',
    imap_host: '',
    imap_port: 993,
    smtp_host: '',
    smtp_port: 465,
    smtp_security: 'ssl',
  });
  const [preset, setPreset] = useState(undefined);
  const [help, setHelp] = useState('');
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) =>
    setForm({ ...form, [k]: ['imap_port', 'smtp_port'].includes(k) ? Number(e.target.value) : e.target.value });

  useEffect(() => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.address)) {
      setPreset(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      api(`/preset?address=${encodeURIComponent(form.address)}`)
        .then((d) => {
          if (current) {
            setPreset(d.preset);
            setHelp(d.help || '');
          }
        })
        .catch(() => {
          if (current) {
            setPreset(undefined);
            setHelp('');
          }
        });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form.address]);

  const startGoogleOAuth = async () => {
    setOauthBusy(true);
    setError('');
    try {
      const start = await api('/oauth/google/start', { method: 'POST', body: '{}' });
      window.open(start.url, '_blank', 'noopener,noreferrer');
      const deadline = Date.now() + 5 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, (start.interval || 2) * 1000));
        const poll = await api('/oauth/google/poll', {
          method: 'POST',
          body: JSON.stringify({ ticket: start.ticket }),
        });
        if (poll.status === 'complete' && poll.account) {
          onAdded(poll.account);
          return;
        }
      }
      setError('Google sign-in timed out. Please try again or use a 16-letter App Password below.');
    } catch (e) {
      setError(e.message);
    } finally {
      setOauthBusy(false);
    }
  };

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      onAdded(await api('/accounts', { method: 'POST', body: JSON.stringify(form) }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto my-6 max-w-xl rounded-2xl border border-white/10 bg-[#14131c] p-6 shadow-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">Connect your Mail account</h3>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">Gmail (1-Click Google), Outlook, Yahoo, Zoho, iCloud, or custom IMAP</p>
        </div>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={startGoogleOAuth}
        disabled={oauthBusy || busy}
        className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 shadow hover:bg-zinc-100 disabled:opacity-50"
      >
        {oauthBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4 text-rose-500" />}
        {oauthBusy ? 'Waiting for Google browser sign-in…' : 'Sign in with Google (1-Click Gmail)'}
      </button>

      <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
        <div className="h-px flex-1 bg-white/10" />
        <span>OR USE AN APP PASSWORD</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      <input className={fieldCls} type="email" aria-label="Mail address" placeholder="you@gmail.com" value={form.address} onChange={set('address')} autoComplete="off" />
      {preset && (
        <p className="text-xs text-emerald-400">
          Servers detected: {preset.imap_host} &amp; {preset.smtp_host}.
          {help && (
            <>
              {' '}
              <a href={help} target="_blank" rel="noreferrer" className="underline">
                Get App Password
              </a>
            </>
          )}
        </p>
      )}
      {preset?.imap_host === 'imap.gmail.com' && (
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3 text-xs leading-relaxed text-zinc-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-white">Gmail requires a 16-letter App Password</b>
            <a
              href="https://myaccount.google.com/apppasswords"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
            >
              Google App Passwords <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-1 text-zinc-600 dark:text-zinc-400">Enable 2-Step Verification, create an App Password named SMARAN.AI, and paste the 16-letter code below.</p>
        </div>
      )}
      <input
        className={fieldCls}
        aria-label="Mail app password"
        type="password"
        placeholder={preset?.imap_host === 'imap.gmail.com' ? '16-letter Google App Password' : 'App password'}
        value={form.password}
        onChange={set('password')}
        autoComplete="new-password"
      />
      <input className={fieldCls} placeholder="Display name (optional)" value={form.name} onChange={set('name')} />
      {preset === null && (
        <div className="grid grid-cols-2 gap-2">
          <input className={fieldCls} placeholder="IMAP server" value={form.imap_host} onChange={set('imap_host')} />
          <input className={fieldCls} type="number" value={form.imap_port} onChange={set('imap_port')} />
          <input className={fieldCls} placeholder="SMTP server" value={form.smtp_host} onChange={set('smtp_host')} />
          <input className={fieldCls} type="number" value={form.smtp_port} onChange={set('smtp_port')} />
          <select className={fieldCls} value={form.smtp_security} onChange={set('smtp_security')}>
            <option value="ssl">SSL (465)</option>
            <option value="starttls">STARTTLS (587)</option>
          </select>
        </div>
      )}
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className="rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/5" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
          disabled={busy || !form.address || !form.password}
          onClick={add}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Connect Account
        </button>
      </div>
    </div>
  );
}

function ComposeModal({ account, draft, onClose, onSent }) {
  const [form, setForm] = useState(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPreview, setAiPreview] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const writeDraft = async (instruction) => {
    if (!instruction.trim() || aiBusy || busy) return;
    if (form.body.length > 15000) {
      setError('This message is too long to revise in one pass. The full text is still in the editor.');
      return;
    }
    setError('');
    setAiBusy(true);
    setAiPreview('');
    try {
      const result = await api(`/${account.id}/compose-draft`, {
        method: 'POST', body: JSON.stringify({ instruction, subject: form.subject, body: form.body }),
      });
      setAiPreview(result.body);
    } catch (e) {
      setError(e.message);
    } finally {
      setAiBusy(false);
    }
  };

  const send = async () => {
    if (!window.confirm(`Send this email to ${form.to}${form.cc ? ` (cc ${form.cc})` : ''} from ${account.address}?`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/${account.id}/send`, { method: 'POST', body: JSON.stringify(form) });
      onSent();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-3 bottom-3 z-50 sm:inset-x-auto sm:right-6 sm:bottom-0 sm:w-[520px] rounded-t-2xl sm:rounded-b-none rounded-b-2xl border border-white/15 bg-[#181722] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
      <div className="flex items-center justify-between bg-[#222030] px-4 py-3 border-b border-white/10">
        <span className="text-sm font-semibold text-white">{form.in_reply_to ? 'Reply' : 'New Message'}</span>
        <button type="button" onClick={onClose} aria-label="Close compose" className="rounded-lg p-1 text-zinc-600 dark:text-zinc-400 hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="divide-y divide-white/10 px-4 text-sm">
        <div className="flex items-center gap-2 py-2">
          <span className="w-12 text-xs text-zinc-600 dark:text-zinc-400">From</span>
          <span className="text-xs text-zinc-300 truncate">{account.address}</span>
        </div>
        <div className="flex items-center gap-2 py-2">
          <span className="w-12 text-xs text-zinc-600 dark:text-zinc-400">To</span>
          <input className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none" placeholder="Recipients" value={form.to} onChange={set('to')} />
        </div>
        <div className="flex items-center gap-2 py-2">
          <span className="w-12 text-xs text-zinc-600 dark:text-zinc-400">Cc</span>
          <input className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none" placeholder="Optional" value={form.cc || ''} onChange={set('cc')} />
        </div>
        <div className="flex items-center gap-2 py-2">
          <input className="w-full bg-transparent text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none" placeholder="Subject" value={form.subject} onChange={set('subject')} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <textarea
        className="block min-h-40 w-full resize-y bg-transparent px-4 py-3 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        placeholder="Write your message..."
        value={form.body}
        onChange={set('body')}
      />
      {draft.drafted && (
        <p className="px-4 pb-1 text-[11px] text-amber-400">Drafted by AI — review carefully before sending.</p>
      )}
      {error && <p className="px-4 pb-1 text-xs text-rose-400">{error}</p>}
      {aiOpen && <section aria-label="AI draft editor" className="m-3 space-y-3 rounded-xl border border-indigo-400/25 bg-indigo-500/5 p-3">
        <label className="block text-xs font-medium text-zinc-200" htmlFor="mail-compose-instruction">What should the email say?</label>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">Uses a local model on the computer hosting Mail.</p>
        <div className="flex flex-wrap gap-2">
          <input id="mail-compose-instruction" value={aiInstruction} maxLength={1000} onChange={e => setAiInstruction(e.target.value)}
            className="min-w-40 flex-1 rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm text-white" />
          <button type="button" disabled={aiBusy || busy || !aiInstruction.trim()} onClick={() => writeDraft(aiInstruction)}
            className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{aiBusy ? 'Writing…' : 'Generate draft'}</button>
        </div>
        {!!form.body.trim() && <div className="flex flex-wrap gap-2">
          {['Simplify', 'Professional', 'Friendly'].map(tone => <button type="button" key={tone} disabled={aiBusy || busy}
            onClick={() => writeDraft(`Revise this email using this tone or editing goal: ${tone}.`)}
            className="rounded-lg border border-white/15 px-2 py-1 text-xs text-zinc-200 disabled:opacity-50">{tone}</button>)}
        </div>}
        {aiPreview && <div className="space-y-2 border-t border-white/10 pt-3">
          <p role="status" className="max-h-40 overflow-y-auto whitespace-pre-wrap text-sm text-zinc-100">{aiPreview}</p>
          <button type="button" onClick={() => {
            setForm(current => ({ ...current, body: aiPreview }));
            setAiPreview('');
            setAiOpen(false);
          }} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">Use this draft</button>
        </div>}
      </section>}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#1c1b27] px-4 py-3">
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-[#1a73e8] hover:bg-[#1b66c9] px-5 py-2 text-xs font-bold text-white shadow disabled:opacity-50"
          disabled={busy || aiBusy || !form.to.trim()}
          onClick={send}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send
        </button>
        <button type="button" onClick={() => setAiOpen(open => !open)} aria-expanded={aiOpen}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/30 px-3 py-2 text-xs font-semibold text-indigo-200">
          <Sparkles className="h-3.5 w-3.5" /> Write with AI
        </button>
        <button type="button" onClick={onClose} className="ml-auto rounded-lg p-2 text-zinc-600 dark:text-zinc-400 hover:bg-white/10 hover:text-rose-400" title="Discard draft">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function ReaderPane({ account, folder, uid, isTrashOrSpam, onBack, onCompose, onChanged, onFlagToggle }) {
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState('');
  const [instruction, setInstruction] = useState('');
  const [summary, setSummary] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    setSummary('');
    setSummaryError('');
    setMsg(null);
    setError('');
    api(`/${account.id}/message?folder=${encodeURIComponent(folder)}&uid=${uid}`)
      .then(setMsg)
      .catch((e) => setError(e.message));
  }, [account.id, folder, uid]);

  const act = async (what, fn) => {
    setBusy(what);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  if (error) {
    return (
      <div className="p-6">
        <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <p className="text-sm text-rose-400">{error}</p>
      </div>
    );
  }

  if (!msg) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading message…
      </div>
    );
  }

  const sender = parseSender(msg.from);
  const replyBase = {
    to: sender.email,
    cc: '',
    subject: msg.subject.toLowerCase().startsWith('re:') ? msg.subject : `Re: ${msg.subject}`,
    body: `\n\nOn ${msg.date}, ${msg.from} wrote:\n${msg.body.split('\n').map((l) => `> ${l}`).join('\n')}`,
    in_reply_to: msg.message_id,
    references: `${msg.references} ${msg.message_id}`.trim(),
  };
  const forwardBase = {
    to: '',
    cc: '',
    subject: msg.subject.toLowerCase().startsWith('fwd:') ? msg.subject : `Fwd: ${msg.subject}`,
    body: `\n\n---------- Forwarded message ---------\nFrom: ${msg.from}\nDate: ${msg.date}\nSubject: ${msg.subject}\nTo: ${msg.to}\n\n${msg.body}`,
    in_reply_to: '',
    references: '',
  };

  return (
    <div className="flex h-full flex-col bg-[#111018]">
      {/* Reader Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 bg-[#161520]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" /> <span className="sm:hidden">Back</span>
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('archive', async () => {
              await api(`/${account.id}/archive`, { method: 'POST', body: JSON.stringify({ folder, uids: [uid] }) });
              onChanged();
            })}
            className="rounded-full p-2 text-zinc-300 hover:bg-white/10 hover:text-white"
            title="Archive"
          >
            <Archive className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              window.confirm(isTrashOrSpam ? 'Delete this message permanently?' : 'Move this message to Trash?') &&
              act('trash', async () => {
                await api(`/${account.id}/trash`, { method: 'POST', body: JSON.stringify({ folder, uid }) });
                onChanged();
              })
            }
            className="rounded-full p-2 text-zinc-300 hover:bg-rose-500/20 hover:text-rose-300"
            title={isTrashOrSpam ? 'Delete forever' : 'Move to Trash'}
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('unread', async () => {
              await api(`/${account.id}/flags`, { method: 'POST', body: JSON.stringify({ folder, uids: [uid], seen: false }) });
              onBack();
              onFlagToggle?.();
            })}
            className="rounded-full p-2 text-zinc-300 hover:bg-white/10 hover:text-white"
            title="Mark as unread"
          >
            <Mail className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCompose(replyBase)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <Reply className="h-3.5 w-3.5" /> Reply
          </button>
          <button
            type="button"
            onClick={() => onCompose(forwardBase)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <Forward className="h-3.5 w-3.5" /> Forward
          </button>
        </div>
      </div>

      {/* Email Header + Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        <h2 className="text-xl font-bold leading-snug text-white">{msg.subject}</h2>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarColor(sender.email)}`}>
              {(sender.name[0] || '?').toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="text-sm font-semibold text-white truncate">{sender.name}</span>
                <span className="text-xs text-zinc-600 dark:text-zinc-400 truncate">&lt;{sender.email}&gt;</span>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                to {msg.to || 'me'}{msg.cc ? ` · cc ${msg.cc}` : ''}
              </p>
            </div>
          </div>
          <span className="shrink-0 text-xs text-zinc-600 dark:text-zinc-400">{formatShortDate(msg.date)}</span>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#171622] p-4 sm:p-5">
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-7 text-zinc-200">{msg.body}</pre>
        </div>

        {msg.attachments.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">Attachments ({msg.attachments.length})</p>
            <div className="flex flex-wrap gap-2">
              {msg.attachments.map((a) => (
                <button
                  key={a.index}
                  type="button"
                  disabled={!!busy}
                  onClick={() =>
                    act(`a${a.index}`, async () => {
                      await api(`/${account.id}/attachment`, {
                        method: 'POST',
                        body: JSON.stringify({ folder, uid, index: a.index }),
                      });
                      window.alert(`${a.name} saved to your Drive.`);
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                >
                  <Paperclip className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{a.name}</span>
                  <span className="text-zinc-600 dark:text-zinc-400">→ Drive</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <section className="rounded-2xl border border-indigo-500/25 p-3.5">
          <button type="button" disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            onClick={async () => {
              setBusy('summary');
              setSummaryError('');
              try {
                const result = await api(`/${account.id}/summary`, {
                  method: 'POST', body: JSON.stringify({ folder, uid }),
                });
                setSummary(result.summary);
              } catch (err) { setSummaryError(err.message); }
              finally { setBusy(''); }
            }}>
            <Sparkles className="h-4 w-4" /> {busy === 'summary' ? 'Summarizing…' : 'Summarize & find actions'}
          </button>
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Uses your configured AI model to read this message.</p>
          {summaryError && <p role="alert" className="mt-2 text-sm text-rose-400">{summaryError}</p>}
          {summary && <p className="mt-3 whitespace-pre-wrap text-sm" aria-live="polite">{summary}</p>}
        </section>

        {/* AI Reply Dock */}
        <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-400 shrink-0" />
          <input
            className="min-w-[180px] flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
            placeholder="Tell AI what to reply (e.g. 'Confirm meeting for 3 PM tomorrow')…"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              act('draft', async () => {
                const d = await api(`/${account.id}/draft`, {
                  method: 'POST',
                  body: JSON.stringify({ folder, uid, instruction }),
                });
                onCompose({ ...d, cc: '', body: `${d.body}${replyBase.body}`, drafted: true });
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busy === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            AI Draft Reply
          </button>
        </div>
      </div>
    </div>
  );
}

function InboxReview({ accountId, folder, onOpen, savedStyle, onStyleSaved }) {
  const [question, setQuestion] = useState('');
  const [sinceDays, setSinceDays] = useState(0);
  const [running, setRunning] = useState(false);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');

  const [style, setStyle] = useState(savedStyle || '');
  const [styleStatus, setStyleStatus] = useState('');
  const [savingStyle, setSavingStyle] = useState(false);

  async function saveStyle(event) {
    event.preventDefault();
    setSavingStyle(true);
    setStyleStatus('');
    try {
      await api(`/${encodeURIComponent(accountId)}/draft-style`, {
        method: 'PUT', body: JSON.stringify({ style }),
      });
      onStyleSaved(style.trim());
      setStyleStatus(style.trim() ? 'Writing style saved for this account.' : 'Writing style cleared.');
    } catch (err) { setStyleStatus(err.message); }
    finally { setSavingStyle(false); }
  }

  async function run(event) {
    event.preventDefault();
    if (running) return;
    setRunning(true);
    setReview(null);
    setError('');
    try {
      setReview(await api(`/${encodeURIComponent(accountId)}/review`, {
        method: 'POST', body: JSON.stringify({ folder, question: question.trim(), since_days: sinceDays }),
      }));
    } catch (err) { setError(err.message); }
    finally { setRunning(false); }
  }

  return <details className="shrink-0 border-b border-white/10 px-3 py-2">
    <summary className="cursor-pointer py-1 text-sm font-semibold text-indigo-200">Ask Mail Assistant</summary>
    <form onSubmit={run} className="space-y-2 pt-2">
      <label htmlFor="mail-review-question" className="text-xs text-zinc-300">Question about this folder</label>
      <input id="mail-review-question" value={question} onChange={e => setQuestion(e.target.value)}
        maxLength={600} disabled={running} placeholder="Find the email about the revised quote"
        className="block w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-sm" />
      <p className="text-xs text-zinc-600 dark:text-zinc-400">Your configured AI reads up to 20 recent messages. Messages stay unread unless you open them.</p>
      <label className="flex items-center gap-2 text-xs text-zinc-300">
        Period
        <select disabled={running} value={sinceDays} onChange={event => setSinceDays(Number(event.target.value))}
          className="rounded-lg border border-white/15 bg-zinc-900 px-2 py-1.5 text-zinc-100">
          <option value={0}>Most recent</option>
          <option value={1}>Today</option>
          <option value={3}>Last 3 days</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </label>
      <button type="submit" disabled={running} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
        {running ? 'Reviewing…' : question.trim() ? 'Find messages' : 'Catch me up'}
      </button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
    {review && <div className="mt-2 max-h-52 space-y-2 overflow-y-auto">
      <p className="whitespace-pre-wrap text-sm" aria-live="polite">{review.answer}</p>
      {review.matches.map(message => <button key={message.uid} type="button" onClick={() => onOpen(message.uid)}
        className="block w-full rounded-lg bg-white/5 px-2.5 py-2 text-left text-xs hover:bg-white/10">
        <span className="block break-words font-semibold">{message.subject}</span>
        <span className="block break-words text-zinc-600 dark:text-zinc-400">{message.from}</span>
      </button>)}
    </div>}
    <details className="mt-3 border-t border-white/10 pt-2">
      <summary className="cursor-pointer text-xs font-semibold text-zinc-300">Reply writing style</summary>
      <form onSubmit={saveStyle} className="mt-2 space-y-2">
        <label htmlFor="mail-draft-style" className="block text-xs text-zinc-300">Preferences for this account</label>
        <textarea id="mail-draft-style" rows={2} maxLength={600} value={style}
          onChange={event => setStyle(event.target.value)} disabled={savingStyle}
          placeholder="Keep replies concise, use a friendly greeting, and write in Hindi when appropriate."
          className="block w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs" />
        <button type="submit" disabled={savingStyle} className="rounded-lg border border-white/20 px-3 py-1.5 text-xs disabled:opacity-50">
          {savingStyle ? 'Saving…' : 'Save writing style'}
        </button>
        {styleStatus && <p role="status" className="text-xs text-zinc-300">{styleStatus}</p>}
      </form>
    </details>
  </details>;
}

export default function MailView() {
  const [accounts, setAccounts] = useState(null);
  const [account, setAccount] = useState(null);
  const [adding, setAdding] = useState(false);
  const [folders, setFolders] = useState(['INBOX']);
  const [folder, setFolder] = useState('INBOX');
  const [query, setQuery] = useState('');
  const [list, setList] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [compose, setCompose] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);

  const loadAccounts = useCallback(
    () =>
      api('/accounts')
        .then((d) => {
          setAccounts(d.accounts);
          setAccount((cur) => d.accounts.find((a) => a.id === cur?.id) || d.accounts[0] || null);
        })
        .catch((e) => setError(e.message)),
    [],
  );
  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const loadList = useCallback(() => {
    if (!account) return;
    setLoading(true);
    setError('');
    setSelected([]);
    api(`/${account.id}/messages?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(query)}`)
      .then((d) => setList(d.messages || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [account, folder, query]);

  useEffect(() => {
    loadList();
  }, [account, folder]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (account) {
      api(`/${account.id}/folders`)
        .then((d) => setFolders(d.folders || ['INBOX']))
        .catch(() => {});
    }
  }, [account]);

  const sortedFolders = useMemo(
    () =>
      [...folders]
        .filter((f) => !(new RegExp(['gen', 'spark'].join(''), 'i')).test(String(f || '')))
        .map((f) => ({ raw: f, ...folderMeta(f) }))
        .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label)),
    [folders],
  );

  const currentFolderMeta = useMemo(() => folderMeta(folder), [folder]);
  const isTrashOrSpam = currentFolderMeta.isTrash || currentFolderMeta.isSpam;
  const unreadCount = useMemo(() => list.filter((m) => !m.seen).length, [list]);

  const toggleSelect = (uid) => {
    setSelected((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  const toggleSelectAll = () => {
    if (selected.length === list.length && list.length > 0) setSelected([]);
    else setSelected(list.map((m) => m.uid));
  };

  const runBulk = async (path, body, confirmText = '') => {
    if (!account) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setActionBusy(true);
    setError('');
    try {
      await api(`/${account.id}${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (open && body.uids?.includes(open)) setOpen(null);
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setActionBusy(false);
    }
  };

  const toggleStar = async (e, msg) => {
    e.stopPropagation();
    if (!account) return;
    const next = !msg.flagged;
    setList((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, flagged: next } : m)));
    try {
      await api(`/${account.id}/flags`, {
        method: 'POST',
        body: JSON.stringify({ folder, uids: [msg.uid], flagged: next }),
      });
    } catch (err) {
      setError(err.message);
      setList((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, flagged: !next } : m)));
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#0c0b12] text-zinc-100 font-sans">
      {/* Gmail-Style Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#13121b] px-3 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          {account && (
            <button
              type="button"
              onClick={() => setMobileNav((v) => !v)}
              className="rounded-full p-2 text-zinc-300 hover:bg-white/10 lg:hidden"
              aria-label="Toggle folders"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 via-amber-500 to-indigo-500 text-white shadow">
              <Mail className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-white">Mail</span>
          </div>
        </div>

        {/* Search Bar */}
        {account && !adding && (
          <div className="order-3 w-full sm:order-2 sm:w-auto sm:flex-1 sm:max-w-xl">
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-[#1d1c28] px-3.5 py-1.5 focus-within:border-indigo-500 focus-within:bg-[#232231]">
              <Search className="h-4 w-4 text-zinc-600 dark:text-zinc-400 shrink-0" />
              <input
                className="w-full bg-transparent text-sm text-white placeholder:text-zinc-400 focus:outline-none"
                placeholder={`Search in ${currentFolderMeta.label}...`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadList();
                }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setTimeout(loadList, 0);
                  }}
                  className="rounded-full p-0.5 text-zinc-600 dark:text-zinc-400 hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Account Switcher & Actions */}
        {accounts?.length > 0 && (
          <div className="order-2 sm:order-3 flex items-center gap-2">
            <select
              aria-label="Mail account"
              className="max-w-[170px] sm:max-w-[220px] truncate rounded-full border border-white/10 bg-[#1d1c28] px-3 py-1.5 text-xs font-medium text-zinc-200 focus:outline-none"
              value={account?.id || ''}
              onChange={(e) => {
                setAccount(accounts.find((a) => a.id === e.target.value));
                setOpen(null);
              }}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.address}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
              title="Add another mail account"
            >
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Add</span>
            </button>
          </div>
        )}
      </header>

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-rose-200 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {(adding || accounts?.length === 0) && (
        <div className="flex-1 overflow-y-auto px-4">
          <AddAccount
            onAdded={(a) => {
              setAdding(false);
              loadAccounts().then(() => setAccount(a));
            }}
            onCancel={accounts?.length ? () => setAdding(false) : null}
          />
        </div>
      )}

      {account && !adding && (
        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          {/* Left Gmail Folder Rail */}
          <aside
            className={`${
              mobileNav ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden'
            } lg:static lg:flex w-56 shrink-0 flex-col justify-between border-r border-white/10 bg-[#12111a] p-3 overflow-y-auto`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between lg:block">
                <button
                  type="button"
                  onClick={() => {
                    setCompose({ to: '', cc: '', subject: '', body: '' });
                    setMobileNav(false);
                  }}
                  className="inline-flex items-center gap-2.5 rounded-2xl bg-[#c2e7ff] hover:bg-[#d3ecff] px-5 py-3 text-sm font-semibold text-[#001d35] shadow-md transition"
                >
                  <Pencil className="h-4 w-4" /> Compose
                </button>
                <button type="button" onClick={() => setMobileNav(false)} className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 lg:hidden">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="space-y-0.5" aria-label="Mail folders">
                {sortedFolders.map((f) => {
                  const Icon = f.icon;
                  const active = folder === f.raw;
                  return (
                    <button
                      key={f.raw}
                      type="button"
                      onClick={() => {
                        setFolder(f.raw);
                        setOpen(null);
                        setMobileNav(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-full px-3.5 py-2 text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-500/20 text-indigo-200 font-semibold'
                          : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3 truncate">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-300' : 'text-zinc-400'}`} />
                        <span className="truncate">{f.label}</span>
                      </span>
                      {f.raw.toLowerCase() === 'inbox' && unreadCount > 0 && (
                        <span className="ml-2 rounded-full bg-indigo-500/30 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-2">
              <button
                type="button"
                className="w-full text-left px-3 py-1.5 text-[11px] text-rose-400 hover:text-rose-300 hover:underline"
                onClick={() =>
                  window.confirm(`Remove ${account.address} from SMARAN? Your mail stays with your provider.`) &&
                  api(`/accounts/${account.id}`, { method: 'DELETE' })
                    .then(loadAccounts)
                    .catch((e) => setError(e.message))
                }
              >
                Remove account
              </button>
            </div>
          </aside>

          {/* Message List + Reading Split View */}
          <div className="flex flex-1 min-w-0 min-h-0">
            {/* List Pane */}
            <section
              className={`${
                open ? 'hidden lg:flex' : 'flex'
              } w-full lg:w-[420px] xl:w-[460px] shrink-0 flex-col border-r border-white/10 bg-[#0f0e16] min-h-0`}
            >
              <InboxReview key={JSON.stringify([account.id, folder])} accountId={account.id} folder={folder} onOpen={setOpen} savedStyle={account.draft_style}
                onStyleSaved={draft_style => {
                  setAccount(current => current?.id === account.id ? { ...current, draft_style } : current);
                  setAccounts(items => items?.map(item => item.id === account.id ? { ...item, draft_style } : item));
                }} />
              {/* Bulk Action Toolbar */}
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2 bg-[#14131d]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-white/10 hover:text-white"
                    title="Select all"
                  >
                    {selected.length > 0 && selected.length === list.length ? (
                      <CheckSquare className="h-4 w-4 text-indigo-400" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={loadList}
                    disabled={loading || actionBusy}
                    className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-white/10 hover:text-white"
                    title="Refresh"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>

                  {selected.length > 0 && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runBulk('/archive', { folder, uids: selected })}
                        className="rounded-lg p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                        title="Archive selected"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          runBulk(
                            '/bulk-trash',
                            { folder, uids: selected },
                            isTrashOrSpam
                              ? `Permanently delete ${selected.length} selected message(s)?`
                              : `Move ${selected.length} selected message(s) to Trash?`,
                          )
                        }
                        className="rounded-lg p-1.5 text-zinc-300 hover:bg-rose-500/20 hover:text-rose-300"
                        title={isTrashOrSpam ? 'Delete forever' : 'Move to Trash'}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runBulk('/flags', { folder, uids: selected, seen: true })}
                        className="rounded-lg p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                        title="Mark as read"
                      >
                        <MailOpen className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    {selected.length > 0 ? `${selected.length} selected` : `${currentFolderMeta.label} · ${list.length}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCompose({ to: '', cc: '', subject: '', body: '' })}
                    className="inline-flex items-center gap-1 rounded-full bg-[#c2e7ff] px-3 py-1 text-[11px] font-semibold text-[#001d35] lg:hidden"
                  >
                    <Pencil className="h-3 w-3" /> Compose
                  </button>
                </div>
              </div>

              {/* Empty Trash / Empty Spam Banner */}
              {isTrashOrSpam && list.length > 0 && (
                <div className="flex items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                  <span>{currentFolderMeta.isSpam ? 'Spam messages' : 'Messages in Trash'}</span>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      runBulk(
                        '/empty-trash',
                        { folder },
                        `Permanently delete all ${list.length} messages in ${currentFolderMeta.label}? This cannot be undone.`,
                      )
                    }
                    className="font-semibold text-amber-300 hover:text-white underline"
                  >
                    Empty {currentFolderMeta.label} now
                  </button>
                </div>
              )}

              {/* Message Rows */}
              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                {list.map((m) => {
                  const sender = parseSender(m.from);
                  const isOpen = open === m.uid;
                  const isChecked = selected.includes(m.uid);
                  return (
                    <div
                      key={m.uid}
                      onClick={() => {
                        setOpen(m.uid);
                        if (!m.seen) {
                          setList((prev) => prev.map((x) => (x.uid === m.uid ? { ...x, seen: true } : x)));
                        }
                      }}
                      className={`group flex cursor-pointer items-start gap-2.5 px-3 py-3 transition ${
                        isOpen
                          ? 'bg-indigo-500/15 border-l-2 border-l-indigo-400'
                          : m.seen
                            ? 'bg-transparent hover:bg-white/[0.04]'
                            : 'bg-white/[0.04] hover:bg-white/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(m.uid);
                        }}
                        className="mt-1 rounded p-0.5 text-zinc-600 dark:text-zinc-400 hover:text-white"
                        aria-label="Select message"
                      >
                        {isChecked ? <CheckSquare className="h-4 w-4 text-indigo-400" /> : <Square className="h-4 w-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => toggleStar(e, m)}
                        className="mt-1 rounded p-0.5 text-zinc-600 dark:text-zinc-400 hover:text-amber-400"
                        aria-label={m.flagged ? 'Unstar' : 'Star'}
                      >
                        <Star className={`h-4 w-4 ${m.flagged ? 'fill-amber-400 text-amber-400' : ''}`} />
                      </button>

                      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${avatarColor(sender.email)}`}>
                        {(sender.name[0] || '?').toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-xs ${m.seen ? 'font-normal text-zinc-300' : 'font-bold text-white'}`}>
                            {sender.name}
                          </span>
                          <span className={`shrink-0 text-[11px] ${m.seen ? 'text-zinc-500' : 'font-semibold text-indigo-300'}`}>
                            {formatShortDate(m.date)}
                          </span>
                        </div>
                        <p className={`truncate text-xs mt-0.5 ${m.seen ? 'font-normal text-zinc-400' : 'font-semibold text-zinc-100'}`}>
                          {m.subject}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          runBulk(
                            '/bulk-trash',
                            { folder, uids: [m.uid] },
                            isTrashOrSpam ? 'Permanently delete this message?' : '',
                          );
                        }}
                        className="mt-1 hidden group-hover:inline-flex rounded p-1 text-zinc-600 dark:text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                        title={isTrashOrSpam ? 'Delete forever' : 'Move to Trash'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}

                {!list.length && !loading && (
                  <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                    <Inbox className="h-10 w-10 text-zinc-600 mb-2" />
                    <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">No messages in {currentFolderMeta.label}</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">Everything here is clean and caught up.</p>
                  </div>
                )}
              </div>
            </section>

            {/* Reading Pane */}
            <main className={`${open ? 'flex' : 'hidden lg:flex'} flex-1 flex-col min-w-0 min-h-0`}>
              {open ? (
                <ReaderPane
                  key={JSON.stringify([account.id, folder, open])}
                  account={account}
                  folder={folder}
                  uid={open}
                  isTrashOrSpam={isTrashOrSpam}
                  onBack={() => setOpen(null)}
                  onCompose={setCompose}
                  onFlagToggle={loadList}
                  onChanged={() => {
                    setOpen(null);
                    loadList();
                  }}
                />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-zinc-600 dark:text-zinc-400">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5 border border-white/10">
                    <MailOpen className="h-7 w-7 text-indigo-400" />
                  </div>
                  <p className="text-sm font-medium text-zinc-300">Select an email to read</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 max-w-xs">
                    Click any message on the left to read it safely, save attachments to Drive, or draft a reply with AI.
                  </p>
                </div>
              )}
            </main>
          </div>
        </div>
      )}

      {compose && account && (
        <ComposeModal
          account={account}
          draft={compose}
          onClose={() => setCompose(null)}
          onSent={() => {
            setCompose(null);
            window.alert('Email sent.');
          }}
        />
      )}
    </div>
  );
}
