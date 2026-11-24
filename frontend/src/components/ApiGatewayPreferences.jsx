import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  Copy,
  Cpu,
  KeyRound,
  Loader2,
  Network,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * SMARAN Gateway — Unified OpenAI-Compatible API Console for local Ollama + Cloud keys.
 */
export default function ApiGatewayPreferences() {
  const [keys, setKeys] = useState([]);
  const [overview, setOverview] = useState(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState('');
  const [lang, setLang] = useState('python');

  // Interactive Live Playground state
  const [testModel, setTestModel] = useState('auto');
  const [testPrompt, setTestPrompt] = useState('Reply in one concise sentence confirming the model that answered.');
  const [allowFallback, setAllowFallback] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState('');

  const base = `${(API_BASE || window.location.origin).replace(/\/$/, '')}/v1`;

  const load = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [keysRes, overviewRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/api/gateway/keys`),
        fetchWithAuth(`${API_BASE}/api/gateway/overview`).catch(() => null),
      ]);
      if (keysRes?.ok) setKeys(await keysRes.json());
      if (overviewRes?.ok) setOverview(await overviewRes.json());
    } catch {
      /* offline: keep last loaded state */
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setNote('Copy failed — select the text and press Ctrl+C.');
    }
  };

  const create = async () => {
    setBusy(true);
    setNote('');
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/gateway/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || 'My gateway key' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Could not create gateway key.');
      setFresh(data);
      setName('');
      await load();
    } catch (error) {
      setNote(error.message || 'Could not create gateway key.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id) => {
    if (!window.confirm('Revoke this key? Any app using it will lose access immediately.')) return;
    setNote('');
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/gateway/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not revoke gateway key.');
      if (fresh?.id === id) setFresh(null);
      await load();
    } catch (err) {
      setNote(err.message || 'Could not revoke the key.');
    }
  };

  const runLiveTest = async (e) => {
    e?.preventDefault();
    if (!testPrompt.trim() || testing) return;
    setTesting(true);
    setTestError('');
    setTestResult(null);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/gateway/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: testModel,
          prompt: testPrompt.trim(),
          allow_fallback: allowFallback,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data?.detail === 'object' ? (data.detail.message || JSON.stringify(data.detail)) : (data?.detail || `HTTP ${res.status}`);
        throw new Error(msg);
      }
      setTestResult(data);
      if (data.stats) {
        setOverview((prev) => (prev ? { ...prev, stats: data.stats } : prev));
      }
    } catch (err) {
      setTestError(err.message || 'Live gateway test failed.');
    } finally {
      setTesting(false);
    }
  };

  const activeKeyToken = fresh?.key || 'smk_your_gateway_key';

  const snippets = useMemo(() => ({
    python: `from openai import OpenAI

client = OpenAI(base_url="${base}", api_key="${activeKeyToken}")
reply = client.chat.completions.create(
    model="${testModel}",
    messages=[{"role": "user", "content": "Explain cleanly what you can do."}],
)
print(reply.choices[0].message.content)`,
    js: `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${base}", apiKey: "${activeKeyToken}" });
const reply = await client.chat.completions.create({
  model: "${testModel}",
  messages: [{ role: "user", content: "Explain cleanly what you can do." }],
});
console.log(reply.choices[0].message.content);`,
    curl: `curl -X POST "${base}/chat/completions" \\
  -H "Authorization: Bearer ${activeKeyToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${testModel}","messages":[{"role":"user","content":"Hello"}]}'`,
  }), [base, activeKeyToken, testModel]);

  const modelChoices = useMemo(() => {
    const basePresets = [
      { id: 'auto', label: 'auto (Smart Orchestrator)' },
      { id: 'auto:code', label: 'auto:code (Coding Route)' },
      { id: 'auto:reasoning', label: 'auto:reasoning (Deep Thinking)' },
    ];
    const discovered = Array.isArray(overview?.models)
      ? overview.models.filter((m) => m.id && m.id !== 'auto').map((m) => ({
        id: m.id,
        label: `${m.id}${m.is_free ? ' (Free)' : ''}`,
      }))
      : [];
    return [...basePresets, ...discovered];
  }, [overview]);

  const totalRequests = overview?.total_requests ?? keys.reduce((acc, k) => acc + (k.requests || 0), 0);
  const totalModels = Array.isArray(overview?.models) ? overview.models.length : 0;
  const localCount = Array.isArray(overview?.models) ? overview.models.filter((m) => m.owned_by === 'ollama').length : 0;
  const cloudCount = Math.max(0, totalModels - localCount - (overview?.models?.some((m) => m.id === 'auto') ? 1 : 0));
  const statsRows = Array.isArray(overview?.stats) ? overview.stats : [];

  return (
    <section className="space-y-5" data-testid="smaran-gateway-panel">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-indigo-500/10 via-fuchsia-500/5 to-cyan-500/10 p-4 sm:p-5 dark:border-indigo-400/20 dark:from-[#17162b] dark:via-[#14151e] dark:to-[#101926]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-indigo-600 to-cyan-500 text-white shadow-lg shadow-indigo-500/25">
              <Network className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black tracking-tight text-zinc-900 dark:text-white">
                  SMARAN Gateway
                </h3>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Online · {overview?.rate_limit_per_min || 120} req/min
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 max-w-2xl">
                One unified OpenAI-compatible API endpoint for every local Ollama model and saved cloud provider key.
                Automatic model routing, zero-cost fallback on outages, round-robin load balancing, and real-time latency telemetry.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loadingOverview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* KPI Cards */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { icon: Cpu, label: 'Routable Models', value: overview ? totalModels : '—', tone: 'text-indigo-500 dark:text-indigo-400' },
            { icon: Server, label: 'Local / Cloud', value: overview ? `${localCount} / ${cloudCount}` : '—', tone: 'text-cyan-500 dark:text-cyan-400' },
            { icon: KeyRound, label: 'Active Keys', value: keys.length, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
            { icon: Activity, label: 'Gateway Requests', value: totalRequests, tone: 'text-emerald-500 dark:text-emerald-400' },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/75 dark:bg-black/25 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <Icon className={`h-3.5 w-3.5 ${kpi.tone}`} />
                  <span>{kpi.label}</span>
                </div>
                <div className="mt-1 text-lg font-black tracking-tight text-zinc-900 dark:text-white">{kpi.value}</div>
              </div>
            );
          })}
        </div>

        {/* Routing Flow Strip */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
          <span className="rounded-lg bg-white/70 dark:bg-white/[0.06] px-2 py-0.5 font-semibold text-zinc-800 dark:text-zinc-200">OpenAI SDK / IDE</span>
          <ArrowRight className="h-3 w-3 opacity-60" />
          <span className="rounded-lg bg-white/70 dark:bg-white/[0.06] px-2 py-0.5 font-mono text-indigo-600 dark:text-indigo-300">/v1/chat/completions</span>
          <ArrowRight className="h-3 w-3 opacity-60" />
          <span className="rounded-lg bg-white/70 dark:bg-white/[0.06] px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">Auto Router + Failover</span>
          <ArrowRight className="h-3 w-3 opacity-60" />
          <span className="rounded-lg bg-white/70 dark:bg-white/[0.06] px-2 py-0.5">Ollama &amp; Cloud Keys</span>
        </div>
      </div>

      {/* Endpoint + Multi-Language Quickstart */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/55 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Base Endpoint URL</span>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">Drop-in replacement for OpenAI base URL across Cursor, Continue, Cline, scripts &amp; Python/JS SDKs.</p>
          </div>
          <button
            type="button"
            onClick={() => copy(base, 'base')}
            className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition cursor-pointer"
          >
            <span>{base}</span>
            {copied === 'base' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {['GET /v1/models', 'POST /v1/chat/completions', 'GET /v1/routing/stats', 'Header: X-Smaran-Fallback: off'].map((tag) => (
            <code key={tag} className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-zinc-950/70 px-2 py-0.5 font-mono text-zinc-700 dark:text-zinc-300">
              {tag}
            </code>
          ))}
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-zinc-950 overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
            <div className="flex items-center gap-1">
              {[['python', 'Python SDK'], ['js', 'Node / JS'], ['curl', 'cURL']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLang(id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                    lang === id ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => copy(snippets[lang], 'snippet')}
              className="inline-flex items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/[0.14] cursor-pointer"
            >
              {copied === 'snippet' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied === 'snippet' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto p-3 text-[11px] leading-relaxed text-zinc-200 font-mono">{snippets[lang]}</pre>
        </div>
      </div>

      {/* Live Gateway Playground */}
      <form onSubmit={runLiveTest} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/55 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100">
              Test Gateway Live
            </h4>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={allowFallback}
              onChange={(e) => setAllowFallback(e.target.checked)}
              className="rounded border-zinc-400 text-indigo-600 focus:ring-indigo-500"
            />
            Automatic failover if primary route fails
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={testModel}
            onChange={(e) => setTestModel(e.target.value)}
            aria-label="Gateway model route"
            className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
          >
            {modelChoices.map((opt) => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </select>
          <input
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            placeholder="Enter a live test prompt..."
            aria-label="Gateway live test prompt"
            className="sm:col-span-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Executes a real completion through SMARAN Router &amp; records real latency.
          </span>
          <button
            type="submit"
            data-testid="gateway-run-test-btn"
            disabled={testing || !testPrompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 transition cursor-pointer"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {testing ? 'Routing…' : 'Run Live Test'}
          </button>
        </div>

        {testError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {testError}
          </div>
        )}

        {testResult && (
          <div data-testid="gateway-test-result" className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-3 w-3" /> {testResult.model}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-200/70 dark:bg-white/10 px-2 py-0.5 font-mono text-zinc-700 dark:text-zinc-300">
                <Zap className="h-3 w-3 text-amber-400" /> {testResult.latency_ms} ms
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                {testResult.attempts} attempt{testResult.attempts === 1 ? '' : 's'}
                {testResult.fallback ? ' (fallback used)' : ''}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-800 dark:text-zinc-100">{testResult.reply}</p>
          </div>
        )}
      </form>

      {/* Gateway API Keys */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/55 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-fuchsia-500" /> Gateway API Keys
          </h4>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Hashed with SHA-256 on this computer</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            data-testid="gateway-key-name-input"
            placeholder="Key name (e.g. VS Code, Cursor, Script)"
            className="min-w-[12rem] flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
          />
          <button
            type="button"
            data-testid="gateway-create-key-btn"
            onClick={create}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50 transition cursor-pointer"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Create key
          </button>
        </div>

        {fresh && (
          <div data-testid="gateway-fresh-key" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-2">
            <p className="font-bold text-emerald-700 dark:text-emerald-300">Copy your gateway key now — for security it is only shown once.</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-white/90 px-2.5 py-1.5 font-mono text-zinc-900 dark:bg-zinc-950 dark:text-emerald-300">{fresh.key}</code>
              <button
                type="button"
                onClick={() => copy(fresh.key, 'key')}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500 cursor-pointer"
              >
                {copied === 'key' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {note && <p className="text-xs font-medium text-rose-500">{note}</p>}

        <div className="space-y-2">
          {keys.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 px-3 py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No gateway keys yet. Create one above to connect any OpenAI-compatible client.
            </p>
          ) : (
            keys.map((key) => (
              <div key={key.id} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-950/60 px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-bold text-zinc-900 dark:text-zinc-100">{key.name}</span>
                    <code className="rounded bg-zinc-200/70 dark:bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">{key.hint}</code>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {key.requests || 0} requests{key.last_used ? ` · last used ${new Date(key.last_used * 1000).toLocaleString()}` : ' · never used yet'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revoke(key.id)}
                  className="flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 font-bold text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Live Routing Telemetry */}
      {statsRows.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/55 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5 text-cyan-500" /> Live Routing Telemetry
            </h4>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{statsRows.length} tracked routes</span>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {statsRows.slice(0, 12).map((row) => (
              <div key={`${row.provider}/${row.model}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 dark:border-white/[0.06] bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 text-[11px]">
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 truncate">{row.provider}/{row.model}</span>
                <div className="flex items-center gap-3 text-zinc-500 dark:text-zinc-400 font-mono">
                  <span className="text-emerald-600 dark:text-emerald-400">✓ {row.successes ?? 0}</span>
                  {(row.failures ?? 0) > 0 && <span className="text-rose-500">✕ {row.failures}</span>}
                  {row.avg_latency_ms ? <span>{Math.round(row.avg_latency_ms)} ms</span> : null}
                  {row.blocked_until ? <span className="text-amber-500 font-sans font-bold">Cooldown</span> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
