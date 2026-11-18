import React, { useState, useEffect } from 'react';
import { ExternalLink, Globe, Power } from 'lucide-react';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

export default function GatewayPreferences() {
  const [status, setStatus] = useState({});
  const [loading, setLoading] = useState(true);

  // WhatsApp direct launch & Linked Devices flow
  const [waNumber, setWaNumber] = useState(() => localStorage.getItem('sm_whatsapp_number') || '');
  const [waDraft, setWaDraft] = useState('');
  const [waBusy, setWaBusy] = useState(false);

  // Telegram inputs
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState(() => localStorage.getItem('sm_tg_chat_id') || '');
  const [tgBusy, setTgBusy] = useState(false);

  // Slack inputs (Socket Mode: a bot token and an app-level token)
  const [slBot, setSlBot] = useState('');
  const [slApp, setSlApp] = useState('');
  const [slBusy, setSlBusy] = useState(false);
  const [manifestCopied, setManifestCopied] = useState(false);

  const [messageNotice, setMessageNotice] = useState('');

  const unpair = async (platform) => {
    if (!window.confirm('Remove everyone paired with this bot? They will need a new code to use it again.')) return;
    try {
      await agentSettingsRequest(`/gateway/${platform}/unpair`, { method: 'POST' });
      await fetchStatus();
    } catch (err) {
      setMessageNotice(err.message || String(err));
    }
  };

  /* Only paired people can command the bot: it runs SMARAN on this computer. */
  const Pairing = ({ platform, info, command }) => (info?.running ? (
    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-[11px] space-y-1.5">
      <p className="font-semibold text-emerald-600 dark:text-emerald-300">
        Connected{info.name ? ` as @${info.name}` : ''} · {info.owners
          ? `${info.owners} paired ${info.owners === 1 ? 'person' : 'people'}`
          : 'nobody paired yet'}
      </p>
      {info.problem && (
        <p className="font-semibold text-amber-600 dark:text-amber-300">{info.problem}</p>
      )}
      {platform === 'telegram' && info.name && (
        <p className="text-zinc-600 dark:text-zinc-300">
          A bot cannot message you first: open its chat and press Start —{' '}
          <a href={`https://t.me/${info.name}`} target="_blank" rel="noopener noreferrer"
             className="font-bold text-indigo-600 hover:underline dark:text-indigo-300">open @{info.name} in Telegram</a>.
        </p>
      )}
      <p className="text-zinc-600 dark:text-zinc-300">
        Only paired people can give it tasks. To pair, send the bot this code:{' '}
        <code className="select-all rounded bg-zinc-200 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[12px] font-bold">{info.pair_code}</code>
        {' '}(or <span className="font-mono">{command} {info.pair_code}</span>) — it works once and changes after use.
      </p>
      <p className="text-zinc-500 dark:text-zinc-400">
        It stays connected: SMARAN reconnects it when it starts. It answers only while SMARAN is running on this computer.
      </p>
      {info.owners > 0 && (
        <button type="button" onClick={() => unpair(platform)} className="text-rose-500 hover:underline">Remove paired people</button>
      )}
    </div>
  ) : null);

  const fetchStatus = async () => {
    setLoading(true);
    try {
      setStatus(await agentSettingsRequest('/gateway/status'));
    } catch (err) {
      setMessageNotice(err.message);
      setStatus({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    localStorage.removeItem('sm_tg_token');
    localStorage.removeItem('sm_dc_token');
    fetchStatus();
    const timer = window.setInterval(() => {
      agentSettingsRequest('/gateway/status').then(setStatus).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const toggle = async (platform, body, setBusy, failed) => {
    setBusy(true);
    setMessageNotice('');
    try {
      if (status[platform]?.running) {
        await agentSettingsRequest(`/gateway/${platform}/stop`, { method: 'POST' });
      } else {
        const data = await agentSettingsRequest(`/gateway/${platform}/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!data.started) setMessageNotice(data.reason || failed);
      }
      await fetchStatus();
    } catch (err) {
      setMessageNotice(String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleTelegram = () => {
    localStorage.setItem('sm_tg_chat_id', tgChatId);
    return toggle('telegram', { token: tgToken.trim(), default_chat_id: tgChatId }, setTgBusy,
      'Telegram did not start. Check the bot token from @BotFather.');
  };

  const toggleSlack = () => toggle('slack', { token: slBot.trim(), app_token: slApp.trim() }, setSlBusy,
    'Slack did not start. Check both tokens.');

  const openWhatsAppChat = async () => {
    const clean = waNumber.trim();
    if (!clean) {
      setMessageNotice('Enter your WhatsApp phone number with country code first (e.g. 919876543210).');
      return;
    }
    localStorage.setItem('sm_whatsapp_number', clean);
    setWaBusy(true);
    setMessageNotice('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/office/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: 'whatsapp',
          to: clean,
          text: waDraft.trim() || 'Hi from SMARAN.AI',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `WhatsApp open failed (${res.status})`);
      setMessageNotice(data.note || 'Opened WhatsApp chat draft on this computer.');
    } catch (err) {
      setMessageNotice(err.message || String(err));
    } finally {
      setWaBusy(false);
    }
  };

  const copyManifest = async () => {
    try {
      const manifest = await agentSettingsRequest('/gateway/slack/manifest');
      await navigator.clipboard.writeText(JSON.stringify(manifest, null, 2));
      setManifestCopied(true);
      setTimeout(() => setManifestCopied(false), 2000);
    } catch (err) {
      setMessageNotice(String(err));
    }
  };

  const waSaved = Boolean(waNumber.trim());

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <div>
        <h3 className="text-lg font-black flex items-center gap-2">
          <Globe className="w-5 h-5 text-indigo-500" />
          Integrations &amp; Gateways
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
          Connect WhatsApp, Telegram, and Slack to launch tasks and receive updates from anywhere.
        </p>
      </div>

      {messageNotice && (
        <div role="alert" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-500 font-semibold">
          {messageNotice}
        </div>
      )}

      {/* 1. WhatsApp Card */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center shrink-0">WA</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black">WhatsApp</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  waSaved
                    ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                    : 'bg-zinc-500/10 text-zinc-500 border border-zinc-500/20'
                }`}>
                  {waSaved ? 'Number Saved' : 'Web / Direct Handoff'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Link WhatsApp Web via Linked Devices QR or open direct pre-filled chats.
              </p>
            </div>
          </div>
          <a
            href="https://web.whatsapp.com"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open WhatsApp Web
          </a>
        </div>

        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 rounded-xl bg-white/60 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800/80 px-3 py-2 leading-relaxed">
          WhatsApp&apos;s <strong>Linked Devices</strong> QR scanner only accepts official QR codes shown inside{' '}
          <strong>web.whatsapp.com</strong> or WhatsApp Desktop (the SMARAN phone app pairing QR lives in{' '}
          <em>Connectors &amp; Devices</em>). Use <strong>Open WhatsApp Web</strong> above to scan with Linked Devices, or send drafts below:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-zinc-500">WhatsApp Number (with country code)</label>
            <input
              type="text"
              placeholder="e.g. 919876543210"
              value={waNumber}
              onChange={(e) => {
                setWaNumber(e.target.value);
                localStorage.setItem('sm_whatsapp_number', e.target.value);
              }}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500">Message / Task Draft</label>
            <input
              type="text"
              placeholder="Message to pre-fill in WhatsApp"
              value={waDraft}
              onChange={(e) => setWaDraft(e.target.value)}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={waBusy || !waNumber.trim()}
            onClick={openWhatsAppChat}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3.5 py-1.5 text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {waBusy ? 'Opening…' : 'Open Chat in WhatsApp'}
          </button>
        </div>
      </div>

      {/* 2. Telegram Section */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-sky-500 text-white text-xs font-black flex items-center justify-center shrink-0">TG</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black">Telegram Gateway</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  status.telegram?.running
                    ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                    : 'bg-zinc-500/10 text-zinc-500 border border-zinc-500/20'
                }`}>
                  {loading ? 'Checking…' : !status.telegram ? 'Unavailable' : status.telegram.running ? 'Connected' : 'Stopped'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Run tasks in the background and receive answers straight in Telegram.
              </p>
            </div>
          </div>
          <button
            onClick={toggleTelegram}
            disabled={loading || !status.telegram || tgBusy || (!status.telegram?.running && !tgToken.trim())}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shrink-0 ${
              status.telegram?.running
                ? 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            } disabled:opacity-50`}
          >
            <Power className="w-3 h-3" />
            {tgBusy ? 'Please wait…' : status.telegram?.running ? 'Disconnect' : 'Connect'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-zinc-500">Bot Token (from @BotFather)</label>
            <input
              type="password"
              placeholder="123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
              disabled={status.telegram?.running}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500">Default Chat ID (optional)</label>
            <input
              type="text"
              placeholder="e.g. 987654321"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              disabled={status.telegram?.running}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono"
            />
          </div>
        </div>
        <Pairing platform="telegram" info={status.telegram} command="/pair" />
        {!status.telegram?.running && (
          <p className="text-[11px] text-zinc-500">
            Get the token from <b>@BotFather</b> in Telegram: send <code>/newbot</code>, choose a name, and copy the token it gives
            (it looks like <code>123456789:AAE…</code>).
          </p>
        )}
      </div>

      {/* 3. Slack Section */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-fuchsia-600 text-white text-xs font-black flex items-center justify-center shrink-0">SL</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black">Slack</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  status.slack?.running
                    ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                    : 'bg-zinc-500/10 text-zinc-500 border border-zinc-500/20'
                }`}>
                  {loading ? 'Checking…' : !status.slack ? 'Unavailable' : status.slack.running ? 'Connected' : 'Stopped'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                @mention SMARAN.AI in a team channel and the work runs on this workstation.
              </p>
            </div>
          </div>
          <button
            onClick={toggleSlack}
            disabled={loading || !status.slack || slBusy || (!status.slack?.running && (!slBot.trim() || !slApp.trim()))}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shrink-0 ${
              status.slack?.running
                ? 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            } disabled:opacity-50`}
          >
            <Power className="w-3 h-3" />
            {slBusy ? 'Please wait…' : status.slack?.running ? 'Disconnect' : 'Connect'}
          </button>
        </div>
        {!status.slack?.running && (
          <>
            <ol className="list-decimal space-y-1 pl-4 text-[11px] text-zinc-600 dark:text-zinc-300">
              <li>
                <button type="button" onClick={copyManifest} className="font-bold text-indigo-600 hover:underline dark:text-indigo-300">
                  {manifestCopied ? 'Copied ✓' : 'Copy the app manifest'}
                </button>
                , then on <a href="https://api.slack.com/apps" target="_blank" rel="noopener noreferrer" className="font-bold text-indigo-600 hover:underline dark:text-indigo-300">api.slack.com/apps</a> choose
                Create New App → From a manifest, pick your workspace and paste it.
              </li>
              <li>Basic Information → App-Level Tokens → Generate, with the <code>connections:write</code> scope: that is the <code>xapp-</code> token.</li>
              <li>Install App → Install to your workspace, then copy the Bot User OAuth Token: that is the <code>xoxb-</code> token.</li>
            </ol>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="text-[11px] font-semibold text-zinc-500">Bot token (xoxb-)
                <input type="password" placeholder="xoxb-…" value={slBot} onChange={(e) => setSlBot(e.target.value)}
                       className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono" />
              </label>
              <label className="text-[11px] font-semibold text-zinc-500">App-level token (xapp-)
                <input type="password" placeholder="xapp-…" value={slApp} onChange={(e) => setSlApp(e.target.value)}
                       className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono" />
              </label>
            </div>
            <p className="text-[11px] text-zinc-500">
              SMARAN connects out to Slack from this computer (Socket Mode) - no public address or open port. Both tokens are kept encrypted on this PC.
            </p>
          </>
        )}
        <Pairing platform="slack" info={status.slack} command="pair" />
        {status.slack?.running && (
          <p className="text-[11px] text-zinc-500">
            In Slack, message the app directly or @mention it in a channel (it answers in the thread). Commands are plain
            words - <code>dots</code>, <code>dot News: what changed?</code>, <code>approve &lt;id&gt;</code>, <code>task …</code>.
          </p>
        )}
      </div>
    </div>
  );
}
