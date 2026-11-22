import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Network, Trash2 } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * SMARAN Gateway - an OpenAI-compatible API for every model you have
 * (backend app/smaran_gateway.py). Like AI Fiesta's Mesh API, but on this
 * computer and free: automatic model choice ("auto"), fallback when a model
 * is down, load balancing, and a routing record.
 */
export default function ApiGatewayPreferences() {
  const [keys, setKeys] = useState([]);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState('');
  const base = `${(API_BASE || window.location.origin).replace(/\/$/, '')}/v1`;

  const load = useCallback(async () => {
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/gateway/keys`);
      if (response.ok) setKeys(await response.json());
    } catch { /* offline: the list stays as it was */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1800); } catch { setNote('Copy failed - select the text and press Ctrl+C.'); }
  };
  const create = async () => {
    setBusy(true); setNote('');
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/gateway/keys`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim() || 'My gateway key' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Could not create a key.');
      setFresh(data); setName(''); load();
    } catch (error) { setNote(error.message); } finally { setBusy(false); }
  };
  const revoke = async (id) => {
    if (!window.confirm('Revoke this key? Anything using it stops working at once.')) return;
    const response = await fetchWithAuth(`${API_BASE}/api/gateway/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (response.ok) { if (fresh?.id === id) setFresh(null); load(); } else setNote('Could not revoke the key.');
  };
  const sample = `from openai import OpenAI\nclient = OpenAI(base_url="${base}", api_key="${fresh?.key || 'smk_...'}")\nreply = client.chat.completions.create(model="auto", messages=[{"role": "user", "content": "Hello"}])\nprint(reply.choices[0].message.content)`;

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-gradient-to-br from-fuchsia-600 to-indigo-600 p-2 text-white"><Network className="h-5 w-5" /></div>
        <div>
          <h3 className="text-base font-black text-zinc-900 dark:text-white">SMARAN Gateway · one API for every model</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            An OpenAI-compatible API on this computer. Point any OpenAI SDK, editor plugin or script at it with a gateway key.
            Use <b>model "auto"</b> (or <code>auto:code</code>, <code>auto:reasoning</code>) and SMARAN picks the best model,
            moves to the next one when a model or provider is down, spreads load across equal models, and records speed and failures.
            It uses your local Ollama models and the provider keys you saved - nothing is billed by SMARAN.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-zinc-600 dark:text-zinc-300">Base URL</span>
          <button type="button" onClick={() => copy(base, 'base')} className="flex items-center gap-1 font-mono text-indigo-600 dark:text-indigo-300">
            {base} {copied === 'base' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-zinc-600 dark:text-zinc-400">Endpoints: <code>GET /v1/models</code> · <code>POST /v1/chat/completions</code> (stream supported) · <code>GET /v1/routing/stats</code>. Header <code>X-Smaran-Fallback: off</code> forbids substitutes for a pinned model. Each key: {120} requests a minute.</p>
      </div>

      {fresh && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
          <p className="font-bold text-emerald-700 dark:text-emerald-300">Copy this key now - it is shown only once.</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-white/80 px-2 py-1.5 font-mono dark:bg-zinc-950">{fresh.key}</code>
            <button type="button" onClick={() => copy(fresh.key, 'key')} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white">{copied === 'key' ? 'Copied' : 'Copy'}</button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-3 text-[11px] text-zinc-200">{sample}</pre>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Key name (e.g. VS Code)"
          className="min-w-[12rem] flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
        <button type="button" onClick={create} disabled={busy}
          className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Create key
        </button>
      </div>
      {note && <p className="text-xs text-rose-500">{note}</p>}

      <div className="space-y-2">
        {keys.length === 0 && <p className="text-xs text-zinc-600 dark:text-zinc-400">No gateway keys yet.</p>}
        {keys.map((key) => (
          <div key={key.id} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800">
            <div className="min-w-0">
              <p className="truncate font-bold text-zinc-800 dark:text-zinc-100">{key.name} <span className="font-mono font-normal text-zinc-600 dark:text-zinc-400">{key.hint}</span></p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{key.requests || 0} requests{key.last_used ? ` · last used ${new Date(key.last_used * 1000).toLocaleString()}` : ' · never used'}</p>
            </div>
            <button type="button" onClick={() => revoke(key.id)} className="flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1 font-bold text-rose-500 hover:bg-rose-500/10">
              <Trash2 className="h-3.5 w-3.5" /> Revoke
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
