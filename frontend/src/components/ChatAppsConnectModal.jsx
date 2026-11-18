import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, MessageSquare, X } from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';

const PLATFORMS = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    desc: 'Link WhatsApp Web via Linked Devices QR or hand off pre-filled messages directly.',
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

  // WhatsApp direct draft launch
  const [waNumber, setWaNumber] = useState(() => localStorage.getItem('sm_whatsapp_number') || '');
  const [waDraft, setWaDraft] = useState('');
  const [waNotice, setWaNotice] = useState('');

  // Telegram & Slack gateway status/credentials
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
      setGwStatus(await agentSettingsRequest('/gateway/status'));
    } catch {
      setGwStatus({});
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    loadGateway();
    return undefined;
  }, [isOpen, loadGateway]);

  if (!isOpen) return null;

  const openWhatsAppDraft = async () => {
    setWaNotice('');
    const clean = waNumber.trim();
    if (!clean) {
      setWaNotice('Enter your WhatsApp phone number with country code (e.g. 919876543210).');
      return;
    }
    localStorage.setItem('sm_whatsapp_number', clean);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/office/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: 'whatsapp', to: clean, text: waDraft.trim() || 'Hi from SMARAN.AI' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not open WhatsApp');
      setWaNotice(data.note || 'Opened WhatsApp chat with your draft message ready.');
    } catch (err) {
      setWaNotice(err.message);
    }
  };

  const toggleGateway = async (platform, body) => {
    setGwBusy(true);
    setGwNotice('');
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

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-md"
      role="dialog"
      aria-label="Use SMARAN.AI in WhatsApp, Telegram & Slack"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13141a] text-zinc-900 dark:text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm sm:text-base font-black">Connect WhatsApp, Telegram &amp; Slack</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white"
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
              ? Boolean(waNumber.trim())
              : Boolean(gwStatus[p.id]?.running);
            return (
              <div
                key={p.id}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-9 h-9 rounded-xl ${p.accent} text-xs font-black flex items-center justify-center shrink-0`}>
                      {p.badge}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black flex items-center gap-2">
                        {p.name}
                        {live && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500">
                            {p.id === 'whatsapp' ? 'Ready' : 'Connected'}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{p.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpanded(open ? '' : p.id)}
                    className="shrink-0 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-1.5 text-xs font-bold hover:border-indigo-500 transition cursor-pointer"
                  >
                    {open ? 'Hide' : live ? 'Manage' : 'Connect'}
                  </button>
                </div>

                {open && p.id === 'whatsapp' && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-bold text-zinc-900 dark:text-white">Step 1: Link WhatsApp Web (Linked Devices QR)</p>
                        <p className="text-zinc-500 dark:text-zinc-400">
                          WhatsApp&apos;s Linked Devices camera only scans the official QR on web.whatsapp.com.
                        </p>
                      </div>
                      <a
                        href="https://web.whatsapp.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open WhatsApp Web
                      </a>
                    </div>

                    <div className="space-y-2">
                      <p className="font-bold text-zinc-900 dark:text-white">Step 2: Direct Chat &amp; Task Handoff (wa.me)</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={waNumber}
                          onChange={(e) => {
                            setWaNumber(e.target.value);
                            localStorage.setItem('sm_whatsapp_number', e.target.value);
                          }}
                          placeholder="Phone with country code (e.g. 919876543210)"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs outline-none focus:border-indigo-500 font-mono"
                        />
                        <input
                          value={waDraft}
                          onChange={(e) => setWaDraft(e.target.value)}
                          placeholder="Message draft text"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!waNumber.trim()}
                        onClick={openWhatsAppDraft}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-500 hover:bg-emerald-600/25 disabled:opacity-40 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Chat in WhatsApp
                      </button>
                    </div>
                  </div>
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
