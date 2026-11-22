import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, MessageSquare, Power, QrCode, Send, Unlink, X } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';

const PLATFORMS = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    desc: 'Scan the official Linked Devices QR inside SMARAN.AI for live 2-way AI replies and /task runs.',
    badge: 'WA',
    accent: 'bg-emerald-600 text-white',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    desc: 'Tasks run in the background and the results land in Telegram. Reply to keep going.',
    badge: 'TG',
    accent: 'bg-sky-500 text-white',
  },
  {
    id: 'slack',
    name: 'Slack',
    desc: '@mention SMARAN.AI in a team channel and the work is on its way.',
    badge: 'SL',
    accent: 'bg-fuchsia-600 text-white',
  },
];

export default function ChatAppsConnectModal({ isOpen, onClose, initialPlatform = 'whatsapp' }) {
  const [expanded, setExpanded] = useState(initialPlatform);

  // WhatsApp direct send / draft
  const [waNumber, setWaNumber] = useState(() => localStorage.getItem('sm_whatsapp_number') || '');
  const [waDraft, setWaDraft] = useState('');
  const [waNotice, setWaNotice] = useState('');
  const [waTriggerMode, setWaTriggerMode] = useState('self_and_mention');

  // Gateway status & credentials
  const [gwStatus, setGwStatus] = useState({});
  const [tgToken, setTgToken] = useState('');
  const [slBot, setSlBot] = useState('');
  const [slApp, setSlApp] = useState('');
  const [gwNotice, setGwNotice] = useState('');
  const [gwBusy, setGwBusy] = useState(false);

  useEffect(() => {
    if (isOpen && initialPlatform) setExpanded(initialPlatform);
  }, [isOpen, initialPlatform]);

  const loadGateway = useCallback(async () => {
    try {
      const data = await agentSettingsRequest('/gateway/status');
      setGwStatus(data || {});
      if (data?.whatsapp?.trigger_mode) {
        setWaTriggerMode(data.whatsapp.trigger_mode);
      }
    } catch {
      setGwStatus({});
    }
  }, []);

  const waState = gwStatus.whatsapp?.state || 'stopped';
  const waFastPoll = isOpen && (waState === 'starting' || waState === 'qr_ready');

  useEffect(() => {
    if (!isOpen) return undefined;
    loadGateway();
    const timer = window.setInterval(loadGateway, waFastPoll ? 2000 : 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, waFastPoll, loadGateway]);

  if (!isOpen) return null;

  const wa = gwStatus.whatsapp || {};

  const toggleGateway = async (platform, body) => {
    setGwBusy(true);
    setGwNotice('');
    setWaNotice('');
    try {
      if (gwStatus[platform]?.running) {
        await agentSettingsRequest(`/gateway/${platform}/stop`, { method: 'POST' });
      } else {
        const res = await agentSettingsRequest(`/gateway/${platform}/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.started) setGwNotice(res.reason || `Could not connect ${platform}.`);
      }
      await loadGateway();
    } catch (err) {
      setGwNotice(err.message);
    } finally {
      setGwBusy(false);
    }
  };

  const unlinkWhatsApp = async () => {
    if (!window.confirm('Unlink this WhatsApp account and clear its saved session?')) return;
    setGwBusy(true);
    setGwNotice('');
    try {
      await agentSettingsRequest('/gateway/whatsapp/unlink', { method: 'POST' });
      setWaNotice('WhatsApp device unlinked.');
      await loadGateway();
    } catch (err) {
      setGwNotice(err.message);
    } finally {
      setGwBusy(false);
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
      setGwStatus((prev) => ({ ...prev, whatsapp: updated }));
    } catch (err) {
      setGwNotice(err.message);
    }
  };

  const sendOrOpenWhatsApp = async () => {
    setWaNotice('');
    const clean = waNumber.trim();
    if (!clean) {
      setWaNotice('Enter a WhatsApp phone number with country code (e.g. 919876543210).');
      return;
    }
    localStorage.setItem('sm_whatsapp_number', clean);
    setGwBusy(true);
    try {
      if (wa.connected) {
        const data = await agentSettingsRequest('/gateway/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: clean, text: waDraft.trim() || 'Hi from SMARAN.AI' }),
        });
        setWaNotice(data.reason || 'Message sent directly on WhatsApp.');
        setWaDraft('');
      } else {
        const res = await fetchWithAuth(`${API_BASE}/api/office/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ service: 'whatsapp', to: clean, text: waDraft.trim() || 'Hi from SMARAN.AI' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || 'Could not open WhatsApp');
        setWaNotice(data.note || 'Opened WhatsApp chat with your draft message ready.');
      }
    } catch (err) {
      setWaNotice(err.message);
    } finally {
      setGwBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-md"
      style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      role="dialog"
      aria-label="Use SMARAN.AI in WhatsApp, Telegram & Slack"
      onClick={onClose}
    >
      <div
        className="w-full min-w-0 max-w-xl max-h-full overflow-x-hidden overflow-y-auto overscroll-contain break-words rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13141a] text-zinc-900 dark:text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-4 bg-white dark:bg-[#13141a] border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm sm:text-base font-black">Connect WhatsApp, Telegram &amp; Slack</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {gwNotice && (
            <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
              {gwNotice}
            </p>
          )}
          {waNotice && (
            <p role="status" className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-400">
              {waNotice}
            </p>
          )}

          {PLATFORMS.map((p) => {
            const open = expanded === p.id;
            const live = p.id === 'whatsapp'
              ? Boolean(wa.connected)
              : Boolean(gwStatus[p.id]?.running);
            const waBadgeText = wa.connected
              ? 'Connected'
              : wa.state === 'qr_ready'
                ? 'Scan QR'
                : wa.state === 'starting'
                  ? 'Starting…'
                  : '';
            return (
              <div
                key={p.id}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-9 h-9 rounded-xl ${p.accent} text-xs font-black flex items-center justify-center shrink-0`}>
                      {p.badge}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold flex flex-wrap items-center gap-x-2 gap-y-1">
                        {p.name}
                        {p.id === 'whatsapp' && waBadgeText && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            wa.connected
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-amber-500/15 text-amber-500'
                          }`}>
                            {waBadgeText}
                          </span>
                        )}
                        {p.id !== 'whatsapp' && live && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500">
                            Connected
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{p.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setExpanded(open ? '' : p.id)}
                    className="min-h-11 w-full sm:w-auto rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-sm font-semibold hover:border-indigo-500 transition cursor-pointer"
                  >
                    {open ? 'Hide options' : live ? `Manage ${p.name}` : `${p.name} setup`}
                  </button>
                </div>

                {open && p.id === 'whatsapp' && (
                  <section aria-label="WhatsApp setup" className="min-w-0 rounded-2xl border border-emerald-500/20 bg-white dark:bg-zinc-950 p-3 sm:p-4 space-y-4 text-sm">
                    <div className="grid gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                      <div className="min-w-0">
                        <p className="font-bold text-zinc-900 dark:text-white">Linked device</p>
                        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                          Connect your WhatsApp account to receive replies from SMARAN.AI.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(wa.connected || wa.has_saved_session) && (
                          <button
                            type="button"
                            disabled={gwBusy}
                            onClick={unlinkWhatsApp}
                            className="min-h-11 inline-flex items-center gap-1 rounded-xl border border-rose-500/30 px-3 py-2 font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Unlink className="w-3 h-3" />
                            Unlink
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={gwBusy}
                          onClick={() => toggleGateway('whatsapp', { trigger_mode: waTriggerMode })}
                          className={`min-h-11 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                            wa.running
                              ? 'border border-rose-500/30 bg-rose-500/10 text-rose-500'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          {gwBusy || wa.state === 'starting' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : wa.running ? (
                            <Power className="w-3.5 h-3.5" />
                          ) : (
                            <QrCode className="w-3.5 h-3.5" />
                          )}
                          {wa.running ? 'Disconnect' : wa.has_saved_session ? 'Reconnect' : 'Connect WhatsApp'}
                        </button>
                      </div>
                    </div>

                    {wa.problem && (
                      <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-400 font-semibold">
                        {wa.problem}
                      </p>
                    )}

                    {wa.running && wa.state === 'starting' && (
                      <div className="flex items-center gap-2.5 rounded-xl bg-indigo-500/5 border border-indigo-500/20 p-3">
                        <Loader2 className="w-4 h-4 text-indigo-400 animate-spin shrink-0" />
                        <span>Starting WhatsApp Web and fetching your Linked Devices QR…</span>
                      </div>
                    )}

                    {wa.running && wa.state === 'qr_ready' && wa.qr_data_url && (
                      <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
                        <div className="max-w-full bg-white p-2.5 rounded-xl shadow border border-zinc-200 shrink-0">
                          <img
                            src={wa.qr_data_url}
                            alt="WhatsApp Linked Devices QR code"
                            className="block aspect-square w-44 max-w-full object-contain"
                          />
                        </div>
                        <ol className="list-decimal pl-4 space-y-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                          <li>Open <strong>WhatsApp</strong> on your phone.</li>
                          <li>Go to <strong>Linked devices → Link a device</strong>.</li>
                          <li>Scan the QR code. If WhatsApp is on this phone, display the code on your linked computer.</li>
                        </ol>
                      </div>
                    )}

                    {wa.connected && (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1.5">
                        <p className="font-bold text-emerald-500 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          Connected{wa.account_name ? ` (${wa.account_name})` : ''} · {wa.messages_handled || 0} replies sent
                        </p>
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                          Message <strong>Yourself (You)</strong> or use <code>@smaran</code> / <code>/task …</code> / <code>/dots</code> in WhatsApp for instant AI responses.
                        </p>
                      </div>
                    )}

                    <label className="grid min-w-0 gap-2">
                      <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">Reply scope</span>
                      <select
                        value={waTriggerMode}
                        onChange={(e) => updateWhatsAppMode(e.target.value)}
                        className="min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-2 text-sm font-semibold outline-none"
                      >
                        <option value="self_and_mention">Self and explicit commands</option>
                        <option value="all_unread">Self and unread direct messages</option>
                      </select>
                    </label>

                    <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      <p className="font-bold text-zinc-900 dark:text-white">
                        {wa.connected ? 'Send Direct WhatsApp Message' : 'Quick Draft Handoff (wa.me)'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={waNumber}
                          onChange={(e) => {
                            setWaNumber(e.target.value);
                            localStorage.setItem('sm_whatsapp_number', e.target.value);
                          }}
                          type="tel" autoComplete="tel" aria-label="Phone number with country code"
                          placeholder="Phone with country code"
                          className="min-h-11 min-w-0 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-base outline-none focus:border-indigo-500"
                        />
                        <input
                          value={waDraft}
                          onChange={(e) => setWaDraft(e.target.value)}
                          aria-label="WhatsApp message" placeholder="Message draft"
                          className="min-h-11 min-w-0 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-base outline-none focus:border-indigo-500"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={gwBusy || !waNumber.trim()}
                        onClick={sendOrOpenWhatsApp}
                        className="min-h-11 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/15 border border-emerald-500/30 px-3 py-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600/25 disabled:opacity-40 cursor-pointer"
                      >
                        {wa.connected ? <Send className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                        {wa.connected ? 'Send Directly on WhatsApp' : 'Open Chat Draft in WhatsApp'}
                      </button>
                    </div>
                  </section>
                )}

                {open && p.id === 'telegram' && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 space-y-2.5 text-xs">
                    {gwStatus.telegram?.running ? (
                      <div className="space-y-2">
                        <p className="text-emerald-500 font-bold">
                          Bot connected{gwStatus.telegram.name ? ` (@${gwStatus.telegram.name})` : ''}. Pair code:{' '}
                          <code className="font-mono font-black">/pair {gwStatus.telegram.pair_code}</code>
                        </p>
                        <button
                          type="button"
                          disabled={gwBusy}
                          onClick={() => toggleGateway('telegram', {})}
                          className="rounded-xl border border-rose-500/30 px-3 py-1.5 font-bold text-rose-500"
                        >
                          Disconnect Telegram
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="password"
                          value={tgToken}
                          onChange={(e) => setTgToken(e.target.value)}
                          placeholder="Paste @BotFather token (123456:AAE...)"
                          className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          disabled={gwBusy || !tgToken.trim()}
                          onClick={() => toggleGateway('telegram', { token: tgToken.trim() })}
                          className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white disabled:opacity-50"
                        >
                          {gwBusy ? 'Connecting…' : 'Start Bot'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {open && p.id === 'slack' && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 space-y-2.5 text-xs">
                    {gwStatus.slack?.running ? (
                      <div className="space-y-2">
                        <p className="text-emerald-500 font-bold">
                          Slack Socket Mode running. Pair code: <code className="font-mono font-black">pair {gwStatus.slack.pair_code}</code>
                        </p>
                        <button
                          type="button"
                          disabled={gwBusy}
                          onClick={() => toggleGateway('slack', {})}
                          className="rounded-xl border border-rose-500/30 px-3 py-1.5 font-bold text-rose-500"
                        >
                          Disconnect Slack
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="password"
                            value={slBot}
                            onChange={(e) => setSlBot(e.target.value)}
                            placeholder="Bot token (xoxb-...)"
                            className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 font-mono text-xs outline-none"
                          />
                          <input
                            type="password"
                            value={slApp}
                            onChange={(e) => setSlApp(e.target.value)}
                            placeholder="App-level token (xapp-...)"
                            className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 font-mono text-xs outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={gwBusy || !slBot.trim() || !slApp.trim()}
                          onClick={() => toggleGateway('slack', { token: slBot.trim(), app_token: slApp.trim() })}
                          className="rounded-xl bg-fuchsia-600 px-4 py-2 font-bold text-white disabled:opacity-50"
                        >
                          {gwBusy ? 'Starting…' : 'Connect Slack Socket Mode'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
