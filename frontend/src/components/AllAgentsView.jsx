import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Blocks, Bot, CheckCircle2, Compass, Download,
  FileSpreadsheet, FileText, Headphones, Languages, LayoutGrid, Loader2,
  Music, NotebookPen, PhoneCall, Play, Plus, Presentation, Scissors,
  Search, Share2, ShieldCheck, Trash2, Volume2, X,
} from 'lucide-react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { followJob } from './DriveView';
import { exportPage, pagesApi } from '../utils/pagesApi';
import OfficeExporterStudio from './OfficeExporterStudio';
import CrmWorkspace from './CrmWorkspace';
import MediaToolsStudio from './MediaToolsStudio';

const PUBLISH_PLATFORMS = [
  { id: 'whatsapp', name: 'WhatsApp', color: 'bg-emerald-600 text-white', label: 'WA' },
  { id: 'telegram', name: 'Telegram', color: 'bg-sky-500 text-white', label: 'TG' },
  { id: 'slack', name: 'Slack', color: 'bg-fuchsia-600 text-white', label: 'SL' },
];

/** Unified directory of unique specialist studios, document generators, CRM, and tools. */
export default function AllAgentsView({ onNavigate, onSectionChange }) {
  const [tab, setTab] = useState('directory'); // directory | store | studio
  const [studioKind, setStudioKind] = useState('');
  const [studioTitle, setStudioTitle] = useState('');

  // Specialist Library (Custom Agents Store)
  const [agents, setAgents] = useState([]);
  const [agentQuery, setAgentQuery] = useState('');
  const [agentsBusy, setAgentsBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [publishAgent, setPublishAgent] = useState(null);
  const [publishNotice, setPublishNotice] = useState('');
  const [newAgent, setNewAgent] = useState({
    name: '', tagline: '', category: 'Custom', system_prompt: '', starter_prompt: '',
  });

  // Shared job stream feedback
  const [jobSteps, setJobSteps] = useState([]);
  const [jobBusy, setJobBusy] = useState(false);
  const [jobError, setJobError] = useState('');
  const [jobResult, setJobResult] = useState(null);

  // Office Exporter Workbench (PowerPoint / Excel / Word)
  const [officeKind, setOfficeKind] = useState('powerpoint');
  const [officeTitle, setOfficeTitle] = useState('');
  const [officeContent, setOfficeContent] = useState('');
  const [officeOut, setOfficeOut] = useState('');

  // Phone Dispatch state
  const [callDevices, setCallDevices] = useState([]);
  const [callContacts, setCallContacts] = useState([]);

  // Executive Dashboards & CRM state
  const [crmData, setCrmData] = useState({ stages: [], deals: [], tasks: [], kpis: null });
  const [crmBusy, setCrmBusy] = useState(false);
  const [crmNotice, setCrmNotice] = useState('');
  const [crmError, setCrmError] = useState('');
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
          d.company || '', d.title || '', stageMap[d.stage] || d.stage || '',
          String(d.value ?? 0), d.priority || 'Medium', d.contact_name || '',
          d.contact_phone || '', d.contact_email || '', d.next_action || '',
        ]),
      ];
      const cells = {};
      matrix.forEach((row, rIdx) => {
        row.forEach((val, cIdx) => {
          cells[`${String.fromCharCode(65 + cIdx)}${rIdx + 1}`] = val;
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
    const resetDir = () => setTab('directory');
    window.addEventListener('smaran:all-agents-directory', resetDir);
    return () => window.removeEventListener('smaran:all-agents-directory', resetDir);
  }, []);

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

  const openOfficeExporter = (kind, title) => {
    setOfficeKind(kind);
    setOfficeTitle('');
    setOfficeContent('');
    setOfficeOut('');
    openStudio('office', title);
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
        id: agent.id, name: agent.name, system_prompt: agent.system_prompt,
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
      title: 'SPECIALISTS & AUTOMATION',
      cards: [
        { name: 'Specialist Library', output: 'Persona Agents', desc: 'Create, customize, and run specialized AI agents tuned to your own rules and starters.', icon: LayoutGrid, color: 'text-indigo-400', onClick: () => setTab('store') },
        { name: 'Dashboards & CRM', output: 'Kanban & .xlsx', desc: 'Manage client deals across Kanban pipeline stages, KPIs, WhatsApp follow-ups, and tasks.', icon: Blocks, color: 'text-cyan-400', onClick: () => openStudio('crm', 'Executive Dashboards & CRM') },
        { name: 'Meeting Transcriber', output: 'Action Notes', desc: 'Record meetings offline and convert speech into structured action items in Pages.', icon: NotebookPen, color: 'text-teal-400', onClick: () => launchPageStudio('meeting') },
        { name: 'Phone Dispatch', output: 'Paired Android', desc: 'Pick a saved contact and dispatch call reminders or follow-ups to your paired phone.', icon: PhoneCall, color: 'text-amber-400', onClick: () => { loadCallContext(); openStudio('call', 'Phone Dispatch'); } },
        { name: 'Fetch & Save', output: 'Save to Drive', desc: 'Find official PDFs, research papers, or software releases and save them into Drive.', icon: Download, color: 'text-sky-400', onClick: () => openStudio('download', 'Fetch & Save') },
      ],
    },
    {
      title: 'DOCUMENT & OFFICE GENERATORS',
      cards: [
        { name: 'Deck Builder', output: 'Pages Deck', desc: 'Draft multi-slide presentations interactively inside Pages.', icon: Presentation, color: 'text-amber-400', onClick: () => launchPageStudio('deck') },
        { name: 'Smart Workbook', output: 'Pages Sheet', desc: 'Analyze tables and instant dashboards inside Pages.', icon: FileSpreadsheet, color: 'text-emerald-400', onClick: () => launchPageStudio('sheet') },
        { name: 'Longform Writer', output: 'Pages Document', desc: 'Write structured briefs and reports with inline AI editing.', icon: FileText, color: 'text-sky-400', onClick: () => launchPageStudio('doc') },
        { name: 'PPTX Exporter', output: '.pptx Preview & File', desc: 'Build slides from templates with live 16:9 widescreen preview and local .pptx download.', icon: Presentation, color: 'text-orange-400', onClick: () => openOfficeExporter('powerpoint', 'PowerPoint Deck Workbench (.pptx)') },
        { name: 'XLSX Exporter', output: '.xlsx Grid & File', desc: 'Preview spreadsheet columns & numbers visually and export clean Excel (.xlsx) workbooks.', icon: FileSpreadsheet, color: 'text-emerald-500', onClick: () => openOfficeExporter('excel', 'Excel Workbook Workbench (.xlsx)') },
        { name: 'DOCX Exporter', output: '.docx Paper & File', desc: 'Compose formatted Word briefs with live page preview and export .docx locally.', icon: FileText, color: 'text-sky-500', onClick: () => openOfficeExporter('word', 'Word Document Workbench (.docx)') },
      ],
    },
    {
      title: 'MEDIA & AUDIO LAB',
      cards: [
        { name: 'Voiceover Studio', output: 'MP3 in Drive', desc: 'Choose Asha or Dev voice personas with starter scripts and turn text into natural narration.', icon: Volume2, color: 'text-violet-400', onClick: () => openStudio('audio', 'Voiceover Studio') },
        { name: 'Music Composer', output: 'Track in Drive', desc: 'Pick a mood preset or custom prompt to compose full-length music via cloud or local synth.', icon: Music, color: 'text-fuchsia-400', onClick: () => openStudio('music', 'Music Composer') },
        { name: 'Dual-Host Podcast', output: 'Episode in Drive', desc: 'Turn any topic or article URL into a natural two-host podcast discussion.', icon: Headphones, color: 'text-pink-400', onClick: () => openStudio('podcast', 'Dual-Host Podcast') },
        { name: 'Highlight Cutter', output: 'Clip in Drive', desc: 'Non-destructively trim short highlight reels from local .mp4 / .mkv videos.', icon: Scissors, color: 'text-sky-400', onClick: () => openStudio('clip', 'Highlight Cutter') },
      ],
    },
    {
      title: 'RESEARCH & VERIFICATION',
      cards: [
        { name: 'Multi-Source Dossier', output: 'Cited Report', desc: 'Investigate topics across web sources and save a structured report with citations.', icon: Compass, color: 'text-indigo-400', onClick: () => openStudio('deepresearch', 'Multi-Source Dossier') },
        { name: 'Claim Verifier', output: 'Verified Claims', desc: 'Score claims against live sources as Supported, Contradicted, or Unverified.', icon: ShieldCheck, color: 'text-sky-400', onClick: () => openStudio('factcheck', 'Claim Verifier') },
        { name: 'Polyglot Translator', output: '25+ Languages', desc: 'Split-pane translator across global and Indian languages with tone controls and 1-click copy.', icon: Languages, color: 'text-violet-400', onClick: () => openStudio('translate', 'Polyglot Translator') },
      ],
    },
  ];

  const subtitle = tab === 'store'
    ? 'Discover, customize, and run specialized AI personas for repeatable workflows.'
    : tab === 'studio'
      ? studioKind === 'crm'
        ? 'Manage client revenue, pipeline stages, WhatsApp follow-ups, and tasks in one place.'
        : studioKind === 'office'
          ? 'Design, preview visually in real time, and export native Office documents locally.'
          : 'Interactive studio workbench — outputs save cleanly to your local workspace.'
      : 'Focused AI studios & exporters — every item below opens a dedicated tool not already in your sidebar.';

  return (
    <div className="h-full overflow-y-auto bg-zinc-50 dark:bg-[#0e0f14] text-zinc-900 dark:text-zinc-100 px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              {tab === 'store' ? 'Specialist Library' : tab === 'studio' ? studioTitle : 'All Agents'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {tab !== 'directory' && (
              <button
                type="button"
                onClick={() => setTab('directory')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-bold cursor-pointer hover:border-indigo-500/50"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> All Agents
              </button>
            )}
            <button
              type="button"
              onClick={() => { setTab('store'); setCreateOpen(true); }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-3.5 py-2 text-xs font-black cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Create Specialist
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
                        className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#161822] hover:border-indigo-500/60 hover:shadow-lg hover:shadow-indigo-500/5 p-4 text-left transition flex flex-col justify-between gap-3 cursor-pointer group"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                              <Icon className={`w-4 h-4 ${card.color}`} />
                            </div>
                            <span className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2 py-0.5 text-[10px] font-bold text-zinc-500 shrink-0">
                              {card.output}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-sm font-black truncate group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition">
                              {card.name}
                            </h3>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed line-clamp-2 mt-1">
                              {card.desc}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2.5 border-t border-zinc-200/70 dark:border-zinc-800 text-[11px] font-bold text-zinc-400 group-hover:text-indigo-400 transition">
                          <span>Open Studio</span>
                          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Specialist Library View */}
        {tab === 'store' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1 min-w-60 flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] px-4 py-2.5 text-sm">
                <Search className="w-4 h-4 text-zinc-400" />
                <input
                  value={agentQuery}
                  onChange={(e) => setAgentQuery(e.target.value)}
                  placeholder="Search Specialists"
                  className="w-full bg-transparent outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => setCreateOpen((v) => !v)}
                className="rounded-2xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white cursor-pointer"
              >
                {createOpen ? 'Cancel' : '+ New Specialist Agent'}
              </button>
            </div>

            {createOpen && (
              <form
                onSubmit={handleCreateAgent}
                className="rounded-2xl border border-indigo-500/30 bg-white dark:bg-[#191a21] p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input required value={newAgent.name} onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })} placeholder="Agent name (e.g. BudgetCoach)" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none" />
                  <input value={newAgent.tagline} onChange={(e) => setNewAgent({ ...newAgent, tagline: e.target.value })} placeholder="Short tagline" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none" />
                  <input value={newAgent.category} onChange={(e) => setNewAgent({ ...newAgent, category: e.target.value })} placeholder="Category" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none" />
                </div>
                <textarea rows={3} value={newAgent.system_prompt} onChange={(e) => setNewAgent({ ...newAgent, system_prompt: e.target.value })} placeholder="System prompt & behavior rules..." className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 text-xs outline-none" />
                <input value={newAgent.starter_prompt} onChange={(e) => setNewAgent({ ...newAgent, starter_prompt: e.target.value })} placeholder="Starter prompt when launched" className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs outline-none" />
                <button type="submit" className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white cursor-pointer">
                  Save Specialist
                </button>
              </form>
            )}

            <div>
              <h2 className="text-sm font-black">Featured Specialists</h2>
              <p className="text-xs text-zinc-500">Launch with pre-tuned instructions or customize your own above.</p>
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
                        <p className="text-[11px] text-zinc-400">by {a.author} · {a.category}</p>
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
                          className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                          title="Export to Messaging Gateways"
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
                            className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-1.5 text-rose-500 cursor-pointer"
                            title="Delete specialist"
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

        {/* Inline Interactive Studio Container */}
        {tab === 'studio' && (
          <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] p-5 sm:p-6 space-y-5 shadow-sm">
            {studioKind === 'office' && (
              <OfficeExporterStudio
                officeKind={officeKind}
                setOfficeKind={setOfficeKind}
                officeTitle={officeTitle}
                setOfficeTitle={setOfficeTitle}
                officeContent={officeContent}
                setOfficeContent={setOfficeContent}
                officeOut={officeOut}
                setOfficeOut={setOfficeOut}
                onNavigate={onNavigate}
                onError={setJobError}
                onTitleChange={setStudioTitle}
              />
            )}

            {studioKind === 'crm' && (
              <CrmWorkspace
                crmData={crmData}
                crmBusy={crmBusy}
                crmNotice={crmNotice}
                crmError={crmError}
                loadCrm={loadCrm}
                formatMoney={formatMoney}
                newDeal={newDeal}
                setNewDeal={setNewDeal}
                createDeal={createDeal}
                updateDealStage={updateDealStage}
                removeDeal={removeDeal}
                newTaskTitle={newTaskTitle}
                setNewTaskTitle={setNewTaskTitle}
                newTaskDealId={newTaskDealId}
                setNewTaskDealId={setNewTaskDealId}
                newTaskDue={newTaskDue}
                setNewTaskDue={setNewTaskDue}
                createCrmTask={createCrmTask}
                toggleCrmTask={toggleCrmTask}
                removeCrmTask={removeCrmTask}
                followUpDealWhatsApp={followUpDealWhatsApp}
                syncCrmToSheet={syncCrmToSheet}
                onNavigate={onNavigate}
              />
            )}

            {studioKind !== 'office' && studioKind !== 'crm' && (
              <MediaToolsStudio
                studioKind={studioKind}
                setStudioKind={setStudioKind}
                setStudioTitle={setStudioTitle}
                jobBusy={jobBusy}
                setJobBusy={setJobBusy}
                setJobError={setJobError}
                runStreamJob={runStreamJob}
                onNavigate={onNavigate}
                callDevices={callDevices}
                callContacts={callContacts}
              />
            )}

            {/* Shared Stream Progress / Result */}
            {jobSteps.length > 0 && (
              <div className="space-y-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-3.5 text-xs">
                {jobSteps.map((s, i) => <p key={i} className="text-zinc-500">{s}</p>)}
              </div>
            )}
            {jobError && <p className="text-xs font-bold text-rose-500">{jobError}</p>}
            {jobResult && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-bold text-emerald-500">
                  <CheckCircle2 className="w-4 h-4" /> Saved in Drive: {jobResult.name}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('drive')}
                  className="rounded-xl bg-emerald-600 px-3.5 py-1.5 font-bold text-white cursor-pointer"
                >
                  Open Drive
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Share / Export Specialist Config Modal */}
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
              <h3 className="text-xl font-black">Connect Specialist to Gateways</h3>
              <p className="text-xs text-zinc-400">
                Copy <strong>{publishAgent.name}</strong> prompt configuration for your Messaging Gateways.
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
              Create New Specialist
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
