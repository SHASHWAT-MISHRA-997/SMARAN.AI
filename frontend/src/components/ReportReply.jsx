import React, { useState } from 'react';
import { MessageSquare, Check } from 'lucide-react';
import { REPORT_REASONS, sendReport } from '../utils/reportReply';

/**
 * "Report" on an AI reply: pick a reason, add a note if you like, send.
 * See utils/reportReply.js for where it goes and what is sent.
 */
export default function ReportReply({ reply = '', model = '', editableReply = false }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('offensive');
  const [note, setNote] = useState('');
  const [content, setContent] = useState(reply);
  const [state, setState] = useState('idle'); // idle | sending | sent | failed

  const send = async () => {
    setState('sending');
    try {
      await sendReport({ reason, note, reply: editableReply ? content : reply, model });
      setState('sent');
      setTimeout(() => { setOpen(false); setState('idle'); setNote(''); }, 1800);
    } catch {
      setState('failed');
    }
  };

  const chip = 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-200 dark:hover:border-rose-800/60 transition-all cursor-pointer select-none';

  return (
    <span className="relative inline-flex">
      <button type="button" onClick={() => setOpen((value) => !value)} title="Send AI content feedback" className={chip}>
        <MessageSquare className="w-3.5 h-3.5" />
        <span>AI feedback</span>
      </button>
      {open && (
        <div role="dialog" aria-label="AI content feedback"
          className="fixed left-1/2 top-1/2 z-[200] max-h-[80dvh] w-[min(360px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 shadow-xl text-left">
          {state === 'sent' ? (
            <p className="flex items-center gap-2 text-xs font-bold text-emerald-600">
              <Check className="w-4 h-4" /> Sent. Thank you.
            </p>
          ) : (
            <>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">AI content feedback</p>
              {editableReply && <label className="mt-3 block text-xs text-zinc-600 dark:text-zinc-300">Content you want us to review<textarea aria-label="Content to review" value={content} maxLength={4000} onChange={event=>setContent(event.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-zinc-300 bg-transparent p-2 dark:border-zinc-700"/></label>}
              <div className="mt-2 space-y-1">
                {REPORT_REASONS.map(([id, label]) => (
                  <label key={id} className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input type="radio" name="report-reason" value={id} checked={reason === id} onChange={() => setReason(id)} />
                    {label}
                  </label>
                ))}
              </div>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2}
                placeholder="Anything to add (optional)"
                className="mt-2 w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-xs" />
              <p className="mt-1 text-[10px] text-zinc-600 dark:text-zinc-400">Only the content and note shown here are sent to the developer. Your chat history is not included.</p>
              {state === 'failed' && <p className="mt-1 text-[11px] text-rose-600">Could not send - check the connection and try again.</p>}
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2.5 py-1 text-xs font-bold text-zinc-600 dark:text-zinc-300">Cancel</button>
                <button type="button" onClick={send} disabled={state === 'sending' || (editableReply && !content.trim() && !note.trim())}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50">
                  {state === 'sending' ? 'Sending…' : 'Send feedback'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}
