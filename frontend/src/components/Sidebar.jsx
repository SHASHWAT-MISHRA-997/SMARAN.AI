import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare, Plus, Trash2, X,
  Settings, Pencil, Check, Brain, GraduationCap, History,
  PanelLeftOpen, PanelLeftClose, Menu, Database,
  LogIn, Blocks, FolderOpen, Compass, Terminal, Users,
  Palette, Smartphone, LogOut, Image as ImageIcon, Film, CircleDot, FileText, HardDrive, Mail, LayoutGrid, Search
} from 'lucide-react';
import { isNativeApp } from '../utils/hostLink';
import {lazyWorkspace} from './LazyWorkspace';
const ModelHubModal=lazyWorkspace(()=>import('./ModelHubModal'),{dialog:true});
import { SmaranLogo } from './SmaranLogo';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { asList, parseJsonResponse } from '../utils/api';
import { clearSavedGoogleUser } from './GoogleAuthGate';
import { isHandheld } from '../utils/device';
import { AVATAR_CHANGED, avatarFor } from '../utils/profileAvatar';
import { useDisplayLanguage } from '../utils/i18n';

/* Tooltip uses a React Portal so parent overflow never clips it. */
const Tip = ({ label, children }) => {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const ref = useRef(null);

  const handleEnter = () => {
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setPos({
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    }
    setShow(true);
  };

  return (
    <div ref={ref} onMouseEnter={handleEnter} onMouseLeave={() => setShow(false)}>
      {children}
      {show && createPortal(
        <div
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            transform: 'translateY(-50%)',
            zIndex: 99999,
            pointerEvents: 'none',
          }}
          className="lg-tooltip whitespace-nowrap px-3 py-1.5 rounded-lg
            bg-zinc-900 text-white text-[11px] font-bold shadow-2xl
            border border-zinc-700/80
            animate-in fade-in zoom-in-95 duration-100"
        >
          <span
            style={{
              position: 'absolute',
              right: '100%',
              top: '50%',
              transform: 'translateY(-50%)',
              borderTop: '5px solid transparent',
              borderBottom: '5px solid transparent',
              borderRight: '6px solid #18181b',
            }}
          />
          {label}
        </div>,
        document.body
      )}
    </div>
  );
};

/* Collapsed icon button with clean single-column rail styling */
const RailBtn = ({ icon, label, onClick, active = false, danger = false, violet = false, badge = null, compact = false }) => (
  <Tip label={label}>
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`
        flex items-center justify-center rounded-xl
        transition-all duration-150 cursor-pointer group relative border
        ${compact ? 'w-9 h-7' : 'w-9 h-8'}
        ${active
          ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white border-indigo-400/50 shadow-[0_2px_12px_rgba(99,102,241,0.35)]'
          : danger
            ? 'text-rose-500 hover:bg-rose-500/15 border-transparent'
            : violet
              ? 'text-indigo-500 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border-indigo-500/30'
              : 'text-zinc-600 dark:text-zinc-400 bg-transparent border-transparent hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-white'
        }
      `}
    >
      <span className="w-4 h-4 flex items-center justify-center group-hover:scale-105 transition-transform">{icon}</span>
      {badge !== null && badge !== undefined && badge !== 0 && (
        <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-indigo-600 text-white text-[9px] font-black leading-none flex items-center justify-center shadow ring-2 ring-white dark:ring-[#0b0c11]">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  </Tip>
);

/** Search box over a conversation list (Chat and Code alike). */
function ChatSearchBox({ value, onChange, section, inputRef }) {
  return (
    <div className="relative mb-1.5" onClick={(event) => event.stopPropagation()}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600 dark:text-zinc-400" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') onChange(''); }}
        placeholder={section === 'code' ? 'Search coding tasks… (Ctrl+K)' : 'Search chats… (Ctrl+K)'}
        aria-label={section === 'code' ? 'Search coding tasks' : 'Search chats'}
        className="w-full rounded-lg border border-zinc-200 bg-white/70 py-1.5 pl-8 pr-2 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-indigo-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-100"
      />
    </div>
  );
}

const Sidebar = ({
  token, user, sessions, activeSessionId, setActiveSessionId,
  onCreateSession, onDeleteSession, onRenameSession, onClearHistory,
  onNavigate, activeView, onExpandChange,
  isModelHubOpen: externalModelHubOpen,
  onOpenWorkspace,
  onOpenDirector,
  setIsModelHubOpen: externalSetIsModelHubOpen,
  position = 'left',
  onOpenAuth,
  activeSection = 'code',
  onSectionChange,
  // `onMoveSession` is still passed by App but no longer read: the move-section
  // arrow has been taken off the conversation rows in both the desktop list and
  // the mobile drawer.
}) => {
  const { t } = useDisplayLanguage();
  const [expanded, setExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Searching conversations: titles match at once, and the backend also looks
  // inside every message (/api/chat/search) and returns the line that matched.
  const [chatQuery, setChatQuery] = useState('');
  const [chatHits, setChatHits] = useState([]);
  const chatSearchRef = useRef(null);
  useEffect(() => {
    const words = chatQuery.trim();
    if (words.length < 2) { setChatHits([]); return undefined; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchWithAuth(`${API_BASE}/api/chat/search?${new URLSearchParams({ q: words, section: activeSection || 'chat' })}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : []))
        .then((rows) => setChatHits(Array.isArray(rows) ? rows : []))
        .catch(() => {});
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [chatQuery, activeSection]);
  const [visibleSessionsCount, setVisibleSessionsCount] = useState(40);
  useEffect(() => { setChatQuery(''); setVisibleSessionsCount(40); }, [activeSection]);
  const shownSessions = React.useMemo(() => {
    const words = chatQuery.trim().toLowerCase();
    if (!words) return sessions;
    const byId = new Map();
    for (const session of sessions) {
      if (String(session.title || '').toLowerCase().includes(words)) byId.set(session.id, session);
    }
    for (const hit of chatHits) {
      const known = sessions.find((session) => session.id === hit.id);
      byId.set(hit.id, { ...(known || hit), snippet: hit.snippet });
    }
    return [...byId.values()];
  }, [sessions, chatQuery, chatHits]);
  useEffect(() => {
    // Ctrl+K (Cmd+K): find a conversation.
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (window.innerWidth < 768) setMobileOpen(true);
        else setExpanded(true);
        setTimeout(() => chatSearchRef.current?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const noMatches = chatQuery.trim() && shownSessions.length === 0
    ? <p className="px-2 py-2 text-xs text-zinc-600 dark:text-zinc-400">No conversation matches “{chatQuery.trim()}”.</p> : null;
  const snippetOf = (session) => session.snippet
    ? <span className="mt-0.5 block truncate text-[10px] font-normal text-zinc-600 dark:text-zinc-400">{session.snippet}</span> : null;
  // The engine bar's menu button, used when the phone is on its side and
  // this component's own header is hidden to give the conversation room.
  useEffect(() => {
    const open = () => setMobileOpen(true);
    window.addEventListener('smaran:open-nav', open);
    return () => window.removeEventListener('smaran:open-nav', open);
  }, []);
  // Scheduled runs cron on the machine hosting SMARAN, which a phone or tablet
  // is not. The way in is removed there rather than left to open an empty page.
  const handheld = isHandheld();
  const [showUtilityMenu, setShowUtilityMenu] = useState(false);
  const [showRailHistory, setShowRailHistory] = useState(false);
  const railHistoryRef = useRef(null);
  useEffect(() => {
    if (expanded) setShowRailHistory(false);
  }, [expanded]);
  useEffect(() => {
    if (!showRailHistory) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowRailHistory(false); };
    const onDown = (e) => {
      if (railHistoryRef.current && !railHistoryRef.current.contains(e.target)) {
        setShowRailHistory(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [showRailHistory]);
  // The profile row had "SHASHWAT MISHRA" and the initials "SM" written into
  // it, so every install of SMARAN.AI showed one particular person's name as
  // the signed-in user. The user record was already being passed in and was
  // simply not read.
  // A name you chose beats anything derived. Without one the account's
  // username was used, and on this build that is a generated device id -
  // "device_device_mteo6v36…" - which is not a name and should not be shown
  // as one. Those are recognised and skipped.
  const [chosenName, setChosenName] = useState(
    () => (typeof window === 'undefined' ? '' : localStorage.getItem('sm_display_name') || ''),
  );
  useEffect(() => {
    const update = (event) => setChosenName(event.detail?.name || '');
    window.addEventListener('smaran:display-name', update);
    return () => window.removeEventListener('smaran:display-name', update);
  }, []);

  const looksGenerated = (value) => !value || /^(device[_-]|local[_-]|user[_-]?\d)/i.test(value) || /^[0-9a-f]{12,}$/i.test(value);
  const derived = [user?.full_name, user?.name, user?.username, user?.email]
    .find((candidate) => candidate && !looksGenerated(candidate));
  const profileName = (chosenName.trim() || derived || 'You').toString();
  const profileInitials = profileName
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'Y';

  /* Kept in step with the Account panel by event rather than by reload: the
     picture is chosen in a modal above this sidebar, and nothing reloads. */
  const [profilePicture, setProfilePicture] = useState(() => avatarFor(user));
  useEffect(() => {
    const refresh = () => setProfilePicture(avatarFor(user));
    refresh();
    window.addEventListener(AVATAR_CHANGED, refresh);
    return () => window.removeEventListener(AVATAR_CHANGED, refresh);
  }, [user]);

  const [dictationError, setDictationError] = useState('');
  /* The folder actually open, or null. Read rather than assumed: the list
     used to be one hardcoded name. */
  const [openProject, setOpenProject] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/workspace/status`);
        if (!res.ok) return;
        const data = await res.json();
        // The status carries only the path; the label is its last part. It
        // read data.name, which the server never sends, so the sidebar stayed
        // blank after a folder was chosen ("sync nahi hai", owner 2026-11-24).
        if (!cancelled) setOpenProject(data?.open && data.root
          ? { ...data, name: String(data.root).split(/[\\/]/).filter(Boolean).pop() || data.root } : null);
      } catch {
        // No workspace to show is a normal state, not an error to report.
      }
    };
    read();
    // Opening a folder happens elsewhere in the app, so this listens rather
    // than polling.
    window.addEventListener('smaran:workspace-changed', read);
    return () => { cancelled = true; window.removeEventListener('smaran:workspace-changed', read); };
  }, []);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const isLoggedIn = Boolean(user || token || (typeof window !== 'undefined' && localStorage.getItem('sm_token')));

  useEffect(() => {
    const openMemory = () => setIsMemoryOpen(true);
    const dictationFailed = (event) => setDictationError(event.detail?.message || 'Voice dictation could not start.');
    window.addEventListener('smaran:open-memory', openMemory);
    window.addEventListener('smaran:dictation-error', dictationFailed);
    return () => {
      window.removeEventListener('smaran:open-memory', openMemory);
      window.removeEventListener('smaran:dictation-error', dictationFailed);
    };
  }, []);

  // Editing
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const requestClearHistory = async () => {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      // Armed for a few seconds only: it used to stay on "Confirm Clear"
      // for ever, one stray click away from deleting every conversation.
      window.setTimeout(() => setConfirmClearHistory(false), 4000);
      return false;
    }
    const cleared = await onClearHistory?.();
    if (cleared) setConfirmClearHistory(false);
    return Boolean(cleared);
  };

  // Memory
  const [isMemoryOpen, setIsMemoryOpen] = useState(false);
  const [memoryFacts, setMemoryFacts] = useState([]);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryToast, setMemoryToast] = useState(null);

  // Model Hub Modal (Controlled externally or fallback to internal)
  const [internalModelHubOpen, setInternalModelHubOpen] = useState(false);
  const isModelHubOpen = externalModelHubOpen !== undefined ? externalModelHubOpen : internalModelHubOpen;
  const setIsModelHubOpen = externalSetIsModelHubOpen || setInternalModelHubOpen;

  // Plugin & Skills Hub Modal (Removed)

  const fetchMemoryFacts = async () => {
    setMemoryLoading(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory`);
      if (res.ok) {
        const data = await parseJsonResponse(res);
        setMemoryFacts(asList(data));
      } else {
        setMemoryToast('Could not load memory. Try again.');
      }
    } catch (err) {
      console.error(err);
      setMemoryToast('Could not load memory. Check the connection and try again.');
    } finally {
      setMemoryLoading(false);
    }
  };

  useEffect(() => {
    if (isMemoryOpen) {
      fetchMemoryFacts();
    }
  }, [isMemoryOpen]);

  const handleDeleteFact = async (id) => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMemoryFacts((prev) => prev.filter((fact) => fact.id !== id));
        setMemoryToast('Fact deleted.');
      } else {
        setMemoryToast('Failed to delete fact.');
      }
    } catch (err) {
      console.error(err);
      setMemoryToast('Failed to delete fact.');
    } finally {
      setTimeout(() => setMemoryToast(null), 3000);
    }
  };

  const handleClearAllMemory = async () => {
    if (!window.confirm("Are you sure you want to clear ALL memory facts? This cannot be undone.")) return;
    setMemoryLoading(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory/clear`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMemoryFacts([]);
        setMemoryToast('All memory cleared.');
        setIsMemoryOpen(false);
      } else {
        setMemoryToast('Failed to clear memory.');
      }
    } catch (err) {
      console.error(err);
      setMemoryToast('Failed to clear memory.');
    } finally {
      setMemoryLoading(false);
      setTimeout(() => setMemoryToast(null), 3000);
    }
  };

  useEffect(() => { if (onExpandChange) onExpandChange(expanded); }, [expanded]);

  useEffect(() => {
    if (!mobileOpen) return undefined;

    document.body.classList.add('sidebar-open');
    const handleEscape = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    const desktopQuery = window.matchMedia('(min-width: 768px)');
    const handleViewportChange = (event) => {
      if (event.matches) setMobileOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    desktopQuery.addEventListener('change', handleViewportChange);

    return () => {
      document.body.classList.remove('sidebar-open');
      window.removeEventListener('keydown', handleEscape);
      desktopQuery.removeEventListener('change', handleViewportChange);
    };
  }, [mobileOpen]);

  const handleStartEdit = (e, session) => { e.stopPropagation(); setEditingSessionId(session.id); setEditTitle(session.title); };
  const handleSave = (id) => { if (editTitle.trim()) onRenameSession(id, editTitle.trim()); setEditingSessionId(null); };
  const handleCancel = () => setEditingSessionId(null);

  useEffect(() => { fetchCollections(); }, []);
  const fetchCollections = async () => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/collections`);
      if (res.ok) {
        await parseJsonResponse(res);
      }
    } catch (err) { console.error(err); }
  };

  const handleSessionClick = (id) => { setActiveSessionId(id); onNavigate('chat'); setMobileOpen(false); };

  /* Memory vault modal */
  const memoryModal = isMemoryOpen && (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-[#1e1f20] border border-zinc-800 rounded-3xl w-full max-w-xl flex flex-col max-h-[80vh] shadow-[0_0_50px_rgba(99,102,241,0.15)] overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-zinc-800/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center text-violet-400">
              <Brain className="w-4 h-4" />
            </div>
            <div className="text-left">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">AI Memory Vault</h3>
              <p className="text-[10px] text-zinc-600 dark:text-zinc-400 font-semibold uppercase mt-0.5">Selective memory facts dashboard</p>
            </div>
          </div>
          <button
            onClick={() => setIsMemoryOpen(false)}
            aria-label="Close memory vault"
            className="text-zinc-600 dark:text-zinc-400 hover:text-white p-1 hover:bg-zinc-800 rounded-xl transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {memoryToast && <p role="status" className="text-sm text-amber-300">{memoryToast}</p>}
          {memoryLoading && memoryFacts.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center space-y-2">
              <span className="w-6 h-6 rounded-full border-2 border-t-transparent border-violet-400 animate-spin" />
              <span className="text-xs text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider">Querying Vault...</span>
            </div>
          ) : memoryFacts.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <span className="text-3xl"><Database className="w-8 h-8 text-zinc-600" /></span>
              <div>
                <p className="text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase">Vault is empty</p>
                <p className="text-[10px] text-zinc-600 mt-1 max-w-xs font-bold leading-normal">
                  The AI has not recorded any profile preferences or project tags for you yet.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {memoryFacts.map((fact) => (
                <div
                  key={fact.id}
                  className="flex items-start justify-between gap-3 p-3.5 bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800 rounded-2xl transition-all group/fact text-left"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-zinc-300 font-semibold leading-relaxed whitespace-pre-wrap">{fact.fact}</p>
                    <span className="text-[9px] text-zinc-600 font-mono block mt-1.5">
                      Recorded on {new Date(fact.created_at).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>
                  <button
                    onClick={() => handleDeleteFact(fact.id)}
                    title="Erase this memory fact"
                    className="text-zinc-600 hover:text-rose-400 p-1.5 hover:bg-rose-500/10 rounded-xl transition-all cursor-pointer opacity-0 group-hover/fact:opacity-100 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800/80 bg-zinc-950/20 flex items-center justify-between shrink-0">
          <span className="text-[10px] text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider">
            {memoryFacts.length} total facts stored
          </span>
          {memoryFacts.length > 0 && (
            <button
              onClick={handleClearAllMemory}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600/10 border border-rose-500/20 text-rose-400 text-[11px] font-black uppercase tracking-wider hover:bg-rose-600 hover:text-white transition-all cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Wipe Vault
            </button>
          )}
        </div>
      </div>
    </div>
  );


  /* 3D Motion Animated Logo Component */
  const Logo3DMotion = ({ size = "md" }) => {
    const isSm = size === "sm";
    const containerClass = isSm ? "w-9 h-9" : "w-10 h-10";

    return (
      <div className={`relative ${containerClass} flex items-center justify-center shrink-0 select-none group cursor-pointer`}>
        <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-amber-500 via-orange-500 to-indigo-500 opacity-90 blur-[4px] animate-pulse group-hover:scale-110 transition-transform duration-500" />
        <div className="relative w-full h-full rounded-xl bg-zinc-950 p-0.5 border border-amber-500/40 flex items-center justify-center shadow-[0_0_18px_rgba(249,115,22,0.4)] overflow-hidden">
          <SmaranLogo
            alt="SMARAN.AI"
            className="w-full h-full object-cover rounded-lg group-hover:scale-105 transition-transform duration-300"
          />
        </div>
      </div>
    );
  };

  /* How much of the right edge the sidebar is occupying.
   *
   * The pet is position:fixed, so it is placed against the window, while the
   * sidebar is a flex sibling that takes real layout space. Move the sidebar
   * to the right and the pet sits underneath it - reported as the pet being
   * cut off. Published as a variable rather than guessed at in CSS, because
   * the rail is 64px collapsed and 304px expanded and it animates between
   * them. */
  useEffect(() => {
    const width = position === 'right'
      ? (expanded ? '272px' : '64px')
      : '0px';
    if (document.documentElement.style.getPropertyValue('--sm-rail-right') !== width) {
      document.documentElement.style.setProperty('--sm-rail-right', width);
    }
    return () => {
      if (document.documentElement.style.getPropertyValue('--sm-rail-right') !== '0px') {
        document.documentElement.style.setProperty('--sm-rail-right', '0px');
      }
    };
  }, [position, expanded]);

  /* Desktop sidebar: collapsed single-column icon rail or expanded panel */
  const sidebarDesktop = (
    <aside className={`sidebar-desktop
      hidden md:flex flex-col shrink-0 z-40
      bg-white dark:bg-[#0b0c11] text-zinc-900 dark:text-zinc-100 sidebar-cyber-border
      ${position === 'right' ? 'md:order-3 h-screen sticky top-0 border-l border-zinc-200/80 dark:border-zinc-800/80' : 'md:order-1 h-screen sticky top-0 border-r border-zinc-200/80 dark:border-zinc-800/80'}
      transition-[width] duration-150 ease-out [contain:layout_style]
      ${expanded ? 'w-[272px]' : 'w-[64px]'}
    `}>

      {/* TOP: Logo + Toggle */}
      <div className={`
        flex items-center shrink-0 h-[48px] border-b border-zinc-200/70 dark:border-zinc-800/70
        ${expanded ? 'px-4 justify-between' : 'justify-center px-1.5'}
      `}>
        {expanded ? (
          <>
            <div className="flex-1 min-w-0 animate-in fade-in duration-200 select-none flex items-center gap-2.5">
              <Logo3DMotion size="sm" />
              <div className="min-w-0">
                <div className="text-sm font-black tracking-tight flex items-center gap-1">
                  <span className="bg-gradient-to-r from-amber-400 via-rose-500 to-indigo-400 bg-clip-text text-transparent">SMARAN</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-black text-indigo-500 dark:text-indigo-300">.AI</span>
                </div>
                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-400 truncate">
                  Neural OS
                </div>
              </div>
            </div>
            <Tip label="Collapse sidebar">
              <button
                type="button"
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                onClick={() => setExpanded(false)}
                className="ml-2 p-1.5 rounded-xl text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800/80 transition cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </Tip>
          </>
        ) : (
          <Tip label="Expand sidebar">
            <button
              type="button"
              aria-label="Expand sidebar"
              title="Expand sidebar"
              onClick={() => setExpanded(true)}
              className="w-9 h-9 rounded-xl text-zinc-600 dark:text-zinc-300 hover:text-white bg-zinc-100 dark:bg-zinc-900 hover:bg-indigo-600 border border-zinc-200/80 dark:border-zinc-800 hover:border-indigo-500 transition-all cursor-pointer flex items-center justify-center"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </Tip>
        )}
      </div>

      {/* SECTION SWITCHER + QUICK ACTIONS */}
      <div className={`shrink-0 ${expanded ? 'px-3 pt-2.5 pb-2 space-y-2' : 'flex flex-col items-center gap-1.5 px-1.5 pt-2 pb-1.5'}`}>
        {expanded ? (
          <>
            <div className="flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900/90 border border-zinc-200/80 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => onSectionChange?.('chat')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeSection === 'chat'
                    ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <MessageSquare className={`w-3.5 h-3.5 ${activeSection === 'chat' ? 'text-white' : 'text-indigo-400'}`} />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={() => onSectionChange?.('code')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeSection === 'code'
                    ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <Terminal className={`w-3.5 h-3.5 ${activeSection === 'code' ? 'text-white' : 'text-emerald-400'}`} />
                <span>Code</span>
              </button>
            </div>
            <button
              onClick={() => { onCreateSession(); onNavigate('chat'); }}
              className="w-full flex items-center justify-between gap-2 bg-indigo-600/10 hover:bg-indigo-600/20 border border-indigo-500/30 text-indigo-950 dark:text-white font-bold text-xs rounded-xl px-3 py-2 transition-all cursor-pointer group"
            >
              <span className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-500 group-hover:rotate-90 transition-transform" />
                <span>{activeSection === 'code' ? 'New Coding Mission' : 'New Chat'}</span>
              </span>
              <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-500 dark:text-indigo-300">Ctrl+N</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-col items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100/90 dark:bg-zinc-900/90 border border-zinc-200/80 dark:border-zinc-800">
              <RailBtn
                compact
                icon={<MessageSquare className={`w-3.5 h-3.5 ${activeSection === 'chat' ? 'text-white' : 'text-indigo-400'}`} />}
                label="Chat Mode"
                active={activeSection === 'chat'}
                onClick={() => onSectionChange?.('chat')}
              />
              <RailBtn
                compact
                icon={<Terminal className={`w-3.5 h-3.5 ${activeSection === 'code' ? 'text-white' : 'text-emerald-400'}`} />}
                label="Code Mode"
                active={activeSection === 'code'}
                onClick={() => onSectionChange?.('code')}
              />
            </div>
            <RailBtn
              icon={<Plus className="w-4 h-4" />}
              label={activeSection === 'code' ? 'New Coding Mission (Ctrl+N)' : 'New Chat (Ctrl+N)'}
              onClick={() => { onCreateSession(); onNavigate('chat'); }}
              violet
            />
            <RailBtn
              icon={<History className="w-4 h-4 text-sky-400" />}
              label={`${activeSection === 'code' ? 'Coding Tasks' : 'Chat History'} (${sessions.length})`}
              active={showRailHistory}
              badge={sessions.length || null}
              onClick={() => setShowRailHistory((v) => !v)}
            />
          </>
        )}
      </div>

      {/* Navigation: clean single-column icon rail when collapsed; grouped destinations when expanded */}
      <div className={`flex-1 min-h-0 flex flex-col ${expanded ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'}`}>
      <div className={`shrink-0 ${expanded ? 'px-3 pb-2 space-y-0.5 max-h-[54vh] overflow-y-auto overscroll-contain sm-inset-scroll border-b border-zinc-200/60 dark:border-zinc-800/70' : 'px-1.5 py-1 flex flex-col items-center gap-1 border-t border-zinc-200/60 dark:border-zinc-800/70 pt-2'}`}>
        {expanded ? <>
          <p className="px-2 pt-2 pb-1 text-[9px] font-black uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">Studio</p>
          <div className="grid grid-cols-2 gap-1">{[
            { id: 'design', label: 'Design Studio', icon: <Palette className="h-3.5 w-3.5 text-amber-400"/> },
            { id: 'pages', label: 'Office Suite', icon: <FileText className="h-3.5 w-3.5 text-violet-400"/> },
            { id: 'images', label: 'Images', icon: <ImageIcon className="h-3.5 w-3.5 text-pink-400"/> },
            { id: 'videos', label: 'Video', icon: <Film className="h-3.5 w-3.5 text-rose-400"/> },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`w-full min-w-0 flex items-center rounded-xl px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeView === item.id
                  ? 'bg-indigo-600/15 border border-indigo-500/40 text-indigo-950 dark:text-white'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-950 dark:hover:text-white border border-transparent'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">{item.icon}<span className="truncate">{item.label}</span></span>
            </button>
          ))}</div>

          <p className="px-2 pt-2.5 pb-1 text-[9px] font-black uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">Agents &amp; Tools</p>
          <div className="grid grid-cols-2 gap-1">{[
            { id: 'agents', label: 'All Agents', icon: <LayoutGrid className="h-3.5 w-3.5 text-indigo-400"/>, show: true },
            { id: 'brain', label: 'Second Brain', icon: <Brain className="h-3.5 w-3.5 text-violet-400"/>, show: true },
            { id: 'research', label: 'Research', icon: <GraduationCap className="h-3.5 w-3.5 text-indigo-400"/>, show: true },
            { id: 'browser', label: 'Live Browser', icon: <Compass className="h-3.5 w-3.5 text-cyan-400"/>, show: true },
            { id: 'dots', label: 'Automation', icon: <CircleDot className="h-3.5 w-3.5 text-emerald-400"/>, show: !handheld },
            { id: 'terminal', label: 'Terminal', icon: <Terminal className="h-3.5 w-3.5 text-emerald-400"/>, show: true },
            { id: 'plugins', label: 'Plugins', icon: <Blocks className="h-3.5 w-3.5 text-indigo-400"/>, show: true },
          ].filter(x => x.show).map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`w-full min-w-0 flex items-center rounded-xl px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeView === item.id
                  ? 'bg-indigo-600/15 border border-indigo-500/40 text-indigo-950 dark:text-white'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-950 dark:hover:text-white border border-transparent'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">{item.icon}<span className="truncate">{item.label}</span></span>
            </button>
          ))}</div>

          <p className="px-2 pt-2.5 pb-1 text-[9px] font-black uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">Workspace</p>
          <div className="grid grid-cols-2 gap-1">{[
            { id: 'drive', label: 'Drive', icon: <HardDrive className="h-3.5 w-3.5 text-sky-400"/>, show: true },
            { id: 'mail', label: 'Mail', icon: <Mail className="h-3.5 w-3.5 text-rose-400"/>, show: true },
            { id: 'team', label: 'Team', icon: <Users className="h-3.5 w-3.5 text-violet-400"/>, show: !handheld },
            { id: 'dispatch', label: 'Dispatch', icon: <Smartphone className="h-3.5 w-3.5 text-indigo-400"/>, show: true },
          ].filter(x => x.show).map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`w-full min-w-0 flex items-center rounded-xl px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeView === item.id
                  ? 'bg-indigo-600/15 border border-indigo-500/40 text-indigo-950 dark:text-white'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-950 dark:hover:text-white border border-transparent'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">{item.icon}<span className="truncate">{item.label}</span></span>
            </button>
          ))}</div>
          {/* Always here: with no folder open it says so and opens the picker.
              It used to vanish, Director with it, until a folder was open -
              "Director kabhi dikhta hai, kabhi nahi". */}
          {(
            <>
              <p className="px-2 pb-1 pt-2.5 text-[9px] font-black uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">Active Project</p>
              <button
                onClick={() => onOpenWorkspace?.()}
                title={openProject ? openProject.root : 'Choose the folder SMARAN works in'}
                className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${activeView === 'chat' ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-950 dark:text-white' : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'}`}
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400"/><span className="truncate">{openProject ? openProject.name : 'Choose project folder…'}</span>
              </button>
              <button
                onClick={() => onOpenDirector?.()}
                title="Split a project prompt across several models"
                className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold transition text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70"
              >
                <Users className="h-3.5 w-3.5 text-indigo-400"/><span className="truncate">Director</span>
              </button>
            </>
          )}
        </> : <>
          {/* Sleek single-column vertical icon rail — core destinations fit cleanly without clipping on 720p */}
          <RailBtn icon={<LayoutGrid className="w-4 h-4 text-indigo-400"/>} label="All Agents" active={activeView === 'agents'} onClick={() => onNavigate('agents')}/>
          <RailBtn icon={<Brain className="w-4 h-4 text-violet-400"/>} label="Second Brain" active={activeView === 'brain'} onClick={() => onNavigate('brain')}/>
          <RailBtn icon={<GraduationCap className="w-4 h-4 text-indigo-400"/>} label="Research" active={activeView === 'research'} onClick={() => onNavigate('research')}/>
          <RailBtn icon={<Palette className="w-4 h-4 text-amber-400"/>} label="Design Studio" active={activeView === 'design'} onClick={() => onNavigate('design')}/>
          <RailBtn icon={<FileText className="w-4 h-4 text-violet-400"/>} label="Office Suite" active={activeView === 'pages'} onClick={() => onNavigate('pages')}/>
          <RailBtn icon={<ImageIcon className="w-4 h-4 text-pink-400"/>} label="Images" active={activeView === 'images'} onClick={() => onNavigate('images')}/>
          <RailBtn icon={<Film className="w-4 h-4 text-rose-400"/>} label="Video" active={activeView === 'videos'} onClick={() => onNavigate('videos')}/>
          <RailBtn icon={<Compass className="w-4 h-4 text-cyan-400"/>} label="Live Browser" active={activeView === 'browser'} onClick={() => onNavigate('browser')}/>
          {!handheld && <RailBtn icon={<CircleDot className="w-4 h-4 text-emerald-400"/>} label="Automation" active={activeView === 'dots'} onClick={() => onNavigate('dots')}/>}
          {!handheld && <RailBtn icon={<HardDrive className="w-4 h-4 text-sky-400"/>} label="Drive" active={activeView === 'drive'} onClick={() => onNavigate('drive')}/>}
          <RailBtn icon={<Smartphone className="w-4 h-4 text-indigo-400"/>} label="Dispatch" active={activeView === 'dispatch'} onClick={() => onNavigate('dispatch')}/>
        </>}
      </div>

      {/* Chat history (shown inside expanded sidebar; collapsed rail opens clean History popover) */}
      {expanded && (
      <div className="flex-1 min-h-0 flex flex-col px-3 pt-2 pb-1">
          <div className="shrink-0 flex items-center justify-between px-2.5 mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              {activeSection === 'code' ? 'Coding Tasks' : 'Recents'}
            </span>
            {sessions.length > 0 && (
              <span className="text-[10px] font-semibold text-zinc-400 dark:text-zinc-500">{sessions.length}</span>
            )}
          </div>
          {sessions.length > 0 && <div className="shrink-0 px-1"><ChatSearchBox value={chatQuery} onChange={setChatQuery} section={activeSection} inputRef={chatSearchRef} /></div>}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain sm-inset-scroll pr-0.5">
            {sessions.length === 0 && (
              <p className="text-xs text-zinc-600 italic px-2 py-1 font-bold">No conversations yet.</p>
            )}
            {noMatches}

            {(chatQuery.trim() ? shownSessions : shownSessions.slice(0, visibleSessionsCount)).map((s) => {
              const isActive = activeSessionId === s.id && activeView === 'chat';
              const isEditing = editingSessionId === s.id;
              const isConfirmDel = confirmDeleteId === s.id;

              return (
                <div
                  key={s.id}
                  onClick={() => !isEditing && handleSessionClick(s.id)}
                  className={`
                    nav-neon sheen group w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm font-normal
                    cursor-pointer transition-colors duration-150 mb-0.5
                    ${isActive
                      ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-950 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'}
                  `}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="min-w-0 flex-1"><span className="block truncate">{s.title}</span>{snippetOf(s)}</span>
                  </div>
                  <div className={`flex items-center gap-1 ${isEditing || isConfirmDel ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`}>
                    {isEditing ? (
                      <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                        <input
                          value={editTitle}
                          onChange={e => setEditTitle(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleSave(s.id); if (e.key === 'Escape') handleCancel(); }}
                          className="w-24 px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-900 dark:text-white outline-none"
                          autoFocus
                        />
                        <button onClick={() => handleSave(s.id)} className="p-1 text-emerald-500 hover:text-emerald-400 cursor-pointer" title="Save"><Check className="w-3.5 h-3.5" /></button>
                        <button onClick={handleCancel} className="p-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-200 cursor-pointer" title="Cancel"><X className="w-3.5 h-3.5" /></button>
                      </div>
                    ) : (
                      <>
                        <button onClick={e => handleStartEdit(e, s)} className="p-1 text-zinc-600 dark:text-zinc-400 hover:text-indigo-400 hover:bg-zinc-800 rounded cursor-pointer" title="Rename session"><Pencil className="w-3.5 h-3.5" /></button>
                        {confirmDeleteId === s.id ? (
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <button onClick={() => { onDeleteSession(s.id); setConfirmDeleteId(null); }} className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold rounded-lg cursor-pointer">Delete</button>
                            <button onClick={() => setConfirmDeleteId(null)} className="px-2 py-0.5 bg-zinc-300 dark:bg-zinc-700 hover:bg-zinc-400 text-zinc-700 dark:text-zinc-300 text-[10px] font-bold rounded-lg cursor-pointer">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={e => { e.stopPropagation(); setConfirmDeleteId(s.id); }} className="p-1 text-zinc-600 dark:text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 rounded cursor-pointer" title="Delete session"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {!chatQuery.trim() && shownSessions.length > visibleSessionsCount && (
              <button
                type="button"
                onClick={() => setVisibleSessionsCount((c) => c + 40)}
                className="w-full mt-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 text-center cursor-pointer transition-colors"
              >
                Show more conversations ({shownSessions.length - visibleSessionsCount} more)
              </button>
            )}
          </div>
      </div>
      )}
      </div>

      {/* BOTTOM: Actions */}
      <div className={`relative shrink-0 border-t border-zinc-200 dark:border-zinc-800/80 p-2 ${expanded ? 'space-y-2' : 'flex flex-col items-center gap-1.5'}`}>
        {expanded ? (
          <>
            {showUtilityMenu && (
              /* bottom-[110px] was measured against the old contents of this
                 block. Remove a row from it and the menu floats away from the
                 button that opens it, which is what left Settings and Clear
                 sitting high up in the middle of the sidebar. Anchored to the
                 block instead, so it sits just above the button whatever else
                 is in here. */
              <div className="absolute bottom-full mb-2 left-2 right-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-2 shadow-2xl z-50 backdrop-blur-md">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => { onNavigate('settings'); setShowUtilityMenu(false); }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl cursor-pointer text-xs font-bold transition"
                  >
                    <Settings className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
                    <span>Settings</span>
                  </button>
                  {onClearHistory && (
                    <button
                      onClick={requestClearHistory}
                      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 border rounded-xl cursor-pointer text-xs font-bold transition ${
                        confirmClearHistory
                          ? 'border-rose-500 bg-rose-600 text-white'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmClearHistory ? 'Confirm' : 'Clear'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {dictationError && (
              <div role="alert" className="mb-1 rounded-xl border border-amber-700/50 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                {dictationError}
                <button type="button" onClick={() => setDictationError('')} className="ml-1 font-bold underline text-indigo-600 dark:text-white">Dismiss</button>
              </div>
            )}

            {/* Design now sits with the other destinations, under Sites, rather
                than alone down here below Settings and Clear. */}

            {/* Distinct User Profile & Sign In Row */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-2 shadow-xs">
              <button
                type="button"
                onClick={() => setShowUtilityMenu((v) => !v)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
              >
                {/* The same picture the Account panel shows, or the initials
                    when there is none. Two avatars for one person that
                    disagree is worse than having no picture at all. */}
                {profilePicture ? (
                  <img
                    src={profilePicture}
                    alt=""
                    /* A picture that fails to load left a torn-page icon
                       sitting where the person's face should be. The provider
                       URL needs the network and can simply stop working; the
                       initials do not. */
                    onError={() => setProfilePicture(null)}
                    className="w-7 h-7 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-indigo-600 via-indigo-500 to-pink-500 flex items-center justify-center text-[10px] font-black text-white shadow-xs shrink-0">
                    {profileInitials}
                  </div>
                )}
                <div className="min-w-0 flex-1 truncate">
                  <span className="block text-xs font-extrabold text-zinc-900 dark:text-white tracking-wide truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                    {profileName}
                  </span>
                  {/* There is no paid tier, so no "Pro" label: this said
                      "Pro Workspace" with a PRO badge beside it. */}
                  <span className="block text-[10px] font-medium text-zinc-600 dark:text-zinc-400">
                    {isLoggedIn ? 'Signed in' : 'Not signed in'}
                  </span>
                </div>
              </button>

              {!isLoggedIn && (
                <button
                  type="button"
                  onClick={() => onOpenAuth ? onOpenAuth() : onNavigate('account')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                  title="Sign in or register"
                >
                  <LogIn className="w-3 h-3 text-indigo-500" />
                  <span>Sign in</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <RailBtn
              icon={<Settings className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />}
              label="Settings"
              active={activeView === 'settings'}
              onClick={() => onNavigate('settings')}
            />
            {!isLoggedIn && (
              <RailBtn
                icon={<LogIn className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
                label="Sign in / Register"
                onClick={() => onOpenAuth ? onOpenAuth() : onNavigate('account')}
              />
            )}
            <Tip label={`${profileName}${isLoggedIn ? ' · Signed in' : ''}`}>
              <button
                type="button"
                aria-label={`${profileName} profile`}
                onClick={() => { setExpanded(true); setShowUtilityMenu(true); }}
                className="relative w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-pink-500 flex items-center justify-center text-[11px] font-black text-white shadow-md hover:scale-105 transition cursor-pointer border border-indigo-400/30 overflow-hidden"
              >
                {profilePicture ? (
                  <img
                    src={profilePicture}
                    alt=""
                    onError={() => setProfilePicture(null)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  profileInitials
                )}
                {isLoggedIn && (
                  <span className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#0b0c11]" />
                )}
              </button>
            </Tip>
          </>
        )}
      </div>

      {/* Floating Chat History Popover when sidebar is collapsed */}
      {!expanded && showRailHistory && typeof document !== 'undefined' && createPortal(
        <div
          ref={railHistoryRef}
          className={`lg-popover fixed top-16 z-50 w-72 max-h-[72vh] flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#11131c]/95 backdrop-blur-2xl shadow-2xl overflow-hidden animate-in fade-in duration-150 ${
            position === 'right' ? 'right-[72px]' : 'left-[72px]'
          }`}
          role="dialog"
          aria-label="Recent conversations"
        >
          <div className="px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900 dark:text-white">
                {activeSection === 'code' ? 'Coding Tasks' : 'Recents'}
              </h3>
              <p className="text-[10px] text-zinc-600 dark:text-zinc-400">{sessions.length} conversation{sessions.length === 1 ? '' : 's'}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { onCreateSession(); onNavigate('chat'); setShowRailHistory(false); }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 text-[11px] font-bold transition cursor-pointer"
              >
                <Plus className="w-3 h-3" /> New
              </button>
              <button
                type="button"
                onClick={() => setShowRailHistory(false)}
                aria-label="Close recent conversations"
                className="p-1 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {sessions.length > 0 && <ChatSearchBox value={chatQuery} onChange={setChatQuery} section={activeSection} />}
            {noMatches}
            {sessions.length === 0 ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 italic px-3 py-6 text-center">No conversations yet.</p>
            ) : (
              shownSessions.map((s) => {
                const isActive = activeSessionId === s.id && activeView === 'chat';
                return (
                  <div
                    key={s.id}
                    onClick={() => { handleSessionClick(s.id); setShowRailHistory(false); }}
                    className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer transition ${
                      isActive
                        ? 'bg-indigo-600/15 border border-indigo-500/40 text-indigo-950 dark:text-white font-bold'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-indigo-500' : 'text-zinc-400'}`} />
                      <span className="min-w-0 flex-1"><span className="block truncate">{s.title}</span>{snippetOf(s)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onDeleteSession(s.id); }}
                      title="Delete conversation"
                      aria-label={`Delete ${s.title}`}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-zinc-600 dark:text-zinc-400 hover:text-rose-500 cursor-pointer transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <div className="px-3 py-2 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex justify-end">
            <button
              type="button"
              onClick={() => { setShowRailHistory(false); setExpanded(true); }}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Expand full sidebar →
            </button>
          </div>
        </div>,
        document.body,
      )}
    </aside>
  );

  /* Mobile sidebar */
  const mobileSidebar = (
    <>
      {/* pip-hide: pinned at 420 wide this narrow-window bar sat above the
          assistant and offered a menu there is no room to use. */}
      <div className="sidebar-mobile-header pip-hide md:hidden flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-[#1a1b1e] border-b border-zinc-200 dark:border-zinc-800 shrink-0 z-30 mobile-px-4 mobile-py-3">
        <div className="flex items-center gap-2">
          <Logo3DMotion size="sm" />
          <span className="font-black text-sm tracking-wide select-none flex items-center ml-1">
            <span className="bg-gradient-to-r from-amber-400 via-orange-500 to-indigo-400 bg-clip-text text-transparent">SMARAN</span>
            <span className="text-white ml-1 px-1 rounded bg-gradient-to-r from-indigo-600 to-purple-600 text-[10px]">.AI</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="w-9 h-9 flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700/80 cursor-pointer shrink-0 transition-colors shadow-xs"
          aria-label="Open navigation menu"
          aria-controls="smaran-mobile-navigation"
          aria-expanded={mobileOpen}
        >
          <Menu className="w-5 h-5 shrink-0" />
        </button>
      </div>

      {mobileOpen && <div onClick={() => setMobileOpen(false)} className="sidebar-mobile-backdrop md:hidden fixed inset-0 bg-black/60 backdrop-blur-xs z-40 mobile-full-width" aria-hidden="true" />}

      <aside
        id="smaran-mobile-navigation"
        aria-label="SMARAN.AI navigation"
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={`sidebar-mobile md:hidden fixed top-0 bottom-0 left-0 w-[268px] max-w-full bg-white dark:bg-[#1a1b1e] border-r border-zinc-200 dark:border-zinc-800 flex flex-col z-50 transition-transform duration-300 sidebar-mobile-fix sidebar-mobile-scroll ${mobileOpen ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'}`}
      >
        <div className="p-4 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <Logo3DMotion size="sm" />
            <div>
              <div className="text-sm font-black tracking-wider uppercase leading-none flex items-center">
                <span className="bg-gradient-to-r from-amber-400 via-orange-500 to-indigo-400 bg-clip-text text-transparent font-extrabold">SMARAN</span>
                <span className="text-white font-extrabold ml-1 px-1.5 py-0.5 rounded-md bg-gradient-to-r from-indigo-600 via-purple-600 to-amber-500 text-[10px]">.AI</span>
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setMobileOpen(false)} className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white cursor-pointer" aria-label="Close navigation menu"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-3 pt-3 shrink-0">
          <div className="flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700/60 shadow-xs mb-2">
            <button
              type="button"
              onClick={() => onSectionChange?.('chat')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSection === 'chat'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
              <span>{t('chat', 'Chat')}</span>
            </button>
            <button
              type="button"
              onClick={() => onSectionChange?.('code')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSection === 'code'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-500" />
              <span>{t('code', 'Code')}</span>
            </button>
          </div>

          <button onClick={async () => { setMobileOpen(false); onNavigate('chat'); await onCreateSession(); }}
            className="w-full flex items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-800/60 hover:bg-zinc-200 dark:hover:bg-zinc-700/70 text-zinc-800 dark:text-zinc-200 font-bold text-xs uppercase tracking-wider rounded-full py-2.5 border border-zinc-200 dark:border-zinc-700/40 transition-all cursor-pointer">
            <Plus className="w-4 h-4 text-indigo-400" /> {activeSection === 'code' ? t('new_coding_task', 'New Coding Task') : t('new_conversation', 'New Conversation')}
          </button>
        </div>

        {/* Images, Video, Office Suite and Research all live inside All Agents,
            so the phone menu has one entry for them instead of four. */}
        {isNativeApp() && <nav aria-label="Agents" className="px-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <button data-testid="mobile-all-agents" onClick={() => { onNavigate('agents'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-3 text-sm font-semibold ${activeView === 'agents' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><LayoutGrid className="h-4 w-4"/> {t('all_agents', 'All Agents')}</button>
        </nav>}
        {/* Sites and Plugins & Skills are not on the phone.
            Both are computer features: one has a local model write an HTML
            page, the other runs programs that read files and execute
            commands. On the phone app they opened screens that could only
            explain why they were empty. */}
        {!isNativeApp() && (
        <nav className="px-3 pb-3 space-y-1 border-b border-zinc-200 dark:border-zinc-800">
          <button onClick={() => { onNavigate('agents'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'agents' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><LayoutGrid className="h-4 w-4"/> All Agents</button>
          <button onClick={() => { onNavigate('brain'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'brain' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Brain className="h-4 w-4"/> Second Brain</button>
          <button onClick={() => { onNavigate('research'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'research' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><GraduationCap className="h-4 w-4"/> Research</button>
          <button onClick={() => { onNavigate('plugins'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'plugins' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Blocks className="h-4 w-4"/> Plugins & Skills</button>
          {/* Design Studio, Terminal and Scheduled were reachable only from
              the desktop rail, which lives in an <aside> carrying
              `hidden md:flex`. Below 768px that aside is display:none and this
              drawer is what replaces it - and these three were never added to
              it, so narrowing the window removed them from the app entirely.
              The views themselves work at that size; App.jsx even renders a
              header with a Back button for them. Only the way in was missing,
              so someone who resized could not return to a screen they had
              just been using. */}
          <button onClick={() => { onNavigate('design'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'design' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Palette className="h-4 w-4"/> Design Studio</button>
          <button onClick={() => { onNavigate('terminal'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'terminal' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Terminal className="h-4 w-4"/> Terminal</button>
          <button onClick={() => { onNavigate('pages'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'pages' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><FileText className="h-4 w-4"/> Office Suite</button>
          <button onClick={() => { onNavigate('images'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'images' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><ImageIcon className="h-4 w-4"/> Images</button>
          <button onClick={() => { onNavigate('videos'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'videos' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Film className="h-4 w-4"/> Video</button>
          <button onClick={() => { onNavigate('browser'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'browser' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Compass className="h-4 w-4"/> Live Browser</button>
          <button onClick={() => { onNavigate('dispatch'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'dispatch' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Smartphone className="h-4 w-4"/> Dispatch</button>
          {!handheld && <button onClick={() => { onNavigate('dots'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'dots' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><CircleDot className="h-4 w-4"/> Automation</button>}
          <button onClick={() => { onNavigate('drive'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'drive' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><HardDrive className="h-4 w-4"/> Drive</button>
          <button onClick={() => { onNavigate('mail'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'mail' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Mail className="h-4 w-4"/> Mail</button>
          {!handheld && <button onClick={() => { onNavigate('team'); setMobileOpen(false); }} className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-black ${activeView === 'team' ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}><Users className="h-4 w-4"/> Team</button>}
        </nav>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-1 space-y-1">
          <span className="block text-[10px] font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-widest px-2 mb-2">{activeSection === 'code' ? 'Coding Tasks' : 'Chat History'}</span>
          {sessions.length > 0 && <ChatSearchBox value={chatQuery} onChange={setChatQuery} section={activeSection} inputRef={mobileOpen ? chatSearchRef : undefined} />}
          {noMatches}
          {sessions.length === 0 ? (
            <p className="text-xs text-zinc-600 dark:text-zinc-400 italic px-2 py-1 font-bold">No conversations yet.</p>
          ) : shownSessions.map(s => {
            const isActive = activeSessionId === s.id && activeView === 'chat';
            const isEditing = editingSessionId === s.id;

            return (
              <div
                key={s.id}
                onClick={() => !isEditing && handleSessionClick(s.id)}
                className={`group w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/20 shadow-[0_0_10px_rgba(99,102,241,0.2)]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 border-transparent'
                }`}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1.5 w-full" onClick={e => e.stopPropagation()}>
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
                    <input
                      value={editTitle}
                      onChange={e => setEditTitle(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleSave(s.id);
                        if (e.key === 'Escape') handleCancel();
                      }}
                      className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-indigo-500 text-xs text-zinc-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      autoFocus
                      aria-label="Rename conversation"
                    />
                    <button
                      type="button"
                      onClick={() => handleSave(s.id)}
                      className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-lg cursor-pointer shrink-0"
                      title="Save title"
                      aria-label="Save title"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="p-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-lg cursor-pointer shrink-0"
                      title="Cancel"
                      aria-label="Cancel rename"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 min-w-0 flex-1 mr-1">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
                      <span className="truncate">{s.title}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={e => handleStartEdit(e, s)}
                        className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl cursor-pointer transition-colors"
                        title="Rename conversation"
                        aria-label={`Rename ${s.title}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {confirmDeleteId === s.id ? (
                        <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => { onDeleteSession(s.id); setConfirmDeleteId(null); }}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 bg-zinc-300 dark:bg-zinc-700 hover:bg-zinc-400 text-zinc-700 dark:text-zinc-300 text-xs font-bold rounded-lg cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); setConfirmDeleteId(s.id); }}
                          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl cursor-pointer transition-colors"
                          title="Delete conversation"
                          aria-label={`Delete ${s.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2 shrink-0 max-h-[55dvh] overflow-y-auto overscroll-contain sidebar-mobile-footer">
          {/* User Profile & Quick Actions */}
          <div className="flex w-full items-center justify-between gap-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-2 shadow-xs">
            <div
              onClick={() => { onNavigate('account'); setMobileOpen(false); }}
              className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer hover:opacity-80 transition"
              title="Open Account & Profile Settings"
            >
              {profilePicture ? (
                <img
                  src={profilePicture}
                  alt=""
                  onError={() => setProfilePicture(null)}
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-indigo-600 to-pink-500 flex items-center justify-center text-[10px] font-black text-white shadow-xs shrink-0">
                  {profileInitials}
                </div>
              )}
              <span className="text-xs font-black text-zinc-900 dark:text-white truncate">
                {profileName}
              </span>
            </div>

            {/* Quick Sign Out Button */}
            <button
              type="button"
              onClick={() => {
                clearSavedGoogleUser();
                localStorage.removeItem('smaran_google_user');
                setMobileOpen(false);
                window.location.reload();
              }}
              className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-red-500 hover:bg-red-500/10 transition shrink-0 cursor-pointer"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => { onNavigate('settings'); setMobileOpen(false); }} className="min-w-0 w-full flex items-center justify-center gap-1.5 px-2 py-2 border border-zinc-300 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl cursor-pointer text-[11px] font-bold"><Settings className="w-4 h-4 shrink-0" /><span className="break-words">Settings</span></button>
            {onClearHistory && <button onClick={async () => { if (await requestClearHistory()) setMobileOpen(false); }} className={`min-w-0 w-full flex items-center justify-center gap-1.5 px-2 py-2 border rounded-xl cursor-pointer text-[11px] font-bold ${confirmClearHistory ? 'border-rose-500 bg-rose-600 text-white' : 'border-rose-800 text-rose-300 hover:text-white hover:border-rose-600'}`}><Trash2 className="w-4 h-4 shrink-0" /><span className="break-words">{confirmClearHistory ? 'Confirm Clear' : 'Clear History'}</span></button>}
          </div>

          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800/60 text-center py-1.5">
            <div className="flex items-center justify-center gap-2 mt-1 text-[10px]">
              <a href="https://www.linkedin.com/in/sm980/" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-cyan-400 hover:underline font-bold">
                LinkedIn
              </a>
              <span className="text-zinc-600" aria-hidden="true">|</span>
              <a href="https://shashwatmishra-portfolio.netlify.app/" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-purple-400 hover:underline font-bold">
                Portfolio
              </a>
            </div>
          </div>
        </div>
      </aside>
    </>
  );

  return (
    <>
      {sidebarDesktop}
      {mobileSidebar}
      {memoryModal}
      {/* Only when nobody above owns it. The app passes its own open state
          and draws the hub itself, so this one opened as well - two hubs
          stacked, each loading the model list, and the wheel scrolling the
          one underneath. */}
      {externalModelHubOpen === undefined && (
        <ModelHubModal
          isOpen={isModelHubOpen}
          onClose={() => setIsModelHubOpen(false)}
          token={token}
        />
      )}
    </>
  );
};

export default Sidebar;
