import React, { useCallback, useEffect, useState } from 'react';
import {
  Check, Copy, ExternalLink, Loader2, MessageSquare, QrCode, Send, Smartphone, X,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { agentSettingsRequest } from '../utils/agentSettingsRequest';

const PLATFORMS = [
  {
    id: 'imessage',
    name: 'iMessage / SMS',
    desc: 'Use SMARAN.AI like sending a text.',
    badge: 'SMS',
    accent: 'bg-emerald-500 text-white',
  },
  {
    id: 'slack',
    name: 'Slack',
    desc: '@mention SMARAN.AI in a team channel and the work is on its way.',
    badge: 'SL',
    accent: 'bg-fuchsia-600 text-white',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    desc: 'Hand off tasks and pick up results in WhatsApp, wherever you are.',
    badge: 'WA',
    accent: 'bg-emerald-600 text-white',
  },
  {
    id: 'line',
    name: 'LINE',
    desc: 'Tasks run in the background and the results land in LINE. Reply to keep going.',
    badge: 'LN',
    accent: 'bg-green-500 text-white',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    desc: 'Tasks run in the background and the results land in Telegram. Reply to keep going.',
    badge: 'TG',
    accent: 'bg-sky-500 text-white',
  },
];

export default function ChatAppsConnectModal({ isOpen, onClose, initialPlatform = 'whatsapp' }) {
  const [expanded, setExpanded] = useState(initialPlatform);
  const [pairing, setPairing] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [qrBusy, setQrBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // WhatsApp direct draft launch
  const [waNumber, setWaNumber] = useState('');
  const [waDraft, setWaDraft] = useState('');
  const [waNotice, setWaNotice] = useState('');

  // Telegram & Slack gateway status/credentials
  const [gwStatus, setGwStatus] = useState({});
  const [tgToken, setTgToken] = useState('');
  const [slBot, setSlBot] = useState('');
  const [slApp, setSlApp] = useState('');
  const [gwNotice, setGwNotice] = useState('');
  const [gwBusy, setGwBusy] = useState(false);

  // iMessage / SMS draft
  const [smsTo, setSmsTo] = useState('');
  const [smsText, setSmsText] = useState('');

  useEffect(() => {
    if (isOpen && initialPlatform) setExpanded(initialPlatform);
  }, [isOpen, initialPlatform]);

  const loadPairing = useCallback(async () => {
    setQrBusy(true);
    try {
      const port = Number(window.location.port) || 3003;
      const res = await fetchWithAuth(`${API_BASE}/api/companion/pairing/start?port=${port}`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setPairing(data);
        setSecondsLeft(data.expires_in || 300);
      }
    } catch {
      /* standalone or offline stays informative without blocking */
    } finally {
      setQrBusy(false);
    }
  }, []);

  const loadGateway = useCallback(async () => {
    try {
      setGwStatus(await agentSettingsRequest('/gateway/status'));
    } catch {
      setGwStatus({});
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    loadPairing();
    loadGateway();
    return undefined;
  }, [isOpen, loadPairing, loadGateway]);

  useEffect(() => {
    if (!isOpen || !secondsLeft) return undefined;
    const t = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [isOpen, secondsLeft]);

  if (!isOpen) return null;

  const copyCode = async () => {
    if (!pairing?.code) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore clipboard refusal */ }
  };

  const openMessagingDraft = async (service, to, text) => {
    setWaNotice('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/office/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service, to: to.trim(), text: text.trim() || 'Hi from SMARAN.AI' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Could not open ${service}`);
      if (data.url) window.open(data.url, '_blank', 'noopener,noreferrer');
      setWaNotice(data.message || `Prepared ${service} draft (nothing is sent automatically).`);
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

  const qrUrl = pairing?.qr_payload
    ? `${API_BASE}/api/companion/pairing/qr?payload=${encodeURIComponent(pairing.qr_payload)}`
    : '';

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-md"
      role="dialog"
      aria-label="Use SMARAN.AI in your chat apps"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13141a] text-zinc-900 dark:text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm sm:text-base font-black">Use SMARAN.AI in your chat apps</h2>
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
          <div className="flex items-center justify-center gap-2 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
            {PLATFORMS.map((p) => (
              <span
                key={p.id}
                className={`w-8 h-8 rounded-xl ${p.accent} text-[11px] font-black flex items-center justify-center shadow-sm`}
                title={p.name}
              >
                {p.badge}
              </span>
            ))}
          </div>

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
            const live = Boolean(gwStatus[p.id]?.running);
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
                            Connected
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
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      <div className="w-36 h-36 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-center justify-center shrink-0 overflow-hidden">
                        {qrBusy ? (
                          <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                        ) : qrUrl ? (
                          <img src={qrUrl} alt="Pairing QR code" className="w-32 h-32" />
                        ) : (
                          <QrCode className="w-10 h-10 text-zinc-600" />
                        )}
                      </div>
                      <div className="flex-1 space-y-2 text-xs">
                        <p className="font-bold">1. Scan with the SMARAN phone app to link this PC over Wi-Fi</p>
                        <p className="text-zinc-500 dark:text-zinc-400">
                          2. Or pair manually &amp; launch WhatsApp draft replies right from this screen.
                        </p>
                        {pairing?.code && (
                          <div className="flex items-center gap-2">
                            <code className="rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 px-3 py-1 font-mono text-sm font-black tracking-widest">
                              {pairing.code}
                            </code>
                            <button
                              type="button"
                              onClick={copyCode}
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-bold"
                            >
                              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                              {copied ? 'Copied' : 'Copy code'}
                            </button>
                            <span className="text-[11px] text-zinc-500">
                              Expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={waNumber}
                          onChange={(e) => setWaNumber(e.target.value)}
                          placeholder="Phone with country code (optional)"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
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
                        onClick={() => openMessagingDraft('whatsapp', waNumber, waDraft)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-500 hover:underline cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Or open WhatsApp on this device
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

                {open && p.id === 'imessage' && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 space-y-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={smsTo}
                        onChange={(e) => setSmsTo(e.target.value)}
                        placeholder="Recipient phone number"
                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs outline-none"
                      />
                      <input
                        value={smsText}
                        onChange={(e) => setSmsText(e.target.value)}
                        placeholder="Message text"
                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => openMessagingDraft('sms', smsTo, smsText)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 font-bold text-white"
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Open SMS / Messages Draft
                    </button>
                  </div>
                )}

                {open && p.id === 'line' && (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5 space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <p>
                      SMARAN.AI supports background tasks via your local API (<code>/api/chat</code>,{' '}
                      <code>/api/companion/dispatch</code>) and MCP Webhook integrations in{' '}
                      <strong>Plugins &amp; Skills</strong> for LINE Messaging API bots.
                    </p>
                    <button
                      type="button"
                      onClick={() => openMessagingDraft('line', '', 'Checking in from SMARAN.AI')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 px-3.5 py-1.5 font-bold text-white"
                    >
                      <Send className="w-3.5 h-3.5" /> Open LINE Share Draft
                    </button>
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
