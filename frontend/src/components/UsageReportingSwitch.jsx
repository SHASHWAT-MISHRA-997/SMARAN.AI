import React, { useEffect, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * The switch for anonymous usage counts (app/usage_reporting.py). The backend
 * always honoured an "off", and its docstring promised a switch - but nothing
 * in the app showed one. A build without a reporting address sends nothing,
 * and this says so instead of showing a switch that changes nothing.
 */
export default function UsageReportingSwitch() {
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchWithAuth(`${API_BASE}/api/usage-reporting`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setUsage)
      .catch((e) => setError(`Could not load: ${e.message}`));
  }, []);

  const set = async (enabled) => {
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/usage-reporting`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setUsage(data);
    } catch (e) {
      setError(`Not saved: ${e.message}`);
    }
  };

  if (!usage) return error ? <p className="text-xs text-rose-500">{error}</p> : null;
  const on = Boolean(usage.enabled);
  return (
    <div className="space-y-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-zinc-900 dark:text-white">Anonymous usage counts</p>
          <p className="mt-0.5 text-zinc-500 dark:text-zinc-400">
            {usage.configured
              ? (on ? 'On - this copy sends the counts below.' : 'Off - nothing is sent.')
              : 'This copy has no reporting address built in, so it sends nothing at all.'}
          </p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Anonymous usage counts"
                disabled={!usage.configured} onClick={() => set(!on)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'} disabled:cursor-not-allowed disabled:opacity-40`}>
          <span className={`absolute top-1 block h-4 w-4 rounded-full bg-white transition-transform ${on ? 'left-6' : 'left-1'}`} />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="font-bold text-zinc-700 dark:text-zinc-300">What would be sent</p>
          <ul className="mt-1 list-disc pl-4 text-zinc-500 dark:text-zinc-400">
            {(usage.collected || []).map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
        <div>
          <p className="font-bold text-zinc-700 dark:text-zinc-300">Never sent</p>
          <ul className="mt-1 list-disc pl-4 text-zinc-500 dark:text-zinc-400">
            {(usage.never_collected || []).map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      </div>
      {error && <p className="text-rose-500">{error}</p>}
    </div>
  );
}
