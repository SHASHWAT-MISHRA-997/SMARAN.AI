import React, { useEffect, useState } from 'react';
import { BookOpen, Check, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

const DEFAULT_TRAITS = [
  'Chatty', 'Witty', 'Straight Shooting', 'Encouraging', 'Gen Z',
  'Skeptical', 'Traditional', 'Forward Thinking', 'Poetic',
];

export default function PersonalizationPreferences() {
  const [form, setForm] = useState({
    nickname: '',
    occupation: '',
    profile: '',
    traits: [],
    trait_text: '',
    custom_instructions: '',
    custom_dictionary: [],
  });
  const [presets, setPresets] = useState(DEFAULT_TRAITS);
  const [wordDraft, setWordDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [researching, setResearching] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetchWithAuth(`${API_BASE}/api/personalization`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.personalization) setForm((f) => ({ ...f, ...d.personalization }));
        if (Array.isArray(d?.trait_presets) && d.trait_presets.length) setPresets(d.trait_presets);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const toggleTrait = (trait) => {
    setForm((f) => {
      const exists = (f.traits || []).includes(trait);
      return {
        ...f,
        traits: exists ? f.traits.filter((t) => t !== trait) : [...(f.traits || []), trait],
      };
    });
  };

  const addWord = () => {
    const w = wordDraft.trim();
    if (!w) return;
    setForm((f) => ({
      ...f,
      custom_dictionary: (f.custom_dictionary || []).includes(w)
        ? f.custom_dictionary
        : [...(f.custom_dictionary || []), w],
    }));
    setWordDraft('');
  };

  const removeWord = (word) => {
    setForm((f) => ({
      ...f,
      custom_dictionary: (f.custom_dictionary || []).filter((w) => w !== word),
    }));
  };

  const saveAll = async (e) => {
    e?.preventDefault();
    setSaving(true); setNotice(''); setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/personalization`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Save failed (${res.status})`);
      if (data.personalization) setForm((f) => ({ ...f, ...data.personalization }));
      setNotice('Saved — SMARAN.AI will use this profile and traits in every reply.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const runAutoResearch = async () => {
    setResearching(true); setNotice(''); setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/personalization/auto-research`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Auto Research failed (${res.status})`);
      if (data.personalization) setForm((f) => ({ ...f, ...data.personalization }));
      setNotice('Updated from your saved memories and recent conversations.');
    } catch (err) {
      setError(err.message);
    } finally {
      setResearching(false);
    }
  };

  const fieldCls = 'w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 text-xs text-zinc-900 dark:text-white outline-none focus:border-indigo-500';

  return (
    <form onSubmit={saveAll} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-black text-zinc-900 dark:text-white">Personalization</h3>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Tailor how SMARAN.AI addresses you, understands your role, and responds.
          </p>
        </div>
        <button
          type="button"
          onClick={runAutoResearch}
          disabled={researching || loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2 text-xs font-bold hover:border-indigo-500 transition cursor-pointer disabled:opacity-50"
        >
          {researching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-indigo-400" />}
          Auto Research
        </button>
      </div>

      {notice && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-500">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500">
          {error}
        </p>
      )}

      <div className="space-y-3">
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">What should SMARAN.AI call you?</span>
          <input
            value={form.nickname || ''}
            onChange={(e) => setForm((f) => ({ ...f, nickname: e.target.value }))}
            placeholder="Nickname"
            maxLength={80}
            className={fieldCls}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">What do you do?</span>
          <input
            value={form.occupation || ''}
            onChange={(e) => setForm((f) => ({ ...f, occupation: e.target.value }))}
            placeholder="Occupation"
            maxLength={160}
            className={fieldCls}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">Your Profile</span>
          <textarea
            rows={3}
            value={form.profile || ''}
            onChange={(e) => setForm((f) => ({ ...f, profile: e.target.value }))}
            placeholder="Describe your profile in a few words"
            maxLength={1000}
            className={fieldCls}
          />
        </label>

        <div className="space-y-2">
          <span className="block text-xs font-bold text-zinc-700 dark:text-zinc-200">What traits should SMARAN.AI have?</span>
          <input
            value={form.trait_text || ''}
            onChange={(e) => setForm((f) => ({ ...f, trait_text: e.target.value }))}
            placeholder="Describe traits"
            maxLength={400}
            className={fieldCls}
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {presets.map((trait) => {
              const selected = (form.traits || []).includes(trait);
              return (
                <button
                  key={trait}
                  type="button"
                  onClick={() => toggleTrait(trait)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    selected
                      ? 'bg-indigo-600 text-white'
                      : 'border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:border-indigo-500'
                  }`}
                >
                  {selected ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  {trait}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">Custom instructions for SMARAN.AI</span>
          <textarea
            rows={3}
            value={form.custom_instructions || ''}
            onChange={(e) => setForm((f) => ({ ...f, custom_instructions: e.target.value }))}
            placeholder="Custom instructions for SMARAN.AI"
            maxLength={2000}
            className={fieldCls}
          />
        </label>

        <div className="space-y-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3.5">
          <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-200">
            <BookOpen className="w-3.5 h-3.5 text-indigo-400" /> Custom Dictionary
          </span>
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
            Add names, technical terms, or domain vocabulary SMARAN.AI should always spell and recognize accurately.
          </p>
          <div className="flex gap-2">
            <input
              value={wordDraft}
              onChange={(e) => setWordDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addWord();
                }
              }}
              placeholder="Add custom term (e.g. SMARAN, FastAPI, Hinglish)"
              className={fieldCls}
            />
            <button
              type="button"
              onClick={addWord}
              className="rounded-xl bg-zinc-900 dark:bg-zinc-800 px-3.5 py-2 text-xs font-bold text-white shrink-0 cursor-pointer"
            >
              Add
            </button>
          </div>
          {(form.custom_dictionary || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {form.custom_dictionary.map((word) => (
                <span
                  key={word}
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-bold text-indigo-500 dark:text-indigo-300"
                >
                  {word}
                  <button type="button" onClick={() => removeWord(word)} aria-label={`Remove ${word}`}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <button
        type="submit"
        disabled={saving || loading}
        className="rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-5 py-2 text-xs font-black hover:opacity-90 transition cursor-pointer disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
