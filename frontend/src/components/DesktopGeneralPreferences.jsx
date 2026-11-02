import React, { useEffect, useState } from 'react';
import { Laptop, Check } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { comboFromEvent } from '../utils/shortcuts';

/**
 * Settings -> General (Desktop). Every switch is applied by the backend
 * (app/desktop_prefs.py) and this shows what is actually in effect. It used
 * to save a file nothing read - and showed a made-up version when offline.
 */

function Toggle({ on, disabled, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
            onClick={() => onChange(!on)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'} disabled:cursor-not-allowed disabled:opacity-40`}>
      <span className={`absolute top-1 block h-4 w-4 rounded-full bg-white transition-transform ${on ? 'left-6' : 'left-1'}`} />
    </button>
  );
}

function Row({ title, children, note, control }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-zinc-200 py-4 dark:border-zinc-800/80">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{title}</p>
        {/* A div: some rows hold an input or a list, which a <p> may not. */}
        <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{children}</div>
        {note && <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-300">{note}</p>}
      </div>
      {control}
    </div>
  );
}

/* Click, then press a combination. Backspace turns it off. */
function ShortcutBox({ value, disabled, onChange }) {
  const [recording, setRecording] = useState(false);
  return (
    <input
      readOnly
      disabled={disabled}
      value={recording ? 'Press the keys…' : (value || 'Off')}
      onFocus={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (e.key === 'Tab') return;
        e.preventDefault();
        if (e.key === 'Escape') { e.currentTarget.blur(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { onChange(''); e.currentTarget.blur(); return; }
        const combo = comboFromEvent(e);
        if (combo) { onChange(combo.replace(/ \+ /g, '+')); e.currentTarget.blur(); }
      }}
      className="w-44 rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-center font-mono text-xs font-bold dark:border-zinc-700 dark:bg-zinc-900"
      title="Click, then press the new combination. Backspace turns it off."
    />
  );
}

/* What was copied, newest first: search it, copy an item again, or remove it. */
function ClipboardHistory() {
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const load = (q = query) => fetchWithAuth(`${API_BASE}/api/clipboard/history?q=${encodeURIComponent(q)}`)
    .then((r) => (r.ok ? r.json() : { items: [] }))
    .then((d) => setItems(d.items || []))
    .catch(() => setItems([]));
  useEffect(() => {
    load();
    const timer = setInterval(() => load(), 3000);
    return () => clearInterval(timer);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (url, method, done) => {
    const res = await fetchWithAuth(url, { method }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setNote(res?.ok ? done : (data.detail || 'That did not work.'));
    setTimeout(() => setNote(''), 2000);
    load();
  };
  return (
    <div className="mt-2 space-y-2">
      <div className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search copied text"
               className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900" />
        <button type="button" disabled={!items.length}
                onClick={() => act(`${API_BASE}/api/clipboard/history`, 'DELETE', 'History cleared.')}
                className="rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-bold disabled:opacity-40 dark:border-zinc-700">
          Clear all
        </button>
      </div>
      {note && <p className="text-[11px] text-emerald-500">{note}</p>}
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {items.length === 0 && <li className="text-xs text-zinc-500">Nothing copied yet{query ? ' matches that' : ''}.</li>}
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-2 rounded-xl border border-zinc-200 p-2 dark:border-zinc-800">
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-xs line-clamp-3">{item.text}</p>
            <button type="button" onClick={() => act(`${API_BASE}/api/clipboard/history/${item.id}/copy`, 'POST', 'Copied - paste it anywhere.')}
                    className="shrink-0 rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white">Copy</button>
            <button type="button" aria-label="Remove from history"
                    onClick={() => act(`${API_BASE}/api/clipboard/history/${item.id}`, 'DELETE', 'Removed.')}
                    className="shrink-0 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-bold dark:border-zinc-700">✕</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* Where downloaded models go. They are many GB - local video alone downloads
   about 19 GB - and on a small system drive that matters. */
function ModelsFolder({ s, update, refresh }) {
  const [draft, setDraft] = useState(s.models_dir || s.models_dir_active || '');
  const [move, setMove] = useState(true);
  const moving = s.models_move?.state === 'moving';
  // While models move, ask how far it has got.
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [moving]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Row title="Where downloaded models are kept"
         note={moving
           ? `Moving ${s.models_move.current || ''} (${s.models_move.moved}/${s.models_move.total})…`
           : s.models_dir_restart_needed
             ? 'Saved. Restart SMARAN to start using this folder.'
             : (s.models_move?.error || '')}
         control={(
           <button type="button" disabled={moving || !draft.trim()}
                   onClick={() => update({ models_dir: draft.trim(), move_existing: move })}
                   className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
             Save
           </button>
         )}>
      Image, video and voice models are downloaded here - several GB each. In use now: <code className="font-mono">{s.models_dir_active}</code>
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="D:\smaran-models"
             className="mt-2 block w-full rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900" />
      <label className="mt-1.5 flex items-center gap-2">
        <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
        Move the models already downloaded there too (otherwise they are downloaded again when needed)
      </label>
    </Row>
  );
}

const DesktopGeneralPreferences = () => {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchWithAuth(`${API_BASE}/api/desktop/settings`)
      .then((r) => r.json().then((d) => (r.ok ? d : Promise.reject(new Error(d.detail || `HTTP ${r.status}`)))))
      .then(setS)
      .catch((e) => setError(`Could not load: ${e.message}`));
  }, []);

  const update = async (change) => {
    setError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/desktop/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setS(data);
      if (data.errors?.length) setError(data.errors.join(' '));
      else { setSaved(true); setTimeout(() => setSaved(false), 2000); }
    } catch (e) {
      setError(`Not saved: ${e.message}`);
    }
  };

  if (!s) return <div className="text-sm text-zinc-500">{error || 'Loading…'}</div>;
  const sup = s.supports || {};
  const onlyInstalled = 'Works in the installed SMARAN.AI app.';

  return (
    <div className="max-w-2xl space-y-2 text-zinc-900 dark:text-zinc-100">
      <div className="flex items-center justify-between pb-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-black"><Laptop className="h-5 w-5 text-indigo-500" /> General desktop settings</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Starting with the computer, the Quick Entry shortcut, and staying awake for scheduled jobs.</p>
        </div>
        {saved && <span className="flex items-center gap-1 text-xs font-bold text-emerald-500"><Check className="h-4 w-4" /> Saved</span>}
      </div>

      <div className="flex items-center justify-between border-t border-zinc-200 py-3 dark:border-zinc-800/80">
        <span className="text-sm font-bold">Desktop app version</span>
        <span className="font-mono text-sm text-zinc-400">{s.version}</span>
      </div>

      <Row title="Run on startup" note={s.store_edition ? 'Microsoft Store copy: switch it on in Windows Settings > Apps > Startup.' : !sup.run_on_startup ? onlyInstalled : (s.run_on_startup && !s.startup_registered ? 'Saved, but the startup entry is missing - switch it off and on again.' : '')}
           control={<Toggle label="Run on startup" on={Boolean(s.run_on_startup)} disabled={!sup.run_on_startup} onChange={(v) => update({ run_on_startup: v })} />}>
        Start SMARAN automatically when you sign in to this computer.
      </Row>

      <Row title="Quick Entry keyboard shortcut"
           note={!sup.quick_entry ? (s.platform === 'win32' ? onlyInstalled : 'Available on Windows.') : s.quick_entry_error}
           control={(
             <ShortcutBox value={s.quick_entry_shortcut} disabled={!sup.quick_entry && s.platform !== 'win32'}
                          onChange={(combo) => update({ quick_entry_shortcut: combo })} />
           )}>
        Brings SMARAN to the front from any app. Click the box and press a new combination; Backspace turns it off.
      </Row>

      <Row title="Dictate into any app"
           note={!sup.dictate ? (s.platform === 'win32' ? onlyInstalled : 'Available on Windows.')
             : s.dictate_recording ? 'Listening now - press the shortcut again to write it.' : s.dictate_error}
           control={(
             <ShortcutBox value={s.dictate_shortcut} disabled={!sup.dictate}
                          onChange={(combo) => update({ dictate_shortcut: combo })} />
           )}>
        Press the shortcut in any app, speak, press it again: the words are written where your cursor is. Hindi, Hinglish
        and English are understood on this computer - nothing is uploaded. Off until you choose a shortcut, for example
        Ctrl+Alt+D.
      </Row>

      <Row title="Ask about my screen"
           note={!sup.buddy ? (s.platform === 'win32' ? onlyInstalled : 'Available on Windows.') : s.buddy_error}
           control={(
             <ShortcutBox value={s.buddy_shortcut} disabled={!sup.buddy}
                          onChange={(combo) => update({ buddy_shortcut: combo })} />
           )}>
        Press the shortcut over any app and ask out loud - &ldquo;what does this error mean?&rdquo;, &ldquo;where is the
        export button?&rdquo; - then press it again. Smaru appears beside the answer, says it, and points at the place
        on screen it is about. Your question is understood on this computer; the screenshot goes to a model on this
        computer if you have one that can see, otherwise to the cloud key in Settings. Off until you choose a shortcut,
        for example Ctrl+Alt+A.
      </Row>

      <Row title="Move the pointer to what Smaru points at" note={!sup.buddy ? 'Available in the installed Windows app.' : ''}
           control={<Toggle label="Move the pointer" on={Boolean(s.buddy_moves_cursor)} disabled={!sup.buddy}
                            onChange={(v) => update({ buddy_moves_cursor: v })} />}>
        After an answer about one place on screen, the mouse pointer glides there too, so you can click it. Off by
        default. Smaru looks at the screen your pointer is on, also with two monitors, and follows the pointer while you
        speak.
      </Row>

      <Row title="Clipboard history" note={!sup.clipboard_history ? 'Available on Windows.' : ''}
           control={<Toggle label="Clipboard history" on={Boolean(s.clipboard_history)} disabled={!sup.clipboard_history}
                            onChange={(v) => update({ clipboard_history: v })} />}>
        Keeps the last 200 pieces of text you copy in any app, in memory only until SMARAN closes, so you can copy them again.
        Passwords, keys and anything a password manager marks private are never kept.
        {s.clipboard_history && <ClipboardHistory />}
      </Row>

      <Row title="Keep computer awake" note={!sup.keep_awake ? 'Available on Windows.' : ''}
           control={<Toggle label="Keep computer awake" on={Boolean(s.keep_awake)} disabled={!sup.keep_awake} onChange={(v) => update({ keep_awake: v })} />}>
        Stop this computer idle-sleeping while SMARAN is open, so scheduled jobs run on time. The screen can still turn off,
        and closing a laptop lid still puts it to sleep.
      </Row>

      <Row title="Keep running when the window is closed" note={!sup.keep_running ? 'Available in the installed Windows app.' : ''}
           control={<Toggle label="Keep running when the window is closed" on={Boolean(s.keep_running)} disabled={!sup.keep_running}
                            onChange={(v) => update({ keep_running: v })} />}>
        {s.keep_running
          ? 'On: closing the window hides it to an icon in the notification area (near the clock). Dots, the Telegram bot and scheduled jobs keep working. Click the icon to open SMARAN; right-click it to quit.'
          : 'Off: closing the window quits SMARAN - Dots, the Telegram bot and scheduled jobs stop until you open it again.'}
      </Row>

      <Row title="Start in the notification area" note={!sup.keep_running ? 'Available in the installed Windows app.' : (!s.keep_running ? 'Needs Keep running when the window is closed.' : '')}
           control={<Toggle label="Start in the notification area" on={Boolean(s.start_in_tray)} disabled={!sup.keep_running || !s.keep_running}
                            onChange={(v) => update({ start_in_tray: v })} />}>
        SMARAN opens as an icon near the clock instead of a window - handy with Run on startup, so Dots, dictation and
        clipboard history are ready without a window in the way. Click the icon to open it.
      </Row>

      <ModelsFolder s={s} update={update} refresh={() => fetchWithAuth(`${API_BASE}/api/desktop/settings`)
        .then((r) => (r.ok ? r.json() : null)).then((d) => d && setS(d)).catch(() => {})} />

      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
};

export default DesktopGeneralPreferences;
