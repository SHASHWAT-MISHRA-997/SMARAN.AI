import React, { useEffect, useState } from 'react';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { device } from '../utils/devicePlugin';
import { FLOAT_VIEWS, getFloatView, setFloatView } from '../utils/floatView';
import { heySmaranOn, setHeySmaran } from '../utils/wakeSetting';
import {
  startWakeListening, stopBackgroundListening, overlayAllowed, openOverlaySettings,
  notificationsAllowed, requestNotifications,
} from '../utils/deviceControl';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/* Which voice answers in a call. Gemini Live was built and worked, but the
   only switch for it had been removed from the call header (it sat beside the
   model chip with near-identical words), so nobody could turn it on. It lives
   here now, once, and says what each choice does and sends. */
function CallVoice() {
  const [engine, setEngine] = useState(() => (localStorage.getItem('sm_voice_engine') === 'gemini' ? 'gemini' : 'local'));
  const [live, setLive] = useState(null);
  useEffect(() => {
    if (isNativeApp() && !loadLink()?.url) {
      setLive({ available: false, reason: 'Pair this phone with SMARAN.AI on your PC to use Gemini Live.' });
      return;
    }
    fetchWithAuth(`${API_BASE}/api/voice/live/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setLive(d || { available: false, reason: 'Could not check.' }))
      .catch(() => setLive({ available: false, reason: 'Could not check.' }));
  }, []);
  const choose = (value) => {
    localStorage.setItem('sm_voice_engine', value);
    setEngine(value);
  };
  const [natural, setNatural] = useState(() => localStorage.getItem('sm_voice_natural') !== 'false');
  const chooseNatural = (on) => {
    localStorage.setItem('sm_voice_natural', String(on));
    setNatural(on);
  };
  const card = (on) => `p-3.5 rounded-2xl border text-left transition disabled:opacity-40 disabled:cursor-not-allowed ${
    on ? 'border-indigo-500 bg-indigo-500/10 font-bold' : 'border-line bg-sunken hover:border-line-strong'}`;
  const geminiReady = Boolean(live?.available);
  return (
    <div className="border-b border-line pb-4 space-y-2">
      <label className="text-sm font-semibold text-ink block">Voice in calls</label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button type="button" onClick={() => choose('local')} className={card(engine === 'local')} aria-pressed={engine === 'local'}>
          <div className="text-xs font-bold text-ink">{isNativeApp() ? 'This phone' : 'This computer'}</div>
          <div className="text-[11px] text-ink-muted mt-1">
            {isNativeApp()
              ? 'Android handles voice input on this phone and your chosen AI model answers. Replies use the selected voice; cloud AI requests need an internet connection.'
              : "Your speech is understood on this computer and the chosen model answers. English replies are spoken offline; Hindi, Hinglish and other languages use Microsoft's online voices."}
          </div>
        </button>
        <button type="button" onClick={() => choose('gemini')} disabled={!geminiReady && engine !== 'gemini'}
                className={card(engine === 'gemini')} aria-pressed={engine === 'gemini'}>
          <div className="text-xs font-bold text-ink">Gemini Live</div>
          <div className="text-[11px] text-ink-muted mt-1">
            Google&apos;s real-time voice, as in the Gemini app: natural in Hindi, Hinglish and other languages, and you can
            interrupt it. Uses your Gemini key - your voice and the conversation go to Google.
          </div>
        </button>
      </div>
      <p className="text-[11px] text-ink-faint">
        {engine === 'gemini'
          ? (geminiReady
            ? 'On: calls are answered by Gemini Live. If it cannot be reached, the call shows why and uses the standard voice flow.'
            : `Chosen, but not available: ${live?.reason || 'checking…'}`)
          : (live && !geminiReady
            ? `Gemini Live is off. ${live.reason || ''}`
            : 'Gemini Live is off: calls use the standard voice flow and your chosen AI provider.')}
      </p>
      {engine === 'gemini' && (
        <label className="flex items-center justify-between gap-4 cursor-pointer pt-1">
          <div>
            <div className="text-xs font-semibold text-ink">Natural human voice</div>
            <div className="text-[11px] text-ink-muted">
              Uses Gemini&apos;s native-audio model - the same kind of voice as the Gemini app - and talks like a person on
              a call instead of a scripted character. Starts about a second slower.
            </div>
          </div>
          <input
            type="checkbox"
            checked={natural}
            onChange={(e) => chooseNatural(e.target.checked)}
            className="h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
            aria-label="Natural human voice"
          />
        </label>
      )}
    </div>
  );
}

/* Which voice reads replies aloud - the same for every model, local or cloud,
   because the voice is applied to the reply text, not by the model. */
function ReadAloudVoice() {
  const [voice, setVoice] = useState(() => (localStorage.getItem('sm_read_voice') === 'gemini' ? 'gemini' : 'standard'));
  const [gemini, setGemini] = useState(null);
  useEffect(() => {
    if (isNativeApp() && !loadLink()?.url) { setGemini(false); return; }
    fetchWithAuth(`${API_BASE}/api/voice/live/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setGemini(Boolean(d?.available)))
      .catch(() => setGemini(false));
  }, []);
  const choose = (value) => { localStorage.setItem('sm_read_voice', value); setVoice(value); };
  const card = (on) => `p-3.5 rounded-2xl border text-left transition disabled:opacity-40 disabled:cursor-not-allowed ${
    on ? 'border-indigo-500 bg-indigo-500/10 font-bold' : 'border-line bg-sunken hover:border-line-strong'}`;
  return (
    <div className="border-b border-line pb-4 space-y-2">
      <label className="text-sm font-semibold text-ink block">Read-aloud voice (every model)</label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button type="button" onClick={() => choose('standard')} className={card(voice === 'standard')} aria-pressed={voice === 'standard'}>
          <div className="text-xs font-bold text-ink">Standard</div>
          <div className="text-[11px] text-ink-muted mt-1">
            {isNativeApp()
              ? 'Reads replies aloud on this phone using the selected voice. Some voices require an internet connection.'
              : "Starts in about a second. English offline on this computer; Hindi and other languages use Microsoft's online voices."}
          </div>
        </button>
        <button type="button" onClick={() => choose('gemini')} disabled={gemini === false && voice !== 'gemini'}
                className={card(voice === 'gemini')} aria-pressed={voice === 'gemini'}>
          <div className="text-xs font-bold text-ink">Gemini natural voice</div>
          <div className="text-[11px] text-ink-muted mt-1">
            Google&apos;s voice for every reply, whichever model wrote it. Takes about 5 seconds to start; the reply text
            goes to Google with your Gemini key.
          </div>
        </button>
      </div>
      <p className="text-[11px] text-ink-faint">
        {voice === 'gemini'
          ? (gemini === false
            ? (isNativeApp() && !loadLink()?.url ? 'Gemini read-aloud requires a paired PC. Replies on this phone use Standard.' : 'Chosen, but there is no Gemini key - replies use Standard. Add one in Model Hub → Cloud Provider Keys.')
            : 'On: replies are read in the Gemini voice. If Google cannot answer (no connection, or the key’s free allowance is used up), Standard reads it instead.')
          : 'Gemini voice is off: nothing is sent to Google to read replies aloud.'}
      </p>
    </div>
  );
}

export default function VoicePreferences() {
  const [microphones, setMicrophones] = useState([]);
  const [selectedMic, setSelectedMic] = useState(() => localStorage.getItem('sm_voice_mic') || 'default');
  const [voices, setVoices] = useState([]);
  const [selectedVoice, setSelectedVoice] = useState(() => localStorage.getItem('sm_tts_voice') || '');
  // The same choice the voice call makes with its character switch: the drawn
  // character speaks with a female voice, the Energy Core with a male one.
  // (This used to save sm_persona_gender, which nothing read.)
  const [personaGender, setPersonaGender] = useState(() =>
    (localStorage.getItem('sm_show_avatar') === 'false' ? 'male' : (localStorage.getItem('sm_voice_gender') || 'female')));
  const [continuousDictation, setContinuousDictation] = useState(() => localStorage.getItem('sm_continuous_dictation') !== 'false');
  const [testNotice, setTestNotice] = useState('');
  const [floatView, setFloatViewState] = useState(getFloatView);
  const [heySmaran, setHeySmaranState] = useState(heySmaranOn);
  const [wakeNotice, setWakeNotice] = useState('');
  /* Android 14+ will not let SMARAN come forward from another app when it
     hears "Hey SMARAN" unless it may display over other apps - the wake was
     heard and then "Background activity launch blocked". Shown, and
     re-checked on return from Android's settings page. */
  const [overlayOk, setOverlayOk] = useState(true);
  /* Notifications: SMARAN never asked for them, so on Android 13+ the
     "SMARAN heard you - tap to talk" and "stopped listening" notices were
     dropped and a wake that could not open the app looked like nothing. */
  const [notifyOk, setNotifyOk] = useState(true);
  const checkNotify = () => notificationsAllowed().then(setNotifyOk);
  const askNotify = async () => {
    await requestNotifications();
    // Android's own dialog does not hide the page, so look again while it is up.
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await notificationsAllowed()) { setNotifyOk(true); return; }
    }
  };
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    const check = () => { overlayAllowed().then(setOverlayOk); checkNotify(); };
    check();
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const handleHeySmaran = async (on) => {
    setWakeNotice('');
    if (!on) {
      setHeySmaran(false);
      setHeySmaranState(false);
      await stopBackgroundListening();
      return;
    }
    const result = await startWakeListening();
    if (!result.listening) {
      setWakeNotice(result.reason === 'microphone-permission'
        ? 'SMARAN needs the microphone for this. Allow it, then switch this on again.'
        : 'Android would not start listening. Try again with SMARAN open.');
      return;
    }
    setHeySmaran(true);
    setHeySmaranState(true);
  };

  const handleFloatView = (id) => {
    setFloatView(id);
    setFloatViewState(id);
  };

  useEffect(() => {
    // Enumerate microphones
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices()
        .then(devices => {
          const audioInputs = devices.filter(d => d.kind === 'audioinput');
          setMicrophones(audioInputs);
        })
        .catch(() => {});
    }

    // Enumerate TTS voices (the picker is not shown on the phone)
    if (!isNativeApp() && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const updateVoices = () => {
        const available = window.speechSynthesis.getVoices();
        setVoices(available);
        if (!selectedVoice && available.length > 0) {
          const defaultV = available.find(v => v.lang.startsWith('en') || v.lang.startsWith('hi')) || available[0];
          if (defaultV) {
            setSelectedVoice(defaultV.name);
            localStorage.setItem('sm_tts_voice', defaultV.name);
          }
        }
      };
      updateVoices();
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }
  }, [selectedVoice]);

  const handleMicChange = (id) => {
    setSelectedMic(id);
    localStorage.setItem('sm_voice_mic', id);
  };

  const handleVoiceChange = (name) => {
    setSelectedVoice(name);
    localStorage.setItem('sm_tts_voice', name);
  };

  const handleGenderChange = (gender) => {
    setPersonaGender(gender);
    localStorage.setItem('sm_voice_gender', gender);
    localStorage.setItem('sm_show_avatar', String(gender === 'female'));
    window.dispatchEvent(new CustomEvent('smaran:persona-changed', { detail: { gender } }));
  };

  const handleContinuousToggle = (val) => {
    setContinuousDictation(val);
    localStorage.setItem('sm_continuous_dictation', String(val));
  };

  /* Named once because both the warning under the dropdown and the
     Test Voice guard say it. */
  const noVoicesHelp = 'No speech voices are installed on this system. Add a text-to-speech '
    + 'voice in your operating system settings, then reopen this panel.';

  const testVoicePlayback = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTestNotice('Speech synthesis is not supported on this browser.');
      return;
    }
    /* With no voices installed, speak() accepts the utterance and does
       nothing: no sound, and neither onend nor onerror ever fires. The notice
       below used to sit on "Playing test voice sample…" for ever, which reads
       as a button that half worked. Observed on a phone that had Google TTS
       installed but no default engine selected - `tts_default_synth` was unset,
       so getVoices() returned an empty list. */
    if (!voices.length) {
      setTestNotice(noVoicesHelp);
      return;
    }
    window.speechSynthesis.cancel();
    // English unless a different language was chosen. The sample used to be
    // Hinglish for everybody, including people who had never picked it.
    const speakingHindi = /^(hi|mr|ne|sa)$/.test(
      (localStorage.getItem('sm_response_language') || 'en').toLowerCase(),
    );
    const sampleText = speakingHindi
      ? (personaGender === 'female'
        ? 'Namaste! Main SMARAN hoon, aapki AI saathi. Main aapki kya madad kar sakti hoon?'
        : 'Namaste! Main SMARAN Energy Core hoon. Main aapke system aur desktop ko control kar sakta hoon.')
      : (personaGender === 'female'
        ? 'Hello, I am SMARAN, your AI companion. How can I help you today?'
        : 'Hello, I am the SMARAN Energy Core. I can control your system and desktop.');
    const utterance = new SpeechSynthesisUtterance(sampleText);
    const chosen = voices.find(v => v.name === selectedVoice);
    if (chosen) utterance.voice = chosen;
    utterance.rate = 1.0;
    utterance.pitch = personaGender === 'female' ? 1.05 : 0.95;
    // Nothing guarantees a callback, so the notice is not left hanging on one.
    let settled = false;
    const finish = (message) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(watchdog);
      setTestNotice(message);
    };
    const watchdog = window.setTimeout(
      () => finish('No sound came back from the speech engine. Check the device volume and the TTS engine in system settings.'),
      8000,
    );
    utterance.onend = () => finish('Playback finished.');
    utterance.onerror = () => finish('Playback error.');
    setTestNotice('Playing test voice sample…');
    window.speechSynthesis.speak(utterance);
  };

  return (
    <section className="space-y-6 text-ink" aria-label="Voice and speech preferences">
      <div>
        <h3 className="text-lg font-bold text-ink">Voice & Speech Preferences</h3>
        <p className="text-sm text-ink-muted">Configure microphone capture, character persona voice, and dictation settings.</p>
      </div>

      {/* Microphone Selection */}
      <div className="border-b border-line pb-4 space-y-2">
        <label htmlFor="sm-mic-select" className="text-sm font-semibold text-ink flex items-center justify-between">
          <span>Input Microphone</span>
          <span className="text-xs text-ink-faint">{microphones.length} detected</span>
        </label>
        <select
          id="sm-mic-select"
          className="w-full rounded-xl border border-line bg-sunken p-2.5 text-xs text-ink outline-none"
          value={selectedMic}
          onChange={e => handleMicChange(e.target.value)}
        >
          <option value="default">Default System Microphone</option>
          {microphones.map(mic => (
            <option key={mic.deviceId} value={mic.deviceId}>
              {mic.label || `Microphone (${mic.deviceId.slice(0, 8)})`}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-ink-faint">{isNativeApp()
          ? "Voice input uses Android's speech service. Your chosen AI provider receives the resulting text. No hidden recordings are saved."
          : 'Audio is processed locally and never recorded silently in the background.'}</p>
      </div>

      {/* Persona Character & Gender */}
      <div className="border-b border-line pb-4 space-y-2">
        <label className="text-sm font-semibold text-ink block">Character Persona & Gender</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleGenderChange('female')}
            className={`p-3.5 rounded-2xl border text-left transition ${
              personaGender === 'female'
                ? 'border-indigo-500 bg-indigo-500/10 font-bold'
                : 'border-line bg-sunken hover:border-line-strong'
            }`}
          >
            <div className="text-xs font-bold text-ink">{import.meta.env.VITE_STORE_BUILD === '1' ? 'Female voice' : 'AMARYA / MYRA'}</div>
            <div className="text-[11px] text-ink-muted mt-1">Natural female persona. Uses feminine grammar.</div>
          </button>
          <button
            type="button"
            onClick={() => handleGenderChange('male')}
            className={`p-3.5 rounded-2xl border text-left transition ${
              personaGender === 'male'
                ? 'border-indigo-500 bg-indigo-500/10 font-bold'
                : 'border-line bg-sunken hover:border-line-strong'
            }`}
          >
            <div className="text-xs font-bold text-ink">Energy Core</div>
            <div className="text-[11px] text-ink-muted mt-1">Natural male persona. Uses masculine grammar.</div>
          </button>
        </div>
      </div>

      <ReadAloudVoice />

      <CallVoice />

      {/* "Hey SMARAN", always listening. Phone only: the desktop has its own
          wake phrase, which listens while the app is open. */}
      {isNativeApp() && (
        <div className="border-b border-line pb-4 space-y-2">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-ink">“Hey SMARAN” — always listening</div>
              <div className="text-[11px] text-ink-muted">
                Say “Hey SMARAN”, “Hey Amarya”, “Hey Myra” or “Hey Jarvis” from any app, even with
                music playing. It listens offline, on the phone; nothing is sent anywhere until you
                say the name. Android shows a notification while it listens - Stop is there too.
              </div>
            </div>
            <input
              type="checkbox"
              checked={heySmaran}
              onChange={e => handleHeySmaran(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
              aria-label="Hey SMARAN, always listening"
            />
          </label>
          {wakeNotice && <p className="text-xs text-amber-400">{wakeNotice}</p>}
          {heySmaran && !notifyOk && (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
              <p className="text-[11px] text-ink-muted">
                Notifications are off, so you cannot see when SMARAN heard you or stopped listening.
              </p>
              <button type="button" onClick={askNotify}
                      className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white">
                Allow
              </button>
            </div>
          )}
          {heySmaran && (
            overlayOk ? (
              <p className="text-[11px] text-emerald-500">Opens by itself from any app when it hears you.</p>
            ) : (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
                <p className="text-[11px] text-ink-muted">
                  From another app, Android only lets SMARAN show a notification when it hears you. To open the
                  call by itself, allow <span className="font-semibold text-ink">Display over other apps</span>.
                </p>
                <button type="button" onClick={() => openOverlaySettings()}
                        className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white">
                  Allow
                </button>
              </div>
            )
          )}
        </div>
      )}

      {isNativeApp() && (
        <div className="border-b border-line pb-4 space-y-2">
          <div className="text-sm font-semibold text-ink">Phone actions (optional)</div>
          <p className="text-[11px] text-ink-muted">
            With permission for each request, describe one screen, tap an exact label, scroll or type a draft using Android Accessibility. Screen images go only to your selected AI provider after you approve.
            Read the disclosure before deciding whether to enable access. Chat and voice do not require it.
          </p>
          <button type="button" onClick={() => device.openAccessibilitySettings().catch(() => {})}
                  className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white">
            Review optional Accessibility access
          </button>
        </div>
      )}

      {/* The floating window. Only the phone app floats when it opens
          another app, so only the phone app offers the choice. */}
      {isNativeApp() && (
        <div className="border-b border-line pb-4 space-y-2" role="radiogroup" aria-labelledby="sm-float-view-label">
          <div id="sm-float-view-label" className="text-sm font-semibold text-ink">Floating window</div>
          <p className="text-[11px] text-ink-faint">
            What the small window in the corner shows when SMARAN opens another app.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FLOAT_VIEWS.map((view) => (
              <button
                key={view.id}
                type="button"
                role="radio"
                aria-checked={floatView === view.id}
                onClick={() => handleFloatView(view.id)}
                className={`p-3 rounded-2xl border text-left transition ${
                  floatView === view.id
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-line bg-sunken hover:border-line-strong'
                }`}
              >
                <div className="text-xs font-bold text-ink">{view.label}</div>
                <div className="text-[11px] text-ink-muted mt-0.5">{view.hint}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TTS Voice Selection & Preview. Not on the phone: the Android
          WebView lists no speech voices, so the picker only ever read "No
          voices installed" and Test Voice did nothing. The phone speaks
          with the persona's own voice instead. */}
      {!isNativeApp() && (
      <div className="border-b border-line pb-4 space-y-2">
        <label htmlFor="sm-tts-select" className="text-sm font-semibold text-ink flex items-center justify-between">
          <span>Speech Synthesizer Voice</span>
          <span className="text-xs text-ink-faint">{voices.length} voices available</span>
        </label>
        <p className="text-[11px] text-ink-faint">
          {import.meta.env.VITE_STORE_BUILD === '1'
            ? 'Gemini Live uses the Aoede voice for the female voice, and Orus for Energy Core.'
            : 'Gemini Live uses the reference Aoede voice for Amarya and Myra, and Orus for Energy Core.'}{' '}
          This picker applies only to the local browser or Android fallback voice.
        </p>
        <div className="flex gap-2">
          <select
            id="sm-tts-select"
            className="flex-1 rounded-xl border border-line bg-sunken p-2.5 text-xs text-ink outline-none disabled:opacity-50"
            value={selectedVoice}
            onChange={e => handleVoiceChange(e.target.value)}
            disabled={!voices.length}
          >
            {voices.length
              ? voices.map(v => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))
              : <option value="">No voices installed</option>}
          </select>
          <button
            type="button"
            onClick={testVoicePlayback}
            disabled={!voices.length}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold shrink-0 transition"
          >
            Test Voice
          </button>
        </div>
        {/* No standing warning here. A block of amber text sat under this
            dropdown on every install with no system voices, which is most
            phones, and it was shouting instructions at people who had not
            asked for anything. The dropdown already reads "No voices
            installed", and the same explanation still appears - once, and
            only if somebody presses Test Voice and nothing happens. */}
        {testNotice && <p className="text-xs leading-relaxed text-indigo-400 mt-1">{testNotice}</p>}
      </div>
      )}

      {/* Dictation Settings */}
      <div className="space-y-3">
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-ink">Continuous Spoken Dictation</div>
            <div className="text-[11px] text-ink-muted">Preserve complete sentences and pauses without cutting off speech early.</div>
          </div>
          <input
            type="checkbox"
            checked={continuousDictation}
            onChange={e => handleContinuousToggle(e.target.checked)}
            className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>
      </div>
    </section>
  );
}
