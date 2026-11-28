import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, ExternalLink, Globe, Loader2, Power, QrCode, Send, Unlink } from 'lucide-react';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

export default function GatewayPreferences() {
  const [status, setStatus] = useState({});
  const [loading, setLoading] = useState(true);

  // WhatsApp 2-way Linked Device gateway & direct messaging
  const [waNumber, setWaNumber] = useState(() => localStorage.getItem('sm_whatsapp_number') || '');
  const [waDraft, setWaDraft] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [waSendBusy, setWaSendBusy] = useState(false);
  const [waTriggerMode, setWaTriggerMode] = useState('self_and_mention');

  // Telegram inputs
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState(() => localStorage.getItem('sm_tg_chat_id') || '');
  const [tgBusy, setTgBusy] = useState(false);

  // Slack inputs (Socket Mode: a bot token and an app-level token)
  const [slBot, setSlBot] = useState('');
  const [slApp, setSlApp] = useState('');
  const [slBusy, setSlBusy] = useState(false);
  const [manifestCopied, setManifestCopied] = useState(false);

  // Discord inputs (Gateway v10 WebSocket + Bot Token)
  const [dcToken, setDcToken] = useState('');
  const [dcChannelId, setDcChannelId] = useState('');
  const [dcBusy, setDcBusy] = useState(false);

  const [messageNotice, setMessageNotice] = useState('');

  const fetchStatus = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await agentSettingsRequest('/gateway/status');
      setStatus(data || {});
      if (data?.whatsapp?.trigger_mode) {
        setWaTriggerMode(data.whatsapp.trigger_mode);
      }
    } catch (err) {
      if (!silent) {
        setMessageNotice(err.message);
        setStatus({});
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    localStorage.removeItem('sm_tg_token');
    localStorage.removeItem('sm_dc_token');
    fetchStatus(false);
  }, [fetchStatus]);

  const waState = status.whatsapp?.state || 'stopped';
  const waFastPoll = waState === 'starting' || waState === 'qr_ready';

  useEffect(() => {
    const intervalMs = waFastPoll ? 2000 : 5000;
    const timer = window.setInterval(() => {
      fetchStatus(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [waFastPoll, fetchStatus]);

  const unpair = async (platform) => {
    if (!window.confirm('Remove everyone paired with this bot? They will need a new code to use it again.')) return;
    try {
      await agentSettingsRequest(`/gateway/${platform}/unpair`, { method: 'POST' });
      await fetchStatus(false);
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
      <p className="text-zinc-600 dark:text-zinc-400">
        It stays connected: SMARAN reconnects it when it starts. It answers only while SMARAN is running on this computer.
      </p>
      {info.owners > 0 && (
        <button type="button" onClick={() => unpair(platform)} className="text-rose-500 hover:underline">Remove paired people</button>
      )}
    </div>
  ) : null);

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
      await fetchStatus(false);
    } catch (err) {
      setMessageNotice(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleWhatsApp = () => toggle(
    'whatsapp',
    { trigger_mode: waTriggerMode, default_chat_id: waNumber.trim() || undefined },
    setWaBusy,
    'WhatsApp gateway could not start. Make sure Microsoft Edge or Google Chrome is installed.'
  );

  const unlinkWhatsApp = async () => {
    if (!window.confirm('Unlink this WhatsApp account and clear its saved session from this computer?')) return;
    setWaBusy(true);
    setMessageNotice('');
    try {
      await agentSettingsRequest('/gateway/whatsapp/unlink', { method: 'POST' });
      setMessageNotice('WhatsApp device unlinked. Click Connect WhatsApp anytime to scan a new QR.');
      await fetchStatus(false);
    } catch (err) {
      setMessageNotice(err.message || String(err));
    } finally {
      setWaBusy(false);
    }
  };

  const updateWhatsAppMode = async (mode) => {
    setWaTriggerMode(mode);
    try {
      const updated = await agentSettingsRequest('/gateway/whatsapp/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger_mode: mode }),
      });
      setStatus((prev) => ({ ...prev, whatsapp: updated }));
    } catch (err) {
      setMessageNotice(err.message || String(err));
    }
  };

  const toggleTelegram = () => {
    localStorage.setItem('sm_tg_chat_id', tgChatId);
    return toggle('telegram', { token: tgToken.trim(), default_chat_id: tgChatId }, setTgBusy,
      'Telegram did not start. Check the bot token from @BotFather.');
  };

  const toggleSlack = () => toggle('slack', { token: slBot.trim(), app_token: slApp.trim() }, setSlBusy,
    'Slack did not start. Check both tokens.');

  const toggleDiscord = () => toggle(
    'discord',
    { token: dcToken.trim(), default_chat_id: dcChannelId.trim() || undefined },
    setDcBusy,
    'Discord did not start. Check your bot token and Message Content Intent.'
  );

  const sendOrOpenWhatsApp = async () => {
    const clean = waNumber.trim();
    if (!clean) {
      setMessageNotice('Enter a WhatsApp phone number with country code first (e.g. 919876543210).');
      return;
    }
    localStorage.setItem('sm_whatsapp_number', clean);
    setWaSendBusy(true);
    setMessageNotice('');
    try {
      if (status.whatsapp?.connected) {
        const data = await agentSettingsRequest('/gateway/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: clean,
            text: waDraft.trim() || 'Hi from SMARAN.AI',
          }),
        });
        setMessageNotice(data.reason || 'Message sent directly on WhatsApp.');
        setWaDraft('');
      } else {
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
      }
    } catch (err) {
      setMessageNotice(err.message || String(err));
    } finally {
      setWaSendBusy(false);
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

  const wa = status.whatsapp || {};
  const waStatusBadge = (() => {
    if (loading && !status.whatsapp) return { label: 'Checking…', cls: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20' };
    if (wa.connected) return { label: 'Connected · Live', cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' };
    if (wa.state === 'qr_ready') return { label: 'Scan QR in WhatsApp', cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30' };
    if (wa.state === 'starting') return { label: 'Starting session…', cls: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' };
    if (wa.state === 'error') return { label: 'Error', cls: 'bg-rose-500/15 text-rose-500 border-rose-500/30' };
    return { label: wa.has_saved_session ? 'Session Saved · Stopped' : 'Not Connected', cls: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20' };
  })();

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <div>
        <h3 className="text-lg font-black flex items-center gap-2">
          <Globe className="w-5 h-5 text-indigo-500" />
          Integrations &amp; Gateways
        </h3>
        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
          Connect WhatsApp, Telegram, and Slack to chat with SMARAN.AI, run autonomous tasks, and receive live replies from anywhere.
        </p>
      </div>

      {messageNotice && (
        <div role="alert" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-500 font-semibold">
          {messageNotice}
        </div>
      )}

      {/* 1. WhatsApp 2-Way Linked Device Card */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center shrink-0">WA</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-black">WhatsApp Gateway</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${waStatusBadge.cls}`}>
                  {waStatusBadge.label}
                </span>
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Link WhatsApp via official Linked Devices QR inside SMARAN.AI for real 2-way AI replies and /task execution.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(wa.connected || wa.has_saved_session) && (
              <button
                type="button"
                disabled={waBusy}
                onClick={unlinkWhatsApp}
                title="Unlink WhatsApp device and wipe saved session"
                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs font-bold text-rose-500 transition disabled:opacity-50 cursor-pointer"
              >
                <Unlink className="w-3 h-3" />
                Unlink
              </button>
            )}
            <button
              type="button"
              onClick={toggleWhatsApp}
              disabled={loading || waBusy}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                wa.running
                  ? 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500'
              } disabled:opacity-50`}
            >
              {waBusy || wa.state === 'starting' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : wa.running ? (
                <Power className="w-3.5 h-3.5" />
              ) : (
                <QrCode className="w-3.5 h-3.5" />
              )}
              {waBusy
                ? 'Please wait…'
                : wa.running
                  ? 'Disconnect'
                  : wa.has_saved_session
                    ? 'Reconnect WhatsApp'
                    : 'Connect WhatsApp'}
            </button>
          </div>
        </div>

        {wa.problem && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-semibold">
            {wa.problem}
          </div>
        )}

        {/* Starting Spinner */}
        {wa.running && wa.state === 'starting' && (
          <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4 flex items-center gap-3 text-xs text-zinc-600 dark:text-zinc-300">
            <Loader2 className="w-5 h-5 text-indigo-400 animate-spin shrink-0" />
            <div>
              <p className="font-bold text-zinc-900 dark:text-white">Starting WhatsApp Web session…</p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Fetching official Linked Devices QR code (takes 2–5 seconds).
              </p>
            </div>
          </div>
        )}

        {/* Live Official WhatsApp Web QR Code */}
        {wa.running && wa.state === 'qr_ready' && wa.qr_data_url && (
          <div className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-zinc-950 p-4 flex flex-col sm:flex-row items-center gap-4">
            <div className="bg-white p-3 rounded-2xl shadow-md border border-zinc-200 shrink-0">
              <img
                src={wa.qr_data_url}
                alt="WhatsApp Linked Devices QR code"
                className="w-48 h-48 block object-contain"
              />
            </div>
            <div className="space-y-2 text-xs flex-1 min-w-0">
              <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <QrCode className="w-4 h-4" />
                Scan with WhatsApp on your phone
              </p>
              <ol className="list-decimal pl-4 space-y-1 text-zinc-600 dark:text-zinc-300 leading-relaxed">
                <li>Open <strong>WhatsApp</strong> on your phone.</li>
                <li>Tap <strong>Menu (⋮)</strong> or <strong>Settings</strong> → <strong>Linked devices</strong> → <strong>Link a device</strong>.</li>
                <li>Point your phone at this QR code. SMARAN.AI connects automatically and stays linked across restarts.</li>
              </ol>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                QR refreshes automatically if it expires. Your session stays 100% local on this computer.
              </p>
            </div>
          </div>
        )}

        {/* Connected Live Panel */}
        {wa.connected && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Linked{wa.account_name ? ` · ${wa.account_name}` : ''} · Listening live on WhatsApp
              </p>
              <span className="text-[11px] font-mono text-emerald-600/80 dark:text-emerald-300/80">
                {wa.messages_handled || 0} replies sent
              </span>
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Send any message in <strong>Message Yourself (You)</strong> on WhatsApp, or start a chat message with{' '}
              <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 font-mono">@smaran</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 font-mono">/task …</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 font-mono">/dots</code>, or{' '}
              <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 font-mono">/status</code>.
            </p>
            {wa.last_message?.preview && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                Last handled ({wa.last_message.from}): &ldquo;{wa.last_message.preview}&rdquo;
              </p>
            )}
          </div>
        )}

        {/* Trigger Mode Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white/60 dark:bg-zinc-950/60 px-3 py-2 text-xs">
          <div>
            <p className="font-bold text-[11px] text-zinc-800 dark:text-zinc-200">Auto-Reply Scope</p>
            <p className="text-[10px] text-zinc-600 dark:text-zinc-400">
              Choose which WhatsApp messages SMARAN.AI automatically answers.
            </p>
          </div>
          <select
            value={waTriggerMode}
            onChange={(e) => updateWhatsAppMode(e.target.value)}
            className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold outline-none"
          >
            <option value="self_and_mention">Message Yourself + @smaran / /task (Recommended)</option>
            <option value="all_unread">Message Yourself + All Unread 1:1 DMs</option>
          </select>
        </div>

        {/* Direct Send / Fallback Draft */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">WhatsApp Number (with country code)</label>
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
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
              {wa.connected ? 'Direct WhatsApp Message' : 'Message Draft (wa.me fallback)'}
            </label>
            <input
              type="text"
              placeholder={wa.connected ? 'Type message to send directly…' : 'Message to pre-fill in WhatsApp'}
              value={waDraft}
              onChange={(e) => setWaDraft(e.target.value)}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={waSendBusy || !waNumber.trim()}
            onClick={sendOrOpenWhatsApp}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3.5 py-1.5 text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            {wa.connected ? <Send className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
            {waSendBusy
              ? (wa.connected ? 'Sending…' : 'Opening…')
              : (wa.connected ? 'Send Directly on WhatsApp' : 'Open Chat Draft in WhatsApp')}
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
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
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
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Bot Token (from @BotFather)</label>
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
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Default Chat ID (optional)</label>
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
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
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
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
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
              <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Bot token (xoxb-)
                <input type="password" placeholder="xoxb-…" value={slBot} onChange={(e) => setSlBot(e.target.value)}
                       className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono" />
              </label>
              <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">App-level token (xapp-)
                <input type="password" placeholder="xapp-…" value={slApp} onChange={(e) => setSlApp(e.target.value)}
                       className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono" />
              </label>
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
              SMARAN connects out to Slack from this computer (Socket Mode) - no public address or open port. Both tokens are kept encrypted on this PC.
            </p>
          </>
        )}
        <Pairing platform="slack" info={status.slack} command="pair" />
        {status.slack?.running && (
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
            In Slack, message the app directly or @mention it in a channel (it answers in the thread). Commands are plain
            words - <code>dots</code>, <code>dot News: what changed?</code>, <code>approve &lt;id&gt;</code>, <code>task …</code>.
          </p>
        )}
      </div>

      {/* 4. Discord Section */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-indigo-500 text-white text-xs font-black flex items-center justify-center shrink-0">DC</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black">Discord Gateway</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  status.discord?.running
                    ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                    : 'bg-zinc-500/10 text-zinc-500 border border-zinc-500/20'
                }`}>
                  {loading ? 'Checking…' : !status.discord ? 'Unavailable' : status.discord.running ? 'Connected' : 'Stopped'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                DM or @mention your Discord bot to run tasks, check Dots, and receive alerts 24/7.
              </p>
            </div>
          </div>
          <button
            onClick={toggleDiscord}
            disabled={loading || !status.discord || dcBusy || (!status.discord?.running && !dcToken.trim())}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shrink-0 ${
              status.discord?.running
                ? 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            } disabled:opacity-50`}
          >
            <Power className="w-3 h-3" />
            {dcBusy ? 'Please wait…' : status.discord?.running ? 'Disconnect' : 'Connect'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Discord Bot Token</label>
            <input
              type="password"
              placeholder="MTxx… .Gxxx… .xxxx…"
              value={dcToken}
              onChange={(e) => setDcToken(e.target.value)}
              disabled={status.discord?.running}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Default Channel ID (optional)</label>
            <input
              type="text"
              placeholder="e.g. 123456789012345678"
              value={dcChannelId}
              onChange={(e) => setDcChannelId(e.target.value)}
              disabled={status.discord?.running}
              className="w-full mt-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 outline-none font-mono"
            />
          </div>
        </div>
        <Pairing platform="discord" info={status.discord} command="/pair" />
        {!status.discord?.running && (
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
            In <a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer" className="font-bold text-indigo-600 hover:underline dark:text-indigo-300">Discord Developer Portal</a> → <b>Bot</b> → enable <b>Message Content Intent</b>, copy the Bot Token, and invite the bot to your server.
          </p>
        )}
      </div>
    </div>
  );
}
