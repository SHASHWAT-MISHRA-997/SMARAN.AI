import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, Blocks, CheckCircle2, ChevronDown, Loader2, Plug, Plus, RefreshCw,
  Search, Sparkles, Trash2, Wrench, X, FolderGit2
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { emitPetState } from '../utils/petEvents';
import LearnedSkills from './LearnedSkills';
import TypewriterText from './TypewriterText';
import './extensionsWorkspace.css';

const EXTENSION_TAGLINES = [
  'Connect MCP servers, coding agents & custom skills',
  'Power SMARAN Code with live workspace plugins',
  'Run isolated sandbox tools & scheduled automations',
];

/** No computer behind the phone, so nothing on this screen can run. */
const noBackend = () => isNativeApp() && !loadLink()?.url;

const MANAGE_FILTERS = [
  { id: 'plugin', label: 'Plugins', icon: Blocks },
  { id: 'skill', label: 'Skills', icon: Sparkles },
  { id: 'mcp', label: 'Integrations', icon: Plug },
  { id: 'connector', label: 'Built-in', icon: Wrench },
];



// Four arrays lived here: STANDARD_MCPS, STANDARD_SKILLS, GENUINE_PLUGINS
// and GENUINE_CONNECTORS. Every entry carried state: 'connected' or
// runtime_status: 'active' typed straight into the source, along with a list
// of tools it claimed to expose. Ten MCP servers announced themselves as
// running on a machine where /api/mcp/servers returns an empty list and a
// note saying a saved server is not a connected one. None of them had been
// started, and the counts above the list - "7 available, 7 active" - were
// counting these. They are deleted. This screen shows what the backend
// reports, and an empty list where there is nothing.

const STATE = {
  active:         { label: 'Running',  tone: 'text-emerald-400', dot: 'bg-emerald-400' },
  connected:      { label: 'Running',  tone: 'text-emerald-400', dot: 'bg-emerald-400' },
  // "Ready" was the wrong word: setup_required means the backend could not
  // start it, usually because a tool it drives is not installed. Calling that
  // ready reads as working.
  setup_required: { label: 'Needs setup', tone: 'text-amber-400', dot: 'bg-amber-400' },
  // A bridge plugin whose program simply is not installed yet: one Install
  // button away, not a fault, so not painted as one.
  not_installed:  { label: 'Not installed', tone: 'text-zinc-400', dot: 'bg-zinc-500' },
  // Saved, correct, and simply not started yet. An MCP server starts on
  // first use by design, so nothing is being asked of anybody here.
  // This state had no entry and fell through to setup_required, so five
  // servers that were configured perfectly reported "Needs setup", and
  // the footer counted them as "5 need setup" - beside a line on each row
  // saying "Saved. It connects when first used." The screen contradicted
  // itself, and the alarming half was the wrong one.
  not_connected:  { label: 'Ready',    tone: 'text-zinc-400',    dot: 'bg-zinc-500' },
  saved:          { label: 'Saved prompt', tone: 'text-zinc-400', dot: 'bg-zinc-500' },
  error:          { label: 'Failed',   tone: 'text-rose-400',    dot: 'bg-rose-400' },
  disabled:       { label: 'Off',      tone: 'text-zinc-500',    dot: 'bg-zinc-600' },
};



const ExtensionsHub = ({ isOpen = true, onClose, embedded = false }) => {
  // These three lists used to be seeded from STANDARD_MCPS, STANDARD_SKILLS
  // and GENUINE_PLUGINS - arrays written into this file with state:
  // 'connected' and runtime_status: 'active' typed in beside every entry.
  // Ten MCP servers reported themselves connected, each with a list of tools,
  // on a machine where /api/mcp/servers returns an empty list and says so.
  // Nothing was ever started. They are gone; what the backend reports is what
  // is shown, and nothing is what nothing looks like.
  const [rows, setRows] = useState([]);
  const [custom, setCustom] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sm_custom_mcps') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch  {
      return [];
    }
  });
  const [customSkills, setCustomSkills] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sm_custom_skills') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch  {
      return [];
    }
  });

  // Browsing, adding and starting MCP servers for real. The backend has had
  // a working MCP client all along - stdio JSON-RPC, initialize, tools/list -
  // and this screen was showing a hardcoded list instead of using it.
  const [showCatalogue, setShowCatalogue] = useState(false);
  const [catalogue, setCatalogue] = useState([]);
  const [busyServer, setBusyServer] = useState('');
  const [serverNote, setServerNote] = useState('');
  // A hosted server that answered "sign in": { name, needsId, redirect, clientId, secret, busy }
  const [signIn, setSignIn] = useState(null);

  const loadCatalogue = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/mcp/catalogue`, { credentials: 'include' });
      if (res.ok) setCatalogue((await res.json()).servers || []);
    } catch  { /* leave it empty rather than invent entries */ }
  }, []);

  const [section, setSection] = useState('plugin');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [detail, setDetail] = useState(null);
  const [adding, setAdding] = useState(null); // 'create' | 'mcp' | 'repo' | 'skill'
  const [loadError, setLoadError] = useState('');
  // An install's result, shown on that plugin's own card: at the top of the
  // page it was out of sight, so Install looked like it did nothing.
  const [installNote, setInstallNote] = useState({ name: '', text: '', ok: false });
  const [showAddMenu, setShowAddMenu] = useState(false);

  const load = useCallback(async (retried = false) => {
    setLoading(true);
    setLoadError('');
    try {
      const [all, mine] = await Promise.all([
        fetchWithAuth(`${API_BASE}/api/plugins`, { credentials: 'include' }).then(async (r) => {
          if (!r.ok) throw new Error(`Plugin registry failed (${r.status}).`);
          return r.json();
        }),
        fetchWithAuth(`${API_BASE}/api/mcp/servers`, { credentials: 'include' })
          .then((r) => {
            if (!r.ok) throw new Error(`MCP registry failed (${r.status}).`);
            return r.json();
          }).then((d) => d.servers || []),
      ]);

      const rawPlugins = Array.isArray(all) ? all : Object.values(all?.plugins || all || {});
      // The page reader (crawler) works in the background wherever SMARAN
      // needs a web page - research, slides, agents - and is not something to
      // switch or look at (owner, 2026-11-22). It stays registered, unlisted.
      const BACKGROUND_ONLY = new Set(['web-page-reader']);
      const normalizedPlugins = rawPlugins.filter((item) => item && !BACKGROUND_ONLY.has(item.name)).map((item) => {
        const itemType = item.type || item.plugin_type || 'plugin';
        return {
          id: item.name || item.id,
          name: item.name ? item.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Extension',
          raw_name: item.name,
          description: item.description || 'SMARAN.AI integrated extension module.',
          type: itemType === 'skill' ? 'skill' : itemType === 'connector' ? 'connector' : 'plugin',
          author: item.author || 'SMARAN Workspace',
          // This read `item.enabled ? 'active' : ...`, which painted anything
          // not switched off as Running. enabled only means configuration has
          // not disabled it; the backend separately reports whether the thing
          // actually started, and that answer was being thrown away. Plugins
          // waiting on a tool that is not installed were showing green.
          runtime_status: item.runtime_status || (item.enabled === false ? 'disabled' : 'setup_required'),
          status_detail: item.status_detail || '',
          // The program a bridge plugin needs, and how to install it (app/plugin_installer.py).
          install: item.install || null,
          capabilities: Array.isArray(item.capabilities) && item.capabilities.length > 0
            ? item.capabilities
            : item.tags || ['Core Module'],
          is_custom: Boolean(item.is_custom),
        };
      });

      setRows(normalizedPlugins);

      // An empty server list must clear stale locally cached registrations.
      setCustom(Array.isArray(mine) ? mine : []);
    } catch (err) {
      // Opened straight after signing in, the first request could go out
      // before the session existed and come back refused - the owner saw
      // "0 plugins" until pressing Refresh (2026-11-22). One quiet retry.
      if (!retried) { setTimeout(() => load(true), 1500); return; }
      // The backend could not be reached. That is not a reason to show a
      // list of extensions as though they were running.
      setRows([]);
      setCustom([]);
      setLoadError(err.message || 'The extension registry could not be reached.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (isOpen) load(false); }, [isOpen, load]);
  useEffect(() => { if (isOpen) loadCatalogue(); }, [isOpen, loadCatalogue]);

  // Starting a server actually runs its package, which npx or uvx downloads on
  // first use - so this can take a minute and needs a network. Saying so beats
  // a spinner that looks stuck.
  const probeServer = useCallback(async (name) => {
    setBusyServer(name);
    setServerNote(`Starting ${name}… the package is downloaded on first use, so this can take a minute.`);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/mcp/servers/${encodeURIComponent(name)}/probe`, {
        method: 'POST', credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.state === 'connected') {
        const count = (data.tools || []).length;
        setServerNote(`${name} started: ${data.server?.name || 'server'} ${data.server?.version || ''}, ${count} tool${count === 1 ? '' : 's'}.`);
        setSignIn(null);
      } else if (res.ok && data?.state === 'sign_in') {
        setServerNote(`${name} is reachable - sign in to use it.`);
        setSignIn({ name, needsId: false, redirect: '', clientId: '', secret: '', busy: false });
      } else {
        setServerNote(`${name} did not start. ${data?.detail || data?.error || ''}`.trim());
      }
    } catch (err) {
      setServerNote(`${name} could not be reached: ${String(err).slice(0, 90)}`);
    } finally {
      setBusyServer('');
      load();
    }
  }, [load]);

  // Opens the service's sign-in in the browser and waits for it. A service
  // that does not register apps itself (Slack) answers 428 and asks for the
  // client ID of an app the person created with it.
  const runSignIn = useCallback(async () => {
    if (!signIn) return;
    setSignIn((s) => ({ ...s, busy: true }));
    setServerNote(`Signing in to ${signIn.name}… finish it in the browser window that opened.`);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/mcp/servers/${encodeURIComponent(signIn.name)}/sign-in`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: signIn.clientId.trim(), client_secret: signIn.secret.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 428 && data?.detail?.needs === 'client_id') {
        setServerNote(data.detail.message);
        setSignIn((s) => ({ ...s, needsId: true, redirect: data.detail.redirect_uri, busy: false }));
        return;
      }
      if (res.ok && data?.state === 'connected') {
        setServerNote(`Signed in to ${signIn.name}: ${(data.tools || []).length} tools.`);
        setSignIn(null);
      } else {
        setServerNote(`Sign-in did not finish: ${typeof data?.detail === 'string' ? data.detail : (data?.detail?.message || res.status)}`);
        setSignIn((s) => ({ ...s, busy: false }));
      }
    } catch (err) {
      setServerNote(`Sign-in failed: ${String(err).slice(0, 90)}`);
      setSignIn((s) => ({ ...s, busy: false }));
    } finally {
      load();
    }
  }, [signIn, load]);

  const setServerEnabled = useCallback(async (name, enabled) => {
    setBusyServer(name);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/mcp/servers/${encodeURIComponent(name)}/enabled`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json().catch(() => null);
      setServerNote(data?.detail || '');
    } catch  {
      setServerNote('That could not be saved.');
    } finally {
      setBusyServer('');
      load();
    }
  }, [load]);

  const addFromCatalogue = useCallback(async (entry) => {
    setBusyServer(entry.name);
    try {
      await fetchWithAuth(`${API_BASE}/api/mcp/servers`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: entry.name, target: entry.target }),
      });
      await loadCatalogue();
      await probeServer(entry.name);
    } catch (err) {
      setServerNote(err.message || 'The server could not be saved.');
    } finally {
      setBusyServer('');
    }
  }, [loadCatalogue, probeServer]);

  useEffect(() => {
    localStorage.setItem('sm_custom_mcps', JSON.stringify(custom));
  }, [custom]);

  useEffect(() => {
    localStorage.setItem('sm_custom_skills', JSON.stringify(customSkills));
  }, [customSkills]);

  const toggle = async (row) => {
    const on = row.runtime_status === 'active';
    const identifier = row.raw_name || row.name;
    setBusy(row.name);

    if (row.type === 'mcp') {
      // This used to flip the label in local state and tell the backend
      // nothing, so switching a server "off" left its process running and
      // switching it "on" started nothing. Turning it on also has to start
      // it, which is what probe does.
      await setServerEnabled(row.name, !on);
      if (!on) await probeServer(row.name);
      setBusy(null);
      return;
    }

    try {
      await fetchWithAuth(`${API_BASE}/api/plugins/${encodeURIComponent(identifier)}/${on ? 'disable' : 'enable'}`, {
        method: 'POST',
        credentials: 'include',
      });
      await load();
      emitPetState(on ? 'idle' : 'happy', on ? '' : `${row.name} is ready!`);
    } catch (err) {
      setLoadError(err.message || 'The plugin state could not be changed.');
      emitPetState('sad', 'Could not update plugin');
    } finally {
      setBusy(null);
    }
  };

  /* One button instead of a paragraph of orange text: the plugin's own
     program is installed (its declared command, nothing else) and the
     plugin starts. When Node.js or uv itself is missing, that is said. */
  const installProgram = async (row) => {
    setBusy(row.name);
    setLoadError('');
    setInstallNote({ name: row.name, text: 'Installing - this can take a few minutes. You can keep working.', ok: true });
    emitPetState('running', `Installing ${row.name}…`);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/plugins/${encodeURIComponent(row.raw_name || row.name)}/install-program`, {
        method: 'POST', credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Install failed (HTTP ${res.status}).`);
      setInstallNote({ name: row.name, ok: Boolean(data.loaded),
        text: data.loaded ? 'Installed and running.' : (data.message || 'Installed, but it did not start.') });
      await load();
      emitPetState(data.loaded ? 'happy' : 'curious', data.loaded ? `${row.name} installed!` : 'Check setup note');
    } catch (err) {
      setInstallNote({ name: row.name, ok: false, text: err.message || 'Install failed.' });
      emitPetState('sad', 'Install did not finish');
    } finally {
      setBusy(null);
    }
  };

  const removeCustom = async (id) => {
    setBusy(id);
    try {
      if (customSkills.some((item) => item.id === id || item.name === id)) {
        setCustomSkills((prev) => prev.filter((item) => item.name !== id && item.id !== id));
        return;
      }
      await fetchWithAuth(`${API_BASE}/api/mcp/servers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      setCustom((prev) => prev.filter((item) => item.name !== id && item.id !== id));
    } catch (err) {
      setLoadError(err.message || 'The server could not be removed.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateCustom = (newItem) => {
    if (newItem.type === 'mcp') {
      setCustom((prev) => [newItem, ...prev.filter((x) => x.name !== newItem.name)]);
      setSection('mcp');
    } else if (newItem.type === 'skill') {
      setCustomSkills((prev) => [newItem, ...prev.filter((x) => x.name !== newItem.name)]);
      setSection('skill');
    } else {
      setRows((prev) => [newItem, ...prev.filter((x) => x.name !== newItem.name)]);
      setSection(newItem.type || 'plugin');
    }
    setAdding(null);
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let source = [];

    // There were two competing tab systems: a Plugins/Skills pair on top and
    // a Plugins/Skills/MCP/Connectors row of chips below it. "Skills"
    // appeared in both, and this branch checked the top one first and ignored
    // the chips entirely - so on the Skills tab, clicking "MCP Servers" did
    // nothing at all. One row of categories now drives everything.
    if (section === 'skill') {
      const safeSkills = Array.isArray(customSkills) ? customSkills : [];
      source = [
        ...safeSkills.map((skill) => ({ ...skill, runtime_status: 'saved', state: 'saved' })),
        ...rows.filter((r) => r.type === 'skill'),
      ];
    } else if (section === 'mcp') {
      const safeMcps = Array.isArray(custom) ? custom : [];
      // The state map used to end in `: 'active'`, so a server that had never
      // been started - the normal state after adding one - was shown as
      // Running. Only 'connected' means the process is up and answered the
      // handshake; everything else says what it really is.
      const MCP_STATE = {
        connected: 'active',
        not_connected: 'not_connected',
        off: 'disabled',
        disabled: 'disabled',
        error: 'error',
        failed: 'error',
        sign_in: 'setup_required',
      };
      source = safeMcps.map((c) => ({
        name: c.name,
        description: c.description || c.target,
        author: (c.server && c.server.name) ? `${c.server.name} ${c.server.version || ''}`.trim() : 'MCP server',
        type: 'mcp',
        runtime_status: MCP_STATE[c.state] || 'not_connected',
        status_detail: c.detail || 'Saved but not started yet. Probe it to connect.',
        capabilities: (c.tools || []).map((t) => (typeof t === 'string' ? t : t.name)),
        is_custom: true,
        target: c.target,
        id: c.name,
      }));
    } else if (section === 'connector') {
      source = rows.filter((r) => r.type === 'connector');
    } else {
      source = rows.filter((r) => r.type === 'plugin');
    }

    if (!needle) return source;
    return source.filter((r) =>
      `${r.name} ${r.description || ''} ${r.author || ''}`.toLowerCase().includes(needle)
    );
  }, [rows, custom, customSkills, section, query]);

  const counts = useMemo(() => {
    const safeSkills = Array.isArray(customSkills) ? customSkills : [];
    const safeMcps = Array.isArray(custom) ? custom : [];
    return {
      plugin: rows.filter((r) => r.type === 'plugin').length,
      skill: safeSkills.length + rows.filter((r) => r.type === 'skill').length,
      mcp: safeMcps.length,
      connector: rows.filter((r) => r.type === 'connector').length,
    };
  }, [rows, custom, customSkills]);

  if (!isOpen) return null;

  const running = visible.filter((r) => r.runtime_status === 'active' || r.state === 'connected').length;
  // One source of truth for the heading, driven by the same chips as the list.
  const SECTION_LABEL = {
    plugin: ['Plugins', 'Extensions running inside SMARAN.AI itself.'],
    skill: ['Skills', 'Task-specific instructions and workflows.'],
    /* "MCP Servers" named the protocol rather than the thing it does, and
       "Bridges to services outside this machine" described both tabs equally
       well - so two entries appeared to do one job and neither said which to
       use. They hold different things: one is what you connect yourself, the
       other is what a plugin brings with it. */
    mcp: ['Integrations', 'Connect SMARAN.AI to a service - Notion, a hosted MCP server, or a tool on this machine.'],
    connector: ['Built-in connectors', 'Integrations that arrive with a plugin, rather than ones you add.'],
  };
  const [title, subtitle] = SECTION_LABEL[section] || SECTION_LABEL.plugin;
  return (
    <div className={['extensions-workspace',embedded
      ? 'h-full min-h-0 w-full overflow-hidden bg-zinc-50 dark:bg-zinc-950 p-3 sm:p-6 text-zinc-900 dark:text-zinc-100 transition-colors'
      : 'fixed inset-0 z-[85] flex items-center justify-center bg-black/60 dark:bg-black/85 p-4 backdrop-blur-sm'].join(' ')}>
      <div className={embedded
        ? 'mx-auto flex h-full w-full max-w-6xl overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl'
        : 'flex h-[min(48rem,94vh)] w-full max-w-5xl overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl'}>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-5 py-3 bg-zinc-50 dark:bg-zinc-950">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
              <button type="button" onClick={load} title="Refresh runtime state"
                className="shrink-0 rounded-lg p-2 text-zinc-600 dark:text-zinc-400 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setAdding('create')}
                className="flex items-center gap-1 rounded-xl bg-indigo-600 px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-black text-white transition hover:bg-indigo-500 shadow-md shadow-indigo-600/30 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> <span className="hidden min-[360px]:inline">Create Custom</span><span className="min-[360px]:hidden">Create</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAddMenu((v) => !v)}
                  className="flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <span>Add</span> <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {showAddMenu && (
                  <div className="absolute right-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-1.5 shadow-2xl backdrop-blur-md">
                    <button type="button" onClick={() => { setAdding('mcp'); setShowAddMenu(false); }} className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer">
                      <Wrench className="h-3.5 w-3.5 text-amber-500" /> Add MCP Server
                    </button>
                    <button type="button" onClick={() => { setShowCatalogue(true); setShowAddMenu(false); }} className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer">
                      <Blocks className="h-3.5 w-3.5 text-cyan-500" /> Browse MCP servers
                    </button>
                    <button type="button" onClick={() => { setAdding('repo'); setShowAddMenu(false); }} className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer">
                      <FolderGit2 className="h-3.5 w-3.5 text-emerald-500" /> Install from Git Repository
                    </button>
                  </div>
                )}
              </div>

            </div>

            <button
              type="button"
              onClick={() => (onClose ? onClose() : window.dispatchEvent(new CustomEvent('smaran:navigate', { detail: { view: 'chat' } })))}
              aria-label="Close extensions"
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/80 px-2.5 sm:px-3 py-2 text-xs font-bold text-zinc-700 dark:text-zinc-300 transition hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" /> <span className="hidden sm:inline">Close</span>
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="extensions-content mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
              <div className="extensions-hero flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="extensions-kicker"><Blocks size={13}/> CONNECT YOUR WORKSPACE</p>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-white">{title}</h2>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{subtitle}</p>
                  <div className="mt-3">
                    <span className="lg-typewriter-pill lg-highlight-pill inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold text-indigo-900 dark:text-indigo-100">
                      <Sparkles size={13} className="shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
                      <span className="truncate"><TypewriterText phrases={EXTENSION_TAGLINES} /></span>
                    </span>
                  </div>
                  {section !== 'skill' && (
                    <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl">
                      Where these work: <b>SMARAN Code</b>, scheduled jobs and Telegram <code>/task</code> can use what is
                      switched on here. Anything that can change or send something (a Notion page, a message) asks you
                      first, every time. Plain chat cannot use them.
                    </p>
                  )}
                </div>
              </div>

              <div className="extensions-overview" aria-label="Extension library summary">
                {[[Blocks,'Plugins',counts.plugin],[Wrench,'Integrations',counts.mcp],[Sparkles,'Skills',counts.skill],[Plug,'Connectors',counts.connector]].map(([Icon,label,count])=><div key={label}><Icon size={17}/><span>{label}</span><strong>{loading?'—':count}</strong></div>)}
              </div>
              {noBackend() && (
                <div className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-200">
                  <p className="font-bold">These run on a computer, not on the phone.</p>
                  <p className="mt-1 text-amber-600 dark:text-amber-200/80">
                    Plugins, skills and MCP servers are programs that read files and run
                    commands on a machine. The phone can talk to a model on its own, but it
                    cannot run these. Pair a computer in Settings → Device Connections and
                    they appear here.
                  </p>
                </div>
              )}

              {loadError && <p role="alert" className="mt-4 text-sm text-rose-500 dark:text-rose-300">{loadError} Use Refresh to try again.</p>}
              {section === 'skill' && !noBackend() && <LearnedSkills />}
              <div className="relative mt-6 min-w-0 overflow-hidden">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${title.toLowerCase()}…`}
                  className="w-full rounded-full border border-zinc-300 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-900/80 py-3 pl-11 pr-4 text-sm text-zinc-900 dark:text-zinc-100 outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:border-indigo-500"
                />
              </div>

              {(
                <div className="mt-6 flex flex-wrap gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-4">
                  {MANAGE_FILTERS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => { setSection(id); setDetail(null); }}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                        section === id
                          ? 'bg-white dark:bg-zinc-800 font-bold text-zinc-950 dark:text-white border border-zinc-300 dark:border-zinc-700 shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                      <span className={`ml-1 rounded-md px-1.5 py-0.5 text-[10px] ${
                        section === id ? 'bg-indigo-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}>
                        {counts[id] || 0}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <section className="mt-6">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    {title}
                  </h3>
                  <span className="text-xs text-zinc-600 dark:text-zinc-400 font-medium">
                    {visible.length} available · {running} active
                  </span>
                </div>

                {/* 0 integrations was an empty page. The ready-made ones are offered right here. */}
                {section === 'mcp' && visible.length === 0 && !query && (
                  <div className="mt-4 space-y-2">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      Nothing connected yet. These start with one press (each is downloaded on first use):
                    </p>
                    {catalogue.length === 0 && <p className="text-[11px] text-zinc-600 dark:text-zinc-400">The list could not be loaded - check the connection and press refresh.</p>}
                    {catalogue.map((entry) => (
                      <div key={entry.name} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-zinc-900 dark:text-zinc-100">{entry.title}</span>
                          <span className="block text-[11px] text-zinc-600 dark:text-zinc-400">{entry.description}</span>
                          {entry.needs && <span className="block text-[10px] text-zinc-600 dark:text-zinc-400">Needs {entry.needs}</span>}
                        </span>
                        <button type="button" disabled={busyServer === entry.name || entry.already_added}
                                onClick={() => { setShowCatalogue(true); addFromCatalogue(entry); }}
                                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-black text-white transition hover:bg-indigo-500 disabled:opacity-40 cursor-pointer">
                          {busyServer === entry.name ? 'Starting…' : entry.already_added ? 'Added' : 'Add & start'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="extensions-card-grid">
                  {visible.map((row) => {
                    const state = (row.runtime_status === 'setup_required' && row.install ? STATE.not_installed : STATE[row.runtime_status]) || STATE.not_connected;
                    const on = row.runtime_status === 'active' || row.state === 'connected';

                    return (
                      <div
                        key={row.id || row.name}
                        className="extension-card group"
                      >
                        <button
                          type="button"
                          onClick={() => setDetail(row)}
                          className="min-w-0 flex flex-1 items-start gap-3.5 text-left cursor-pointer"
                        >
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-100 dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-inner">
                            {row.type === 'skill' ? <Sparkles className="h-5 w-5 text-amber-500" /> :
                             row.type === 'mcp' ? <Wrench className="h-5 w-5 text-indigo-500 dark:text-indigo-400" /> :
                             row.type === 'connector' ? <Plug className="h-5 w-5 text-cyan-500" /> :
                             <Blocks className="h-5 w-5 text-emerald-500" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 text-sm">
                                {row.name}
                              </span>
                              {row.is_custom && (
                                <span className="rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700/50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                                  Custom
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              {row.description || row.target || '—'}
                            </span>
                            {row.runtime_status === 'disabled' && (
                              <span className="mt-1 block text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                Off: SMARAN Code, scheduled jobs and /task cannot use it - a request for it is refused.
                              </span>
                            )}
                            {row.runtime_status === 'setup_required' && row.install && (
                              <span className="mt-1.5 block text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                                Uses {row.install.program}, a free open-source program that is not installed yet.
                                {row.install.runner_found
                                  ? ' Install adds it and turns this on.'
                                  : <> Installing it needs {row.install.runner_name} - <a href={row.install.runner_url} target="_blank" rel="noreferrer" className="underline" onClick={(e) => e.stopPropagation()}>get {row.install.runner_name}</a>, then press Install.</>}
                              </span>
                            )}
                            {row.runtime_status === 'setup_required' && !row.install && row.status_detail && (
                              <span className="mt-1.5 block text-[11px] leading-relaxed text-amber-600 dark:text-amber-400/90">
                                {row.status_detail}
                              </span>
                            )}
                            {row.capabilities?.length > 0 && (
                              <span className="mt-2 flex flex-wrap gap-1">
                                {row.capabilities.slice(0, 4).map((cap) => (
                                  <span key={typeof cap === 'string' ? cap : cap.name} className="rounded-md bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700/50 px-2 py-0.5 font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                                    {typeof cap === 'string' ? cap : cap.name}
                                  </span>
                                ))}
                              </span>
                            )}
                          </span>
                        </button>

                        <div className="flex items-center gap-3 self-end sm:self-center">
                          {row.type === 'skill' && row.is_custom && row.instructions && (
                            <button type="button" className="text-xs text-indigo-600 dark:text-cyan-300 hover:underline cursor-pointer"
                              onClick={() => {
                                localStorage.setItem('sm_pending_skill_prompt', row.instructions);
                                window.dispatchEvent(new CustomEvent('smaran:use-skill', { detail: { instructions: row.instructions } }));
                                window.dispatchEvent(new CustomEvent('smaran:navigate', { detail: { view: 'chat' } }));
                                onClose?.();
                              }}>Use skill</button>
                          )}
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${state.tone}`}
                                title={row.status_detail || state.label}>
                            <span className={`h-2 w-2 rounded-full ${state.dot}`} />
                            {state.label}
                          </span>

                          {installNote.name === row.name && installNote.text && (
                            <p role="status" className={`mr-2 min-w-0 flex-1 text-[11px] font-semibold ${installNote.ok ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'}`}>{installNote.text}</p>
                          )}
                          {row.runtime_status === 'setup_required' && row.install ? (
                            <button
                              type="button"
                              onClick={() => installProgram(row)}
                              disabled={busy === row.name}
                              title={`Runs: ${row.install.command}`}
                              className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-black text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60 cursor-pointer"
                            >
                              {busy === row.name ? <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Installing…</span> : 'Install'}
                            </button>
                          ) : row.is_custom ? (
                            <button
                              type="button"
                              onClick={() => removeCustom(row.id || row.name)}
                              disabled={busy === (row.id || row.name)}
                              className="rounded-lg p-2 text-zinc-600 dark:text-zinc-400 transition hover:bg-rose-500/10 hover:text-rose-500 border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                              aria-label={`Remove ${row.name}`}
                              title="Delete custom extension"
                            >
                              {busy === (row.id || row.name)
                                ? <Loader2 className="h-4 w-4 animate-spin" />
                                : <Trash2 className="h-4 w-4" />}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggle(row)}
                              disabled={busy === row.name}
                              className={`rounded-xl px-3.5 py-1.5 text-xs font-black transition cursor-pointer ${
                                on
                                  ? 'border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                                  : 'bg-indigo-600 text-white hover:bg-indigo-500 shadow-md'
                              }`}
                            >
                              {busy === row.name
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : on ? 'Turn off' : 'Turn on'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          <footer className="flex items-center justify-between border-t border-zinc-200 dark:border-zinc-800 px-5 py-3 text-[11px] text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-950">
            <span>
              {running} of {visible.length} running
            </span>
            {(() => {
              if (loadError) return <span className="font-semibold text-rose-500 dark:text-rose-400">● unavailable</span>;
              if (loading) return <span>Loading…</span>;
              if (!visible.length) return <span>No extensions in this view</span>;
              const waiting = visible.filter((r) => r.runtime_status === 'setup_required' && !r.install).length;
              const installable = visible.filter((r) => r.runtime_status === 'setup_required' && r.install).length;
              const broken = visible.filter((r) => r.runtime_status === 'error').length;
              const ready = visible.filter((r) => r.runtime_status === 'not_connected').length;
              if (broken) return <span className="font-semibold text-rose-500 dark:text-rose-400">● {broken} failed</span>;
              if (waiting) return <span className="font-semibold text-amber-500 dark:text-amber-400">● {waiting} need setup</span>;
              if (installable) return <span className="font-semibold text-zinc-600 dark:text-zinc-400">● {installable} can be installed</span>;
              if (ready) return <span className="font-semibold text-zinc-600 dark:text-zinc-400">● {ready} ready</span>;
              if (running !== visible.length) return <span>{visible.length - running} not running</span>;
              return <span className="font-semibold text-emerald-500 dark:text-emerald-400">● all running</span>;
            })()}
          </footer>
        </div>
      </div>

      {detail && <DetailPanel row={detail} onClose={() => setDetail(null)} />}
      {adding === 'create' && <CreateStudio onClose={() => setAdding(null)} onCreated={handleCreateCustom} />}
      {adding === 'mcp' && <AddServer onClose={() => setAdding(null)} onSaved={handleCreateCustom} />}
      {adding === 'repo' && <AddFromRepo onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}

      {showCatalogue && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 dark:bg-black/70 p-3 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 shadow-2xl flex flex-col text-zinc-900 dark:text-zinc-100">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 p-4">
              <div>
                <h3 className="text-sm font-black text-zinc-900 dark:text-white">MCP servers</h3>
                <p className="mt-0.5 text-[11px] leading-5 text-zinc-600 dark:text-zinc-400">
                  Adding one saves it and then runs it. Each is downloaded on
                  first use, so the first start takes a minute and needs a
                  network. Nothing here is bundled with SMARAN.AI.
                </p>
              </div>
              <button type="button" onClick={() => { setShowCatalogue(false); setServerNote(''); }} className="p-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {serverNote && (
              <p className="mx-4 mt-3 rounded-lg border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-[11px] text-indigo-700 dark:text-indigo-200">
                {serverNote}
              </p>
            )}
            {signIn && (
              <div className="mx-4 mt-2 space-y-2 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 text-[11px]">
                {signIn.needsId && (
                  <>
                    <p>Redirect URL to put in your app (exactly): <code className="select-all">{signIn.redirect}</code></p>
                    <input className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5"
                           placeholder="Client ID of your app" value={signIn.clientId}
                           onChange={(e) => setSignIn({ ...signIn, clientId: e.target.value })} />
                    <input className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5"
                           type="password" autoComplete="off" placeholder="Client secret - leave empty if the app uses PKCE"
                           value={signIn.secret} onChange={(e) => setSignIn({ ...signIn, secret: e.target.value })} />
                    <p className="text-zinc-600 dark:text-zinc-400">Kept only on this computer, with the sign-in it produces.</p>
                  </>
                )}
                <button type="button" disabled={signIn.busy || (signIn.needsId && !signIn.clientId.trim())} onClick={runSignIn}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">
                  {signIn.busy ? 'Waiting for the browser…' : `Sign in to ${signIn.name}`}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {catalogue.length === 0 && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">The catalogue could not be loaded.</p>
              )}
              {catalogue.map((entry) => (
                <div key={entry.name} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3.5 shadow-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-xs font-extrabold text-zinc-900 dark:text-white">{entry.title}</span>
                      <span className="mt-0.5 block text-[11px] leading-5 text-zinc-600 dark:text-zinc-400">{entry.description}</span>
                      <code className="mt-1.5 block truncate text-[10px] text-zinc-600 dark:text-zinc-400 font-mono">{entry.target}</code>
                      {entry.needs && (
                        <span className="mt-1 block text-[10px] font-semibold text-amber-600 dark:text-amber-400">Needs {entry.needs}</span>
                      )}
                      {entry.verified && (
                        <span className="mt-1 block text-[10px] text-emerald-600 dark:text-emerald-400">{entry.verified}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyServer === entry.name || entry.already_added}
                      onClick={() => addFromCatalogue(entry)}
                      className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-black text-white transition hover:bg-indigo-500 disabled:opacity-40 cursor-pointer shadow-xs"
                    >
                      {busyServer === entry.name ? 'Starting…' : entry.already_added ? 'Added' : 'Add & start'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Full Create Custom Skill / MCP Server / Plugin Studio Modal */
const CreateStudio = ({ onClose, onCreated }) => {
  const [extType, setExtType] = useState('skill'); // 'skill' | 'mcp' | 'plugin'
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggers, setTriggers] = useState('');
  const [instructions, setInstructions] = useState('');
  const [targetCmd, setTargetCmd] = useState('');
  const [toolsList, setToolsList] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please provide a name.');
      return;
    }

    setBusy(true);
    try {
      if (extType === 'skill' && !instructions.trim()) throw new Error('Add the instructions this skill should apply.');
      if (extType === 'mcp') {
        if (!targetCmd.trim()) throw new Error('Provide the MCP server command or URL.');
        await fetchWithAuth(`${API_BASE}/api/mcp/servers`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), target: targetCmd.trim() }),
        });
      }
      const item = {
        id: `custom_${Date.now()}_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        name: name.trim(),
        description: description.trim() || (extType === 'skill' ? 'Custom user-created skill' : 'Custom user-created extension'),
        type: extType,
        author: 'You (Custom)',
        is_custom: true,
        runtime_status: extType === 'skill' ? 'saved' : 'not_connected',
        state: extType === 'skill' ? 'saved' : 'not_connected',
        target: targetCmd.trim() || undefined,
        detail: instructions.trim() || undefined,
        capabilities: extType === 'skill' ? ['Reusable prompt'] : [],
        tools: [],
        triggers: triggers ? triggers.split(',').map((t) => t.trim()) : [],
        instructions: instructions.trim() || undefined,
      };

      onCreated(item);
    } catch (err) {
      setError(err.message || 'Failed to create extension');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 dark:bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 shadow-2xl flex flex-col max-h-[90vh] text-zinc-900 dark:text-zinc-100"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-6 py-4 bg-zinc-50 dark:bg-zinc-900/60">
          <div>
            <h3 className="text-base font-extrabold text-zinc-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /> Create Custom Skill / MCP Server
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              Build your own custom agent skills, MCP tools, and plugin connectors.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Extension Type Selector */}
        <div className="px-6 pt-4 pb-2 flex gap-2 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-zinc-950">
          {[
            { id: 'skill', label: 'Custom Skill', icon: Sparkles },
            { id: 'mcp', label: 'MCP Server', icon: Wrench },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setExtType(tab.id)}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition border cursor-pointer ${
                  extType === tab.id
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-200 shadow-sm'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Name <span className="text-indigo-500 dark:text-indigo-400">*</span>
            </label>
            <input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={extType === 'skill' ? 'e.g. PDF Summary Expert' : extType === 'mcp' ? 'e.g. Postgres DB MCP' : 'e.g. Notion Connector'}
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this extension do?"
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
            />
          </div>

          {extType === 'skill' && (
            <>
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Activation Triggers / Keywords (comma-separated)
                </label>
                <input
                  value={triggers}
                  onChange={(e) => setTriggers(e.target.value)}
                  placeholder="summarize pdf, extract data, analyze paper"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Skill Instructions & System Rules
                </label>
                <textarea
                  rows={4}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Specify how the agent should behave, what tools it should run, and how it should format answers…"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 p-3 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </>
          )}

          {extType === 'mcp' && (
            <>
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Command or SSE Target URL <span className="text-indigo-500 dark:text-indigo-400">*</span>
                </label>
                <input
                  required
                  value={targetCmd}
                  onChange={(e) => setTargetCmd(e.target.value)}
                  placeholder="e.g. npx -y @modelcontextprotocol/server-postgres postgresql://..."
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm font-mono text-indigo-600 dark:text-indigo-300 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Exposed Tool Names (comma-separated)
                </label>
                <input
                  value={toolsList}
                  onChange={(e) => setToolsList(e.target.value)}
                  placeholder="query_db, list_tables, run_migration"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
                />
              </div>
            </>
          )}

          {extType === 'plugin' && (
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Plugin Endpoint / Script Path
              </label>
              <input
                value={targetCmd}
                onChange={(e) => setTargetCmd(e.target.value)}
                placeholder="https://api.example.com/webhook or ./plugins/my_plugin.py"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-rose-300 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-zinc-200 dark:border-zinc-800 px-6 py-4 bg-zinc-50 dark:bg-zinc-900/40">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-40 transition shadow-lg shadow-indigo-600/30 cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Save & Activate
          </button>
        </div>
      </form>
    </div>
  );
};

const DetailPanel = ({ row, onClose }) => {
  const state = STATE[row.runtime_status] || STATE.not_connected;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 dark:bg-black/70 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl text-zinc-900 dark:text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-black text-zinc-900 dark:text-white">{row.name}</h3>
            <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">{row.description || row.target || '—'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
                  className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <p className={`flex items-center gap-2 text-xs font-bold ${state.tone}`}>
            <CheckCircle2 className="h-4 w-4" />
            {state.label}
          </p>

          {row.status_detail && (
            <p className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-black/40 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-400 font-mono">
              {row.status_detail}
            </p>
          )}

          {row.capabilities?.length > 0 && (
            <div>
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Capabilities & Tools
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {row.capabilities.map((c) => (
                  <li key={typeof c === 'string' ? c : c.name}
                      className="rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 font-mono text-[11px] text-zinc-800 dark:text-zinc-300">
                    {typeof c === 'string' ? c : c.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const AddFromRepo = ({ onClose, onSaved }) => {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    const repo = url.trim();
    if (!repo) return;

    setBusy(true);
    setError('');
    setDone('');
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/plugins/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ repo_url: repo }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.detail || `Install failed (${response.status}).`);
        return;
      }
      setDone(data.message || 'Installed.');
      setTimeout(onSaved, 900);
    } catch (err) {
      setError(`Could not reach the app: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 dark:bg-black/70 p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-2xl text-zinc-900 dark:text-zinc-100"
      >
        <h3 className="text-sm font-black text-zinc-900 dark:text-white">Add from a repository</h3>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          The repository is cloned and registered into SMARAN.AI.
        </p>

        <label className="mt-4 block text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          Repository URL
        </label>
        <input
          autoFocus
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/owner/name"
          className="mt-1.5 w-full rounded-lg border border-zinc-300 dark:border-zinc-800 bg-zinc-50 dark:bg-black px-3 py-2 text-sm
                     text-zinc-900 dark:text-white outline-none focus:border-indigo-500 font-mono text-xs"
        />

        {error && (
          <p className="mt-3 rounded-lg border border-rose-300 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] text-rose-600 dark:text-rose-300">
            {error}
          </p>
        )}
        {done && (
          <p className="mt-3 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
            {done}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !url.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-black
                       text-white transition hover:bg-indigo-500 disabled:opacity-40 cursor-pointer shadow-xs"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy ? 'Cloning…' : 'Install'}
          </button>
        </div>
      </form>
    </div>
  );
};

const AddServer = ({ onClose, onSaved }) => {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetchWithAuth(`${API_BASE}/api/mcp/servers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: name.trim(), target: url.trim() }),
      });
      await response.json();
      onSaved({
        id: `mcp_${Date.now()}`,
        name: name.trim(),
        target: url.trim(),
        description: description.trim() || url.trim(),
        type: 'mcp',
        author: 'Custom MCP',
        is_custom: true,
        state: 'not_connected',
        runtime_status: 'not_connected',
        tools: []
      });
    } catch (err) {
      setError(err.message || 'The server was not saved. Check the connection and retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 dark:bg-black/70 p-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl text-zinc-900 dark:text-zinc-100"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
          <h3 className="font-black text-zinc-900 dark:text-white">Add an MCP server</h3>
          <button type="button" onClick={onClose} aria-label="Close"
                  className="rounded-lg p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          {[
            { label: 'Name', value: name, set: setName, placeholder: 'e.g. my-mcp-server', required: true },
            { label: 'Command or SSE Address', value: url, set: setUrl, placeholder: 'npx -y @modelcontextprotocol/server-filesystem .', required: true },
            { label: 'Description', value: description, set: setDescription, placeholder: 'Optional description', required: false },
          ].map((f) => (
            <label key={f.label} className="block">
              <span className="mb-1.5 block text-[11px] font-bold text-zinc-600 dark:text-zinc-400">{f.label}</span>
              <input
                value={f.value}
                required={f.required}
                placeholder={f.placeholder}
                onChange={(e) => f.set(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-black/40 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100
                           outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:border-indigo-400/60 font-mono text-xs"
              />
            </label>
          ))}

          {error && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-300 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || !name.trim() || !url.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm
                       font-black text-white transition hover:bg-indigo-500 disabled:opacity-60 shadow-md cursor-pointer"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save server
          </button>
        </div>
      </form>
    </div>
  );
};

export default ExtensionsHub;
