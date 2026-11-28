import React, { useState, useEffect } from 'react';
import { Shield, RotateCcw, Camera, RefreshCw } from 'lucide-react';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';

const MODE_TEXT = {
  off: 'No command filtering or isolation. Commands run directly on your machine.',
  permissive: 'Commands run with a time limit and dangerous system commands blocked.',
  strict: 'Blocks sensitive secrets, enforces outbound host allowlist, and restricts PATH.',
  docker: 'Runs workspace commands inside ephemeral containers (--cap-drop ALL, memory/CPU caps, egress network control).',
};

/** SMARAN Code's safety at a glance, and the runs that changed files - each one undoable. */
function AgentRuns() {
  const [runs, setRuns] = useState(null);
  const [safety, setSafety] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    const [r, sf] = await Promise.all([
      agentSettingsRequest('/runs').catch(() => ({ runs: [] })),
      agentSettingsRequest('/safety').catch(() => null),
    ]);
    setRuns(r.runs || []);
    setSafety(sf?.preferences || null);
  };
  useEffect(() => { load(); }, []);

  const undo = async (run) => {
    if (!window.confirm(`Put back the ${run.files} file(s) this run changed in ${run.root}?`)) return;
    setBusy(run.run_id);
    setMessage('');
    try {
      const out = await agentSettingsRequest(`/runs/${run.run_id}/undo`, { method: 'POST' });
      const parts = [];
      if (out.restored.length) parts.push(`${out.restored.length} put back`);
      if (out.removed.length) parts.push(`${out.removed.length} it had created removed`);
      if ((out.already || []).length) parts.push(`${out.already.length} already as before`);
      if (out.errors.length) parts.push(`${out.errors.length} failed`);
      setMessage(`Undone: ${parts.join(', ') || 'nothing needed changing'}.`
        + ((out.kept || []).length ? ` The versions it replaced are kept in ${out.kept_in}.` : ''));
      await load();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
      <h4 className="text-xs font-bold">SMARAN Code safety</h4>
      {safety && (
        <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
          Approval mode: <b className="text-zinc-800 dark:text-zinc-200">{{ manual: 'Manual', smart: 'Smart', off: 'Off' }[safety.approval_mode]}</b> (switch it with the Approval button in Code).
          Secrets hidden from the model: <b className="text-zinc-800 dark:text-zinc-200">{safety.redact_secrets ? 'yes' : 'no'}</b>.
          Refused in every mode: wiping a drive, formatting, deleting system folders, shutting down, and commands
          that call SMARAN's own server. Plugins and connectors that change or send something always ask.
        </p>
      )}
      {safety?.approval_mode === 'off' && (
        <p className="text-[11px] font-semibold text-amber-500">
          Off: SMARAN Code edits files and runs commands without asking you first. Each run can still be undone below,
          and the refusals above still apply. Switch to Smart to be asked before anything not known to be safe.
        </p>
      )}
      <h4 className="pt-1 text-xs font-bold">Recent runs that changed files</h4>
      {runs === null && <p className="text-[11px] text-zinc-600 dark:text-zinc-400">Loading…</p>}
      {runs?.length === 0 && <p className="text-[11px] text-zinc-600 dark:text-zinc-400">None yet. Each SMARAN Code run keeps the originals of the files it edits, so it can be undone here.</p>}
      {runs?.length > 0 && <p className="text-[11px] text-zinc-600 dark:text-zinc-400">Undo puts the files back as they were before that run. If you changed them since, your later version is kept, not lost.</p>}
      {runs?.map((run) => (
        <div key={run.run_id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-[11px]">
          <span className="min-w-0 truncate">
            {new Date(run.modified * 1000).toLocaleString()} · {run.files} file{run.files === 1 ? '' : 's'} · <span className="font-mono">{run.root}</span>
          </span>
          {run.undone ? <span className="shrink-0 font-bold text-emerald-500">Undone</span> : (
            <button type="button" disabled={busy === run.run_id} onClick={() => undo(run)}
                    className="shrink-0 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2 py-1 font-bold disabled:opacity-50">
              {busy === run.run_id ? 'Undoing…' : 'Undo'}
            </button>
          )}
        </div>
      ))}
      {message && <p className="text-[11px] text-indigo-500">{message}</p>}
    </div>
  );
}

export default function SandboxPreferences() {
  const [sandboxInfo, setSandboxInfo] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [auditEntries, setAuditEntries] = useState([]);
  const [hostsText, setHostsText] = useState('');
  const [loading, setLoading] = useState(true);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);
  const [snapBusy, setSnapBusy] = useState(false);
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [notice, setNotice] = useState('');

  const fetchSandboxData = async () => {
    setLoading(true);
    try {
      const [info, data, audit] = await Promise.all([
        agentSettingsRequest('/sandbox/status'),
        agentSettingsRequest('/sandbox/snapshots'),
        agentSettingsRequest('/sandbox/audit?limit=30').catch(() => ({ entries: [] })),
      ]);
      setSandboxInfo(info);
      setHostsText((info?.allowed_hosts || []).join(', '));
      setSnapshots(data.snapshots || []);
      setAuditEntries(audit.entries || []);
    } catch (err) {
      setNotice(err.message);
      setSandboxInfo(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSandboxData();
  }, []);

  const updateSandboxConfig = async (patch) => {
    setConfigBusy(true);
    setNotice('');
    try {
      const updated = await agentSettingsRequest('/sandbox/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      setSandboxInfo(updated);
      setHostsText((updated?.allowed_hosts || []).join(', '));
      setNotice(`Sandbox updated: mode = ${updated.mode}, timeout = ${updated.timeout_seconds}s.`);
    } catch (err) {
      setNotice(err.message || String(err));
    } finally {
      setConfigBusy(false);
    }
  };

  const saveHostsPolicy = () => {
    const list = hostsText
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    updateSandboxConfig({ allowed_hosts: list });
  };

  const createSnapshotNow = async () => {
    const root = workspaceRoot.trim();
    if (!root) {
      setNotice('Enter a workspace folder path to snapshot (e.g. D:\\gh\\my-project).');
      return;
    }
    setSnapBusy(true);
    setNotice('');
    try {
      const res = await agentSettingsRequest('/sandbox/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ root, description: 'Manual checkpoint from Sandbox & Security' }),
      });
      setNotice(`Saved checkpoint ${res.id} (${res.files_count} files).`);
      await fetchSandboxData();
    } catch (err) {
      setNotice(err.message || String(err));
    } finally {
      setSnapBusy(false);
    }
  };

  const handleRestore = async (snapId) => {
    if (!confirm(`Restore workspace to snapshot ${snapId}? Any unsaved changes will be reverted.`)) return;
    setRestoreBusy(true);
    setNotice('');
    try {
      const data = await agentSettingsRequest('/sandbox/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot_id: snapId, root: '' }),
      });
      if (data.success) {
        setNotice(`Successfully restored ${data.restored} files.`);
      } else {
        setNotice(`Restore completed with errors: ${data.error || data.errors?.join(', ') || 'Unknown error'}`);
      }
    } catch (err) {
      setNotice(String(err));
    } finally {
      setRestoreBusy(false);
    }
  };

  return (
    <div className="space-y-6 text-zinc-900 dark:text-zinc-100">
      <div>
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-500" />
          Execution Controls & Checkpoints
        </h3>
        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
          Command filters, execution timeouts, and saved-file restore. These controls do not provide OS-level filesystem or network isolation.
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-500">
          {notice}
        </div>
      )}

      <AgentRuns />

      {/* Sandbox Policy Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-1.5">
          <label htmlFor="sm-sandbox-mode" className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">Sandbox Mode</label>
          <select
            id="sm-sandbox-mode"
            value={sandboxInfo?.mode || 'permissive'}
            disabled={!sandboxInfo || configBusy}
            onChange={(e) => updateSandboxConfig({ mode: e.target.value })}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-bold uppercase text-indigo-500 outline-none"
          >
            <option value="docker">DOCKER (CONTAINER)</option>
            <option value="strict">STRICT</option>
            <option value="permissive">PERMISSIVE</option>
            <option value="off">OFF</option>
          </select>
          {sandboxInfo?.mode && <p className="text-[10px] leading-snug text-zinc-600 dark:text-zinc-400">{MODE_TEXT[sandboxInfo.mode]}</p>}
          {sandboxInfo && (
            <p className="text-[10px] text-zinc-500">
              Docker: <b className={sandboxInfo.docker_available ? 'text-emerald-500' : 'text-zinc-500'}>{sandboxInfo.docker_available ? `ready (${sandboxInfo.docker_version})` : 'not detected (falls back to STRICT)'}</b>
            </p>
          )}
        </div>
        <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-1.5">
          <label htmlFor="sm-sandbox-timeout" className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">Execution Timeout</label>
          <select
            id="sm-sandbox-timeout"
            value={sandboxInfo?.timeout_seconds || 120}
            disabled={!sandboxInfo || configBusy}
            onChange={(e) => updateSandboxConfig({ timeout_seconds: Number(e.target.value) })}
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-bold outline-none"
          >
            <option value={30}>30s limit</option>
            <option value={60}>60s limit</option>
            <option value={120}>120s limit</option>
            <option value={300}>300s limit</option>
          </select>
          <p className="text-[10px] leading-snug text-zinc-600 dark:text-zinc-400">Kills runaway commands and child process trees after timeout.</p>
        </div>
        <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
          <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Extra snapshots</span>
          <p className="text-sm font-bold mt-1">
            {snapshots.length} saved
          </p>
          <p className="mt-1 text-[10px] leading-snug text-zinc-600 dark:text-zinc-400">Separate from the runs above, which are always undoable.</p>
        </div>
      </div>

      {/* Network Egress & Container Isolation Policy */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-bold">Network Egress &amp; Container Policy</span>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
              Blocks non-allowlisted outbound hosts in STRICT/DOCKER modes and sets container networking.
            </p>
          </div>
          <label className="flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(sandboxInfo?.egress_enforcement ?? true)}
              disabled={!sandboxInfo || configBusy}
              onChange={(e) => updateSandboxConfig({ egress_enforcement: e.target.checked })}
              className="rounded border-zinc-300 dark:border-zinc-700"
            />
            Enforce host allowlist
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label htmlFor="sm-docker-net" className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block mb-1">Docker Network</label>
            <select
              id="sm-docker-net"
              value={sandboxInfo?.docker_network || 'none'}
              disabled={!sandboxInfo || configBusy}
              onChange={(e) => updateSandboxConfig({ docker_network: e.target.value })}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-bold outline-none"
            >
              <option value="none">Air-gapped (none)</option>
              <option value="bridge">Bridge (allowlisted)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sm-allowed-hosts" className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block mb-1">Allowed Outbound Hosts (comma-separated)</label>
            <div className="flex gap-2">
              <input
                id="sm-allowed-hosts"
                type="text"
                value={hostsText}
                onChange={(e) => setHostsText(e.target.value)}
                placeholder="127.0.0.1, localhost, github.com, pypi.org"
                className="min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs outline-none"
              />
              <button
                type="button"
                disabled={!sandboxInfo || configBusy}
                onClick={saveHostsPolicy}
                className="rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3 py-1.5 text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
              >
                Save Hosts
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Create Checkpoint Row */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 p-3 text-xs">
        <input
          type="text"
          value={workspaceRoot}
          onChange={(e) => setWorkspaceRoot(e.target.value)}
          placeholder="Folder to snapshot (e.g. D:\gh\my-project)"
          className="min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs outline-none"
        />
        <button
          type="button"
          disabled={snapBusy || !workspaceRoot.trim()}
          onClick={createSnapshotNow}
          className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
        >
          {snapBusy ? 'Saving…' : 'Save Checkpoint'}
        </button>
      </div>

      {/* Snapshots list */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
            Extra snapshots saved by SMARAN Code
          </span>
          <button
            onClick={fetchSandboxData}
            disabled={loading}
            aria-label="Refresh checkpoints"
            className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-4 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-600 dark:text-zinc-400">
            {loading ? 'Loading checkpoints…' : !sandboxInfo ? 'Checkpoint data is unavailable.' : 'None. SMARAN Code saves one only when it chooses to before something risky; every run above can already be undone on its own. Restoring a snapshot does not remove files created after it.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold">{snap.id}</span>
                    <span className="text-[10px] text-zinc-600 dark:text-zinc-400">
                      {new Date(snap.created_at * 1000).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                    {snap.description || `${snap.file_count || Object.keys(snap.file_checksums || {}).length} files captured`}
                  </p>
                </div>
                <button
                  disabled={restoreBusy}
                  onClick={() => handleRestore(snap.id)}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium flex items-center gap-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition text-indigo-500"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Sandbox Audit Log */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold">Sandbox Audit Log ({auditEntries.length})</span>
          <button
            type="button"
            onClick={fetchSandboxData}
            disabled={loading}
            className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Refresh Audit
          </button>
        </div>
        {auditEntries.length === 0 ? (
          <div className="p-3 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-[11px] text-zinc-600 dark:text-zinc-400">
            No sandboxed command executions recorded yet.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {auditEntries.map((entry, idx) => (
              <div
                key={`${entry.ts}-${idx}`}
                className="px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 text-[11px] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-mono text-zinc-800 dark:text-zinc-200 break-all">{entry.command}</span>
                  {entry.reason && (
                    <p className="text-[10px] text-amber-500 mt-0.5">{entry.reason}</p>
                  )}
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                  entry.status === 'ok'
                    ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                    : entry.status === 'blocked'
                      ? 'bg-red-500/10 text-red-500 border border-red-500/20'
                      : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                }`}>
                  {entry.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
