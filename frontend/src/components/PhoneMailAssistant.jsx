import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, Mail, Send, Sparkles, Trash2 } from 'lucide-react';
import { runPhoneLlm } from '../utils/phoneStudios';

const DRAFTS_KEY = 'sm_phone_mail_drafts_v1';

const loadDrafts = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
};

export default function PhoneMailAssistant({ onOpenPairing }) {
  const [mode, setMode] = useState('reply'); // 'reply' | 'compose'
  const [incomingEmail, setIncomingEmail] = useState('');
  const [toAddr, setToAddr] = useState('');
  const [subject, setSubject] = useState('');
  const [goal, setGoal] = useState('');
  const [tone, setTone] = useState('professional');
  const [draftBody, setDraftBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [drafts, setDrafts] = useState(loadDrafts);

  const generateDraft = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (mode === 'reply' && !incomingEmail.trim() && !goal.trim()) return;
    if (mode === 'compose' && !goal.trim()) return;
    setBusy(true);
    setError('');
    setDraftBody('');
    try {
      const system = (
        `You are SMARAN Mail Assistant. Write a clear, ${tone} email `
        + 'with an appropriate Subject line on the first line ("Subject: ..."), followed by a blank line and the body. No markdown code fences.'
      );
      const prompt = mode === 'reply'
        ? `Incoming Email:\n${incomingEmail.trim() || '(none pasted)'}\n\nWhat my reply should accomplish:\n${goal.trim() || 'Write a polite, helpful response.'}`
        : `Recipient: ${toAddr.trim() || '(unspecified)'}\nGoal / Key Points:\n${goal.trim()}`;
      const text = await runPhoneLlm({ system, prompt });
      const subjMatch = text.match(/^Subject:\s*(.+)$/im);
      if (subjMatch && !subject.trim()) setSubject(subjMatch[1].trim());
      const cleanedBody = text.replace(/^Subject:.*\n?/i, '').trim();
      setDraftBody(cleanedBody);

      const saved = [{
        id: `mail_${Date.now().toString(36)}`,
        to: toAddr.trim(),
        subject: (subjMatch?.[1] || subject || 'Draft Email').trim(),
        body: cleanedBody,
        at: new Date().toLocaleString(),
      }, ...drafts].slice(0, 20);
      setDrafts(saved);
      try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(saved)); } catch { /* ignore */ }
    } catch (err) {
      setError(err.message || 'Could not generate email draft.');
    } finally {
      setBusy(false);
    }
  };

  const mailtoHref = `mailto:${encodeURIComponent(toAddr.trim())}?subject=${encodeURIComponent(subject.trim())}&body=${encodeURIComponent(draftBody)}`;

  return (
    <div className="h-full overflow-y-auto bg-zinc-50 dark:bg-[#0e0f14] text-zinc-900 dark:text-zinc-100 p-3 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="rounded-2xl border border-rose-500/25 bg-white dark:bg-[#171923] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-black">Mail Assistant</h1>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">Draft &amp; reply to emails directly on this phone, then open in your Mail app.</p>
            </div>
          </div>
          {onOpenPairing && (
            <button
              type="button"
              onClick={onOpenPairing}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold hover:border-indigo-500/50 cursor-pointer"
            >
              Link PC for IMAP Inbox
            </button>
          )}
        </div>

        <form onSubmit={generateDraft} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171923] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-1">
              {[['reply', 'Draft a Reply'], ['compose', 'Compose New Email']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    mode === id ? 'bg-rose-600 text-white' : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {['professional', 'friendly', 'concise', 'firm'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTone(t)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize cursor-pointer ${
                    tone === t ? 'bg-indigo-600 text-white' : 'border border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="email"
              value={toAddr}
              onChange={(e) => setToAddr(e.target.value)}
              placeholder="Recipient email (optional)"
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none focus:border-rose-500"
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject line (auto-filled if blank)"
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none focus:border-rose-500"
            />
          </div>

          {mode === 'reply' && (
            <textarea
              rows={4}
              value={incomingEmail}
              onChange={(e) => setIncomingEmail(e.target.value)}
              placeholder="Paste the email you received here…"
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-xs outline-none focus:border-rose-500"
            />
          )}

          <textarea
            rows={3}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder={mode === 'reply' ? 'What should your reply say? (e.g. Confirm Friday 3 PM works and ask for agenda)' : 'What is this email about? Key points, ask, deadline…'}
            className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-xs outline-none focus:border-rose-500"
          />

          <button
            type="submit"
            disabled={busy || (mode === 'compose' ? !goal.trim() : (!incomingEmail.trim() && !goal.trim()))}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{busy ? 'Drafting…' : 'Draft with AI'}</span>
          </button>

          {error && <p role="alert" className="text-xs font-semibold text-rose-500">{error}</p>}
        </form>

        {draftBody && (
          <div className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#171923] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-500">Generated Draft</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`${subject ? `Subject: ${subject}\n\n` : ''}${draftBody}`);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    } catch { /* ignore */ }
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <a
                  href={mailtoHref}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-black text-white"
                >
                  <Send className="h-3.5 w-3.5" /> Open in Mail App <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
            <textarea
              rows={8}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3 text-xs leading-relaxed outline-none"
            />
          </div>
        )}

        {drafts.length > 0 && (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#171923] p-4 space-y-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-zinc-500">Saved Phone Drafts ({drafts.length})</h2>
            <div className="space-y-2">
              {drafts.map((d) => (
                <div key={d.id} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setToAddr(d.to || '');
                      setSubject(d.subject || '');
                      setDraftBody(d.body || '');
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="font-bold truncate">{d.subject}</p>
                    <p className="text-[11px] text-zinc-500 truncate">{d.to || 'No recipient'} · {d.at}</p>
                  </button>
                  <button
                    type="button"
                    aria-label="Delete draft"
                    onClick={() => {
                      const next = drafts.filter((x) => x.id !== d.id);
                      setDrafts(next);
                      try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
                    }}
                    className="text-rose-500 p-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
