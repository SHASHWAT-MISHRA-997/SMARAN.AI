import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert, Terminal } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

export default function ComputerUsePreferences() {
  // Stored and enforced by the backend (app/control_prefs.py).
  const [enabled, setEnabled] = useState(true);
  const [confirmDestructive, setConfirmDestructive] = useState(true);
  const [caps, setCaps] = useState(null);
  const [capsLoading, setCapsLoading] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeSessions, setActiveSessions] = useState(0);
  const [stopNotice, setStopNotice] = useState('');
  const [isStopping, setIsStopping] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting] = useState(false);

  const loadCapabilities = useCallback(async () => {
    setCapsLoading(true);
    try {
      const r = await fetchWithAuth(`${API_BASE}/api/control/capabilities`);
      if (r.ok) {
        setCaps(await r.json());
      }
    } catch {
      // keep previous capabilities snapshot if transient error
    } finally {
      setCapsLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const check = () => fetchWithAuth(`${API_BASE}/api/control/session`)
      .then((res) => { if (!res.ok) throw new Error('Control status unavailable'); return res.json(); })
      .then((data) => {
        if (alive && data) {
          const count = Array.isArray(data.active) ? data.active.length : (typeof data.active === 'number' ? data.active : 0);
          setActiveSessions(count);
        }
      })
      .catch(() => {});
    check();
    const timer = setInterval(check, 3000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    fetchWithAuth(`${API_BASE}/api/control/preferences`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.preferences) return;
        setEnabled(d.preferences.computer_use_enabled);
        setConfirmDestructive(d.preferences.confirm_changes);
      }).catch(() => {});
    loadCapabilities();
  }, [loadCapabilities]);

  const savePrefs = async (update) => {
    setSaveError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/control/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setEnabled(data.preferences.computer_use_enabled);
      setConfirmDestructive(data.preferences.confirm_changes);
    } catch (e) {
      setSaveError(`Not saved: ${e.message}`);
    }
  };

  const handleToggleEnabled = (val) => { setEnabled(val); savePrefs({ computer_use_enabled: val }); };
  const handleToggleConfirm = (val) => { setConfirmDestructive(val); savePrefs({ confirm_changes: val }); };

  const runSelfTest = async () => {
    setTesting(true);
    setTestResult(null);
    setSaveError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/control/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Self-test failed (${res.status})`);
      if (data.capabilities) setCaps(data.capabilities);
      setTestResult(data);
    } catch (err) {
      setTestResult({ ok: false, error: err.message || String(err) });
    } finally {
      setTesting(false);
    }
  };

  const emergencyStop = async () => {
    setIsStopping(true);
    setStopNotice('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/control/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Control stop failed (${res.status})`);
      const count = Array.isArray(data?.active) ? data.active.length : (typeof data?.active === 'number' ? data.active : 0);
      setActiveSessions(count);
      setStopNotice(data.message || `All clear — active sessions: ${count}.`);
    } catch (err) {
      setStopNotice(err.message || 'Could not reach control session endpoint.');
    } finally {
      setIsStopping(false);
    }
  };

  return (
    <section className="space-y-6 text-ink" aria-label="Computer use preferences">
      <div>
        <h3 className="text-lg font-bold text-ink">Computer Use &amp; Desktop Control</h3>
        <p className="text-sm text-ink-muted">
          Manage natural-language desktop automation, mouse clicking, window control, and safety boundaries.
        </p>
      </div>

      {/* Main Enable Toggle */}
      <div className="border-b border-line pb-4">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-bold text-ink">Enable Autonomous Computer Use</div>
            <div className="text-[11px] text-ink-muted">
              Allow SMARAN to launch applications, open websites, navigate, click, and type upon voice or chat requests.
            </div>
            {!enabled && (
              <div className="mt-1 text-[11px] font-semibold text-amber-500">
                Off: SMARAN will not touch this computer at all - Whole computer, opening apps and
                websites, Paint drawing and phone commands to this PC are all refused until you switch it on.
              </div>
            )}
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => handleToggleEnabled(e.target.checked)}
            className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>
      </div>

      {/* Platform status: live self-checked */}
      <div className="rounded-2xl border border-line bg-sunken p-4 space-y-2.5">
        <div className="text-xs font-bold text-ink flex flex-wrap items-center justify-between gap-2">
          <span>What works on this {caps?.platform || 'computer'}</span>
          <div className="flex items-center gap-2">
            {caps && (
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${caps.ready ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400'}`}>
                {caps.ready ? 'All checks passed' : 'Some checks failed'}
              </span>
            )}
            <button
              type="button"
              onClick={loadCapabilities}
              disabled={capsLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] font-bold text-ink-muted hover:text-ink cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${capsLoading ? 'animate-spin' : ''}`} />
              Re-check
            </button>
            <button
              type="button"
              onClick={runSelfTest}
              disabled={testing}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-50"
            >
              <Terminal className="w-3 h-3" />
              {testing ? 'Testing…' : 'Run Self-Test'}
            </button>
          </div>
        </div>
        {!caps && <p className="text-xs text-ink-muted">Checking…</p>}
        {caps?.checks.map((c) => (
          <p key={c.name} className="text-xs text-ink-muted">
            <span className={c.ok ? 'text-green-400' : 'text-amber-400'}>{c.ok ? '✓' : '✗'}</span> {c.name}{c.note ? ` - ${c.note}` : ''}
          </p>
        ))}
        {testResult && (
          <div className={`mt-2 rounded-xl border px-3 py-2 text-[11px] flex items-center gap-2 ${
            testResult.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
          }`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {testResult.error
                ? `Self-test failed: ${testResult.error}`
                : `Self-test passed: input, screenshot, app opener, and control session start/stop round-trip verified (${testResult.computer_use_enabled ? 'enabled' : 'paused'}).`}
            </span>
          </div>
        )}
      </div>

      {/* Safety & Confirmation */}
      <div className="border-b border-line pb-4 space-y-3">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-bold text-ink">Require Confirmation for Destructive Actions</div>
            <div className="text-[11px] text-ink-muted">
              Ask before actions that change files, apps or settings. Sleep, restart, shut down and other high-risk actions always ask, even when this is off.
            </div>
            {!confirmDestructive && (
              <div className="mt-1 text-[11px] font-semibold text-amber-500">
                Off: changes to files, apps and settings run without asking you first. Deleting, money,
                passwords, sending and power actions still ask.
              </div>
            )}
          </div>
          <input
            type="checkbox"
            checked={confirmDestructive}
            onChange={e => handleToggleConfirm(e.target.checked)}
            className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>
      </div>

      {saveError && <p className="text-xs text-rose-400">{saveError}</p>}

      {/* Active Session & Emergency Stop */}
      <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-red-400" />
              Emergency Control Stop
            </h4>
            <p className="text-[11px] text-ink-muted">
              Immediately halts any in-progress multi-step computer use tasks and closes active live-browser sessions.
            </p>
          </div>
          <span className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded-full border ${
            activeSessions > 0
              ? 'bg-red-500/15 text-red-400 border-red-500/30'
              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
          }`}>
            {activeSessions === 0 ? 'All clear · 0 active' : `${activeSessions} active ${activeSessions === 1 ? 'session' : 'sessions'}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isStopping}
            onClick={emergencyStop}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md transition disabled:opacity-50 cursor-pointer"
          >
            {isStopping ? 'Stopping…' : 'Stop All Computer Actions'}
          </button>
          {stopNotice && (
            <span className={`text-xs font-semibold ${
              stopNotice.toLowerCase().includes('fail') || stopNotice.toLowerCase().includes('could not')
                ? 'text-red-400'
                : 'text-emerald-400'
            }`}>
              {stopNotice}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
