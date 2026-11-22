import React, { useCallback, useEffect, useState } from 'react';
import { Check, GraduationCap, Trash2 } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Skills SMARAN Code and dots wrote for themselves (backend:
 * app/agent/skill_creator.py). A new one is a draft: agents do not use it
 * until it is read here and published - its steps can be edited first, so a
 * step a web page slipped in never becomes a standing instruction.
 */

async function call(path, options = {}) {
  const res = await fetchWithAuth(`${API_BASE}/api/agent/skills${path}`, {
    ...options, headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

function Draft({ draft, onDone }) {
  const [steps, setSteps] = useState((draft.steps || []).join('\n'));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (what, fn) => {
    setBusy(what); setError('');
    try { await fn(); onDone(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const name = encodeURIComponent(draft.name);
  return (
    <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-bold">{draft.name}</span>
        <span className="text-[11px] text-zinc-600 dark:text-zinc-400">{draft.drafted_at ? new Date(draft.drafted_at * 1000).toLocaleString() : ''}</span>
      </div>
      {draft.description && <p className="text-xs text-zinc-600 dark:text-zinc-400">{draft.description}</p>}
      <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
        Steps (one a line - remove anything you would not want an agent to do every time)
        <textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={Math.min(8, Math.max(3, steps.split('\n').length))}
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900" />
      </label>
      {error && <p className="text-xs text-rose-500">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!!busy || !steps.trim()}
                onClick={() => act('publish', () => call(`/${name}/publish`, { method: 'POST', body: JSON.stringify({ steps: steps.split('\n') }) }))}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
          <Check className="h-3.5 w-3.5" /> Publish
        </button>
        <button type="button" disabled={!!busy}
                onClick={() => act('discard', () => call(`/drafts/${name}`, { method: 'DELETE' }))}
                className="flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-bold dark:border-zinc-700">
          <Trash2 className="h-3.5 w-3.5" /> Discard
        </button>
      </div>
    </div>
  );
}

export default function LearnedSkills() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => call('').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (error) return <p className="mt-6 text-xs text-rose-500">Learned skills: {error}</p>;
  if (!data) return null;
  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <h3 className="flex items-center gap-2 text-sm font-extrabold"><GraduationCap className="h-4 w-4 text-indigo-500" /> Skills your agents learned</h3>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        SMARAN Code and dots save what worked as skills. A new one waits here and is not used until you publish it.
      </p>
      {data.drafts?.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold">To review ({data.drafts.length})</p>
          {data.drafts.map((d) => <Draft key={d.name} draft={d} onDone={load} />)}
        </div>
      )}
      <div>
        <p className="text-xs font-bold">In use ({data.skills?.length || 0})</p>
        {data.skills?.length ? (
          <ul className="mt-1 space-y-1 text-xs">
            {data.skills.map((s) => <li key={s.name}><b>{s.name}</b>{s.description ? ` - ${s.description}` : ''}</li>)}
          </ul>
        ) : <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">None yet.</p>}
      </div>
    </section>
  );
}
