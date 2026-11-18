import { MAKER_TITLE } from '../utils/selfFacts.js';
import ReportReply from './ReportReply';
import React, { useEffect, useRef, useState, useCallback } from "react";
import PhoneModelsPanel from "./PhoneModelsPanel";
import { Lock, X, Cpu, Sparkles, SlidersHorizontal, Wifi, PawPrint, UserRound, Boxes, ChartNoAxesCombined, Brain, UserCheck, Moon, Sun, Laptop, RefreshCw, CheckCircle2, ExternalLink, Smartphone, ArrowDownToLine, Terminal, Download, AlertCircle, Globe, Mic, Monitor, Keyboard, GitBranch, Search, Users, LogOut, ChevronDown, Trash2 } from "lucide-react";
import { API_BASE, fetchWithAuth } from "../context/AuthContext";
import { companionHeaders } from "../utils/companionAuth";
import { PET_FORMS, PetAvatar } from "./DesktopPet";
import { useTheme } from "../context/ThemeContext";
import { deleteAccountEverywhere, getSavedGoogleUser, signOutEverywhere } from './GoogleAuthGate';
import AppearancePreferences from './AppearancePreferences';
import VoicePreferences from './VoicePreferences';
import ComputerUsePreferences from './ComputerUsePreferences';
import ShortcutsPreferences from './ShortcutsPreferences';
import GitPreferences from './GitPreferences';
import AgentSafetySettings from './AgentSafetySettings';
import CoworkPreferences from './CoworkPreferences';
import DesktopGeneralPreferences from './DesktopGeneralPreferences';
import MemoryPreferences from './MemoryPreferences';
import GatewayPreferences from './GatewayPreferences';
import SandboxPreferences from './SandboxPreferences';
import PersonalizationPreferences from './PersonalizationPreferences';

import { detectClientDevice } from './RightPanel';
import { isPhone, isHandheld } from '../utils/device';
import { isNativeApp, loadLink, saveLink } from '../utils/hostLink';
import * as standalone from '../utils/standalone';
import * as localChat from '../utils/localChat';
import { usagePercent } from '../utils/usageBar';
import { avatarFor, clearAvatar, loadAvatar, setAvatarFromFile } from '../utils/profileAvatar';

/* Written in at build time, from package.json. It used to be the string
   "2.8.6" typed into the markup, so a phone that could not check for
   updates displayed a version four releases old as though it were fact. */
const APP_VERSION = import.meta.env.VITE_APP_VERSION || 'unknown';






/**
 * A resource bar that refuses to invent a reading.
 *
 * These were literal widths - `w-[30%]` and `w-[43%]` - identical on every
 * machine. With the figures above them now saying "Not reported", a confident
 * bar underneath was the most misleading part of the panel.
 *
 * An unmeasured bar is drawn differently rather than left empty, because an
 * empty track and a zero-percent track are the same picture: a machine that
 * reports nothing would be indistinguishable from one using no memory.
 */
const ResourceBar = ({ percent, colour, label }) => {
  const unknown = percent === null;
  return (
    <div
      className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 mt-2 overflow-hidden"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      // Omitted rather than zeroed when unknown, which is what tells a screen
      // reader the bar is indeterminate instead of empty.
      aria-valuenow={unknown ? undefined : Math.round(percent)}
      title={unknown ? `${label}: not reported by this device` : `${label}: ${Math.round(percent)}%`}
    >
      {unknown ? (
        // Hatched and faint: visibly not a measurement.
        <div className="h-full w-full opacity-40 bg-[repeating-linear-gradient(45deg,currentColor_0_4px,transparent_4px_8px)] text-zinc-400" />
      ) : (
        <div className={`h-full ${colour} transition-all duration-500`} style={{ width: `${percent}%` }} />
      )}
    </div>
  );
};

const SettingsModal = ({ isOpen, onClose, initialTab = "general", currentUser: propUser, onSignOut, onModelChange, selectedModel = "", sidebarPosition = "left", onSidebarPositionChange, performancePosition = "right", onPerformancePositionChange, onOpenConnections, onOpenModels, onOpenAnalytics }) => {
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState(initialTab || "general");
  const [settingsSearch, setSettingsSearch] = useState("");

  const activeUser = propUser || getSavedGoogleUser();

  const [signingOut, setSigningOut] = useState(false);

  const handleSignOutClick = async () => {
    if (signingOut) return;
    setSigningOut(true);
    // Tells the backend first, then clears the local copies, then the gate.
    // The reload is last and nothing depends on it - it used to be the only
    // thing doing the work, which is why sign-out did nothing on Android.
    await signOutEverywhere();
    onSignOut?.();
    onClose?.();
    window.location.reload();
  };

  /* Deleting the account: typed confirmation, not a second tap. The old
     "Danger Zone" button was removed for being two taps from the theme
     screen; Google Play requires an in-app way to delete an account, and
     typing DELETE keeps it from happening by accident. */
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const handleDeleteAccount = async () => {
    if (deleting || deleteWord.trim().toUpperCase() !== 'DELETE') return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteAccountEverywhere();
      onSignOut?.();
      onClose?.();
      window.location.reload();
    } catch (error) {
      setDeleteError(error.message || 'The account could not be deleted.');
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const [petVisible, setPetVisible] = useState(() => localStorage.getItem("sm_pet_visible") !== "false");
  const [petType, setPetType] = useState(() => {
    const saved = localStorage.getItem("sm_pet_type");
    return PET_FORMS[saved] ? saved : "luna";
  });


  // Updates State
  const [updateInfo, setUpdateInfo] = useState(null);
  // " · 77 MB" from the size the release states, or nothing until it is known.
  const sizeText = (bytes) => (bytes ? ` · ${Math.round(bytes / 1048576)} MB` : '');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckedAt, setUpdateCheckedAt] = useState(null);

  /* Fetching the new version, rather than only being told one exists.
     downloaded holds the path the backend saved it to, which is what the
     install step is given. */
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [downloaded, setDownloaded] = useState(null);
  const [updateError, setUpdateError] = useState("");

  /* True in the packaged phone app when no computer has been linked to it.
     Read at call time rather than stored, so pairing takes effect without a
     reload of this screen. */
  const noBackend = () => isNativeApp() && !loadLink()?.url;

  /* The phone's own provider, key and model. Kept here rather than in the
     backend's cloud-key store, because on this device there is no backend. */
  const [directKeys, setDirectKeys] = useState(() => standalone.loadKeys());
  const [directDrafts, setDirectDrafts] = useState({});
  const [directProvider, setDirectProvider] = useState(() => standalone.getProvider());
  const [directModel, setDirectModel] = useState(() => standalone.getModel());
  const [directModels, setDirectModels] = useState([]);
  /** Rows where the key box has been asked for, to replace one. */
  const [replacingKey, setReplacingKey] = useState({});

  /* Screen lock.
     The lock itself has existed all along - PinLock gates the whole app and
     /api/lock is mounted - but the only way to set a PIN was inside the sign-up
     flow, so anyone past that point could not find it. Reported as "there is no
     PIN system". Same endpoints, reachable from Settings. */
  const [lockState, setLockState] = useState(null);
  const [lockPin, setLockPin] = useState("");
  const [lockCurrentPin, setLockCurrentPin] = useState("");
  const [lockNote, setLockNote] = useState("");
  const [lockBusy, setLockBusy] = useState(false);

  /* Speech on the graphics card.
     The endpoints - GET /api/speech/gpu and POST /api/speech/gpu/install -
     have existed since the card support was written, and nothing in the
     interface ever called them. There was no button anywhere, so the only
     way to turn the card on was to run pip by hand. A feature nobody can
     reach is not a feature. */
  const [gpu, setGpu] = useState(null);
  const [gpuBusy, setGpuBusy] = useState(false);

  const refreshGpu = async () => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/speech/gpu`);
      if (res.ok) setGpu(await res.json());
    } catch  { /* no backend here; the section stays hidden */ }
  };

  const installGpu = async () => {
    setGpuBusy(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/speech/gpu/install`, {
        method: "POST",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setGpu((prev) => ({
          ...prev,
          status: "failed",
          error: errData?.detail || `Install request failed (${res.status}).`,
        }));
      } else {
        await refreshGpu();
      }
    } catch (err) {
      setGpu((prev) => ({
        ...prev,
        status: "failed",
        error: err?.message || "Could not start the graphics card installer.",
      }));
    }
    setGpuBusy(false);
  };

  const refreshLock = async () => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/lock/status`);
      if (res.ok) setLockState(await res.json());
    } catch  { /* no backend here; the section stays hidden */ }
  };

  useEffect(() => { if (isOpen && !noBackend()) { refreshLock(); refreshGpu(); } }, [isOpen]);
  // Escape closes Settings, as it does any dialog. A field or menu inside that
  // handles Escape itself (and calls preventDefault) keeps it.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  /* While pip is running, keep asking. A download of this size with no
     sign of movement is indistinguishable from one that has died. */
  useEffect(() => {
    if (!isOpen || gpu?.status !== "installing") return undefined;
    const timer = setInterval(refreshGpu, 1500);
    return () => clearInterval(timer);
  }, [isOpen, gpu?.status]);

  const callLock = async (path, body, done) => {
    setLockBusy(true);
    setLockNote("");
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/lock/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || `That did not work (${res.status}).`);
      setLockPin("");
      setLockCurrentPin("");
      setLockNote(data?.message || done);
      await refreshLock();
    } catch (error) {
      setLockNote(error?.message || "That did not work.");
    } finally {
      setLockBusy(false);
    }
  };
  const [directModelsLoading, setDirectModelsLoading] = useState(false);
  const [directModelError, setDirectModelError] = useState("");

  const refreshDirectModels = async (provider, keys) => {
    const key = (keys || directKeys)[provider];
    if (!provider || !key) { setDirectModels([]); return; }
    setDirectModelsLoading(true);
    setDirectModelError("");
    try {
      const listed = standalone.usable(await standalone.listModels(provider, key));
      setDirectModels(listed);
      /* Choose one if nothing is chosen. Leaving it empty meant the next
         question was answered with instructions to come back here. */
      if (!standalone.getModel() && listed.length) {
        const free = listed.filter((m) => m.free);
        const chosen = (free.length ? free[0] : listed[0]).id;
        standalone.setModel(chosen);
        setDirectModel(chosen);
      }
    } catch (error) {
      setDirectModels([]);
      setDirectModelError(error?.message || "That provider would not list its models.");
    } finally {
      setDirectModelsLoading(false);
    }
  };

  const selectDirectProvider = (provider) => {
    standalone.setProvider(provider);
    setDirectProvider(provider);
    // A model belongs to the provider it came from; carrying one across would
    // fail with a 404 that reads as the app being broken.
    standalone.setModel("");
    setDirectModel("");
    refreshDirectModels(provider, directKeys);
  };

  const saveDirectKey = (provider, value) => {
    const next = standalone.saveKey(provider, value === undefined ? (directDrafts[provider] || "") : value);
    setDirectKeys(next);
    setDirectDrafts((d) => ({ ...d, [provider]: "" }));
    // Choosing is implied by bothering to enter a key for it.
    if (next[provider] && standalone.getProvider() !== provider) {
      selectDirectProvider(provider);
    } else {
      refreshDirectModels(provider, next);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === "provider" && directProvider) {
      refreshDirectModels(directProvider, directKeys);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab]);

  const checkUpdates = async (force = true) => {
    setCheckingUpdate(true);
    setUpdateError("");
    try {
      // On a phone with no computer linked there is no backend, and this app's
      // own local server answers with the page itself. Checking first means
      // the message below can say what is actually wrong instead of blaming
      // the network on a device that is plainly online.
      if (noBackend()) {
        setUpdateError(
          'This phone has no computer linked, so there is nothing to ask about updates. '
          + 'The app itself updates from the Play Store or wherever you installed it.');
        return;
      }
      const res = await fetch(`${API_BASE}/api/updates/check?force=${force}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setUpdateInfo(data);
        setUpdateCheckedAt(new Date().toLocaleTimeString());

        /* The backend answered, and it may be telling us the check did
           not happen. That case landed here - a 200 carrying
           checked: false - and nothing read it, so the screen showed a
           stale card and no reason at all. */
        setUpdateError(data.checked === false ? (data.reason || "") : "");

        // Windows Update's behaviour, and what was asked for: finding an
        // update starts fetching it. There is no Download button to press,
        // because being told an update exists and then having to go and get
        // it is not an update mechanism.
        //
        // An installer already on disk is not fetched again - it is simply
        // ready to install.
        // Not with Smart App Control on: Windows would block the unsigned
        // installer, so the card offers the signed Store copy instead.
        if (data.update_available && !isMobile && !data.smart_app_control) {
          if (data.downloaded_path) {
            setDownloaded({ path: data.downloaded_path });
          } else {
            downloadUpdate();
          }
        }
      } else {
        setUpdateError(`The update server answered ${res.status}.`);
      }
    } catch (error) {
      // This used to claim version 2.8.6 and "no update available" whenever
      // the check failed - a version number invented by the interface and an
      // answer nobody had. A check that did not happen says so.
      //
      // And it says what happened. "You may be offline" was asserted for
      // every failure, including a release list the app was not allowed to
      // see and a rate limit - where being offline was the one thing that
      // was not wrong, and it sent people to check their connection.
      setUpdateError(`Could not reach this machine's own backend: ${error?.message || "no answer"}.`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  /* The download runs on the backend, on its own thread. This starts it and
     then watches it, so closing Settings - or this whole tab - leaves a
     part-finished transfer running rather than throwing it away. The bar
     moves against bytes actually written, not against a timer. */
  const downloadUpdate = async () => {
    setDownloading(true);
    setUpdateError("");
    setDownloaded(null);
    setDownloadProgress({ written: 0, total: null });
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/updates/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: isMobile ? "android" : "windows" }),
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(detail?.detail || `The server answered ${res.status}.`);
      }
    } catch (err) {
      setDownloading(false);
      setUpdateError(err.message || "The download could not be started.");
    }
  };

  /* Watching it. Polling only while something is actually happening - an
     interval left running against an idle backend is a request every second
     for no reason. */
  useEffect(() => {
    if (!isOpen || activeTab !== "updates") return undefined;

    let stopped = false;
    const tick = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/updates/download/status`, { credentials: "include" });
        if (!res.ok || stopped) return;
        const data = await res.json();
        if (stopped) return;

        if (data.state === "running") {
          setDownloading(true);
          setDownloadProgress({ written: data.written || 0, total: data.total });
        } else if (data.state === "done") {
          setDownloading(false);
          setDownloaded({ path: data.path });
          setDownloadProgress({ written: data.written, total: data.total });
        } else if (data.state === "error") {
          setDownloading(false);
          setUpdateError(data.error || "The download did not finish.");
        }
      } catch {
        // The backend going quiet for a moment is not worth a message.
      }
    };

    tick();
    const timer = setInterval(tick, 700);
    return () => { stopped = true; clearInterval(timer); };
  }, [isOpen, activeTab]);

  const installUpdate = async () => {
    if (!downloaded?.path) return;
    setUpdateError("");
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/updates/install`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: downloaded.path }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `The server answered ${res.status}.`);
    } catch (err) {
      setUpdateError(err.message || "The installer did not open.");
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === "updates" && !updateInfo) {
      checkUpdates(false);
    }
  }, [isOpen, activeTab]);

  // Models State


  // Memory State
  const [, setMemoryFacts] = useState([]);
  const [, setLoadingMemory] = useState(false);

  // Hardware Specs - Real detected hardware
  const [deviceSpecs, setDeviceSpecs] = useState({
    client_os: 'Not reported', gpu_name: 'Not reported', cpu_name: 'Not reported',
    gpu_vram_total: null, gpu_vram_used: null, memory_total_gb: null,
    memory_used_gb: null, cpu_threads: null,
  });

  useEffect(() => {
    if (!isOpen) return;

    /* The machine's own figures, from the backend that can actually see them.
       This panel asked detectClientDevice() alone, which runs in the page: a
       browser cannot read VRAM, installed RAM or a CPU model, so GPU VRAM,
       System RAM, GPU Device and CPU Architecture all read "Not reported" -
       while the performance strip above the chat, fed by /api/telemetry, was
       showing "RTX 2060" and "10.8/15.4GB" on the same screen at the same
       moment. The endpoint returns these under the very names used here. */
    fetch(`${API_BASE}/api/telemetry`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((t) => {
        if (!t) return;
        setDeviceSpecs((prev) => ({
          ...prev,
          gpu_name: t.gpu_name || prev.gpu_name,
          gpu_vram_total: t.gpu_vram_total ?? prev.gpu_vram_total,
          gpu_vram_used: t.gpu_vram_used ?? prev.gpu_vram_used,
          memory_total_gb: t.memory_total_gb ?? prev.memory_total_gb,
          memory_used_gb: t.memory_used_gb ?? prev.memory_used_gb,
          cpu_name: t.cpu_name || prev.cpu_name,
          cpu_threads: t.cpu_threads || prev.cpu_threads,
        }));
      })
      .catch(() => {});

    // Client-side detection still supplies the things only the page knows,
    // such as which OS is rendering it and whether this is a laptop.
    detectClientDevice().then((info) => {
      if (info) {
        setDeviceSpecs((prev) => ({
          ...prev,
          /* Falls back to what is already there rather than to null.
             These two requests race, and this one used to assign "Not
             reported" and null unconditionally - so whenever the page won,
             it erased the real figures the backend had just supplied. Each
             field now yields to a value it cannot better. */
          client_os: info.os ? `${info.os} (${info.deviceType || 'Laptop'})` : prev.client_os,
          gpu_name: info.gpu?.name || prev.gpu_name,
          gpu_vram_total: info.gpu?.vram_total ?? prev.gpu_vram_total,
          gpu_vram_used: info.gpu?.vram_used ?? prev.gpu_vram_used,
          memory_total_gb: info.memory?.total_gb ?? prev.memory_total_gb,
          memory_used_gb: info.memory?.used_gb ?? prev.memory_used_gb,
          cpu_name: info.cpu?.name || prev.cpu_name,
          cpu_threads: info.cpu?.threads || prev.cpu_threads
            || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : null) || null
        }));
      }
    }).catch(() => {});

    // Fetch memory facts
    const fetchMemory = async () => {
      setLoadingMemory(true);
      // On a phone the facts live on the device. The panel said "remembers
      // across sessions" and did not: adding one drew a row, posted nothing
      // anywhere, and it was gone on the next launch.
      if (noBackend()) {
        setMemoryFacts(localChat.loadFacts());
        setLoadingMemory(false);
        return;
      }
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/memory`);
        if (res.ok) {
          const data = await res.json();
          setMemoryFacts(Array.isArray(data) ? data : []);
        } else {
          // When the memory request failed, three facts were invented and
          // shown as though SMARAN.AI had learned them - that it knew your
          // name, your architecture preferences and what you were working on.
          // It had learned nothing; the request had simply failed. An empty
          // list is what an unreachable memory looks like.
          setMemoryFacts([]);
        }
      } catch  {
        setMemoryFacts([]);
      } finally {
        setLoadingMemory(false);
      }
    };

    fetchMemory();
  }, [isOpen]);

  // What is genuinely installed, asked of the machine rather than assumed.
  // null means the answer has not come back yet, which is different from an
  // empty list and is shown differently.
  //
  // These must stay above the early return below. Putting them after it meant
  // three hooks ran when the modal was open and none when it was closed, and
  // React counts hooks: opening Settings threw "Rendered more hooks than
  // during the previous render" and took the whole app down with it.
  const [localModels, setLocalModels] = useState(null);
  const [localState, setLocalState] = useState(null);
  const [removingModel, setRemovingModel] = useState('');
  const removeDownloaded = async (m) => {
    if (!window.confirm(`Delete the downloaded files of ${m.name}? This cannot be undone.`)) return;
    setRemovingModel(m.id);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/models/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_id: m.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setLocalState((s) => ({ ...s, downloaded_models: (s?.downloaded_models || []).filter((x) => x.id !== m.id) }));
    } catch (err) {
      window.alert(`${m.name} was not removed: ${err.message}`);
    } finally {
      setRemovingModel('');
    }
  };
  /* Which cloud providers have a key saved.
   *
   * This panel calls itself "Local LLMs running on Ollama/vLLM & Cloud API
   * connectors" and listed neither the cloud side nor anything downloaded -
   * only what Ollama happened to be serving. Two models downloaded through
   * Model Hub and several configured providers were all absent, which reads
   * as the downloads having failed. Booleans only; no key material is sent. */
  const [cloudProviders, setCloudProviders] = useState(null);
  const [providerHealth, setProviderHealth] = useState(null);
  const [removingCloud, setRemovingCloud] = useState('');

  const removeLocalOllama = async (modelName) => {
    if (!window.confirm(`Permanently delete ${modelName} from this PC and remove it from SMARAN.AI?`)) return;
    setRemovingModel(modelName);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/ollama/installed?name=${encodeURIComponent(modelName)}`, {
        method: 'DELETE',
        headers: { ...companionHeaders() },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setLocalModels((prev) => (prev || []).filter((x) => x !== modelName));
      setLocalState((s) => (s ? {
        ...s,
        models: (s.models || []).filter((x) => x !== modelName),
        embedding_models: (s.embedding_models || []).filter((x) => x !== modelName),
      } : s));
      if (selectedModel === modelName) onModelChange?.('auto');
      window.dispatchEvent(new CustomEvent('smaran:models-changed'));
    } catch (err) {
      window.alert(`${modelName} was not deleted: ${err.message}`);
    } finally {
      setRemovingModel('');
    }
  };

  const removeCloudProvider = async (providerId) => {
    const cleanId = String(providerId || '').toLowerCase();
    if (!window.confirm(`Remove ${providerId} API key and hide it from Model Matrix?`)) return;
    setRemovingCloud(cleanId);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/save-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...companionHeaders() },
        body: JSON.stringify({ provider: cleanId, api_key: '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      for (const storeKey of ['sm_cloud_api_keys', 'sm_cloud_keys', 'sm_cloud_provider_models', 'sm_cloud_model_choice']) {
        try {
          const obj = JSON.parse(localStorage.getItem(storeKey) || '{}');
          if (obj && typeof obj === 'object' && cleanId in obj) {
            delete obj[cleanId];
            localStorage.setItem(storeKey, JSON.stringify(obj));
          }
        } catch {}
      }
      try {
        const picked = JSON.parse(localStorage.getItem('sm_cloud_selected_models') || '{}');
        if (picked?.provider === cleanId) localStorage.removeItem('sm_cloud_selected_models');
      } catch {}
      setCloudProviders((prev) => (prev || []).filter((x) => String(x).toLowerCase() !== cleanId));
      setProviderHealth((prev) => (prev || []).filter((x) => String(x.provider).toLowerCase() !== cleanId));
      window.dispatchEvent(new CustomEvent('smaran:models-changed'));
    } catch (err) {
      window.alert(`Could not remove ${providerId}: ${err.message}`);
    } finally {
      setRemovingCloud('');
    }
  };

  const refreshModelMatrix = useCallback(async (signalObj = { cancelled: false }) => {
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/provider-status`);
      const d = res.ok ? await res.json() : null;
      if (!signalObj.cancelled && d) setProviderHealth(d.providers || []);
    } catch {}
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/models/local-status`);
      const data = res.ok ? await res.json() : null;
      if (signalObj.cancelled) return;
      setLocalState(data);
      setLocalModels(Array.isArray(data?.models) ? data.models : []);
    } catch {
      if (!signalObj.cancelled) { setLocalModels([]); setLocalState({ detail: 'The local model server could not be reached.' }); }
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/cloud/keys-status`);
      const data = res.ok ? await res.json() : null;
      if (!signalObj.cancelled) setCloudProviders(data?.configured_providers || []);
    } catch {
      // A cloud list that cannot be fetched must not blank the local one.
      if (!signalObj.cancelled) setCloudProviders([]);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const state = { cancelled: false };
    refreshModelMatrix(state);
    const onModelsChanged = () => refreshModelMatrix(state);
    window.addEventListener('smaran:models-changed', onModelsChanged);
    return () => {
      state.cancelled = true;
      window.removeEventListener('smaran:models-changed', onModelsChanged);
    };
  }, [isOpen, refreshModelMatrix]);

  /* The avatar spells the person's initials, and it was reading only the
     workspace nickname - a field almost nobody filled in, and now not a
     field at all. With it empty the expression fell through to the literal
     word "You", so a signed-in Shashwat Mishra was greeted by a circle
     marked "Y", directly beside a card printing his real name and email. It
     looked like the app had mistaken who he was.

     Read the same identity the card does: the account name, then the local
     part of the email ("shashwat.mishra@..." -> SM). A nickname saved by an
     older build still leads, so nobody loses one they chose. Only a session
     with none of the three falls back, and then to a neutral dot rather than
     an initial belonging to nobody. */
  const initialsSource =
    (localStorage.getItem('sm_display_name') || '').trim()
    || (activeUser?.name || '').trim()
    || (activeUser?.email || '').split('@')[0].trim();

  const displayInitials = initialsSource
    .split(/[\s._-]+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0].toUpperCase()).join('') || '·';

  /* A picture the person chose beats the one the provider supplied, and an
     account made here has no provider picture at all. */
  const avatarInputRef = useRef(null);
  const [chosenAvatar, setChosenAvatar] = useState(() => avatarFor(activeUser));
  const [avatarError, setAvatarError] = useState('');
  useEffect(() => { setChosenAvatar(avatarFor(activeUser)); }, [activeUser]);

  const [hostLink, setHostLink] = useState(() => loadLink());
  const [pairedDevices, setPairedDevices] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [devicesError, setDevicesError] = useState('');
  const devicesRequest = useRef(null);

  useEffect(() => {
    const refreshLink = () => setHostLink(loadLink());
    if (isOpen && activeTab === 'connections') refreshLink();
    window.addEventListener('smaran:link-changed', refreshLink);
    return () => window.removeEventListener('smaran:link-changed', refreshLink);
  }, [isOpen, activeTab]);

  const unlinkThisPhone = async (targetDevId) => {
    const link = loadLink();
    const idToRemove = targetDevId || link?.deviceId;
    if (link?.url && idToRemove && link?.token) {
      try {
        await fetch(`${link.url}/api/companion/devices/${encodeURIComponent(idToRemove)}`, {
          method: 'DELETE',
          headers: { 'X-Companion-Token': link.token },
          signal: AbortSignal.timeout(2500),
        });
      } catch { /* offline PC must not stop phone unlink */ }
    }
    saveLink(null);
    setHostLink(null);
    setPairedDevices([]);
    setDevicesError('');
    window.dispatchEvent(new CustomEvent('smaran:link-changed', { detail: { link: null } }));
    window.location.replace(window.location.pathname || '/');
  };

  const fetchPairedDevices = useCallback(async () => {
    const currentLink = loadLink();
    setHostLink(currentLink);
    if (isNativeApp() && !currentLink?.url) {
      setPairedDevices([]);
      setLoadingDevices(false);
      setDevicesError('');
      return;
    }
    devicesRequest.current?.abort();
    const controller = new AbortController();
    devicesRequest.current = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setLoadingDevices(true);
    setDevicesError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/companion/devices`,
        { headers: companionHeaders(), signal: controller.signal });
      if (!res.ok) throw new Error(`Could not load linked devices (${res.status}).`);
      const data = await res.json();
      if (!Array.isArray(data.devices)) throw new Error('The device list was not returned.');
      if (devicesRequest.current === controller) setPairedDevices(data.devices);
    } catch {
      if (devicesRequest.current === controller) setDevicesError(controller.signal.aborted
        ? 'Connection timed out. Check that your paired PC is running, then refresh.'
        : 'Could not load linked devices. Check your connection and refresh.');
    } finally {
      clearTimeout(timeout);
      if (devicesRequest.current === controller) setLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === 'connections') {
      fetchPairedDevices();
    }
    return () => {
      const request = devicesRequest.current;
      devicesRequest.current = null;
      request?.abort();
    };
  }, [isOpen, activeTab, fetchPairedDevices]);

  /* A narrow window is not a phone.
   *
   * This asked only about width, so dragging the desktop window to half the
   * screen turned it into a phone: "Desktop Pets" became "Mobile Pets" and
   * Software Updates vanished from the list entirely, on the machine that is
   * the only one that can install an update.
   *
   * utils/device answers this properly and its comment already described this
   * exact case - small and driven by a mouse is a narrow window, small and
   * driven by a finger is a phone. It simply was not being used here.
   *
   * Re-asked on resize, so the tabs come back the moment the window widens
   * rather than on the next time something else happens to redraw. */
  const [isMobile, setIsMobile] = useState(() => isPhone());
  /* Tablets too, for the three screens that need a machine rather than a
     window: see isHandheld. */
  const [onHandheld, setOnHandheld] = useState(() => isHandheld());
  useEffect(() => {
    const recheck = () => { setIsMobile(isPhone()); setOnHandheld(isHandheld()); };
    window.addEventListener('resize', recheck);
    // Not only width: a tablet switching between a keyboard and a finger
    // changes the answer without changing a single pixel.
    const pointer = window.matchMedia?.('(pointer: coarse)');
    pointer?.addEventListener?.('change', recheck);
    return () => {
      window.removeEventListener('resize', recheck);
      pointer?.removeEventListener?.('change', recheck);
    };
  }, []);

  /* Something can still ask for a tab that no longer exists here - a saved
     initialTab, or a navigation from elsewhere. Without this the panel would
     open on a phone with nothing in it at all.

     Above the early return on purpose. Below it, this hook only ran while the
     panel was open, so the hook count changed between renders and React threw
     #310 - the whole app fell over to "Something went wrong" the moment you
     tapped Settings. */
  useEffect(() => {
    if (isMobile && ["updates", "shortcuts", "computer_use", "git"].includes(activeTab)) setActiveTab("general");
    if (onHandheld && ["gateway", "sandbox"].includes(activeTab)) setActiveTab("general");
  }, [isMobile, onHandheld, activeTab]);

  // Hooks MUST stay above the early return below so React's hook count
  // remains invariant whether the modal is open or closed.

  if (!isOpen) return null;

  // Handlers can stay below early return as they are not React hooks.
  const TABS = [
    // Settings Category
    { id: "general", label: "General & Theme", category: "Settings", icon: SlidersHorizontal },
    { id: "personalization", label: "Personalization", category: "Settings", icon: Sparkles },
    { id: "account", label: "Account & Profile", category: "Settings", icon: UserRound },
    { id: "appearance", label: "Appearance", category: "Settings", icon: Sun },
    { id: "voice", label: "Voice & Speech", category: "Settings", icon: Mic },
    ...(!isMobile ? [{ id: "computer_use", label: "Capabilities", category: "Settings", icon: Monitor }] : []),
    ...(!isMobile ? [{ id: "git", label: "SMARAN Code", category: "Settings", icon: GitBranch }] : []),
    ...(!isMobile ? [{ id: "cowork", label: "Cowork", category: "Settings", icon: Users }] : []),

    // Desktop app Category (Screenshot 3)
    ...(!isMobile ? [{ id: "desktop_general", label: "General (Desktop)", category: "Desktop app", icon: Laptop }] : []),
    ...(!isMobile ? [{ id: "shortcuts", label: "Shortcuts", category: "Desktop app", icon: Keyboard }] : []),
    ...(isMobile ? [] : [{ id: "models", label: "Model Matrix", category: "Desktop app", icon: Boxes }]),
    ...(!isMobile ? [{ id: "analytics", label: "System Performance", category: "Desktop app", icon: ChartNoAxesCombined }] : []),
    ...(isMobile ? [] : [{ id: "updates", label: "Software Updates", category: "Desktop app", icon: ArrowDownToLine }]),
    { id: "developer", label: "Developer", category: "Desktop app", icon: UserCheck },

    // Customize Category (Screenshot 4)
    ...(noBackend() ? [{ id: "provider", label: "AI Provider", category: "Customize", icon: Boxes }] : []),
    { id: "memory", label: "Memory", category: "Customize", icon: Brain },
    // Cron, the gateway and the sandbox all drive the machine running SMARAN
    // as a server. A phone or tablet is a client of that machine, so these
    // three opened there and did nothing at all; they are gone rather than
    // disabled, because a dead control is worse than an absent one.
    ...(onHandheld ? [] : [{ id: "gateway", label: "Integrations & Gateways", category: "Customize", icon: Globe }]),
    ...(onHandheld ? [] : [{ id: "sandbox", label: "Sandbox & Security", category: "Customize", icon: Lock }]),
    { id: "connections", label: "Connectors & Devices", category: "Customize", icon: Wifi },
    { id: "pets", label: isMobile ? "Mobile Pets" : "Desktop Pets", category: "Customize", icon: PawPrint },
  ];

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 sm:p-5 backdrop-blur-md animate-fadeIn" data-settings-modal>
      <div className="settings-modal-panel min-w-0 w-full max-w-4xl h-[88dvh] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col text-left transition-colors duration-200">

        {/* Modal Top Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-zinc-900/60 shrink-0">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-600/15 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-black text-zinc-900 dark:text-white">Settings & Preferences</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Manage appearance, AI models, memory, and devices</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="shrink-0 p-2 rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200 dark:hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Phone: one section picker. A strip of 15 tabs either ran off the
            right edge or, as a grid, cut a row in half and hid the open tab. */}
        {(() => {
          const current = TABS.find((t) => t.id === activeTab) || TABS[0];
          const CurrentIcon = current.icon;
          return (
            <div className="sm:hidden shrink-0 px-3 py-2.5 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/90 dark:bg-zinc-900/90">
              <label className="relative flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-2.5 text-white shadow-md shadow-indigo-600/25">
                <CurrentIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm font-black">{current.label}</span>
                <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                <select
                  aria-label="Settings section"
                  value={current.id}
                  onChange={(e) => setActiveTab(e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {['Settings', 'Desktop app', 'Customize'].map((cat) => {
                    const catTabs = TABS.filter((t) => t.category === cat);
                    return catTabs.length ? (
                      <optgroup key={cat} label={cat}>
                        {catTabs.map((tab) => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              </label>
            </div>
          );
        })()}

        {/* Modal Body with Left Navigation (Desktop) & Content Area */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Navigation (Desktop) matching Claude Desktop Screenshots */}
          <nav className="hidden sm:flex w-60 shrink-0 flex-col border-r border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-950 p-3 space-y-3 overflow-y-auto">
            {/* Search Input matching Screenshot */}
            <div className="relative mb-0.5">
              <input
                type="text"
                value={settingsSearch}
                onChange={(e) => setSettingsSearch(e.target.value)}
                placeholder="Search"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 outline-none focus:border-indigo-500"
              />
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2.5" />
            </div>

            {/* Categorized groups */}
            {['Settings', 'Desktop app', 'Customize'].map((cat) => {
              const catTabs = TABS.filter(
                (t) =>
                  t.category === cat &&
                  (!settingsSearch.trim() ||
                    t.label.toLowerCase().includes(settingsSearch.toLowerCase()) ||
                    t.id.toLowerCase().includes(settingsSearch.toLowerCase()))
              );
              if (!catTabs.length) return null;
              return (
                <div key={cat} className="space-y-0.5">
                  <p className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                    {cat}
                  </p>
                  {catTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-2.5 w-full rounded-xl px-3 py-2 text-xs font-bold transition text-left cursor-pointer ${
                          active
                            ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                            : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-900 hover:text-zinc-900 dark:hover:text-zinc-100"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Right Content Area */}
          <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-7 space-y-5 sm:space-y-6 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">

            {/* PREFERENCE TABS */}
            {activeTab === 'personalization' && <PersonalizationPreferences />}
            {activeTab === 'appearance' && <AppearancePreferences />}
            {activeTab === 'voice' && <VoicePreferences />}
            {activeTab === 'computer_use' && <ComputerUsePreferences />}
            {activeTab === 'shortcuts' && !isMobile && <ShortcutsPreferences />}
            {activeTab === 'git' && (<div className="space-y-10"><GitPreferences /><AgentSafetySettings /></div>)}
            {activeTab === 'cowork' && <CoworkPreferences />}
            {activeTab === 'desktop_general' && <DesktopGeneralPreferences />}
            {activeTab === 'memory' && <MemoryPreferences />}
            {activeTab === 'gateway' && !onHandheld && <GatewayPreferences />}
            {activeTab === 'sandbox' && !onHandheld && <SandboxPreferences />}
            {activeTab === "general" && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-indigo-500" /> Appearance & Theme
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Customize color themes and interface layout.
                  </p>
                </div>

                {/* Theme Selector Pill Grid */}
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-3">
                  <span className="block text-xs font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    Interface Theme Mode
                  </span>
                  {/* One column on a phone. Three of these in 375px gave each
                      about a hundred pixels, which broke "Sleek obsidian
                      palette" into four stacked words. */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { id: "dark", label: "Dark Mode", icon: Moon, desc: "Sleek obsidian palette" },
                      { id: "light", label: "Light Mode", icon: Sun, desc: "Crisp bright palette" },
                      { id: "system", label: "System", icon: Laptop, desc: "Follows your device theme" },
                    ].map((mode) => {
                      const Icon = mode.icon;
                      const isCurrent = theme === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setTheme(mode.id)}
                          className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between ${
                            isCurrent
                              ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 shadow-sm"
                              : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <Icon className="w-4 h-4" />
                            {isCurrent && <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500" />}
                          </div>
                          <div className="mt-3">
                            <span className="block text-xs font-extrabold">{mode.label}</span>
                            <span className="block text-[10px] text-zinc-400">{mode.desc}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Active AI Model Selection */}
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-3">
                  <span className="block text-xs font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    Default LLM Model Engine
                  </span>
                  <select
                    value={selectedModel}
                    onChange={(e) => onModelChange?.(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 text-xs font-bold text-zinc-900 dark:text-white outline-none focus:border-indigo-500"
                  >
                    {/* A select cannot wrap, so a long option is simply cut
                        off mid-word on a phone. The short form says the same
                        thing; the paragraph under the control explains it. */}
                    <option value="auto">{isMobile ? "Auto (smart routing)" : "Auto (Smart Routing - Fastest available)"}</option>
                    {/* These were three fixed names - deepseek-coder:6.7b,
                        llama3.2:3b, qwen2.5-coder:7b - offered whether or not
                        they were installed. Picking one you did not have was
                        a request that could only fail. The list is now what is
                        actually on the machine, and stays empty on a phone,
                        which cannot run any of them. */}
                    {!isMobile && (localModels || [])
                      .filter((m) => !/embed/i.test(m))
                      .map((m) => <option key={m} value={m}>{m} (local)</option>)}
                  </select>
                  {isMobile && (
                    <p className="mt-1.5 text-[10px] text-zinc-500">
                      Auto routes to the cloud models you have keys for, or to your
                      paired computer. To answer with no internet, download a model
                      under AI Provider → On this phone (offline).
                    </p>
                  )}
                </div>

                {/* Workspace Layout Positions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {!isMobile && <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-2">
                    <span className="block text-xs font-black text-zinc-900 dark:text-white">Sidebar Position</span>
                    <select
                      value={sidebarPosition}
                      onChange={(e) => onSidebarPositionChange?.(e.target.value)}
                      className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-900 dark:text-white outline-none"
                    >
                      <option value="left">Left Rail (Standard)</option>
                      <option value="right">Right Rail</option>
                    </select>
                  </div>}

                  {!isMobile && <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-2">
                    <span className="block text-xs font-black text-zinc-900 dark:text-white">Hardware Performance Panel</span>
                    <select
                      value={performancePosition}
                      onChange={(e) => onPerformancePositionChange?.(e.target.value)}
                      className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-900 dark:text-white outline-none"
                    >
                      <option value="right">Right Panel (Visible)</option>
                      <option value="left">Left Panel</option>
                      <option value="hidden">Hidden</option>
                    </select>
                  </div>}
                </div>

                {/* SCREEN LOCK.
                    The lock and its endpoints have existed all along; the only
                    place to set a PIN was inside the sign-up flow, which anyone
                    already signed in never sees again. */}
                {!noBackend() && lockState && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <Lock className={`w-5 h-5 ${lockState.enabled ? "text-emerald-500" : "text-zinc-500"}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-black text-zinc-900 dark:text-white">Screen lock</p>
                        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          {lockState.enabled
                            ? "A PIN is asked for every time the app starts."
                            : `Ask for a PIN when the app starts. ${lockState.min_length}–${lockState.max_length} digits.`}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {lockState.enabled && (
                        <input
                          type="password"
                          inputMode="numeric"
                          value={lockCurrentPin}
                          onChange={(e) => setLockCurrentPin(e.target.value.replace(/\D/g, ""))}
                          placeholder="Current PIN"
                          className="w-32 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                        />
                      )}
                      <input
                        type="password"
                        inputMode="numeric"
                        value={lockPin}
                        onChange={(e) => setLockPin(e.target.value.replace(/\D/g, ""))}
                        placeholder={lockState.enabled ? "New PIN" : "Choose a PIN"}
                        className="w-32 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        disabled={lockBusy || lockPin.length < (lockState.min_length || 4)}
                        onClick={() => callLock("set",
                          { pin: lockPin, current_pin: lockState.enabled ? lockCurrentPin : undefined },
                          "Saved.")}
                        className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {lockState.enabled ? "Change PIN" : "Turn on"}
                      </button>
                      {lockState.enabled && (
                        <button
                          type="button"
                          disabled={lockBusy || lockCurrentPin.length < (lockState.min_length || 4)}
                          onClick={() => callLock("disable", { pin: lockCurrentPin }, "Screen lock is off.")}
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-bold disabled:opacity-40"
                        >
                          Turn off
                        </button>
                      )}
                    </div>

                    {lockNote && (
                      <p className="mt-2.5 text-[11px] font-bold text-indigo-500 dark:text-indigo-400">{lockNote}</p>
                    )}

                    {/* What a PIN does and does not do. It keeps someone out of
                        the interface; it does not encrypt anything on the disk. */}
                    <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
                      This locks the app, not the files. Your chats and documents sit on
                      this machine exactly as before, and anyone who can read its storage
                      can read them whether or not a PIN is set.
                    </p>
                  </div>
                )}
                {/* SPEECH ON THE GRAPHICS CARD.
                    Built, endpoints mounted, and unreachable: nothing in the
                    interface called them, so the only way to switch the card
                    on was to run pip by hand.

                    The libraries are not shipped with the app deliberately -
                    they are larger than everything else in it put together -
                    so this is a choice, made here, with both numbers said
                    before anything is downloaded. */}
                {!noBackend() && gpu && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <Cpu className={`w-5 h-5 ${gpu.in_use ? "text-emerald-500" : "text-zinc-500"}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-black text-zinc-900 dark:text-white">Speech on the graphics card</p>
                        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{gpu.detail}</p>
                      </div>

                      {/* Offered only when it would change something. A machine
                          with no NVIDIA card, or one already using it, gets the
                          sentence above and no button to press. */}
                      {gpu.has_card && !gpu.in_use && (!gpu.installed || gpu.status === "failed") && gpu.status !== "installing" && (
                        <button
                          onClick={installGpu}
                          disabled={gpuBusy}
                          className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white hover:bg-indigo-500 disabled:opacity-40 transition"
                        >
                          {gpuBusy ? "Starting…" : gpu.status === "failed" ? `Retry Install (${gpu.approx_mb} MB)` : `Install (${gpu.approx_mb} MB)`}
                        </button>
                      )}
                    </div>

                    {/* Both numbers, before anything starts. The download and
                        what it leaves on the disk are not the same figure, and
                        the second is the one somebody with a full drive needs. */}
                    {gpu.has_card && !gpu.in_use && (!gpu.installed || gpu.status === "failed") && gpu.status !== "installing" && (
                      <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
                        Downloads about {gpu.approx_mb} MB and uses about
                        {" "}{(gpu.approx_disk_mb / 1000).toFixed(1)} GB on disk. Speech works
                        without it, on the processor, just more slowly.
                      </p>
                    )}

                    {gpu.status === "installing" && (
                      <div className="mt-3">
                        <p className="text-[11px] font-bold text-indigo-500 dark:text-indigo-400">
                          Downloading. This takes a few minutes; you can close Settings.
                        </p>
                        {/* pip's own words. A progress bar here would be invented:
                            pip reports lines, not a percentage. */}
                        {gpu.lines?.length > 0 && (
                          <pre className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-xl bg-zinc-100 dark:bg-zinc-950 p-2.5 text-[10px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                            {gpu.lines.join("\n")}
                          </pre>
                        )}
                      </div>
                    )}

                    {gpu.status === "done" && !gpu.in_use && (
                      <p className="mt-2.5 text-[11px] leading-relaxed text-emerald-600 dark:text-emerald-400">
                        Installed. Restart SMARAN.AI to use the card &mdash; Windows decides
                        where to look for these libraries when the program starts, so a
                        running one cannot pick them up.
                      </p>
                    )}

                    {gpu.status === "failed" && (
                      <p className="mt-2.5 whitespace-pre-wrap text-[11px] leading-relaxed text-rose-500">
                        {gpu.error || "The install did not finish."}
                      </p>
                    )}
                  </div>
                )}

                <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  <span className="block text-xs font-black text-zinc-900 dark:text-white">Display Language</span>
                  <select
                    defaultValue={localStorage.getItem('sm_display_language') || 'English'}
                    onChange={(e) => {
                      const lang = e.target.value;
                      localStorage.setItem('sm_display_language', lang);
                      fetchWithAuth(`${API_BASE}/api/personalization`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ display_language: lang }),
                      }).catch(() => {});
                    }}
                    className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-900 dark:text-white outline-none"
                  >
                    {['English', 'Hindi', 'Hinglish', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi', 'Spanish', 'French', 'German', 'Japanese'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* AI PROVIDER — the phone's own model, with no computer involved */}
            {activeTab === "provider" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-black text-zinc-900 dark:text-white">Where the model runs</h3>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    This phone talks to the provider directly. Your key is kept on this
                    device and sent to the provider you pick and nowhere else — there is no
                    server of ours in between. Several have a free tier.
                  </p>
                </div>

                {standalone.PROVIDERS.filter((p) => !p.noKey || isNativeApp()).map((p) => {
                  const saved = Boolean(directKeys[p.id]);
                  const chosen = directProvider === p.id;
                  const pHealth = standalone.getPhoneProviderHealth()?.[p.id];
                  return (
                    <div
                      key={p.id}
                      className={`rounded-2xl border p-3.5 transition ${
                        chosen
                          ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40"
                          : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={Boolean(p.unavailable)}
                        onClick={() => !p.unavailable && selectDirectProvider(p.id)}
                        className={`w-full text-left ${p.unavailable ? "opacity-60 cursor-default" : ""}`}
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-black text-zinc-900 dark:text-white">{p.label}</span>
                          {p.noKey && (
                            <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Free forever · Offline</span>
                          )}
                          {p.free && !p.noKey && (
                            <span className="rounded-full bg-violet-100 dark:bg-violet-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300">Free tier · No card</span>
                          )}
                          {saved && (
                            <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Key saved</span>
                          )}
                          {pHealth?.state && (
                            <span className="rounded-full bg-rose-100 dark:bg-rose-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                              {pHealth.state === 'no_credit' ? 'No credit' : pHealth.state === 'quota_used' ? 'Quota reached' : 'Key refused'}
                            </span>
                          )}
                          {chosen && <span className="ml-auto text-indigo-500">✓</span>}
                        </span>
                        <span className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">
                          {pHealth?.detail || p.unavailable || p.hint}
                        </span>
                      </button>
                      {pHealth?.state && p.billingUrl && (
                        <a
                          href={p.billingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1.5 inline-block text-[11px] font-bold text-rose-600 dark:text-rose-400 underline"
                        >
                          {pHealth.state === 'no_credit' ? 'Add credits on provider site ↗' : 'Check quota / plan ↗'}
                        </a>
                      )}

                      {p.noKey && <PhoneModelsPanel onChosen={(id) => setDirectProvider(id)} />}
                      <div className={`mt-2.5 flex flex-wrap items-center gap-2 ${p.unavailable || p.noKey ? "hidden" : ""}`}>
                        {/* The box only exists when there is a key to enter.
                            Once one is saved there is nothing to type, and a
                            field sitting under a KEY SAVED badge reads as the
                            save not having taken. Replacing one is rare, so
                            it asks first. */}
                        {(!saved || replacingKey[p.id]) ? (
                          <>
                            <input
                              type="password"
                              value={directDrafts[p.id] || ""}
                              onChange={(e) => setDirectDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                              placeholder="Paste your API key"
                              className="min-w-0 flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                saveDirectKey(p.id);
                                setReplacingKey((r) => ({ ...r, [p.id]: false }));
                              }}
                              className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
                            >
                              Save
                            </button>
                            {replacingKey[p.id] && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplacingKey((r) => ({ ...r, [p.id]: false }));
                                  setDirectDrafts((d) => ({ ...d, [p.id]: "" }));
                                }}
                                className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-bold"
                              >
                                Cancel
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReplacingKey((r) => ({ ...r, [p.id]: true }))}
                            className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-bold"
                          >
                            Replace key
                          </button>
                        )}
                        {saved && (
                          <button
                            type="button"
                            onClick={() => saveDirectKey(p.id, "")}
                            className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-bold"
                          >
                            Remove
                          </button>
                        )}
                        <a
                          href={p.keyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-bold text-indigo-600 dark:text-indigo-400 underline"
                        >
                          Get key
                        </a>
                      </div>
                    </div>
                  );
                })}

                <div>
                  <h3 className="text-base font-black text-zinc-900 dark:text-white">Model</h3>
                  <p className="mt-1 mb-2 text-xs text-zinc-500 dark:text-zinc-400">
                    Asked for from the provider, so this is what your key can actually run.
                  </p>

                  {directModelError && (
                    <p className="mb-2 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      {directModelError}
                    </p>
                  )}

                  {directModelsLoading && (
                    <p className="text-xs text-zinc-500">Asking the provider what it has…</p>
                  )}

                  {!directModelsLoading && directModels.length > 0 && (
                    <div className="max-h-72 overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800">
                      {directModels.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => { standalone.setModel(m.id); setDirectModel(m.id); }}
                          className={`w-full px-3 py-2.5 text-left text-xs flex items-center gap-2 ${
                            directModel === m.id
                              ? "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold"
                              : "text-zinc-700 dark:text-zinc-300"
                          }`}
                        >
                          <span className="flex-1 break-all">{m.id}</span>
                          {m.free && <span className="text-[10px] font-bold uppercase text-violet-500">free</span>}
                          {directModel === m.id && <span>✓</span>}
                        </button>
                      ))}
                    </div>
                  )}

                  <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                    Chosen: <strong>{directModel || "nothing yet"}</strong>
                  </p>
                </div>

                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Documents, models running on your own hardware, and controlling a computer
                  do need one — pair it under Device Connections. Everything else works here.
                </p>
              </div>
            )}

            {/* 2. ACCOUNT & PROFILE TAB */}
            {activeTab === "account" && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                    <UserRound className="w-5 h-5 text-indigo-500" /> Account & Developer Profile
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    User identity, authentication gate, and session management.
                  </p>
                </div>

                {/* Authenticated Account Profile Card */}
                <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {/* The picture is the button. A separate "change avatar"
                        control beside it would be a second thing doing one
                        job, and the picture is what people aim at anyway. */}
                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        title="Choose a profile picture"
                        aria-label="Choose a profile picture"
                        className="group relative block w-14 h-14 rounded-2xl overflow-hidden ring-2 ring-indigo-500/30 transition hover:ring-indigo-400/70 focus:outline-none focus-visible:ring-indigo-400"
                      >
                        {chosenAvatar ? (
                          <img
                            src={chosenAvatar}
                            alt="Profile"
                            /* A provider picture is a URL on somebody else's
                               server: it needs the network, and it can stop
                               resolving. When it does, fall back to the
                               initials rather than leave a broken-image icon
                               where the face should be. */
                            onError={() => setChosenAvatar(loadAvatar())}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-gradient-to-tr from-indigo-600 via-purple-600 to-pink-500 text-lg font-black text-white">
                            {displayInitials}
                          </span>
                        )}
                        <span className="absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white opacity-0 transition group-hover:opacity-100">
                          Change
                        </span>
                      </button>
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (event) => {
                          const file = event.target.files?.[0];
                          // Cleared immediately so choosing the same file
                          // twice in a row still fires a change event.
                          event.target.value = '';
                          if (!file) return;
                          setAvatarError('');
                          try {
                            setChosenAvatar(await setAvatarFromFile(file));
                          } catch (err) {
                            setAvatarError(err.message);
                          }
                        }}
                      />
                      {loadAvatar() && (
                        <button
                          type="button"
                          onClick={() => { clearAvatar(); setChosenAvatar(activeUser?.avatar || null); setAvatarError(''); }}
                          className="mt-1 w-14 text-[10px] font-semibold text-zinc-500 underline hover:text-zinc-800 dark:hover:text-zinc-200"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* "SMARAN User" was printed whenever the session
                            carried no name - which is also exactly when it
                            carries no email - so a session the app could say
                            nothing true about was shown as a confidently
                            named, green-ticked account. Better to name the
                            thing that is actually known: the address, or the
                            nickname, and otherwise say plainly that this
                            session has no profile attached. */}
                        <span className="text-sm font-extrabold text-zinc-900 dark:text-white truncate">
                          {activeUser?.name
                            || initialsSource
                            || activeUser?.email
                            || "Session without a profile"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Authenticated
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {/* "Signed in locally" read as a statement about where
                            the account lives. It was only ever shown when the
                            email was missing, so it described a gap as though
                            it were a feature. */}
                        {activeUser?.email || "No email address on this session — sign out and back in to attach one"}
                      </p>
                      {avatarError && (
                        <p role="alert" className="mt-1 text-xs text-red-500 dark:text-red-400">{avatarError}</p>
                      )}
                      <div className="mt-1 flex items-center gap-2">
                        {/* Names what actually vouched for this session:
                            Google, or an account held on this machine. */}
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                          {activeUser?.provider === 'google' && (
                            <svg className="h-3 w-3" viewBox="0 0 48 48" aria-hidden="true">
                              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                            </svg>
                          )}
                          <span>
                            {activeUser?.provider === 'google' ? 'Google Account'
                              : activeUser?.provider === 'password' ? 'SMARAN.AI Account'
                              : 'Signed in'}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSignOutClick}
                    className="flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-500/20 transition-all shrink-0 active:scale-95"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
                  </button>
                </div>

                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
                  {!deleteOpen ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-900 dark:text-white">Delete account</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          Removes this account with its chats, documents and memory. It cannot be undone.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setDeleteOpen(true); setDeleteWord(''); setDeleteError(''); }}
                        className="shrink-0 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:border-red-500/50 hover:text-red-600 transition-all"
                      >
                        Delete account…
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm font-bold text-red-600 dark:text-red-400">Delete this account for good?</p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        Your chats, documents, memory and account-scoped saved work are deleted from
                        {isNativeApp() && !loadLink()?.url ? ' this phone' : ' this computer'}.
                        Device-wide image/video libraries, exported copies, and data sent to a cloud provider are managed separately. Type <b>DELETE</b> to confirm.
                      </p>
                      <input
                        value={deleteWord}
                        onChange={(event) => setDeleteWord(event.target.value)}
                        placeholder="DELETE"
                        autoComplete="off"
                        aria-label="Type DELETE to confirm"
                        className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
                      />
                      {deleteError && <p className="text-xs text-red-600 dark:text-red-400">{deleteError}</p>}
                      <div className="flex gap-2 justify-end">
                        <button type="button" onClick={() => setDeleteOpen(false)}
                          className="rounded-xl px-3.5 py-2 text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900">
                          Cancel
                        </button>
                        <button type="button" onClick={handleDeleteAccount}
                          disabled={deleting || deleteWord.trim().toUpperCase() !== 'DELETE'}
                          className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40">
                          {deleting ? 'Deleting…' : 'Delete account'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Four blocks used to sit here and are deliberately gone.
                    Two of them were not settings at all: "Workspace Storage
                    Engine — Encrypted Local" and "Zero Telemetry Leak —
                    Active (100% Private)" were fixed strings that never
                    changed, never reflected anything measured, and could not
                    be acted on. They are claims about the product, and a
                    settings screen is not where a product argues for itself.

                    "Workspace Nickname" was a second place to say who you
                    are. The card above now shows the real name and email off
                    the signed-in account, and the sidebar already falls back
                    to that same account when no nickname is set, so the field
                    only created two answers to one question. An existing
                    nickname in localStorage is still honoured everywhere it
                    was before; there is simply no longer a second control
                    competing with the account for the same job.

                    "Danger Zone" held Permanently Delete Account. On a phone
                    it was a destructive, irreversible button two taps from a
                    screen people open to change the theme. Removing it does
                    remove the in-app route to deleting an account -
                    DELETE /api/auth/account still exists and is unchanged. */}

                {/* The SMTP card went with the feature it existed for: it
                    configured delivery of a "Forgot password" code by email.
                    Forgetting a password is recoverable again, but without
                    any mail - your security questions, or a
                    Google sign-in on the same address. Neither needs a mail
                    server to be reachable, which is the point on a
                    local-first install. */}
              </div>
            )}

            {/* 3. MODEL MATRIX TAB */}
            {activeTab === "models" && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                      <Boxes className="w-5 h-5 text-indigo-500" /> AI Model Catalog & Matrix
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Local LLMs running on Ollama/vLLM & Cloud API connectors.
                    </p>
                  </div>
                  {onOpenModels && (
                    <button
                      onClick={() => { onClose?.(); onOpenModels(); }}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-md flex items-center gap-1.5"
                    >
                      <Boxes className="w-3.5 h-3.5" />
                      <span>Open Full Model Matrix</span>
                    </button>
                  )}
                </div>

                {/* This list used to be five hardcoded rows. It reported
                    DeepSeek Coder 6.7B, Llama 3.2 3B and Qwen 2.5 Coder 7B as
                    "Installed" with 42ms, 18ms and 45ms beside them, and two
                    cloud models as "Connected" at 120ms and 85ms - on any
                    machine, including a phone that cannot hold a 4.8 GB model
                    and had none of them. Nothing was installed, nothing was
                    connected and nothing was timed. It now shows what
                    /api/models/local-status actually reports. */}
                <div className="space-y-2.5">
                  {localModels === null && (
                    <p className="text-[11px] text-zinc-500">Checking which models are on this machine…</p>
                  )}
                  {localModels?.length === 0 && (
                    <p className="text-[11px] text-zinc-500">
                      {localState?.detail || 'No local models are installed.'}
                      {localState?.fix ? ` ${localState.fix}` : ''}
                    </p>
                  )}
                  {(localModels || []).filter((m) => !/embed/i.test(m)).map((m) => {
                    const isSelected = selectedModel === m;
                    return (
                      <div key={m} className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'border-emerald-500/60 bg-emerald-500/10 shadow-sm ring-1 ring-emerald-500/30'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60'
                      }`}>
                        <div className="min-w-0 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="block text-xs font-extrabold text-zinc-900 dark:text-white truncate">{m}</span>
                            {isSelected && (
                              <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500 text-white dark:bg-emerald-600 shrink-0">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <span className="block text-[10px] text-zinc-500">Local · served by Ollama</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            Installed
                          </span>
                          {!isSelected ? (
                            <button
                              type="button"
                              onClick={() => {
                                onModelChange?.(m);
                                onClose?.();
                              }}
                              className="px-3 py-1 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition shadow-xs cursor-pointer"
                            >
                              Use in chat
                            </button>
                          ) : (
                            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              ✓ In use
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={removingModel === m}
                            onClick={() => removeLocalOllama(m)}
                            title={`Delete ${m} permanently`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg border border-rose-500/35 text-rose-500 hover:bg-rose-500/15 disabled:opacity-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{removingModel === m ? 'Deleting…' : 'Delete'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Embedding models (e.g. nomic-embed-text) used for vector memory & search */}
                  {((localState?.embedding_models && localState.embedding_models.length > 0)
                    ? localState.embedding_models
                    : (localModels || []).filter((m) => /embed/i.test(m))
                  ).map((m) => (
                    <div key={m} className="flex items-center justify-between p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
                      <div className="min-w-0 pr-3">
                        <span className="block text-xs font-extrabold text-zinc-900 dark:text-white truncate">{m}</span>
                        <span className="block text-[10px] text-zinc-500">
                          Local vector model · used for memory search & documents
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-zinc-500/15 text-zinc-600 dark:text-zinc-400">
                          Embedding only
                        </span>
                        <button
                          type="button"
                          disabled={removingModel === m}
                          onClick={() => removeLocalOllama(m)}
                          title={`Delete ${m} permanently`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg border border-rose-500/35 text-rose-500 hover:bg-rose-500/15 disabled:opacity-50 transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{removingModel === m ? 'Deleting…' : 'Delete'}</span>
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Weights downloaded through Model Hub. */}
                  {(localState?.downloaded_models || []).map((m) => {
                    const modelKey = m.id || m.name;
                    const isSelected = selectedModel === modelKey || selectedModel === m.name;
                    return (
                      <div key={m.id} className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'border-emerald-500/60 bg-emerald-500/10 shadow-sm ring-1 ring-emerald-500/30'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60'
                      }`}>
                        <div className="min-w-0 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="block text-xs font-extrabold text-zinc-900 dark:text-white truncate">{m.name}</span>
                            {isSelected && (
                              <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500 text-white dark:bg-emerald-600 shrink-0">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <span className="block text-[10px] text-zinc-500">
                            Downloaded{m.publisher ? ` · ${m.publisher}` : ''} · cannot answer here: it needs the vLLM engine, which does not run on Windows. Remove it to free the space.
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400">
                            Downloaded
                          </span>
                          {/* The SMARAN catalogue that downloaded these is gone, and with it
                              the only Delete button: they would have stayed on disk. */}
                          <button type="button" disabled={removingModel === m.id}
                                  onClick={() => removeDownloaded(m)}
                                  className="text-xs font-bold px-2 py-0.5 rounded-md border border-rose-500/40 text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400">
                            {removingModel === m.id ? 'Removing…' : 'Remove'}
                          </button>
                          {/* Nothing serves these weights right now, so there is nothing to
                              choose: "Use in chat" sent the chat to a model no
                              engine was running. */}
                        </div>
                      </div>
                    );
                  })}

                  {/* On disk but unreadable. Saying nothing left gigabytes
                      invisible with no explanation of why the model could not
                      be chosen. */}
                  {(localState?.unreadable_models || []).map((m) => (
                    <div key={m.id} className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="block text-xs font-extrabold text-zinc-900 dark:text-white truncate">{m.name}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                          Needs re-download
                        </span>
                      </div>
                      <span className="block mt-1 text-[10px] text-amber-600/90 dark:text-amber-400/80">
                        {(m.bytes_on_disk / 1e9).toFixed(1)} GB on disk, but this machine cannot read it.
                        Delete it in Model Hub and download again.
                      </span>
                    </div>
                  ))}

                  {/* Each provider as it has actually behaved on this computer
                      (/api/cloud/provider-status). It used to print "API key
                      active & ready" for any saved key - including accounts
                      with no credit - over a fixed list of models the
                      providers retired, whose "Use" buttons picked a name
                      with no provider and broke routing. Models are chosen in
                      the Model Matrix, from each provider's live list. */}
                  {(cloudProviders || []).map((p) => {
                    const health = (providerHealth || []).find((h) => h.provider === String(p).toLowerCase());
                    const effectiveState = health?.media_state || health?.state;
                    const tone = {
                      working: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                      no_credit: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
                      quota_used: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                      refused: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
                      failing: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                    }[effectiveState] || 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300';
                    const label = {
                      working: 'Working', no_credit: 'No credit', quota_used: 'Quota used', refused: 'Key refused', failing: 'Not answering', unused: 'Not used yet',
                    }[effectiveState] || 'Checking…';
                    const needsAttention = effectiveState === 'no_credit' || effectiveState === 'quota_used' || effectiveState === 'refused';
                    return (
                      <div key={p} className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-extrabold text-zinc-900 dark:text-white truncate capitalize">{p}</span>
                              {health?.free_tier && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300">Free tier · No card</span>}
                            </div>
                            <span className="block text-[10px] text-zinc-500 mt-0.5">Cloud provider · {health?.media_detail || health?.words || 'key saved'}</span>
                            {needsAttention && health?.billing_url && (
                              <a href={health.billing_url} target="_blank" rel="noopener noreferrer"
                                 className="mt-1 inline-block text-[10px] font-bold text-indigo-500 underline">
                                {effectiveState === 'no_credit' ? 'Add credits on provider site ↗' : 'Check usage / quota ↗'}
                              </a>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${tone}`}>{label}</span>
                            <button
                              type="button"
                              disabled={removingCloud === String(p).toLowerCase()}
                              onClick={() => removeCloudProvider(p)}
                              title={`Remove ${p} API key`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg border border-rose-500/35 text-rose-500 hover:bg-rose-500/15 disabled:opacity-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{removingCloud === String(p).toLowerCase() ? 'Removing…' : 'Remove'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 4. ANALYTICS & TELEMETRY TAB */}
            {activeTab === "analytics" && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                      <ChartNoAxesCombined className="w-5 h-5 text-indigo-500" /> System Telemetry & Performance
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Live hardware resource utilization and inference speed.
                    </p>
                  </div>
                  {onOpenAnalytics && (
                    <button
                      onClick={() => { onClose?.(); onOpenAnalytics(); }}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-md flex items-center gap-1.5"
                    >
                      <ChartNoAxesCombined className="w-3.5 h-3.5" />
                      <span>Open Deep Analytics</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
                    <span className="text-[11px] font-bold text-zinc-500">GPU VRAM</span>
                    <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">
                      {deviceSpecs.gpu_vram_used ?? 'Not reported'} / {deviceSpecs.gpu_vram_total ?? 'Not reported'} GB
                    </div>
                    <ResourceBar
                      percent={usagePercent(deviceSpecs.gpu_vram_used, deviceSpecs.gpu_vram_total)}
                      colour="bg-indigo-500"
                      label="GPU VRAM"
                    />
                  </div>

                  <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
                    <span className="text-[11px] font-bold text-zinc-500">System RAM</span>
                    <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">
                      {deviceSpecs.memory_used_gb ?? 'Not reported'} / {deviceSpecs.memory_total_gb ?? 'Not reported'} GB
                    </div>
                    <ResourceBar
                      percent={usagePercent(deviceSpecs.memory_used_gb, deviceSpecs.memory_total_gb)}
                      colour="bg-pink-500"
                      label="System RAM"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-zinc-200 dark:border-zinc-800">
                    <span className="text-zinc-500">GPU Device:</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">{deviceSpecs.gpu_name}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-zinc-200 dark:border-zinc-800">
                    <span className="text-zinc-500">Operating System:</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">{deviceSpecs.client_os}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-zinc-500">CPU Architecture:</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">{deviceSpecs.cpu_name} ({deviceSpecs.cpu_threads} Threads)</span>
                  </div>
                </div>
              </div>
            )}

            {/* 6. CONNECTIONS & NETWORK */}
            {activeTab === "connections" && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                      <Wifi className="w-5 h-5 shrink-0 text-indigo-500" /> {isNativeApp() ? 'Linked PC' : 'Local Network & Remote Pairing'}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {isNativeApp() ? 'Manage the PC linked to this phone. Keep the PC running and both devices on the same network.' : 'Connect your mobile phone or tablet to this workstation.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={fetchPairedDevices}
                    disabled={loadingDevices}
                    aria-label="Refresh linked devices"
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-70 disabled:cursor-wait transition cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingDevices ? 'animate-spin' : ''}`} />
                    <span>{loadingDevices ? 'Refreshing…' : 'Refresh'}</span>
                  </button>
                </div>

                <div className={`p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row items-start gap-3 sm:gap-4 ${
                  isNativeApp() && hostLink
                    ? 'border-emerald-500/40 bg-emerald-500/5'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60'
                }`}>
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                    isNativeApp() && hostLink ? 'bg-emerald-500/15 text-emerald-500' : 'bg-indigo-500/15 text-indigo-500'
                  }`}>
                    <Smartphone className="w-6 h-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-extrabold text-zinc-900 dark:text-white">
                        {isNativeApp()
                          ? (hostLink ? 'Linked to your PC' : 'Not linked to any PC')
                          : 'Pair New Companion Device'}
                      </h4>
                      {isNativeApp() && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          hostLink ? 'bg-emerald-500/15 text-emerald-500' : 'bg-zinc-500/15 text-zinc-400'
                        }`}>
                          {hostLink ? 'Linked' : 'Standalone'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                      {isNativeApp()
                        ? (hostLink
                          ? `Synced with ${hostLink.url?.match(/:(\d+)/) ? `SMARAN.AI:${hostLink.url.match(/:(\d+)/)[1]}` : 'your PC'}. Unlink to switch back to standalone phone mode.`
                          : 'Running standalone on this phone. Scan the pairing QR code shown on your PC to sync chats and control it from here.')
                        : 'Scan the local network QR code to control code generation, review diffs, and chat from your phone.'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={onOpenConnections}
                        className="w-full sm:w-auto px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold whitespace-normal hover:bg-indigo-500 shadow-md transition cursor-pointer"
                      >
                        {isNativeApp() ? (hostLink ? 'Manage PC Connection' : 'Link this phone to your PC') : 'Show Pairing QR Code'}
                      </button>
                      {isNativeApp() && hostLink && (
                        <button
                          type="button"
                          onClick={() => unlinkThisPhone(hostLink.deviceId)}
                          className="w-full sm:w-auto px-3 py-2 rounded-xl border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 text-xs font-bold transition cursor-pointer"
                        >
                          Unlink this PC
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Paired Devices List (hidden on unlinked phone so it never shows confusing PC empty-state) */}
                {(!isNativeApp() || hostLink) && (
                <div className="space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Paired Devices{loadingDevices || devicesError ? '' : ` (${pairedDevices.length})`}
                  </h4>

                  {loadingDevices && (
                    <div role="status" className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 flex items-center justify-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Checking linked devices…
                    </div>
                  )}

                  {!loadingDevices && devicesError && <p role="alert" className="rounded-xl border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-300">{devicesError}</p>}
                  {!loadingDevices && !devicesError && pairedDevices.length === 0 && (
                    <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 text-center space-y-1">
                      <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">No companion devices paired</p>
                      <p className="text-[11px] text-zinc-500">{isNativeApp() ? 'Tap “Open Device Connections” above to link this phone.' : 'Click “Show Pairing QR Code” above to link your phone.'}</p>
                    </div>
                  )}

                  <div className="space-y-2">
                    {pairedDevices.map((dev) => (
                      <div
                        key={dev.id}
                        className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-3 shadow-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                            <Smartphone className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                                {dev.name || 'Mobile Phone'}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  dev.online
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : 'bg-zinc-500/15 text-zinc-400'
                                }`}
                              >
                                {dev.online ? 'Online' : 'Offline'}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-zinc-400 block truncate">
                              ID: {dev.id} · Kind: {dev.kind || 'phone'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            if (isNativeApp() && hostLink && dev.id === hostLink.deviceId) {
                              await unlinkThisPhone(dev.id);
                              return;
                            }
                            try {
                              const res = await fetchWithAuth(`${API_BASE}/api/companion/devices/${dev.id}`,
                                { method: 'DELETE', headers: companionHeaders() });
                              if (res.ok) setPairedDevices((prev) => prev.filter((d) => d.id !== dev.id));
                            } catch (e) {
                              console.error(e);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl border border-rose-500/20 text-rose-500 hover:bg-rose-500/10 text-xs font-bold transition shrink-0 cursor-pointer"
                          title="Unlink device"
                        >
                          Unlink
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                )}
              </div>
            )}

            {/* 7. DESKTOP PETS TAB */}
            {activeTab === "pets" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                    <PawPrint className="w-5 h-5 text-indigo-500" /> {isMobile ? "Mobile AI Companion" : "Desktop AI Companion"}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Select your companion character, adjust animation and size.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 overflow-hidden">
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-extrabold text-zinc-900 dark:text-white">Show {isMobile ? "Mobile" : "Desktop"} Pet</span>
                    <span className="block text-[11px] text-zinc-500">A 3D companion in the corner that reacts to what the app is doing</span>
                  </div>
                  <button
                    onClick={() => {
                      const next = !petVisible;
                      setPetVisible(next);
                      localStorage.setItem("sm_pet_visible", String(next));
                      window.dispatchEvent(new CustomEvent("smaran:pet-change", { detail: { visible: next } }));
                    }}
                    className={`shrink-0 max-w-[42%] px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${
                      petVisible ? "bg-indigo-600 text-white" : "bg-zinc-300 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
                    }`}
                  >
                    {petVisible ? "Enabled" : "Disabled"}
                  </button>
                </div>

                {/* One column on a phone. Two gave each card about 160px, and
                    an avatar plus a name plus a description does not fit in
                    that - every description was cut mid-word. */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {Object.entries(PET_FORMS).map(([id, form]) => (
                    <button
                      key={id}
                      onClick={() => {
                        setPetType(id);
                        setPetVisible(true);
                        localStorage.setItem("sm_pet_type", id);
                        localStorage.setItem("sm_pet_visible", "true");
                        window.dispatchEvent(new CustomEvent("smaran:pet-change", { detail: { pet: id, visible: true } }));
                      }}
                      className={`p-3 rounded-2xl border text-left transition flex items-center gap-3 ${
                        petType === id
                          ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 shadow-sm"
                          : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300"
                      }`}
                    >
                      <PetAvatar pet={id} size={36} />
                      <div className="min-w-0 flex-1">
                        <span className="block text-xs font-black truncate">{form.name}</span>
                        <span className="block text-[10px] text-zinc-400 truncate">{form.description}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 8. SOFTWARE UPDATES TAB */}
            {activeTab === "updates" && !isMobile && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                    <ArrowDownToLine className="w-5 h-5 text-red-500" /> Software Updates & Downloads
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Check for the latest updates and download official builds for PC, Mobile, and CLI.
                  </p>
                </div>

                {/* Status Hero Card */}
                <div className="p-5 rounded-3xl border border-red-500/30 bg-gradient-to-br from-red-500/5 via-zinc-50 to-zinc-100 dark:from-red-500/10 dark:via-zinc-900/60 dark:to-zinc-950 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-red-600/15 border border-red-500/40 text-red-500 flex items-center justify-center shrink-0">
                      <Sparkles className="w-6 h-6 animate-pulse" />
                    </div>
                    {/* min-w-0, so this block can be squeezed.
                        A flex item defaults to min-width:auto, which means it will not
                        shrink below its own min-content - and the badge inside is
                        whitespace-nowrap, so "UPDATE V2.10.15 AVAILABLE" counts as one
                        unbreakable box. Without this the block can refuse to give way
                        and push the buttons past the card edge, which is the shape of
                        what was reported. */}
                    <div className="min-w-0">
                      {/* flex-wrap and a badge that will not break.
                          "UPDATE V2.10.12 AVAILABLE" was wrapping onto two
                          lines inside its pill, which grew the pill until it
                          touched the card's border. The name gives way first;
                          the badge keeps its shape. */}
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-sm font-black text-zinc-900 dark:text-white truncate">
                          SMARAN.AI v{updateInfo?.current_version || APP_VERSION}
                        </span>
                        {/* "Up to Date" used to show whenever no update had
                            been found - which includes never having looked.
                            On a phone with no computer linked nothing can be
                            checked at all, and the badge claimed the newest
                            version anyway, directly above a line saying it
                            could not know. A claim needs an answer behind it. */}
                        <span className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          updateInfo?.update_available
                            ? "bg-red-500/20 text-red-500 border border-red-500/30"
                            : updateInfo
                              ? "bg-emerald-500/20 text-emerald-500 border border-emerald-500/30"
                              : "bg-zinc-500/20 text-zinc-500 border border-zinc-500/30"
                        }`}>
                          {updateInfo?.update_available
                            ? `Update v${updateInfo.latest_version} Available`
                            : updateInfo ? "Up to Date" : "Not checked"}
                        </span>
                      </div>
                      {/* One line that says what is actually happening right
                          now, rather than a timestamp while 267 MB arrives
                          with no sign of it. */}
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {downloading
                          ? (downloadProgress?.total
                              ? `Downloading v${updateInfo?.latest_version} — ${(downloadProgress.written / 1048576).toFixed(0)} of ${(downloadProgress.total / 1048576).toFixed(0)} MB`
                              : `Downloading v${updateInfo?.latest_version}...`)
                          : downloaded
                            ? "Downloaded. Restart to finish installing."
                            : updateInfo?.update_available && updateInfo?.smart_app_control
                              ? updateInfo.store_reason
                              : updateCheckedAt
                              ? `Last checked at ${updateCheckedAt}`
                              : "Connects to official release channels"}
                      </p>
                    </div>
                  </div>

                  {/* When there is an update, the thing to offer is the
                      update. This was only ever a Check button: it told you a
                      new version existed and then gave you no way to get it,
                      so pressing it again just said the same thing. The check
                      already returns the installer's URL - windows_url - and
                      nothing was using it. */}
                  {/* The buttons wrap instead of running out of the card.
                      This was `flex shrink-0`, so the group could neither
                      shrink nor break: with both "Restart & Install v2.10.15"
                      and "Check for Updates" present it simply overflowed the
                      rounded border it sits inside. */}
                  <div className="flex flex-wrap items-center justify-end gap-2 min-w-0 max-w-full">
                    {/* The build for the machine you are reading this on. A
                        phone offered the 267 MB Windows installer would have
                        downloaded something it cannot open. If the release is
                        missing the right asset, this says so and opens the
                        release page rather than linking to nothing. */}
                    {/* On a phone the APK has to land in the phone's own
                        downloads for Android to install it, so that stays a
                        link. On the desktop the app fetches the installer
                        itself, which is what an update is. */}
                    {updateInfo?.update_available && isMobile && (
                      <a
                        href={updateInfo.android_url || updateInfo.release_page}
                        target="_blank"
                        rel="noreferrer"
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2 transition shadow-lg shadow-red-600/25 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        {updateInfo.android_url
                          ? `Download v${updateInfo.latest_version}`
                          : "Open release page"}
                      </a>
                    )}

                    {/* Once the download has finished, the only thing left is
                        the restart. This is the one button, and it is the one
                        Windows ends on too - the installer replaces the files
                        the app is running from, so the app has to close, and
                        that should be a moment somebody agrees to rather than
                        their window vanishing mid-sentence. */}
                    {updateInfo?.update_available && !isMobile && updateInfo?.smart_app_control && updateInfo?.store_url && (
                      <a
                        href={updateInfo.store_url}
                        target="_blank"
                        rel="noreferrer"
                        title={updateInfo.store_reason}
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap transition shadow-lg shadow-red-600/25 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        Get v{updateInfo.latest_version} from the Microsoft Store
                      </a>
                    )}
                    {downloaded && !isMobile && !updateInfo?.smart_app_control && (
                      <button
                        type="button"
                        onClick={installUpdate}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap transition shadow-lg shadow-emerald-600/25 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        Restart &amp; Install v{updateInfo?.latest_version}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => checkUpdates(true)}
                      disabled={checkingUpdate}
                      className={`px-4 py-2 rounded-xl disabled:opacity-50 text-xs font-bold flex items-center gap-2 whitespace-nowrap transition cursor-pointer ${
                        updateInfo?.update_available
                          ? "border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          : "bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/25"
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                      {checkingUpdate ? "Checking..." : "Check for Updates"}
                    </button>
                  </div>
                </div>

                {/* A bar that moves against bytes actually written. When the
                    server declares no length there is no percentage to show,
                    so it says so instead of animating against nothing. */}
                {downloading && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-red-500 transition-all duration-200"
                        style={{
                          width: downloadProgress?.total
                            ? `${Math.min(100, (downloadProgress.written / downloadProgress.total) * 100)}%`
                            : "100%",
                          opacity: downloadProgress?.total ? 1 : 0.35,
                        }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-zinc-500">
                      {downloadProgress?.total
                        ? `${((downloadProgress.written / downloadProgress.total) * 100).toFixed(0)}% — you can keep working; it downloads in the background.`
                        : "The server did not say how large the file is, so there is no percentage to show."}
                    </p>
                  </div>
                )}

                {updateError && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <p className="text-[11px] leading-5 text-amber-600 dark:text-amber-400">
                      {updateError}
                    </p>
                  </div>
                )}

                {/* What is in it. The check returns the release notes and they
                    were being thrown away, so an update arrived with no reason
                    to take it. */}
                {updateInfo?.update_available && updateInfo?.notes && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
                    <h4 className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                      What&apos;s new in v{updateInfo.latest_version}
                    </h4>
                    {/* break-words, because release notes carry things that
                        do not break on their own: html.sm-pip, an address like
                        192.168.1.5:3003, a file path. One of those is wider
                        than the card at a narrow window. */}
                    <p className="mt-2 max-h-40 overflow-y-auto overflow-x-hidden break-words whitespace-pre-wrap text-[11px] leading-5 text-zinc-600 dark:text-zinc-400">
                      {String(updateInfo.notes).replace(/[*#`]/g, '').trim().slice(0, 1200)}
                    </p>
                    <p className="mt-2.5 text-[10px] text-zinc-500">
                      Installing replaces this version. Your chats, documents and
                      settings stay where they are.
                    </p>
                  </div>
                )}

                {/* Direct downloads and installers for all platforms */}
                <div className="space-y-3 pt-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                    Direct Downloads &amp; Installers
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Windows Card */}
                    {/* The Store copy is updated by the Store; offering the installer
                        here would put a second, separate copy beside it. */}
                    {import.meta.env.VITE_STORE_BUILD !== '1' && (
                    <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-500 flex items-center justify-center shrink-0">
                          <Laptop className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-black text-zinc-900 dark:text-white">Windows Desktop App</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Windows 10 / 11 · 64-bit{sizeText(updateInfo?.windows_size)}</p>
                        </div>
                      </div>
                      <a
                        href={updateInfo?.windows_url || "https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN.AI-Setup.exe"}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition shadow-md shadow-red-600/20"
                      >
                        <Download className="w-3.5 h-3.5" /> Download Installer (.exe)
                      </a>
                    </div>
                    )}

                    {/* Android Card */}
                    <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center shrink-0">
                          <Smartphone className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-black text-zinc-900 dark:text-white">Android Mobile App</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Android 7.0+ · Official APK{sizeText(updateInfo?.android_size)}</p>
                        </div>
                      </div>
                      <a
                        href="https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/SMARAN-AI.apk"
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition shadow-md shadow-red-600/20"
                      >
                        <Download className="w-3.5 h-3.5" /> Download APK (.apk)
                      </a>
                    </div>

                    {/* CLI Card */}
                    <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-500 flex items-center justify-center shrink-0">
                          <Terminal className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-black text-zinc-900 dark:text-white">Command Line (CLI)</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Standalone Binary{sizeText(updateInfo?.cli_size)}</p>
                        </div>
                      </div>
                      <a
                        href="https://github.com/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/latest/download/smaran.exe"
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition shadow-md shadow-red-600/20"
                      >
                        <Download className="w-3.5 h-3.5" /> Download smaran.exe
                      </a>
                    </div>

                    {/* VS Code Extension Card */}
                    <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-500 flex items-center justify-center shrink-0">
                          <ExternalLink className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-black text-zinc-900 dark:text-white">VS Code Codex Extension</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Visual Studio Marketplace</p>
                        </div>
                      </div>
                      <a
                        href="https://marketplace.visualstudio.com/items?itemName=ShashwatMishra.smaran-ai-codex"
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition border border-zinc-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Install from Marketplace
                      </a>
                    </div>
                  </div>
                </div>

                {/* Web Portal Link */}
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-zinc-900 dark:text-white">Official Web Download Portal</p>
                    <p className="text-[11px] text-zinc-500">Visit shashwat-mishra-997.github.io/#download from any browser</p>
                  </div>
                  <a
                    href="https://shashwat-mishra-997.github.io/#download"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-bold text-red-500 hover:text-red-400 flex items-center gap-1"
                  >
                    Open Website <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}

            {/* 9. ABOUT DEVELOPER TAB */}
            {activeTab === "developer" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-lg font-black text-zinc-900 dark:text-white flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-indigo-500" /> About Developer
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Lead creator and architect of SMARAN.AI. {MAKER_TITLE}.
                  </p>
                </div>

                <div className="p-6 rounded-3xl border border-zinc-200 dark:border-zinc-850 bg-zinc-50 dark:bg-zinc-900/70 space-y-5 shadow-xl relative overflow-hidden">
                  {/* Glowing background aura */}
                  <div className="absolute top-0 right-0 w-72 h-72 bg-gradient-to-bl from-indigo-500/10 via-purple-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />

                  {/* Header Profile Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800 relative z-10">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-pink-500 flex items-center justify-center text-xl font-black text-white shadow-xl shadow-indigo-500/25 shrink-0 ring-2 ring-indigo-500/30">
                        SM
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xl font-black text-zinc-900 dark:text-white tracking-tight">SHASHWAT MISHRA</h4>
                        </div>
                        <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">Developer</p>
                      </div>
                    </div>
                  </div>

                  {/* Comprehensive Professional Bio tailored to SMARAN.AI */}
                  <div className="space-y-3 relative z-10 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                    <p>
                      Shashwat Mishra is the <strong className="text-indigo-600 dark:text-indigo-400 font-bold">Developer of SMARAN.AI</strong>. Conceived and engineered as a local-first AI workstation, SMARAN.AI runs on your own computer: your chats, files and memory are kept here, and local models answer without the internet.
                    </p>
                    <p>
                      Built specifically for software engineers, researchers, and creators, <strong className="text-zinc-900 dark:text-white font-bold">SMARAN.AI</strong> unifies autonomous software development (<span className="text-emerald-500 dark:text-emerald-400 font-bold">SMARAN Code</span>), native OS automation, working with your phone (<span className="text-purple-500 dark:text-purple-400 font-bold">Cowork</span> and Dispatch), long-term memory that persists across chats, background automations, and neural voice intelligence (<span className="text-cyan-500 dark:text-cyan-400 font-bold">J.A.R.V.I.S.</span>). Cloud models and web search are used only when you add a key or turn them on, and every reply says where it was answered.
                    </p>
                    <p>
                      Driven by a passion for sovereign computing and agentic intelligence, his goal is a fast, capable AI platform where your code, data and models stay your own - and where the app always tells you honestly what it did and where.
                    </p>
                  </div>

                  {/* SMARAN.AI Core Architecture Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 relative z-10">
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">SMARAN Code Agent</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">Autonomous Coding & Diffs</div>
                    </div>
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Desktop OS Control</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">Native Windows/Linux Automation</div>
                    </div>
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">Neural Voice Assistant</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">J.A.R.V.I.S. Hands-Free HUD</div>
                    </div>
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">Persistent Memory</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">Cross-Session Memory (keyword recall)</div>
                    </div>
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Local-First Privacy</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">Your Data Stays on Your PC</div>
                    </div>
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-950/60">
                      <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">Dispatch & Mobile</div>
                      <div className="text-xs font-black text-zinc-900 dark:text-zinc-100 mt-0.5">Paired Phone over Your Network</div>
                    </div>
                  </div>

                  {/* Connect / Portfolio Links */}
                  {/* One row wherever there is room. Kept wrapping below sm because
                      three nowrap buttons cannot fit a phone, and a row that
                      scrolls sideways is worse than a row that stacks. */}
                  <div className="pt-2 flex flex-wrap sm:flex-nowrap items-center gap-2.5 relative z-10">
                    <a
                      href="https://shashwatmishra-portfolio.netlify.app/"
                      target="_blank"
                      rel="noreferrer"
                      className="dev-link dev-link-portfolio group backdrop-blur-md"
                    >
                      <span className="dev-link-sheen" aria-hidden="true" />
                      <Globe className="w-4 h-4 transition-transform duration-500 group-hover:rotate-[20deg]" />
                      Official Portfolio
                      <ExternalLink className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </a>
                    <a
                      href="https://www.linkedin.com/in/sm980/"
                      target="_blank"
                      rel="noreferrer"
                      className="dev-link dev-link-linkedin group backdrop-blur-md"
                    >
                      <span className="dev-link-sheen" aria-hidden="true" />
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                        <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05a3.74 3.74 0 0 1 3.37-1.85c3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13Zm1.78 13.02H3.55V9h3.57v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0Z"/>
                      </svg>
                      LinkedIn Profile
                      <ExternalLink className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </a>
                    <a
                      href="https://github.com/SHASHWAT-MISHRA-997"
                      target="_blank"
                      rel="noreferrer"
                      className="dev-link dev-link-github group backdrop-blur-md"
                    >
                      <span className="dev-link-sheen" aria-hidden="true" />
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                        <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12Z"/>
                      </svg>
                      GitHub Profile
                      <ExternalLink className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-end gap-4 shrink-0">
          <ReportReply editableReply />
          <button
            onClick={onClose}
            className="px-6 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
