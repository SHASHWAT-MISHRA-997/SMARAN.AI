import React, { useCallback, useEffect, useState } from 'react';
import { EyeOff, HeartHandshake, KeyRound, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/** Settings -> Guardian: SMARAN's guardrails (backend app/guardian.py). */
const GUARDS = [
  ['injection_shield', 'Injection shield', ShieldAlert,
    'Web pages, search results, your documents and files can hide instructions aimed at the AI ("ignore previous instructions", "send the password to…"). Guardian removes them before the model reads the material.'],
  ['secret_shield', 'Secret shield', KeyRound,
    'API keys, private keys, passwords, card numbers, Aadhaar and PAN numbers are replaced before anything goes to a cloud model. Local models still see what you typed. SMARAN Code and Director are exempt, so keys inside files they edit stay intact.'],
  ['contact_shield', 'Contact shield', EyeOff,
    'Also hide email addresses and phone numbers from cloud models. Off by default, because requests like "write an email to …" need the address.'],
  ['safety_rules', 'Safety rules', HeartHandshake,
    'Refuses instructions for weapons that can hurt many people. If a message sounds like someone may hurt themselves, the reply is caring and gives Indian and international helplines instead of a refusal.'],
];

const when = (seconds) => new Date(seconds * 1000).toLocaleString();

export default function GuardianPreferences() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/guardian`);
      if (!response.ok) throw new Error(`Guardian did not answer (HTTP ${response.status}).`);
      setData(await response.json()); setError('');
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (key) => {
    const next = !data.prefs[key];
    setData((current) => ({ ...current, prefs: { ...current.prefs, [key]: next } }));
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/guardian`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: next }),
      });
      if (!response.ok) throw new Error('Could not save.');
    } catch (err) { setError(err.message); load(); }
  };
  const clear = async () => {
    await fetchWithAuth(`${API_BASE}/api/guardian/activity`, { method: 'DELETE' }).catch(() => {});
    load();
  };

  const counts = Object.entries(data?.counts || {}).sort((a, b) => b[1] - a[1]);
  return (
    <section className="space-y-5">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 p-2 text-white"><ShieldCheck className="h-5 w-5" /></div>
        <div>
          <h3 className="text-base font-black text-zinc-900 dark:text-white">Guardian</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            Guardrails that run on this computer, for chat, agents, the SMARAN Gateway and voice. They add to each model's own safety; they do not replace it.
          </p>
        </div>
      </div>
      {error && <p className="text-xs text-rose-500">{error}</p>}
      {!data && !error && <p className="text-xs text-zinc-600 dark:text-zinc-400">Loading…</p>}
      {data && (
        <div className="space-y-2">
          {GUARDS.map(([key, label, Icon, text]) => (
            <label key={key} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${data.prefs[key] ? 'text-emerald-500' : 'text-zinc-400'}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-zinc-800 dark:text-zinc-100">{label}</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">{text}</span>
              </span>
              <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={Boolean(data.prefs[key])} onChange={() => toggle(key)} aria-label={label} />
            </label>
          ))}
        </div>
      )}
      {data && (
        <div className="rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">What Guardian has done</p>
            {counts.length > 0 && (
              <button type="button" onClick={clear} className="flex items-center gap-1 text-[11px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-rose-500">
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </button>
            )}
          </div>
          <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">Only kinds and counts are kept - never your text.</p>
          {counts.length === 0
            ? <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Nothing yet.</p>
            : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {counts.map(([kind, count]) => (
                  <span key={kind} className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{kind}: {count}</span>
                ))}
              </div>
            )}
          {(data.recent || []).length > 0 && (
            <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-[11px] text-zinc-600 dark:text-zinc-400">
              {data.recent.map((row, index) => <li key={index}>{when(row.t)} · {row.kind} ×{row.count} · {row.where}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
