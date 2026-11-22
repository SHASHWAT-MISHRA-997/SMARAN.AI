import React, { useEffect, useState } from 'react';
import { Brain, ArrowUp, Copy, Check, Trash2, Pencil, X, Sparkles } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import * as localChat from '../utils/localChat';
import { isNativeApp, loadLink } from '../utils/hostLink';

const noBackend = () => isNativeApp() && !loadLink()?.url;

const MemoryPreferences = () => {
  // Enforced by the chat backend (app/memory_prefs.py). They used to be
  // written to the browser only, where nothing read them.
  const [searchAndReference, setSearchAndReference] = useState(true);
  const [generateMemory, setGenerateMemory] = useState(true);
  const [sensitiveTopics, setSensitiveTopics] = useState(false);
  const [prefsError, setPrefsError] = useState('');

  // Custom instructions (app/custom_instructions.py): kept on the computer
  // for this account, so every device and the VS Code extension use them.
  const [instructions, setInstructions] = useState('');
  const [savedInstructions, setSavedInstructions] = useState('');
  const [instructionsNote, setInstructionsNote] = useState('');
  useEffect(() => {
    if (noBackend()) return;
    fetchWithAuth(`${API_BASE}/api/custom-instructions`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setInstructions(d.instructions || ''); setSavedInstructions(d.instructions || ''); } })
      .catch(() => {});
  }, []);
  const saveInstructions = async () => {
    setInstructionsNote('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/custom-instructions`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'They were not saved.');
      setInstructions(data.instructions || '');
      setSavedInstructions(data.instructions || '');
      setInstructionsNote(data.instructions ? 'Saved - used in every new reply.' : 'Cleared.');
    } catch (err) {
      setInstructionsNote(err.message);
    }
  };

  const [facts, setFacts] = useState([]);
  const [newFact, setNewFact] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  // A rejected add used to be swallowed whole: `if (res.ok)` with no else, and
  // a catch whose entire body was the word "Fallback". Typing a memory the
  // server refused - too long, not signed in - left the text sitting in the box
  // looking like nothing had been pressed.
  const [factError, setFactError] = useState('');

  // Import Modal State
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importProvider, setImportProvider] = useState('chatgpt');
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState('');
  const [importSuccess, setImportSuccess] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [helpTopic, setHelpTopic] = useState('');

  const EXPORT_PROMPT = `Please export all your remembered facts, user preferences, personal context, project details, and working guidelines about me as clean JSON in the following exact format:
{
  "facts": [
    { "fact": "Preferred language is TypeScript and Python", "category": "preference" },
    { "fact": "User is building SMARAN.AI local AI assistant", "category": "project" }
  ]
}`;

  const loadFacts = async () => {
    if (noBackend()) {
      setFacts(localChat.loadFacts() || []);
      return;
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory`);
      if (res.ok) {
        const data = await res.json();
        setFacts(Array.isArray(data) ? data : []);
      }
    } catch {
      setFacts(localChat.loadFacts() || []);
    }
  };

  useEffect(() => {
    loadFacts();
  }, []);

  useEffect(() => {
    if (noBackend()) {
      try {
        const saved = JSON.parse(localStorage.getItem('smaran_memory_prefs_v1') || 'null');
        if (saved) {
          if (typeof saved.search_chats === 'boolean') setSearchAndReference(saved.search_chats);
          if (typeof saved.generate === 'boolean') setGenerateMemory(saved.generate);
          if (typeof saved.sensitive === 'boolean') setSensitiveTopics(saved.sensitive);
        }
      } catch {}
      return;
    }
    fetchWithAuth(`${API_BASE}/api/memory/preferences`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d?.preferences) return;
      setSearchAndReference(d.preferences.search_chats);
      setGenerateMemory(d.preferences.generate);
      setSensitiveTopics(d.preferences.sensitive);
    }).catch(() => {});
  }, []);

  const savePrefs = async (update) => {
    setPrefsError('');
    if (noBackend()) {
      try {
        const cur = JSON.parse(localStorage.getItem('smaran_memory_prefs_v1') || '{}');
        const next = { search_chats: searchAndReference, generate: generateMemory, sensitive: sensitiveTopics, ...cur, ...update };
        localStorage.setItem('smaran_memory_prefs_v1', JSON.stringify(next));
      } catch {}
      return;
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      if (data?.preferences) {
        if (typeof data.preferences.search_chats === 'boolean') setSearchAndReference(data.preferences.search_chats);
        if (typeof data.preferences.generate === 'boolean') setGenerateMemory(data.preferences.generate);
        if (typeof data.preferences.sensitive === 'boolean') setSensitiveTopics(data.preferences.sensitive);
      }
    } catch (e) {
      setPrefsError(`Not saved: ${e.message}`);
    }
  };

  const handleToggleSearchRef = (v) => { setSearchAndReference(v); savePrefs({ search_chats: v }); };
  const handleToggleGenerate = (v) => { setGenerateMemory(v); savePrefs({ generate: v }); };
  const handleToggleSensitive = (v) => { setSensitiveTopics(v); savePrefs({ sensitive: v }); };

  const handleAddFact = async (e) => {
    e?.preventDefault();
    const text = newFact.trim();
    if (!text) return;
    if (noBackend()) {
      const updated = localChat.addFact(text);
      setFacts(updated);
      setNewFact('');
      return;
    }
    setFactError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // "manual" is not one of the five categories the server knows, so the
        // row was stored under a name that `GET /api/memory` then had to label
        // "Durable Record" regardless - the value at rest and the value on
        // screen disagreed. Send the category it will actually be filed under.
        body: JSON.stringify({ fact: text, category: 'durable_record' }),
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        setFactError(detail.detail || `Could not save that memory (${res.status}).`);
        return;
      }
      const added = await res.json();
      setFacts((prev) => [added, ...prev]);
      setNewFact('');
    } catch {
      setFactError('Could not reach the local engine, so that memory was not saved.');
    }
  };

  const handleDeleteFact = async (id) => {
    if (noBackend()) {
      const updated = (localChat.loadFacts() || []).filter((f) => f.id !== id);
      localChat.saveFacts?.(updated);
      setFacts(updated);
      return;
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setFacts((prev) => prev.filter((f) => f.id !== id));
      }
    } catch {
      // Fallback
    }
  };

  const handleSaveEdit = async (id) => {
    if (!editingText.trim()) return;
    if (noBackend()) {
      const all = localChat.loadFacts() || [];
      const updated = all.map((f) => (f.id === id ? { ...f, fact: editingText.trim() } : f));
      localChat.saveFacts?.(updated);
      setFacts(updated);
      setEditingId(null);
      return;
    }
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/memory/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fact: editingText.trim() }),
      });
      if (res.ok) {
        setFacts((prev) => prev.map((f) => (f.id === id ? { ...f, fact: editingText.trim() } : f)));
        setEditingId(null);
      }
    } catch {
      // Fallback
    }
  };

  const handleCopyPrompt = () => {
    navigator.clipboard.writeText(EXPORT_PROMPT);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const helpText = {
    search: { title: 'Search and reference chats', body: 'When enabled, SMARAN can look for relevant details in your previous conversations while answering. You can turn this off at any time.' },
    sensitive: { title: 'Sensitive topics in memory', body: 'When enabled, memory may include sensitive details that you explicitly share, such as health or belief preferences. Keep this off if you do not want those details saved.' },
    import: { title: 'Import memory from another AI', body: 'Copy the provider prompt, paste it into ChatGPT, Claude, or Gemini, then paste the returned JSON here. SMARAN validates the JSON before importing it.' },
  };

  const handleExecuteImport = async () => {
    setImportError('');
    setImportSuccess('');
    try {
      const parsed = JSON.parse(importJsonText);
      const rawFacts = Array.isArray(parsed) ? parsed : parsed.facts || [];
      if (!rawFacts.length) {
        setImportError('No facts array found in JSON. Format should be: { "facts": [{ "fact": "..." }] }');
        return;
      }
      const providerName = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' }[importProvider] || importProvider;
      // A phone with no computer paired keeps its memory itself; posting to a
      // server that is not there failed every import.
      if (noBackend()) {
        const texts = rawFacts
          .map((f) => (typeof f === 'string' ? f : f?.fact))
          .filter((t) => typeof t === 'string' && t.trim())
          .map((t) => t.trim().slice(0, 500));
        let updated = facts;
        texts.forEach((t) => { updated = localChat.addFact(t); });
        setFacts(updated || []);
        setImportSuccess(`Imported ${texts.length} memories from ${providerName}.`);
        setTimeout(() => {
          setImportModalOpen(false);
          setImportJsonText('');
          setImportSuccess('');
        }, 1500);
        return;
      }
      const res = await fetchWithAuth(`${API_BASE}/api/memory/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: importProvider,
          facts: rawFacts,
        }),
      });
      if (res.ok) {
        const result = await res.json();
        setImportSuccess(`Imported ${result.imported_count || rawFacts.length} memories from ${providerName}.`);
        await loadFacts();
        setTimeout(() => {
          setImportModalOpen(false);
          setImportJsonText('');
          setImportSuccess('');
        }, 1500);
      } else {
        setImportError(`Server returned ${res.status}`);
      }
    } catch (err) {
      setImportError(`JSON Parse error: ${err.message}. Please paste valid JSON.`);
    }
  };

  return (
    <div className="space-y-6 text-zinc-900 dark:text-zinc-100 max-w-2xl flex flex-col h-full">
      <div className="pb-2 border-b border-zinc-200 dark:border-zinc-800">
        <h3 className="text-lg font-black flex items-center gap-2">
          <Brain className="w-5 h-5 text-indigo-500" /> Memory
        </h3>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          Configure how SMARAN retrieves and updates memory across conversations.
        </p>
      </div>

      {/* 0. Custom instructions */}
      {!noBackend() && (
        <div className="py-2">
          <p className="text-sm font-bold">Custom instructions</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            What SMARAN should know about you, and how it should reply. Used in every chat, on every device linked to this computer.
          </p>
          <textarea
            value={instructions}
            onChange={(e) => { setInstructions(e.target.value); setInstructionsNote(''); }}
            maxLength={2000}
            rows={4}
            aria-label="Custom instructions"
            placeholder="e.g. I am an AI engineer in India. Reply in short, clear points; answer in Hinglish when I write Hinglish; show code in Python."
            className="mt-2 w-full rounded-xl border border-zinc-300 bg-white p-2.5 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
            <span>{instructions.length} / 2000{instructionsNote ? ` · ${instructionsNote}` : ''}</span>
            <button type="button" onClick={saveInstructions} disabled={instructions === savedInstructions}
                    className="rounded-lg bg-indigo-600 px-3 py-1 font-bold text-white disabled:opacity-40">
              Save
            </button>
          </div>
        </div>
      )}

      {/* 1. Search and reference chats */}
      <div className="flex items-start justify-between gap-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Search and reference chats</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Allow SMARAN to search for relevant details in past chats.{' '}
            <button type="button" onClick={() => setHelpTopic('search')} className="text-indigo-500 hover:underline">Learn more ↗</button>
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleToggleSearchRef(!searchAndReference)}
          className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
            searchAndReference ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'
          }`}
          aria-label="Toggle Search and reference chats"
        >
          <span
            className={`block w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
              searchAndReference ? 'left-6' : 'left-1'
            }`}
          />
        </button>
      </div>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 2. Generate memory from chats */}
      <div className="flex items-start justify-between gap-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Generate memory from chats</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Allow SMARAN to generate memory from your chats.
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleToggleGenerate(!generateMemory)}
          className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
            generateMemory ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'
          }`}
          aria-label="Toggle Generate memory from chats"
        >
          <span
            className={`block w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
              generateMemory ? 'left-6' : 'left-1'
            }`}
          />
        </button>
      </div>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {prefsError && <p className="text-xs text-rose-500">{prefsError}</p>}

      {/* 3. Include sensitive topics in memory */}
      <div className="flex items-start justify-between gap-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Include sensitive topics in memory</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Allow SMARAN to save details about sensitive topics like health conditions or religious beliefs to memory.{' '}
            <button type="button" onClick={() => setHelpTopic('sensitive')} className="text-indigo-500 hover:underline">Learn more ↗</button>
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleToggleSensitive(!sensitiveTopics)}
          className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
            sensitiveTopics ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'
          }`}
          aria-label="Toggle Include sensitive topics in memory"
        >
          <span
            className={`block w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
              sensitiveTopics ? 'left-6' : 'left-1'
            }`}
          />
        </button>
      </div>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* 4. Import memory from other AI providers */}
      <div className="flex items-start justify-between gap-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Import memory from other AI providers</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Bring relevant context and data from another AI provider to SMARAN. We&rsquo;ll provide a prompt you can use to fetch the memory from your other account.{' '}
            <button type="button" onClick={() => setHelpTopic('import')} className="text-indigo-500 hover:underline">Learn more ↗</button>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="px-3.5 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-bold transition cursor-pointer shrink-0"
        >
          Start import
        </button>
      </div>

      <div className="border-t border-zinc-200 dark:border-zinc-800/80" />

      {/* Memory Items List */}
      <div className="flex-1 min-h-[140px] max-h-72 overflow-y-auto space-y-2 py-2">
        {facts.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-600 dark:text-zinc-400 italic py-8">
            No files yet
          </div>
        ) : (
          facts.map((f) => (
            <div
              key={f.id}
              className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-between gap-2 text-xs"
            >
              {editingId === f.id ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    className="flex-1 px-2 py-1 rounded bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-xs outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(f.id)}
                    className="text-emerald-500 font-bold hover:underline"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="text-zinc-600 dark:text-zinc-400 hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  <span className="flex-1 break-words">{f.fact || f.content}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(f.id);
                        setEditingText(f.fact || f.content || '');
                      }}
                      className="p-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                      title="Edit fact"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFact(f.id)}
                      className="p-1 text-zinc-600 dark:text-zinc-400 hover:text-rose-500 cursor-pointer"
                      title="Delete fact"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* Bottom quick-entry input bar matching Screenshot 4 */}
      <form onSubmit={handleAddFact} className="mt-auto pt-2">
        {/* The arrow centres on this wrapper, not on the form. The form grows
            when the error line appears, and anchoring to it dragged the button
            down with it. */}
        <div className="relative">
        <input
          type="text"
          value={newFact}
          onChange={(e) => { setNewFact(e.target.value); if (factError) setFactError(''); }}
          placeholder="Prefer short answers, no preamble"
          className="w-full pl-4 pr-12 py-3 rounded-2xl border border-zinc-300 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-500 outline-none focus:border-indigo-500 shadow-inner"
        />
        <button
          type="submit"
          disabled={!newFact.trim()}
          className="sm-field-btn absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 text-white transition cursor-pointer disabled:cursor-not-allowed"
          title="Add memory rule"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        </div>
        {factError && (
          <p role="alert" className="mt-2 px-1 text-[11px] leading-relaxed text-amber-600 dark:text-amber-300">
            {factError}
          </p>
        )}
      </form>

      {helpTopic && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-labelledby="memory-help-title">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <h4 id="memory-help-title" className="text-base font-black">{helpText[helpTopic].title}</h4>
              <button type="button" onClick={() => setHelpTopic('')} className="rounded-lg p-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white" aria-label="Close help">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{helpText[helpTopic].body}</p>
            <button type="button" onClick={() => setHelpTopic('')} className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500">Got it</button>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl space-y-4 text-left">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h4 className="text-base font-black flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-500" /> Import Memory from Other AI
              </h4>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Provider selector.
                The label sat beside the three buttons, and on a phone -
                especially with a larger system font - Gemini ran off the
                edge of the dialog. The label gets its own line, and the
                buttons share the full width equally, so all three always fit. */}
            <div className="space-y-2" role="radiogroup" aria-label="Source provider">
              <span className="block text-xs font-bold text-zinc-600 dark:text-zinc-400">Source provider</span>
              <div className="grid grid-cols-3 gap-2">
                {[['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['gemini', 'Gemini']].map(([p, label]) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={importProvider === p}
                    onClick={() => setImportProvider(p)}
                    className={`min-w-0 px-2 py-2 rounded-xl text-sm font-bold transition ${
                      importProvider === p
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 1: Copy Prompt */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="text-xs font-bold text-zinc-300">Step 1: Copy the prompt and paste it into {({ chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' })[importProvider]}</span>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="flex items-center gap-1 text-[11px] font-bold text-indigo-400 hover:text-indigo-300"
                >
                  {copiedPrompt ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedPrompt ? 'Copied!' : 'Copy Prompt'}</span>
                </button>
              </div>
              <textarea
                readOnly
                value={EXPORT_PROMPT}
                rows={4}
                className="w-full text-[11px] font-mono p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 select-all outline-none"
              />
            </div>

            {/* Step 2: Paste JSON */}
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-zinc-300">Step 2: Paste the JSON response here</span>
              <textarea
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='{ "facts": [ { "fact": "..." } ] }'
                rows={5}
                /* The background flipped with the theme and the text did not:
             `bg-white` with a fixed `text-zinc-100` is near-white on white, so
             pasting JSON in here showed an empty box in light mode. */
          className="w-full text-[11px] font-mono p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-500"
              />
            </div>

            {importError && (
              <p className="text-xs text-rose-400 font-medium">{importError}</p>
            )}
            {importSuccess && (
              <p className="text-xs text-emerald-400 font-medium">{importSuccess}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteImport}
                disabled={!importJsonText.trim()}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold shadow-md transition cursor-pointer"
              >
                Import Memories
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MemoryPreferences;
