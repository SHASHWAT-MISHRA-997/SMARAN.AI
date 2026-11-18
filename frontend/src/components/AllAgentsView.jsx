import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, Blocks, Bot, Brain, ChartNoAxesCombined, CheckCircle2, CircleDot, Clock, Code2, Compass, Download,
  FileSpreadsheet, FileText, Film, Globe, Headphones, Image as ImageIcon, Languages, LayoutGrid,
  Loader2, Mail, MessageSquare, Mic, Music, NotebookPen, Palette, PhoneCall, Play, Plus,
  Presentation, RefreshCw, Scissors, Search, Share2, ShieldCheck, Sparkles, Terminal, Trash2, Users,
  Volume2, X,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { followJob } from './DriveView';
import { handOffToStudio } from '../utils/studioHandoff';
import { exportPage, pagesApi } from '../utils/pagesApi';

const LANG_OPTIONS = [
  ['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'],
  ['mr', 'Marathi'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'],
  ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'],
  ['zh-CN', 'Chinese (Simplified)'], ['ar', 'Arabic'], ['ru', 'Russian'], ['pt', 'Portuguese'],
];

const PUBLISH_PLATFORMS = [
  { id: 'whatsapp', name: 'WhatsApp', color: 'bg-emerald-600 text-white', label: 'WA' },
  { id: 'telegram', name: 'Telegram', color: 'bg-sky-500 text-white', label: 'TG' },
  { id: 'slack', name: 'Slack', color: 'bg-fuchsia-600 text-white', label: 'SL' },
];

export default function AllAgentsView({ onNavigate, onSectionChange }) {
  const [tab, setTab] = useState('directory'); // directory | store | studio
  const [studioKind, setStudioKind] = useState(''); // audio | clip | translate | factcheck | deepresearch | download | music | podcast | office | call | mediastudio
  const [studioTitle, setStudioTitle] = useState('');

  // Custom Agents Store state
  const [agents, setAgents] = useState([]);
  const [agentQuery, setAgentQuery] = useState('');
  const [agentsBusy, setAgentsBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [publishAgent, setPublishAgent] = useState(null);
  const [publishNotice, setPublishNotice] = useState('');
  const [newAgent, setNewAgent] = useState({
    name: '', tagline: '', category: 'Custom', system_prompt: '', starter_prompt: '',
  });

  // Inline Studio states
  const [jobSteps, setJobSteps] = useState([]);
  const [jobBusy, setJobBusy] = useState(false);
  const [jobError, setJobError] = useState('');
  const [jobResult, setJobResult] = useState(null);

  // Translation
  const [trText, setTrText] = useState('');
  const [trTarget, setTrTarget] = useState('hi');
  const [trTone, setTrTone] = useState('standard');
  const [trOutput, setTrOutput] = useState('');

  // Fact check
  const [fcText, setFcText] = useState('');
  const [fcClaims, setFcClaims] = useState([]);

  // Audio / Music / Podcast / Clip / Download / Deep Research
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [audioVoice, setAudioVoice] = useState('female');
  const [clipPath, setClipPath] = useState('');
  const [clipStart, setClipStart] = useState('0');
  const [clipDuration, setClipDuration] = useState('15');
  const [dlQuery, setDlQuery] = useState('');
  const [dlCandidates, setDlCandidates] = useState([]);

  // Office plugin inline generator (word / excel / powerpoint)
  const [officeKind, setOfficeKind] = useState('word'); // word | excel | powerpoint
  const [officeTitle, setOfficeTitle] = useState('');
  const [officeContent, setOfficeContent] = useState('');
  const [officeOut, setOfficeOut] = useState('');

  // Call For Me (contacts + paired phone status)
  const [callDevices, setCallDevices] = useState([]);
  const [callContacts, setCallContacts] = useState([]);
  const [callTarget, setCallTarget] = useState('');
  const [callMsg, setCallMsg] = useState('');
  const [callStatus, setCallStatus] = useState('');

  // Executive Dashboards & CRM
  const [crmData, setCrmData] = useState({ stages: [], deals: [], tasks: [], kpis: null });
  const [crmBusy, setCrmBusy] = useState(false);
  const [crmNotice, setCrmNotice] = useState('');
  const [crmError, setCrmError] = useState('');
  const [crmSearch, setCrmSearch] = useState('');
  const [crmStageFilter, setCrmStageFilter] = useState('all');
  const [crmViewMode, setCrmViewMode] = useState('board'); // board | table
  const [crmAddOpen, setCrmAddOpen] = useState(false);
  const [newDeal, setNewDeal] = useState({
    company: '', title: '', value: '', currency: 'INR', stage: 'lead', priority: 'High',
    contact_name: '', contact_phone: '', contact_email: '', next_action: '', notes: '',
  });
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDealId, setNewTaskDealId] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');

  const loadCrm = useCallback(async () => {
    setCrmBusy(true);
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Could not load CRM (${res.status})`);
      setCrmData({
        stages: Array.isArray(data.stages) ? data.stages : [],
        deals: Array.isArray(data.deals) ? data.deals : [],
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
        kpis: data.kpis || null,
      });
    } catch (err) {
      setCrmError(err.message || 'Could not load CRM data.');
    } finally {
      setCrmBusy(false);
    }
  }, []);

  const formatMoney = (amount, currency = 'INR') => {
    const num = Number(amount || 0);
    try {
      return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency: currency || 'INR',
        maximumFractionDigits: 0,
      }).format(num);
    } catch {
      return `${currency || 'INR'} ${num.toLocaleString()}`;
    }
  };

  const createDeal = async (e) => {
    e.preventDefault();
    if (!newDeal.title.trim()) return;
    setCrmBusy(true);
    setCrmError('');
    setCrmNotice('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/deals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...newDeal, value: Number(newDeal.value || 0) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Could not create deal (${res.status})`);
      setNewDeal({
        company: '', title: '', value: '', currency: 'INR', stage: 'lead', priority: 'High',
        contact_name: '', contact_phone: '', contact_email: '', next_action: '', notes: '',
      });
      setCrmAddOpen(false);
      setCrmNotice(`Added deal "${data.deal?.title || newDeal.title}".`);
      await loadCrm();
    } catch (err) {
      setCrmError(err.message);
    } finally {
      setCrmBusy(false);
    }
  };

  const updateDealStage = async (dealId, stage) => {
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/deals/${encodeURIComponent(dealId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not update stage');
      setCrmData((prev) => ({
        ...prev,
        deals: prev.deals.map((d) => (d.id === dealId ? (data.deal || { ...d, stage }) : d)),
        kpis: data.kpis || prev.kpis,
      }));
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const removeDeal = async (dealId) => {
    if (!window.confirm('Delete this CRM deal?')) return;
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/deals/${encodeURIComponent(dealId)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not delete deal');
      setCrmData((prev) => ({
        ...prev,
        deals: prev.deals.filter((d) => d.id !== dealId),
        kpis: data.kpis || prev.kpis,
      }));
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const createCrmTask = async (e) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTaskTitle.trim(), deal_id: newTaskDealId, due_date: newTaskDue }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not create task');
      setNewTaskTitle('');
      setNewTaskDue('');
      await loadCrm();
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const toggleCrmTask = async (task) => {
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done: !task.done }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not update task');
      setCrmData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === task.id ? (data.task || { ...t, done: !t.done }) : t)),
        kpis: data.kpis || prev.kpis,
      }));
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const removeCrmTask = async (taskId) => {
    setCrmError('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/crm/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not remove task');
      setCrmData((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== taskId),
        kpis: data.kpis || prev.kpis,
      }));
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const followUpDealWhatsApp = async (deal) => {
    setCrmError('');
    setCrmNotice('');
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/office/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: 'whatsapp',
          to: deal.contact_phone,
          text: `Hi ${deal.contact_name || deal.company}, following up regarding ${deal.title}.`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not open WhatsApp');
      setCrmNotice(data.note || `Opened WhatsApp draft for ${deal.contact_name || deal.contact_phone}.`);
    } catch (err) {
      setCrmError(err.message);
    }
  };

  const syncCrmToSheet = async (downloadXlsx = false) => {
    setCrmBusy(true);
    setCrmError('');
    setCrmNotice('');
    try {
      const headers = ['Company', 'Deal Title', 'Stage', 'Value', 'Priority', 'Contact', 'Phone', 'Email', 'Next Action'];
      const stageMap = Object.fromEntries((crmData.stages || []).map((s) => [s.id, s.label]));
      const matrix = [
        headers,
        ...crmData.deals.map((d) => [
          d.company || '',
          d.title || '',
          stageMap[d.stage] || d.stage || '',
          String(d.value ?? 0),
          d.priority || 'Medium',
          d.contact_name || '',
          d.contact_phone || '',
          d.contact_email || '',
          d.next_action || '',
        ]),
      ];
      const cells = {};
      matrix.forEach((row, rIdx) => {
        row.forEach((val, cIdx) => {
          const col = String.fromCharCode(65 + cIdx);
          cells[`${col}${rIdx + 1}`] = val;
        });
      });
      const title = 'SMARAN CRM Pipeline & Revenue Dashboard';
      const created = await pagesApi('', {
        method: 'POST',
        body: JSON.stringify({
          title,
          kind: 'sheet',
          content: JSON.stringify({ cells, values: cells, cols: 9, rows: Math.max(25, matrix.length + 5), charts: [] }),
        }),
      });
      if (downloadXlsx) {
        const msg = await exportPage(created.id, 'xlsx');
        setCrmNotice(`Exported CRM workbook (.xlsx): ${msg}`);
      } else {
        try { sessionStorage.setItem('sm_pages_open_id', created.id); } catch {}
        onNavigate?.('pages');
      }
    } catch (err) {
      setCrmError(err.message);
    } finally {
      setCrmBusy(false);
    }
  };

  const loadAgents = useCallback(async (q = '') => {
    setAgentsBusy(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/api/custom-agents?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const d = await res.json();
        setAgents(Array.isArray(d.agents) ? d.agents : []);
      }
    } catch { /* ignore */ }
    finally { setAgentsBusy(false); }
  }, []);

  useEffect(() => {
    if (tab === 'store') loadAgents(agentQuery);
  }, [tab, agentQuery, loadAgents]);

  const openStudio = useCallback((kind, title) => {
    setStudioKind(kind);
    setStudioTitle(title);
    setJobSteps([]);
    setJobError('');
    setJobResult(null);
    setTab('studio');
    if (kind === 'crm') loadCrm();
  }, [loadCrm]);

  useEffect(() => {
    try {
      const requested = sessionStorage.getItem('sm_agents_initial_studio');
      if (requested === 'crm') {
        sessionStorage.removeItem('sm_agents_initial_studio');
        openStudio('crm', 'Executive Dashboards & CRM');
      }
    } catch {}
  }, [openStudio]);

  const launchPageStudio = (action) => {
    try { sessionStorage.setItem('sm_pages_initial_action', action); } catch {}
    onNavigate?.('pages');
  };

  const launchDashboardBuilder = () => {
    openStudio('crm', 'Executive Dashboards & CRM');
  };

  const runStreamJob = async (endpoint, body) => {
    setJobBusy(true); setJobSteps([]); setJobError(''); setJobResult(null);
    try {
      const res = await fetchWithAuth(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      await followJob(data.job_id, (line) => {
        if (line.type === 'progress') setJobSteps((s) => [...s.slice(-6), line.text]);
        if (line.type === 'error') setJobError(line.message || line.error || 'Task failed.');
        if (line.type === 'done') setJobResult(line.item);
      });
    } catch (err) {
      setJobError(err.message);
    } finally {
      setJobBusy(false);
    }
  };

  const handleRunAgent = async (agent) => {
    try {
      await fetchWithAuth(`${API_BASE}/api/custom-agents/${encodeURIComponent(agent.id)}/launch`, { method: 'POST' });
    } catch { /* non-blocking usage increment */ }
    const promptText = agent.starter_prompt || `Act as ${agent.name} and help me.`;
    try {
      localStorage.setItem('sm_active_custom_agent', JSON.stringify({
        id: agent.id,
        name: agent.name,
        system_prompt: agent.system_prompt,
      }));
      localStorage.setItem('sm_pending_prompt', promptText);
    } catch {}
    onSectionChange?.('chat');
    onNavigate?.('chat');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('smaran:custom-agent-changed'));
      window.dispatchEvent(new CustomEvent('smaran:compose', { detail: promptText }));
    }, 150);
  };

  const handleCreateAgent = async (e) => {
    e.preventDefault();
    if (!newAgent.name.trim()) return;
    const res = await fetchWithAuth(`${API_BASE}/api/custom-agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newAgent),
    });
    if (res.ok) {
      setNewAgent({ name: '', tagline: '', category: 'Custom', system_prompt: '', starter_prompt: '' });
      setCreateOpen(false);
      loadAgents(agentQuery);
    }
  };

  const loadCallContext = useCallback(async () => {
    try {
      const [devs, cont] = await Promise.all([
        fetchWithAuth(`${API_BASE}/api/companion/devices`).then((r) => (r.ok ? r.json() : { devices: [] })).catch(() => ({ devices: [] })),
        fetchWithAuth(`${API_BASE}/api/office/contacts`).then((r) => (r.ok ? r.json() : { contacts: [] })).catch(() => ({ contacts: [] })),
      ]);
      setCallDevices(devs.devices || []);
      setCallContacts(cont.contacts || []);
    } catch { /* ignore */ }
  }, []);

  const sections = [
    {
      title: 'AI TEAM',
      cards: [
        { name: 'SMARAN Team', desc: 'A workspace where your team and their AI agents work side by side.', icon: Users, color: 'text-orange-400', onClick: () => onNavigate?.('team') },
        { name: 'Claw', desc: 'Your private 24/7 AI employee, secure by design from day one.', icon: CircleDot, color: 'text-rose-400', onClick: () => onNavigate?.('dots') },
        { name: 'Custom Agent', desc: 'Create and use custom AI agents tailored to your specific needs and workflows.', icon: LayoutGrid, color: 'text-zinc-200', onClick: () => setTab('store') },
        { name: 'Super Agent', desc: 'SMARAN Super Agent — powered by multiple models for complex research and creation.', icon: MessageSquare, color: 'text-indigo-400', onClick: () => onNavigate?.('chat') },
      ],
    },
    {
      title: 'SECOND BRAIN',
      cards: [
        { name: 'Second Brain', desc: 'Your memory system that connects everything you use.', icon: Brain, color: 'text-indigo-400', onClick: () => onNavigate?.('brain') },
        { name: 'SecondBrain Note', desc: 'Record audio meetings cleanly and turn every conversation into structured AI notes.', icon: NotebookPen, color: 'text-sky-400', onClick: () => launchPageStudio('meeting') },
      ],
    },
    {
      title: 'OFFICE SUITE',
      cards: [
        { name: 'AI Slides', desc: 'Create polished, multi-slide presentations in minutes.', icon: Presentation, color: 'text-amber-400', onClick: () => launchPageStudio('deck') },
        { name: 'AI Sheets', desc: 'Compile, clean and analyze your spreadsheet data instantly.', icon: FileSpreadsheet, color: 'text-emerald-400', onClick: () => launchPageStudio('sheet') },
        { name: 'AI Docs', desc: 'Write faster drafts with inline AI editing built in.', icon: FileText, color: 'text-sky-400', onClick: () => launchPageStudio('doc') },
        { name: 'SMARAN Mail', desc: 'Email agent with an email brain that knows you, and handles your inbox 10x faster.', icon: Mail, color: 'text-violet-400', onClick: () => onNavigate?.('mail') },
        { name: 'Google Workspace Plugin', desc: 'Bring SMARAN.AI into docs, sheets, and slides workflows via MCP.', icon: Globe, color: 'text-blue-400', onClick: () => onNavigate?.('plugins') },
        { name: 'PowerPoint Plugin', desc: 'Generate and export structured PowerPoint (.pptx) decks locally.', icon: Presentation, color: 'text-orange-400', onClick: () => { setOfficeKind('powerpoint'); setOfficeOut(''); openStudio('office', 'PowerPoint Generator (.pptx)'); } },
        { name: 'Excel Plugin', desc: 'Generate clean Excel (.xlsx) workbooks from tabular data.', icon: FileSpreadsheet, color: 'text-emerald-500', onClick: () => { setOfficeKind('excel'); setOfficeOut(''); openStudio('office', 'Excel Generator (.xlsx)'); } },
        { name: 'Word Plugin', desc: 'Generate formatted Word (.docx) documents and briefs.', icon: FileText, color: 'text-sky-500', onClick: () => { setOfficeKind('word'); setOfficeOut(''); openStudio('office', 'Word Document Generator (.docx)'); } },
      ],
    },
    {
      title: 'BUILD SUITE',
      cards: [
        { name: 'Design / Prototype', desc: 'Build UI prototypes, videos, animations, and posters at pro quality.', icon: Palette, color: 'text-indigo-400', onClick: () => onNavigate?.('design') },
        { name: 'Code', desc: 'Build full apps and websites end-to-end, from idea to ship.', icon: Code2, color: 'text-sky-400', onClick: () => { onSectionChange?.('code'); onNavigate?.('chat'); } },
        { name: 'Dashboards & CRM', desc: 'Build custom systems and dashboards from your own data.', icon: Blocks, color: 'text-cyan-400', onClick: launchDashboardBuilder },
      ],
    },
    {
      title: 'CONTENT CREATION',
      cards: [
        { name: 'AI Media Studio', badge: 'New', desc: 'Your all-in-one AI Media Studio. Pro-quality results from a simple prompt.', icon: Film, color: 'text-violet-400', onClick: () => openStudio('mediastudio', 'AI Media Studio') },
        { name: 'AI Chat', desc: 'Powered by Mixture-of-Agents routing across local & cloud models.', icon: MessageSquare, color: 'text-indigo-400', onClick: () => onNavigate?.('chat') },
        { name: 'AI Image', desc: 'Generate brand-new images and edit any image with one prompt.', icon: ImageIcon, color: 'text-pink-400', onClick: () => onNavigate?.('images') },
        { name: 'AI Video', desc: 'Cinematic, ready-to-share video clips generated from a prompt.', icon: Film, color: 'text-amber-400', onClick: () => onNavigate?.('videos') },
        { name: 'AI Music', desc: 'Compose original full-length tracks from a single line of text.', icon: Music, color: 'text-fuchsia-400', onClick: () => openStudio('music', 'AI Music Composer') },
        { name: 'AI Audio', desc: 'Generate natural-sounding voiceovers and narration from any script.', icon: Volume2, color: 'text-violet-400', onClick: () => openStudio('audio', 'AI Audio & Voiceover Studio') },
        { name: 'Clip Genius', desc: 'Cut highlight reels and short clips from raw local video footage.', icon: Scissors, color: 'text-sky-400', onClick: () => openStudio('clip', 'Clip Genius Video Cutter') },
        { name: 'AI Pods', desc: 'Produce dual-host podcast episodes from any topic or article URL.', icon: Headphones, color: 'text-pink-400', onClick: () => openStudio('podcast', 'AI Pods Studio') },
      ],
    },
    {
      title: 'TOOLS',
      cards: [
        { name: 'AI Meeting Notes', desc: 'Capture, transcribe and summarize every meeting with clear action items.', icon: NotebookPen, color: 'text-teal-400', onClick: () => launchPageStudio('meeting') },
        { name: 'Deep Research', desc: 'Hours of deep multi-source research, condensed into cited reports.', icon: Compass, color: 'text-indigo-400', onClick: () => openStudio('deepresearch', 'Deep Research Studio') },
        { name: 'Fact Check', desc: 'Check facts and verify claims with citations from trusted web sources.', icon: ShieldCheck, color: 'text-sky-400', onClick: () => openStudio('factcheck', 'Fact Check Studio') },
        { name: 'Call For Me', desc: 'Follow up with contacts or dispatch calls/messages via your paired phone.', icon: PhoneCall, color: 'text-amber-400', onClick: () => { loadCallContext(); openStudio('call', 'Call & Follow-Up Assistant'); } },
        { name: 'Translation', desc: 'Translate text across 25+ global and Indian languages with nuance preserved.', icon: Languages, color: 'text-violet-400', onClick: () => openStudio('translate', 'Translation Studio') },
        { name: 'Workflows', desc: 'Automate recurring tasks and monitoring routines on a schedule.', icon: Clock, color: 'text-zinc-200', onClick: () => onNavigate?.('scheduled') },
        { name: 'Download For Me', desc: 'Find & safely download PDFs, releases, and files straight into your Drive.', icon: Download, color: 'text-cyan-400', onClick: () => openStudio('download', 'Download For Me') },
      ],
    },
  ];

  return (
    <div className="h-full overflow-y-auto bg-zinc-50 dark:bg-[#0e0f14] text-zinc-900 dark:text-zinc-100 px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              {tab === 'store' ? 'Custom Agents' : tab === 'studio' ? studioTitle : 'All Agents'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              {tab === 'store'
                ? 'Discover and launch specialized AI agents built for real workflows.'
                : 'Work autonomously on your complex tasks.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {tab !== 'directory' && (
              <button
                type="button"
                onClick={() => setTab('directory')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-bold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> All Agents
              </button>
            )}
            <button
              type="button"
              onClick={() => { setTab('store'); setCreateOpen(true); }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3.5 py-2 text-xs font-black cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Create New
            </button>
          </div>
        </div>

        {/* Directory View */}
        {tab === 'directory' && (
          <div className="space-y-7">
            {sections.map((sec) => (
              <section key={sec.title} className="space-y-3">
                <h2 className="text-[11px] font-black uppercase tracking-[0.18em] text-zinc-500 dark:text-zinc-400">
                  {sec.title}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {sec.cards.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.name}
                        type="button"
                        onClick={card.onClick}
                        className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#191a21] hover:border-indigo-500/50 p-4 text-left transition flex flex-col justify-between gap-3 cursor-pointer group"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                            <Icon className={`w-4 h-4 ${card.color}`} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-black truncate">{card.name}</span>
                              {card.badge && (
                                <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[9px] font-black uppercase">
                                  {card.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-zinc-500">SMARAN.AI · {sec.title}</p>
                          </div>
                        </div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed line-clamp-3 border-t border-zinc-200/70 dark:border-zinc-800 pt-2.5">
                          {card.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Custom Agents Store View */}
        {tab === 'store' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1 min-w-60 flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] px-4 py-2.5 text-sm">
                <Search className="w-4 h-4 text-zinc-400" />
                <input
                  value={agentQuery}
                  onChange={(e) => setAgentQuery(e.target.value)}
                  placeholder="Search Agents"
                  className="w-full bg-transparent outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => setCreateOpen((v) => !v)}
                className="rounded-2xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white cursor-pointer"
              >
                {createOpen ? 'Cancel' : '+ New Custom Agent'}
              </button>
            </div>

            {createOpen && (
              <form
                onSubmit={handleCreateAgent}
                className="rounded-2xl border border-indigo-500/30 bg-white dark:bg-[#191a21] p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    required
                    value={newAgent.name}
                    onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })}
                    placeholder="Agent name (e.g. BudgetCoach)"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                  <input
                    value={newAgent.tagline}
                    onChange={(e) => setNewAgent({ ...newAgent, tagline: e.target.value })}
                    placeholder="Short tagline"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                  <input
                    value={newAgent.category}
                    onChange={(e) => setNewAgent({ ...newAgent, category: e.target.value })}
                    placeholder="Category"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                </div>
                <textarea
                  rows={3}
                  value={newAgent.system_prompt}
                  onChange={(e) => setNewAgent({ ...newAgent, system_prompt: e.target.value })}
                  placeholder="System prompt & behavior rules..."
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-xs outline-none"
                />
                <input
                  value={newAgent.starter_prompt}
                  onChange={(e) => setNewAgent({ ...newAgent, starter_prompt: e.target.value })}
                  placeholder="Starter prompt when launched"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                />
                <button type="submit" className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white">
                  Save Agent
                </button>
              </form>
            )}

            <div>
              <h2 className="text-sm font-black">Trending</h2>
              <p className="text-xs text-zinc-500">Most popular agents based on usage</p>
            </div>

            {agentsBusy ? (
              <p className="flex items-center gap-2 text-xs text-zinc-500">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading agents…
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {agents.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] p-4 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 border border-indigo-500/30 flex items-center justify-center shrink-0">
                        <Bot className="w-6 h-6 text-indigo-400" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-black truncate">{a.name}</h3>
                          {a.rank && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-black">
                              Top {a.rank}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 line-clamp-2">{a.description}</p>
                        <p className="text-[11px] text-zinc-400">
                          by {a.author} · {a.category}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRunAgent(a)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-black text-white cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Run
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => { setPublishNotice(''); setPublishAgent(a); }}
                          className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                          title="Publish Everywhere"
                        >
                          <Share2 className="w-3 h-3" />
                        </button>
                        {!a.builtin && (
                          <button
                            type="button"
                            onClick={async () => {
                              await fetchWithAuth(`${API_BASE}/api/custom-agents/${a.id}`, { method: 'DELETE' });
                              loadAgents(agentQuery);
                            }}
                            className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-1.5 text-rose-500"
                            title="Delete agent"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Inline Studio Views */}
        {tab === 'studio' && (
          <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] p-5 space-y-4">
            {studioKind === 'mediastudio' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['AI Image', 'Generate or edit visuals', () => onNavigate?.('images'), ImageIcon],
                  ['AI Video', 'Prompt-to-video clips', () => onNavigate?.('videos'), Film],
                  ['AI Audio', 'Voiceovers & narration', () => openStudio('audio', 'AI Audio & Voiceover Studio'), Volume2],
                  ['AI Music', 'Compose music tracks', () => openStudio('music', 'AI Music Composer'), Music],
                  ['AI Pods', 'Two-host audio podcasts', () => openStudio('podcast', 'AI Pods Studio'), Headphones],
                  ['Clip Genius', 'Cut highlights from video', () => openStudio('clip', 'Clip Genius Video Cutter'), Scissors],
                ].map(([label, desc, handler, Icon]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={handler}
                    className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 text-left hover:border-indigo-500/50 transition cursor-pointer"
                  >
                    <Icon className="w-5 h-5 text-indigo-400 mb-2" />
                    <p className="text-sm font-black">{label}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">{desc}</p>
                  </button>
                ))}
              </div>
            )}

            {(studioKind === 'audio' || studioKind === 'music' || studioKind === 'podcast' || studioKind === 'deepresearch') && (
              <div className="space-y-3">
                <textarea
                  rows={3}
                  value={mediaPrompt}
                  onChange={(e) => setMediaPrompt(e.target.value)}
                  placeholder={
                    studioKind === 'audio' ? 'Enter script or narration text to speak...'
                      : studioKind === 'music' ? 'Describe style, mood, instruments, tempo (e.g. lo-fi chill piano)...'
                        : studioKind === 'podcast' ? 'Enter podcast topic or article URL...'
                          : 'Enter research topic or complex question...'
                  }
                  className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-sm outline-none focus:border-indigo-500"
                />
                {studioKind === 'audio' && (
                  <select
                    value={audioVoice}
                    onChange={(e) => setAudioVoice(e.target.value)}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-bold"
                  >
                    <option value="female">Female Voice (Asha)</option>
                    <option value="male">Male Voice (Dev)</option>
                  </select>
                )}
                <button
                  type="button"
                  disabled={jobBusy || !mediaPrompt.trim()}
                  onClick={() => {
                    if (studioKind === 'audio') runStreamJob('/api/studio/audio', { script: mediaPrompt, voice: audioVoice });
                    else if (studioKind === 'music') runStreamJob('/api/studio/music', { prompt: mediaPrompt });
                    else if (studioKind === 'podcast') runStreamJob('/api/studio/podcast', { topic: mediaPrompt, length: 'short' });
                    else runStreamJob('/api/studio/page', { question: mediaPrompt, mode: 'deep' });
                  }}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
                >
                  {jobBusy ? 'Generating…' : 'Generate'}
                </button>
              </div>
            )}

            {studioKind === 'clip' && (
              <div className="space-y-3">
                <input
                  value={clipPath}
                  onChange={(e) => setClipPath(e.target.value)}
                  placeholder="Full path to local video file (e.g. C:\\Videos\\demo.mp4)"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={clipStart}
                    onChange={(e) => setClipStart(e.target.value)}
                    placeholder="Start second (0)"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                  <input
                    value={clipDuration}
                    onChange={(e) => setClipDuration(e.target.value)}
                    placeholder="Duration seconds (15)"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={jobBusy || !clipPath.trim()}
                  onClick={() => runStreamJob('/api/studio/clip', {
                    path: clipPath.trim(),
                    start_sec: Number(clipStart) || 0,
                    duration_sec: Number(clipDuration) || 15,
                  })}
                  className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40"
                >
                  {jobBusy ? 'Cutting Clip…' : 'Cut Clip into Drive'}
                </button>
              </div>
            )}

            {studioKind === 'translate' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={trTarget}
                    onChange={(e) => setTrTarget(e.target.value)}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-bold"
                  >
                    {LANG_OPTIONS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                  </select>
                  {['standard', 'formal', 'casual', 'technical', 'poetic'].map((tone) => (
                    <button
                      key={tone}
                      type="button"
                      onClick={() => setTrTone(tone)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${trTone === tone ? 'bg-indigo-600 text-white' : 'border border-zinc-300 dark:border-zinc-700'}`}
                    >
                      {tone}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={4}
                  value={trText}
                  onChange={(e) => setTrText(e.target.value)}
                  placeholder="Paste text to translate with nuance and formatting preserved..."
                  className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-sm outline-none"
                />
                <button
                  type="button"
                  disabled={jobBusy || !trText.trim()}
                  onClick={async () => {
                    setJobBusy(true); setJobError('');
                    try {
                      const res = await fetchWithAuth(`${API_BASE}/api/studio/translate`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text: trText, target_lang: trTarget, tone: trTone }),
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.detail || 'Translation failed');
                      setTrOutput(data.translated || '');
                    } catch (err) { setJobError(err.message); }
                    finally { setJobBusy(false); }
                  }}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40"
                >
                  {jobBusy ? 'Translating…' : 'Translate'}
                </button>
                {trOutput && (
                  <pre className="whitespace-pre-wrap rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-3 text-sm font-sans">
                    {trOutput}
                  </pre>
                )}
              </div>
            )}

            {studioKind === 'factcheck' && (
              <div className="space-y-3">
                <textarea
                  rows={4}
                  value={fcText}
                  onChange={(e) => setFcText(e.target.value)}
                  placeholder="Paste any paragraph or claim to fact-check against live web sources..."
                  className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-sm outline-none"
                />
                <button
                  type="button"
                  disabled={jobBusy || !fcText.trim()}
                  onClick={async () => {
                    setJobBusy(true); setJobError(''); setFcClaims([]);
                    try {
                      const res = await fetchWithAuth(`${API_BASE}/api/fact-check`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text: fcText }),
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.detail || 'Fact check failed');
                      setFcClaims(data.claims || []);
                      if (data.note) setJobError(data.note);
                    } catch (err) { setJobError(err.message); }
                    finally { setJobBusy(false); }
                  }}
                  className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40"
                >
                  {jobBusy ? 'Verifying Claims…' : 'Run Fact Check'}
                </button>
                {fcClaims.map((c, idx) => (
                  <div key={idx} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong>{c.claim}</strong>
                      <span className={`px-2 py-0.5 rounded-full font-black uppercase text-[10px] ${
                        c.verdict === 'supported' ? 'bg-emerald-500/15 text-emerald-500'
                          : c.verdict === 'contradicted' ? 'bg-rose-500/15 text-rose-500' : 'bg-amber-500/15 text-amber-500'
                      }`}>{c.verdict}</span>
                    </div>
                    <p className="text-zinc-500">{c.why}</p>
                    {c.source?.url && (
                      <a href={c.source.url} target="_blank" rel="noopener noreferrer" className="text-indigo-400 hover:underline">
                        {c.source.title || c.source.url}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            {studioKind === 'download' && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <input
                    value={dlQuery}
                    onChange={(e) => setDlQuery(e.target.value)}
                    placeholder="Paste URL, arXiv paper, or describe file to find (e.g. RBI report PDF)..."
                    className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                  />
                  <button
                    type="button"
                    disabled={jobBusy || dlQuery.trim().length < 3}
                    onClick={async () => {
                      setJobBusy(true); setJobError(''); setDlCandidates([]);
                      try {
                        const res = await fetchWithAuth(`${API_BASE}/api/studio/download/find`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ request: dlQuery.trim() }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.detail || 'Search failed');
                        setDlCandidates(data.candidates || []);
                      } catch (err) { setJobError(err.message); }
                      finally { setJobBusy(false); }
                    }}
                    className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40"
                  >
                    Find
                  </button>
                </div>
                {dlCandidates.map((c) => (
                  <div key={c.url} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold truncate">{c.name}</p>
                      <p className="text-zinc-500 truncate">{c.site} · {c.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => runStreamJob('/api/studio/download/fetch', { url: c.url, name: c.name })}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white shrink-0"
                    >
                      Save to Drive
                    </button>
                  </div>
                ))}
              </div>
            )}

            {studioKind === 'office' && (
              <div className="space-y-3">
                <input
                  value={officeTitle}
                  onChange={(e) => setOfficeTitle(e.target.value)}
                  placeholder="Document title (e.g. Q4 Product Strategy)"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none"
                />
                <textarea
                  rows={5}
                  value={officeContent}
                  onChange={(e) => setOfficeContent(e.target.value)}
                  placeholder={
                    officeKind === 'excel'
                      ? 'CSV rows (e.g.\nQuarter,Revenue,Growth\nQ1,120000,14%\nQ2,165000,37%)'
                      : officeKind === 'powerpoint'
                        ? 'Slide titles separated by blank lines or sections...'
                        : 'Paragraphs separated by newlines...'
                  }
                  className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={jobBusy}
                  onClick={async () => {
                    setJobBusy(true); setJobError(''); setOfficeOut('');
                    try {
                      const fmt = officeKind === 'excel' ? 'xlsx' : officeKind === 'powerpoint' ? 'pptx' : 'docx';
                      const defaultTitle = officeKind === 'excel' ? 'Workbook' : officeKind === 'powerpoint' ? 'Deck' : 'Document';
                      const title = (officeTitle || '').trim() || defaultTitle;
                      let kind = 'page';
                      let content = '';
                      if (officeKind === 'excel') {
                        kind = 'sheet';
                        const rows = (officeContent || 'Item,Value\nSample,100').split('\n').filter(Boolean).map((r) => r.split(',').map((c) => c.trim()));
                        const cells = {};
                        rows.forEach((row, rIdx) => {
                          row.forEach((val, cIdx) => {
                            let n = cIdx + 1;
                            let col = '';
                            while (n > 0) {
                              const rem = (n - 1) % 26;
                              col = String.fromCharCode(65 + rem) + col;
                              n = Math.floor((n - 1) / 26);
                            }
                            cells[`${col}${rIdx + 1}`] = val;
                          });
                        });
                        content = JSON.stringify({ cells, values: cells, cols: 12, rows: Math.max(50, rows.length + 5), charts: [] });
                      } else if (officeKind === 'powerpoint') {
                        const raw = (officeContent || `${title}\nExecutive Overview\nKey Milestones`).trim();
                        if (/^#\s+/m.test(raw)) {
                          content = raw;
                        } else {
                          const blocks = raw.split(/\n{2,}/).filter(Boolean);
                          content = blocks.map((blk) => {
                            const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
                            return `# ${lines[0]}\n${lines.slice(1).map((b) => `- ${b}`).join('\n')}`.trim();
                          }).join('\n\n');
                        }
                      } else {
                        content = (officeContent || `${title}\n\nPrepared with SMARAN.AI.`).trim();
                      }
                      const created = await pagesApi('', {
                        method: 'POST',
                        body: JSON.stringify({ title, kind, content }),
                      });
                      const dlMsg = await exportPage(created.id, fmt);
                      setOfficeOut(`Created: ${title}.${fmt} (${dlMsg})`);
                    } catch (err) {
                      setJobError(err.message);
                    } finally {
                      setJobBusy(false);
                    }
                  }}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white disabled:opacity-40 cursor-pointer"
                >
                  {jobBusy ? 'Generating…' : `Generate .${officeKind === 'excel' ? 'xlsx' : officeKind === 'powerpoint' ? 'pptx' : 'docx'}`}
                </button>
                {officeOut && <p className="text-xs font-bold text-emerald-500">{officeOut}</p>}
              </div>
            )}

            {studioKind === 'call' && (
              <div className="space-y-3 text-xs">
                <p className="text-zinc-500">
                  Paired devices: <strong>{callDevices.length}</strong> · Saved contacts: <strong>{callContacts.length}</strong>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={callTarget}
                    onChange={(e) => setCallTarget(e.target.value)}
                    placeholder="Phone number or saved contact name"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                  />
                  <input
                    value={callMsg}
                    onChange={(e) => setCallMsg(e.target.value)}
                    placeholder="Follow-up message or reservation details"
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setCallStatus('');
                      if (!callDevices.length) {
                        setCallStatus('No phone paired yet — open Dispatch to pair your Android phone first.');
                        return;
                      }
                      const res = await fetchWithAuth(`${API_BASE}/api/companion/dispatch`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          device_id: callDevices[0]?.id || 'all',
                          action: 'message',
                          data: { text: `Follow up: ${callTarget} - ${callMsg}` },
                        }),
                      });
                      setCallStatus(res.ok ? 'Dispatched follow-up task to your paired phone.' : 'Could not dispatch to phone.');
                    }}
                    className="rounded-xl bg-amber-600 px-4 py-2 font-black text-white"
                  >
                    Send to Paired Phone
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('dispatch')}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-4 py-2 font-bold"
                  >
                    Open Dispatch
                  </button>
                </div>
                {callStatus && <p className="text-indigo-400 font-bold">{callStatus}</p>}
              </div>
            )}

            {studioKind === 'crm' && (() => {
              const kpis = crmData.kpis || {
                total_pipeline_value: 0, won_revenue: 0, lost_value: 0,
                active_deals_count: 0, won_deals_count: 0, total_deals_count: 0,
                win_rate_pct: 0, avg_deal_size: 0, open_tasks_count: 0, completed_tasks_count: 0,
                by_stage: [],
              };
              const q = crmSearch.trim().toLowerCase();
              const filteredDeals = (crmData.deals || []).filter((d) => {
                if (crmStageFilter !== 'all' && d.stage !== crmStageFilter) return false;
                if (!q) return true;
                return [d.title, d.company, d.contact_name, d.contact_email, d.next_action]
                  .some((v) => String(v || '').toLowerCase().includes(q));
              });
              const maxStageVal = Math.max(1, ...((kpis.by_stage || []).map((s) => Number(s.value || 0))));
              const stageLabels = Object.fromEntries((crmData.stages || []).map((s) => [s.id, s.label]));
              return (
                <div className="space-y-5 text-xs">
                  {/* Top Notice / Error */}
                  {crmNotice && (
                    <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-500">
                      {crmNotice}
                    </p>
                  )}
                  {crmError && (
                    <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500">
                      {crmError}
                    </p>
                  )}

                  {/* 4 Live Executive KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4">
                      <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400">Active Pipeline</span>
                      <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">{formatMoney(kpis.total_pipeline_value)}</div>
                      <span className="text-[11px] text-zinc-500">{kpis.active_deals_count} active deal{kpis.active_deals_count === 1 ? '' : 's'}</span>
                    </div>
                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">Closed Won Revenue</span>
                      <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">{formatMoney(kpis.won_revenue)}</div>
                      <span className="text-[11px] text-zinc-500">{kpis.won_deals_count} won deal{kpis.won_deals_count === 1 ? '' : 's'}</span>
                    </div>
                    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">Win Rate &amp; Avg Deal</span>
                      <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">{kpis.win_rate_pct}%</div>
                      <span className="text-[11px] text-zinc-500">Avg size: {formatMoney(kpis.avg_deal_size)}</span>
                    </div>
                    <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-4">
                      <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400">Follow-Up Tasks</span>
                      <div className="text-xl font-black text-zinc-900 dark:text-white mt-1">{kpis.open_tasks_count} Open</div>
                      <span className="text-[11px] text-zinc-500">{kpis.completed_tasks_count} completed</span>
                    </div>
                  </div>

                  {/* Interactive Stage Funnel / Revenue Chart */}
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <ChartNoAxesCombined className="w-4 h-4 text-indigo-400" /> Pipeline Value by Stage
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCrmStageFilter('all')}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                            crmStageFilter === 'all' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700'
                          }`}
                        >
                          All ({crmData.deals.length})
                        </button>
                        {(kpis.by_stage || []).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setCrmStageFilter(crmStageFilter === st.id ? 'all' : st.id)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                              crmStageFilter === st.id ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700'
                            }`}
                          >
                            {st.label} ({st.count})
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      {(kpis.by_stage || []).map((st) => {
                        const pct = Math.max(st.value > 0 ? 6 : 0, Math.round((Number(st.value || 0) / maxStageVal) * 100));
                        return (
                          <div key={st.id} className="grid grid-cols-[96px_1fr_92px] items-center gap-3 text-[11px]">
                            <span className="font-bold text-zinc-600 dark:text-zinc-300 truncate">{st.label}</span>
                            <div className="h-2.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  st.id === 'won' ? 'bg-emerald-500' : st.id === 'lost' ? 'bg-rose-500' : 'bg-indigo-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-right font-mono font-bold text-zinc-700 dark:text-zinc-300">
                              {formatMoney(st.value)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Action Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5">
                        <Search className="w-3.5 h-3.5 text-zinc-400" />
                        <input
                          value={crmSearch}
                          onChange={(e) => setCrmSearch(e.target.value)}
                          placeholder="Search deals, company, contact..."
                          className="bg-transparent outline-none w-48"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setCrmViewMode(crmViewMode === 'board' ? 'table' : 'board')}
                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 font-bold cursor-pointer"
                      >
                        {crmViewMode === 'board' ? 'Switch to Table View' : 'Switch to Pipeline Board'}
                      </button>
                      <button
                        type="button"
                        onClick={loadCrm}
                        disabled={crmBusy}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 font-bold cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${crmBusy ? 'animate-spin' : ''}`} /> Refresh
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCrmAddOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 font-black text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> {crmAddOpen ? 'Cancel' : 'New Deal / Lead'}
                      </button>
                      <button
                        type="button"
                        disabled={crmBusy}
                        onClick={() => syncCrmToSheet(true)}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 px-3 py-1.5 font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Export Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        disabled={crmBusy}
                        onClick={() => syncCrmToSheet(false)}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 font-bold cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Open in AI Sheets
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handOffToStudio('design', 'Build a custom dark/light executive analytics dashboard UI with KPI cards and pipeline charts.');
                          onNavigate?.('design');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 font-bold cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5 text-amber-400" /> Custom UI in Design Studio
                      </button>
                    </div>
                  </div>

                  {/* New Deal Form */}
                  {crmAddOpen && (
                    <form onSubmit={createDeal} className="rounded-2xl border border-indigo-500/35 bg-indigo-500/5 p-4 space-y-3">
                      <p className="font-black text-xs text-indigo-400 uppercase tracking-wider">Create CRM Deal / Lead</p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          required
                          value={newDeal.company}
                          onChange={(e) => setNewDeal({ ...newDeal, company: e.target.value })}
                          placeholder="Company / Client name"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                        <input
                          required
                          value={newDeal.title}
                          onChange={(e) => setNewDeal({ ...newDeal, title: e.target.value })}
                          placeholder="Deal title (e.g. 50-Seat Rollout)"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                        <input
                          type="number"
                          min="0"
                          value={newDeal.value}
                          onChange={(e) => setNewDeal({ ...newDeal, value: e.target.value })}
                          placeholder="Deal value (e.g. 250000)"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <select
                          value={newDeal.stage}
                          onChange={(e) => setNewDeal({ ...newDeal, stage: e.target.value })}
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 outline-none"
                        >
                          {(crmData.stages || []).map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                        </select>
                        <select
                          value={newDeal.priority}
                          onChange={(e) => setNewDeal({ ...newDeal, priority: e.target.value })}
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 outline-none"
                        >
                          <option value="High">High Priority</option>
                          <option value="Medium">Medium Priority</option>
                          <option value="Low">Low Priority</option>
                        </select>
                        <input
                          value={newDeal.contact_name}
                          onChange={(e) => setNewDeal({ ...newDeal, contact_name: e.target.value })}
                          placeholder="Contact person"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                        <input
                          value={newDeal.contact_phone}
                          onChange={(e) => setNewDeal({ ...newDeal, contact_phone: e.target.value })}
                          placeholder="WhatsApp / Phone (+country code)"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none font-mono"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={newDeal.contact_email}
                          onChange={(e) => setNewDeal({ ...newDeal, contact_email: e.target.value })}
                          placeholder="Contact email"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                        <input
                          value={newDeal.next_action}
                          onChange={(e) => setNewDeal({ ...newDeal, next_action: e.target.value })}
                          placeholder="Next action step"
                          className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 outline-none"
                        />
                      </div>
                      <button type="submit" disabled={crmBusy} className="rounded-xl bg-indigo-600 px-4 py-2 font-black text-white cursor-pointer">
                        Save Deal
                      </button>
                    </form>
                  )}

                  {/* Deals Pipeline Board or Table View */}
                  {crmViewMode === 'board' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {filteredDeals.map((deal) => (
                        <div key={deal.id} className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400">{deal.company}</span>
                              <h4 className="text-sm font-black text-zinc-900 dark:text-white truncate">{deal.title}</h4>
                            </div>
                            <span className="shrink-0 font-mono text-sm font-black text-emerald-500">
                              {formatMoney(deal.value, deal.currency)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            {deal.contact_name && <span>Contact: <strong className="text-zinc-800 dark:text-zinc-200">{deal.contact_name}</strong></span>}
                            {deal.contact_phone && <span className="font-mono">· {deal.contact_phone}</span>}
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              deal.priority === 'High' ? 'bg-rose-500/15 text-rose-400' : 'bg-zinc-500/15 text-zinc-400'
                            }`}>{deal.priority}</span>
                          </div>
                          {deal.next_action && (
                            <p className="text-[11px] text-zinc-500">Next: <span className="text-zinc-700 dark:text-zinc-300 font-semibold">{deal.next_action}</span></p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                            <select
                              aria-label={`Stage for ${deal.title}`}
                              value={deal.stage}
                              onChange={(e) => updateDealStage(deal.id, e.target.value)}
                              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-bold outline-none"
                            >
                              {(crmData.stages || []).map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                            </select>
                            {deal.contact_phone && (
                              <button
                                type="button"
                                onClick={() => followUpDealWhatsApp(deal)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-500 hover:bg-emerald-600/25 cursor-pointer"
                              >
                                <MessageSquare className="w-3 h-3" /> WhatsApp
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeDeal(deal.id)}
                              title="Delete deal"
                              className="ml-auto rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                      {!filteredDeals.length && (
                        <p className="col-span-full text-center text-zinc-500 py-6">No deals match the current filter.</p>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-zinc-100 dark:bg-zinc-900 text-[10px] font-black uppercase text-zinc-500">
                          <tr>
                            <th className="p-3">Company</th>
                            <th className="p-3">Deal</th>
                            <th className="p-3">Stage</th>
                            <th className="p-3">Value</th>
                            <th className="p-3">Contact</th>
                            <th className="p-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
                          {filteredDeals.map((deal) => (
                            <tr key={deal.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                              <td className="p-3 font-bold">{deal.company}</td>
                              <td className="p-3">{deal.title}</td>
                              <td className="p-3">
                                <select
                                  value={deal.stage}
                                  onChange={(e) => updateDealStage(deal.id, e.target.value)}
                                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] font-bold"
                                >
                                  {(crmData.stages || []).map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                                </select>
                              </td>
                              <td className="p-3 font-mono font-bold text-emerald-500">{formatMoney(deal.value, deal.currency)}</td>
                              <td className="p-3 text-zinc-500">{deal.contact_name || stageLabels[deal.stage] || '—'}</td>
                              <td className="p-3 text-right">
                                <button type="button" onClick={() => removeDeal(deal.id)} className="text-rose-500 hover:underline font-bold cursor-pointer">Delete</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* CRM Follow-Up Tasks */}
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-zinc-500">Follow-Up Tasks</h4>
                    <form onSubmit={createCrmTask} className="flex flex-wrap gap-2">
                      <input
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="Add follow-up action item..."
                        className="flex-1 min-w-48 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 outline-none"
                      />
                      <select
                        value={newTaskDealId}
                        onChange={(e) => setNewTaskDealId(e.target.value)}
                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 outline-none"
                      >
                        <option value="">General task</option>
                        {(crmData.deals || []).map((d) => <option key={d.id} value={d.id}>{d.company}</option>)}
                      </select>
                      <input
                        type="date"
                        value={newTaskDue}
                        onChange={(e) => setNewTaskDue(e.target.value)}
                        className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 outline-none"
                      />
                      <button type="submit" disabled={!newTaskTitle.trim()} className="rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3.5 py-1.5 font-black disabled:opacity-40 cursor-pointer">
                        Add Task
                      </button>
                    </form>
                    <div className="space-y-1.5">
                      {(crmData.tasks || []).map((task) => (
                        <div key={task.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2">
                          <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(task.done)}
                              onChange={() => toggleCrmTask(task)}
                              className="h-4 w-4 accent-indigo-600"
                            />
                            <span className={`truncate font-semibold ${task.done ? 'line-through text-zinc-400' : 'text-zinc-800 dark:text-zinc-200'}`}>
                              {task.title}
                            </span>
                            {task.due_date && (
                              <span className="shrink-0 text-[10px] font-mono text-zinc-400">{task.due_date}</span>
                            )}
                          </label>
                          <button
                            type="button"
                            onClick={() => removeCrmTask(task.id)}
                            aria-label={`Delete task ${task.title}`}
                            className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Shared Stream Progress / Result */}
            {jobSteps.length > 0 && (
              <div className="space-y-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 p-3 text-xs">
                {jobSteps.map((s, i) => <p key={i} className="text-zinc-500">{s}</p>)}
              </div>
            )}
            {jobError && <p className="text-xs font-bold text-rose-500">{jobError}</p>}
            {jobResult && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-bold text-emerald-500">
                  <CheckCircle2 className="w-4 h-4" /> Saved in Drive: {jobResult.name}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('drive')}
                  className="rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white cursor-pointer"
                >
                  Open Drive
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Publish Agents Everywhere! Modal */}
      {publishAgent && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={() => setPublishAgent(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-zinc-800 bg-[#171b24] text-white p-6 text-center space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end">
              <button type="button" onClick={() => setPublishAgent(null)} aria-label="Close">
                <X className="w-4 h-4 text-zinc-400 hover:text-white" />
              </button>
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-black">Publish Agents Everywhere!</h3>
              <p className="text-xs text-zinc-400">
                Seamlessly share &amp; deploy <strong>{publishAgent.name}</strong> to your favorite platforms.
              </p>
            </div>
            <div className="flex items-center justify-center gap-4">
              {PUBLISH_PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify({
                        agent: publishAgent.name,
                        platform: p.id,
                        system_prompt: publishAgent.system_prompt,
                        starter_prompt: publishAgent.starter_prompt,
                      }, null, 2));
                    } catch {}
                    setPublishNotice(`Copied ${publishAgent.name} config for ${p.name}. Connect bot gateways in Settings.`);
                  }}
                  className="flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <span className={`w-12 h-12 rounded-full ${p.color} font-black text-sm flex items-center justify-center group-hover:scale-105 transition`}>
                    {p.label}
                  </span>
                  <span className="text-[11px] text-zinc-300">{p.name}</span>
                </button>
              ))}
            </div>
            {publishNotice && <p className="text-xs text-emerald-400">{publishNotice}</p>}
            <button
              type="button"
              onClick={() => {
                setPublishAgent(null);
                setTab('store');
                setCreateOpen(true);
              }}
              className="w-full rounded-xl bg-black hover:bg-zinc-900 py-2.5 text-xs font-black text-white cursor-pointer"
            >
              Create New
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
