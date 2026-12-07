import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Blocks, Bot, Camera, CheckCircle2, Compass, Download, Film, GraduationCap, Mail,
  FileSpreadsheet, FileText, Headphones, Languages, LayoutGrid, Loader2,
  Music, NotebookPen, Play, Plus, Presentation, Scissors,
  Search, Share2, ShieldCheck, Sparkles, Trash2, Volume2, X, Image as ImageIcon,
} from 'lucide-react';
import { useDisplayLanguage } from '../utils/i18n';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { DrivePreview, fileUrl, followJob } from './DriveView';
import { exportPage, pagesApi, usePageSave } from '../utils/pagesApi';
import { useAuthedSrc } from '../utils/authedSrc';
import { saveMediaFile } from '../utils/saveMedia';
import { isNativeApp, loadLink } from '../utils/hostLink';
import { phoneCrmRequest } from '../utils/phoneCrm';
import PhotoAnalysis from './PhotoAnalysis';
import CrmWorkspace from './CrmWorkspace';
import MediaToolsStudio from './MediaToolsStudio';
import MeetingBar from './MeetingBar';
import LiveVisionStudio from './LiveVisionStudio';
import TypewriterText from './TypewriterText';
import {
  createPhoneAgent,
  deletePhoneAgent,
  listPhoneAgents,
  playPodcastLines,
  speakWithDeviceSpeech,
  stopDeviceSpeech,
} from '../utils/phoneStudios';
import './agentWorkspace.css';

const PUBLISH_PLATFORMS = [
  { id: 'whatsapp', name: 'WhatsApp', color: 'bg-emerald-600 text-white', label: 'WA' },
  { id: 'telegram', name: 'Telegram', color: 'bg-sky-500 text-white', label: 'TG' },
  { id: 'slack', name: 'Slack', color: 'bg-fuchsia-600 text-white', label: 'SL' },
];

const COMPUTER_STUDIOS = new Set();

function MeetingNotes({ page, onNavigate }) {
  const [notes, setNotes] = useState(page.content || '');
  const { queue, save, status } = usePageSave(page, () => {});
  const updateNotes = (content) => {
    setNotes(content);
    queue({ content });
  };
  return (
    <div className="space-y-4">
      <MeetingBar pageId={page.id} save={save} onEnhanced={updateNotes} />
      <label className="block space-y-2 text-sm font-semibold">
        <span>Meeting notes</span>
        <textarea value={notes} onChange={(event) => updateNotes(event.target.value)} rows={12}
          placeholder="Add attendees, decisions, or action items while you record."
          className="block w-full rounded-2xl border border-zinc-300 bg-zinc-50 p-4 font-normal dark:border-zinc-700 dark:bg-zinc-900" />
      </label>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span role="status" className="text-zinc-600 dark:text-zinc-400">{status}</span>
        <button type="button" className="rounded-xl border px-3 py-2 font-semibold" onClick={async () => {
          if (await save() === false) return;
          sessionStorage.setItem('sm_pages_open_id', page.id);
          onNavigate?.('pages');
        }}>Open saved notes</button>
      </div>
    </div>
  );
}

/** Unified directory of unique specialist studios, document generators, CRM, and tools. */
export default function AllAgentsView(props) {
  const [tab, setTab] = useState('directory');
  const [createOpen, setCreateOpen] = useState(false);
  const [activeKey, setActiveKey] = useState('');
  const [studios, setStudios] = useState([]);

  const openStudio = useCallback((kind, title, format) => {
    const key = format || kind;
    setStudios(previous => previous.some(studio => studio.key === key)
      ? previous : [...previous, { key, kind, title, format }]);
    setActiveKey(key);
    setTab('studio');
  }, []);
  // Tells the app shell whether a studio is open, so the phone's Back button
  // (on screen and hardware) returns to this list first.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('smaran:all-agents-tab', { detail: { studio: tab === 'studio' } }));
  }, [tab]);
  useEffect(() => () => {
    window.dispatchEvent(new CustomEvent('smaran:all-agents-tab', { detail: { studio: false } }));
  }, []);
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
        openStudio('crm', 'CRM');
      }
    } catch {}
  }, [openStudio]);


  const shared = { ...props, setTab, openStudio, createOpen, setCreateOpen };
  return <>
    <div hidden={tab === 'studio'} className="h-full">
      <AgentWorkspace {...shared} active={tab !== 'studio'} tab={tab === 'store' ? 'store' : 'directory'} />
    </div>
    {studios.map(studio => (
      <div key={studio.key} hidden={tab !== 'studio' || activeKey !== studio.key} className="h-full">
        <AgentWorkspace {...shared} active={tab === 'studio' && activeKey === studio.key} tab="studio" studioKind={studio.kind} studioTitle={studio.title} officeKind={studio.format} />
      </div>
    ))}
  </>;
}

function AgentWorkspace({ owner, active, onNavigate, onSectionChange, onOpenPairing, tab, setTab, openStudio,
  studioKind, studioTitle, officeKind, createOpen, setCreateOpen }) {
  const { t } = useDisplayLanguage();
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [meetingPage, setMeetingPage] = useState(null);
  const [creatingMeeting, setCreatingMeeting] = useState(false);

  // Specialist Library (Custom Agents Store)
  const [agents, setAgents] = useState([]);
  const [agentQuery, setAgentQuery] = useState('');
  const [agentsBusy, setAgentsBusy] = useState(false);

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
  const [preview, setPreview] = useState(null);
  const resultMedia = !jobResult?.localUrl && /^(audio|video)\//.test(jobResult?.mime || '');
  const resultSrc = useAuthedSrc(resultMedia ? fileUrl(jobResult.id) : '');
  const effectiveMediaSrc = jobResult?.localUrl || resultSrc;

  // Office Exporter Workbench (PowerPoint / Excel / Word)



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
  const phoneOnly = isNativeApp() && !loadLink()?.url;
  const crmRequest = useCallback(async (path = '', options) => phoneOnly
    ? Response.json(phoneCrmRequest(owner, path, options))
    : fetchWithAuth(`${API_BASE}/api/crm${path}`, options), [owner, phoneOnly]);

  const loadCrm = useCallback(async () => {
    setCrmBusy(true);
    setCrmError('');
    try {
      const res = await crmRequest();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Could not load CRM (${res.status})`);
      if (!Array.isArray(data.deals) || !data.kpis) throw new Error('The CRM did not return dashboard metrics.');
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
  }, [crmRequest]);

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
      const res = await crmRequest('/deals', {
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
      const res = await crmRequest(`/deals/${encodeURIComponent(dealId)}`, {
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
      const res = await crmRequest(`/deals/${encodeURIComponent(dealId)}`, { method: 'DELETE' });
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
      const res = await crmRequest('/tasks', {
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
      const res = await crmRequest(`/tasks/${encodeURIComponent(task.id)}`, {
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
      const res = await crmRequest(`/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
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
      if (phoneOnly) {
        setAgents(listPhoneAgents(q));
        return;
      }
      const res = await fetchWithAuth(`${API_BASE}/api/custom-agents?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const d = await res.json();
        setAgents(Array.isArray(d.agents) ? d.agents : []);
      }
    } catch { /* ignore */ }
    finally { setAgentsBusy(false); }
  }, [phoneOnly]);

  useEffect(() => {
    if (tab === 'store') loadAgents(agentQuery);
  }, [tab, agentQuery, loadAgents]);

  useEffect(() => {
    if (active && (studioKind === 'crm' || studioKind === 'dashboard')) loadCrm();
  }, [active, studioKind, loadCrm]);

  const createMeeting = async () => {
    setCreatingMeeting(true);
    setJobError('');
    try {
      setMeetingPage(await pagesApi('', {
        method: 'POST',
        body: JSON.stringify({ title: 'Meeting Notes', content: '' }),
      }));
    } catch (error) {
      setJobError(error.message);
    } finally {
      setCreatingMeeting(false);
    }
  };


  const runStreamJob = async (endpoint, body) => {
    setJobBusy(true); setJobSteps([]); setJobError(''); setJobResult(null);
    try {
      const upload = body instanceof FormData;
      const res = await fetchWithAuth(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: upload ? {} : { 'Content-Type': 'application/json' },
        body: upload ? body : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      if (!data.job_id) throw new Error('The server did not return a job.');
      let finished = false;
      await followJob(data.job_id, (line) => {
        if (line.type === 'progress') setJobSteps((s) => [...s.slice(-6), line.text]);
        if (line.type === 'error') {
          finished = true;
          setJobError(line.message || line.error || 'Task failed.');
        }
        if (line.type === 'done' && line.item?.id) {
          finished = true;
          setJobResult(line.item);
        }
      });
      if (!finished) throw new Error('Connection ended before the result arrived. Check Drive for the finished file.');
    } catch (err) {
      setJobError(err.message);
    } finally {
      setJobSteps([]);
      setJobBusy(false);
    }
  };

  const handleRunAgent = async (agent) => {
    if (!phoneOnly) {
      try {
        await fetchWithAuth(`${API_BASE}/api/custom-agents/${encodeURIComponent(agent.id)}/launch`, { method: 'POST' });
      } catch { /* non-blocking usage increment */ }
    }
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
    if (phoneOnly) {
      createPhoneAgent(newAgent);
      setNewAgent({ name: '', tagline: '', category: 'Custom', system_prompt: '', starter_prompt: '' });
      setCreateOpen(false);
      loadAgents(agentQuery);
      return;
    }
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

  const sections = [
    {
      title: 'SPECIALISTS & AUTOMATION',
      cards: [
        { name: 'Browser Agents', output: 'Web tasks', desc: 'Run browser tasks on your computer and save completed results in the library.', icon: Compass, color: 'text-cyan-400', onClick: () => onNavigate?.('browser') },
        { name: 'Specialist Library', output: 'Persona Agents', desc: 'Create, customize, and run specialized AI agents tuned to your own rules and starters.', icon: LayoutGrid, color: 'text-indigo-400', onClick: () => setTab('store') },
        { name: 'Executive Dashboard', output: 'Analytics', desc: 'Review deal activity and follow-up metrics.', icon: Blocks, color: 'text-cyan-400', onClick: () => openStudio('dashboard', 'Executive Dashboard') },
        { name: 'CRM', output: 'Pipeline', desc: 'Manage client deals and follow-up tasks.', icon: Blocks, color: 'text-indigo-400', onClick: () => openStudio('crm', 'CRM') },
        { name: 'Mail Assistant', output: 'Inbox', desc: 'Open your connected mail accounts and prepare replies.', icon: Mail, color: 'text-rose-400', onClick: () => onNavigate?.('mail') },
        { name: 'Photo Analysis', output: 'Image & text', desc: 'Read text or ask a question about a photo with a local vision model.', icon: Camera, color: 'text-cyan-400', onClick: () => openStudio('photo', 'Photo Analysis') },
        { name: 'Live Vision', output: 'Camera & voice', desc: 'Inspect anything live through your camera or screen with instant answers.', icon: Camera, color: 'text-emerald-400', onClick: () => openStudio('live-vision', 'Live Vision') },
        { name: 'Meeting Transcriber', output: 'Action Notes', desc: 'Record meetings and turn the transcript into decisions and action items.', icon: NotebookPen, color: 'text-teal-400', onClick: () => openStudio('meeting', 'Meeting Transcriber') },
        { name: 'Fetch & Save', output: 'Save to Drive', desc: 'Find official PDFs, research papers, or software releases and save them into Drive.', icon: Download, color: 'text-sky-400', onClick: () => openStudio('download', 'Fetch & Save') },
      ],
    },
    {
      /* Pages, the same docs, decks and sheets as in the sidebar. The three
         separate generators here did what Pages does with fewer features, and
         looked like a second copy of it (owner, 2026-11-22). */
      title: 'OFFICE SUITE - DOCS, SLIDES & SHEETS',
      cards: [
        { name: 'New Doc', output: '.docx / PDF', desc: 'Write with the Word-style ribbon, tables, pictures and diagrams.', icon: FileText, color: 'text-sky-400', onClick: () => onNavigate?.('pages', 'word') },
        { name: 'New Slide Deck', output: '.pptx', desc: 'Build slides with themes, transitions, animations and free-placed pictures.', icon: Presentation, color: 'text-amber-400', onClick: () => onNavigate?.('pages', 'powerpoint') },
        { name: 'New Sheet', output: '.xlsx', desc: 'Formulas, charts, number formats, sort and conditional formatting.', icon: FileSpreadsheet, color: 'text-emerald-400', onClick: () => onNavigate?.('pages', 'excel') },
      ],
    },
    {
      title: 'MEDIA & AUDIO LAB',
      cards: [
        { name: 'Image Studio', output: 'PNG', desc: 'Create pictures from a prompt, or edit and restyle your own.', icon: ImageIcon, color: 'text-pink-400', onClick: () => onNavigate?.('images') },
        { name: 'Voiceover Studio', output: 'WAV audio', desc: 'Turn a script into narration with Asha or Dev on this computer.', icon: Volume2, color: 'text-violet-400', onClick: () => openStudio('audio', 'Voiceover Studio') },
        { name: 'Music Composer', output: 'Track in Drive', desc: 'Pick a mood preset or custom prompt to compose full-length music via cloud or local synth.', icon: Music, color: 'text-fuchsia-400', onClick: () => openStudio('music', 'Music Composer') },
        { name: 'Dual-Host Podcast', output: 'Episode in Drive', desc: 'Turn any topic or article URL into a natural two-host podcast discussion.', icon: Headphones, color: 'text-pink-400', onClick: () => openStudio('podcast', 'Dual-Host Podcast') },
        { name: 'Video Studio', output: 'MP4', desc: 'Generate video from a prompt or animate an uploaded photo.', icon: Film, color: 'text-rose-400', onClick: () => onNavigate?.('videos') },
        { name: 'Highlight Cutter', output: 'Clip in Drive', desc: 'Non-destructively trim short highlight reels from local .mp4 / .mkv videos.', icon: Scissors, color: 'text-sky-400', onClick: () => openStudio('clip', 'Highlight Cutter') },
      ],
    },
    {
      title: 'RESEARCH & VERIFICATION',
      cards: [
        { name: 'Research', output: 'Scholar & Web', desc: 'Search web & academic papers, synthesize cited reports, and explore knowledge.', icon: GraduationCap, color: 'text-indigo-400', onClick: () => onNavigate?.('research') },
        { name: 'Multi-Source Dossier', output: 'Cited Report', desc: 'Investigate topics across web sources and save a structured report with citations.', icon: Compass, color: 'text-cyan-400', onClick: () => openStudio('deepresearch', 'Multi-Source Dossier') },
        { name: 'Claim Verifier', output: 'Verified Claims', desc: 'Score claims against live sources as Supported, Contradicted, or Unverified.', icon: ShieldCheck, color: 'text-sky-400', onClick: () => openStudio('factcheck', 'Claim Verifier') },
        { name: 'Translator', output: '25+ Languages', desc: 'Translate between global and Indian languages with tone controls and one-click copy.', icon: Languages, color: 'text-violet-400', onClick: () => openStudio('translate', 'Translator') },
      ],
    },
  ];

  const subtitle = tab === 'store'
    ? 'Discover, customize, and run specialized AI personas for repeatable workflows.'
    : tab === 'studio'
      ? studioKind === 'crm'
        ? 'Manage client revenue, pipeline stages, WhatsApp follow-ups, and tasks in one place.'
        : sections.flatMap(({ cards }) => cards).find(({ name }) => name === studioTitle)?.desc
      : 'Open a specialist studio or manage your custom agents.';

  const term = directoryQuery.trim().toLowerCase();
  const visibleSections = sections
    .filter(section => activeCategory === 'all' || section.title === activeCategory)
    .map(section => ({ ...section, cards: section.cards.filter(card =>
      !term || `${section.title} ${card.name} ${card.output} ${card.desc}`.toLowerCase().includes(term)) }))
    .filter(section => section.cards.length);

  return (
    <div className="agent-workspace h-full overflow-y-auto bg-zinc-50 dark:bg-[#090a0f] text-zinc-900 dark:text-zinc-100 px-3 sm:px-8 py-4 sm:py-6">
      <div className="mx-auto max-w-6xl space-y-5 sm:space-y-6">
        {/* Top Bar */}
        <div className="agent-workspace-heading flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/25 text-[10px] font-black uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300 mb-1.5">
              <Sparkles className="w-3 h-3" />
              <span>Neural Studios</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              {tab === 'store' ? t('specialist_library', 'Specialist Library') : tab === 'studio' ? studioTitle : t('all_agents', 'All Agents')}
            </h1>
            {subtitle && <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">{subtitle}</p>}
            {tab === 'directory' && (
              <div className="mt-2.5">
                <span className="lg-typewriter-pill lg-highlight-pill inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold text-indigo-900 dark:text-indigo-100">
                  <Sparkles className="w-3 h-3 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
                  <span className="truncate">
                    <TypewriterText
                      phrases={[
                        'Autonomous coding, research, slides, video & browser agents',
                        'Launch specialist studios with one click',
                        'Powered by local Ollama or BYOK cloud models',
                      ]}
                    />
                  </span>
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {tab !== 'directory' && (
              <button
                type="button"
                onClick={() => setTab('directory')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white/90 dark:bg-zinc-900/90 backdrop-blur px-3.5 py-2 text-xs font-bold cursor-pointer hover:border-indigo-500/50 active:scale-95 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t('all_agents', 'All Agents')}
              </button>
            )}
            {tab === 'store' && <button
              type="button"
              onClick={() => { setTab('store'); setCreateOpen(true); }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white px-3.5 py-2 text-xs font-black shadow-md shadow-indigo-500/25 cursor-pointer active:scale-95 transition"
            >
              <Plus className="w-3.5 h-3.5" /> Create Specialist
            </button>}
          </div>
        </div>

        {tab === 'directory' && phoneOnly && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.06] backdrop-blur p-3.5 text-xs sm:text-sm">
            <p className="min-w-0 text-zinc-700 dark:text-zinc-300 leading-relaxed">All studios run directly on this phone. Optionally link your computer anytime to sync its Drive files &amp; IMAP inbox.</p>
            <button type="button" onClick={onOpenPairing} className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm active:scale-95 transition">Link computer</button>
          </div>
        )}

        {/* Directory View */}
        {tab === 'directory' && (
          <div className="space-y-5 sm:space-y-7">
            <div className="space-y-3">
              <label className="agent-search">
                <Search className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
                <input type="search" aria-label="Search agents" placeholder={t('search_agents', 'Search agents and studios')} value={directoryQuery}
                  onChange={event => setDirectoryQuery(event.target.value)} />
              </label>

              {/* Quick Category Filter Pills (Mobile-Friendly Horizontal Scroll) */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {[
                  ['all', 'All'],
                  ['SPECIALISTS & AUTOMATION', 'Automation'],
                  ['OFFICE SUITE - DOCS, SLIDES & SHEETS', 'Office'],
                  ['MEDIA & AUDIO LAB', 'Media & Audio'],
                  ['RESEARCH & VERIFICATION', 'Research'],
                ].map(([catId, catLabel]) => (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => setActiveCategory(catId)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                      activeCategory === catId
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/25'
                        : 'border border-zinc-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] text-zinc-700 dark:text-zinc-300 hover:border-indigo-500/40'
                    }`}
                  >
                    {catLabel}
                  </button>
                ))}
              </div>
            </div>

            {!visibleSections.length && <p className="text-sm text-zinc-600 dark:text-zinc-400" role="status">No matching agents.</p>}
            {visibleSections.map((sec) => (
              <section key={sec.title} className="space-y-3">
                <h2 className="text-[11px] font-black uppercase tracking-[0.18em] text-zinc-600 dark:text-zinc-400 px-0.5">
                  {sec.title}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                  {sec.cards.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.name}
                        type="button"
                        onClick={card.onClick}
                        className="agent-directory-card rounded-2xl border border-zinc-200/90 dark:border-white/[0.08] bg-white/90 dark:bg-[#141622]/90 backdrop-blur-xl hover:border-indigo-500/60 hover:shadow-lg hover:shadow-indigo-500/10 active:scale-[0.98] p-3 sm:p-4 text-left transition-all flex flex-col justify-between gap-2.5 sm:gap-3 cursor-pointer group"
                      >
                        <div className="agent-card-content space-y-2 sm:space-y-2.5">
                          <div className="agent-card-icon flex items-center justify-between gap-1.5">
                            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500/15 via-violet-500/10 to-transparent border border-indigo-500/20 dark:border-white/[0.08] flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                              <Icon className={`w-4 h-4 ${card.color}`} />
                            </div>
                            <span className="agent-card-format rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100/80 dark:bg-white/[0.05] px-1.5 sm:px-2 py-0.5 text-[9.5px] sm:text-[10px] font-bold text-zinc-600 dark:text-zinc-300 shrink-0 truncate max-w-[90px]">
                              {card.output}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-[13px] sm:text-sm font-black leading-snug group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition">
                              {card.name}
                            </h3>
                            <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed line-clamp-2 mt-1">
                              {card.desc}
                            </p>
                            {phoneOnly && COMPUTER_STUDIOS.has(card.name) && <span className="mt-1 block text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">Linked PC required</span>}
                          </div>
                        </div>
                        <div className="agent-card-action flex items-center justify-end text-zinc-500 dark:text-zinc-400 group-hover:text-indigo-400 transition" aria-hidden="true">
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
              <label className="flex-1 min-w-0 flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] px-4 py-2.5 text-sm">
                <Search className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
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
              <p className="text-xs text-zinc-600 dark:text-zinc-400">Launch with pre-tuned instructions or customize your own above.</p>
            </div>

            {agentsBusy ? (
              <p className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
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
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">{a.description}</p>
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-400">by {a.author} · {a.category}</p>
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
                          className="rounded-lg border border-zinc-300 dark:border-zinc-700 p-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                          title="Export to Messaging Gateways"
                        >
                          <Share2 className="w-3 h-3" />
                        </button>
                        {!a.builtin && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (phoneOnly) {
                                deletePhoneAgent(a.id);
                              } else {
                                await fetchWithAuth(`${API_BASE}/api/custom-agents/${a.id}`, { method: 'DELETE' });
                              }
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
          <div className="agent-studio-panel rounded-2xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#191a21] p-3 sm:p-6 space-y-4 sm:space-y-5 shadow-sm">
            {/* An Office tab saved before the Office Suite took over opens the Office Suite. */}
            {studioKind === 'office' && <OfficeRedirect onNavigate={onNavigate} format={officeKind} />}

            {studioKind === 'dashboard' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">{phoneOnly ? 'CRM data on this phone' : 'CRM pipeline and follow-ups'}</p>
                  <button type="button" onClick={loadCrm} className="rounded-xl border px-3 py-2 text-sm" disabled={crmBusy}>{crmBusy ? 'Loading metrics…' : 'Refresh metrics'}</button>
                </div>
                {crmError && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm">{crmError}</p>}
                {crmData.kpis && !crmData.deals.length && <div className="rounded-xl border p-3 text-sm">
                  <p>Your pipeline is empty. Add a deal to start tracking its value and progress.</p>
                  <button type="button" className="mt-2 rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white" onClick={() => openStudio('crm', 'CRM')}>Open CRM</button>
                </div>}
                {crmData.kpis && <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {[
                    ['Active deals', crmData.kpis.active_deals_count],
                    ['Open pipeline', formatMoney(crmData.kpis.total_pipeline_value)],
                    ['Won revenue', formatMoney(crmData.kpis.won_revenue)],
                    ['Win rate', `${crmData.kpis.win_rate_pct}%`],
                    ['Deals won', crmData.kpis.won_deals_count],
                    ['Open follow-ups', crmData.kpis.open_tasks_count],
                  ].map(([label, value]) => <div key={label} className="min-w-0 rounded-2xl border border-zinc-500/30 p-3 sm:p-5">
                    <dt className="text-sm text-zinc-600 dark:text-zinc-400">{label}</dt><dd className="mt-2 break-words text-xl font-bold sm:text-3xl">{value}</dd>
                  </div>)}
                </dl>}
              </section>
            )}
            {studioKind === 'crm' && [...crmData.deals, ...crmData.tasks].some(record => /^(deal_demo_0[123]|task_demo_0[12])$/.test(record.id)) && (
              <button type="button" className="mb-3 rounded-lg border border-rose-500/50 px-3 py-2 text-sm text-rose-500"
                onClick={async () => {
                  if (!window.confirm('Permanently remove the built-in sample deals and tasks?')) return;
                  try {
                    const response = await fetchWithAuth(`${API_BASE}/api/crm/demo`, { method: 'DELETE' });
                    if (!response.ok) throw new Error('Could not remove samples.');
                    await loadCrm();
                  } catch (error) { setCrmError(error.message); }
                }}>Clear built-in samples</button>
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

            {studioKind === 'meeting' && (meetingPage ? (
              <MeetingNotes key={meetingPage.id} page={meetingPage} onNavigate={onNavigate} />
            ) : (
              <div className="space-y-4 rounded-2xl border border-teal-500/25 bg-teal-500/5 p-6">
                <h2 className="text-lg font-bold">Start a meeting</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-300">Record audio, take notes, and turn the transcript into action items. Tell participants before recording.</p>
                <button type="button" disabled={creatingMeeting} onClick={createMeeting}
                  className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  {creatingMeeting ? 'Creating notes…' : 'Create meeting notes'}
                </button>
              </div>
            ))}

            {studioKind === 'photo' && <PhotoAnalysis />}

            {studioKind === 'live-vision' && (
              <LiveVisionStudio active={active && tab === 'studio' && studioKind === 'live-vision'} embedded />
            )}

            {studioKind !== 'office' && studioKind !== 'crm' && studioKind !== 'dashboard' && studioKind !== 'meeting' && studioKind !== 'photo' && studioKind !== 'live-vision' && (
              <MediaToolsStudio
                studioKind={studioKind}
                onSelectStudio={openStudio}
                jobBusy={jobBusy}
                setJobBusy={setJobBusy}
                setJobError={setJobError}
                setJobSteps={setJobSteps}
                setJobResult={setJobResult}
                runStreamJob={runStreamJob}
              />
            )}

            {/* Shared Stream Progress / Result */}
            {jobSteps.length > 0 && (
              <div className="space-y-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-3.5 text-xs">
                {jobSteps.map((s, i) => <p key={i} className="text-zinc-600 dark:text-zinc-400">{s}</p>)}
              </div>
            )}
            {jobError && <p className="text-xs font-bold text-rose-500">{jobError}</p>}
            {jobResult && (
              <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span role="status" className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {jobResult.spokenOnly
                      ? `${jobResult.episode ? 'Podcast script ready' : 'Voiceover ready'} (${jobResult.name})`
                      : `${jobResult.name} ${jobResult.blob ? 'ready on device' : 'saved in Drive'}`}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {jobResult.spokenOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (jobResult.episode?.lines) {
                              playPodcastLines(jobResult.episode.lines, jobResult.episode.language);
                            } else if (jobResult.script) {
                              speakWithDeviceSpeech(jobResult.script, {
                                gender: jobResult.voice,
                                language: jobResult.language === 'hi' ? 'hi-IN' : 'en-IN',
                                rate: jobResult.speed || 1,
                              });
                            }
                          }}
                          className="rounded-xl bg-indigo-600 px-3 py-2 font-bold text-white cursor-pointer"
                        >
                          Play Speech
                        </button>
                        <button
                          type="button"
                          onClick={() => stopDeviceSpeech()}
                          className="rounded-xl border px-3 py-2 font-bold cursor-pointer"
                        >
                          Stop
                        </button>
                      </>
                    )}
                    {jobResult.mime === 'text/html' && (
                      <button type="button" onClick={() => setPreview(jobResult)} className="rounded-xl border px-3 py-2 font-bold cursor-pointer">Preview report</button>
                    )}
                    <button type="button" onClick={async () => {
                      try {
                        if (jobResult.blob) {
                          await saveMediaFile(jobResult.blob, jobResult.name, jobResult.mime);
                          return;
                        }
                        const response = await fetchWithAuth(fileUrl(jobResult.id, true));
                        if (!response.ok) throw new Error(`Download failed (${response.status}).`);
                        await saveMediaFile(await response.blob(), jobResult.name, jobResult.mime);
                      } catch (error) { setJobError(error.message); }
                    }} className="rounded-xl bg-emerald-700 px-3 py-2 font-bold text-white cursor-pointer">Download</button>
                    {!jobResult.blob && (
                      <button type="button" onClick={() => onNavigate?.('drive')} className="rounded-xl border px-3 py-2 font-bold cursor-pointer">Open Drive</button>
                    )}
                  </div>
                </div>
                {jobResult.mime?.startsWith('audio/') && effectiveMediaSrc && <audio key={jobResult.id} controls src={effectiveMediaSrc} className="w-full" />}
                {jobResult.mime?.startsWith('video/') && effectiveMediaSrc && <video key={jobResult.id} controls src={effectiveMediaSrc} className="max-h-96 w-full rounded-lg bg-black" />}
                {jobResult.spokenOnly && jobResult.episode?.transcript && (
                  <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-xl border border-zinc-500/20 bg-black/15 p-3 text-[11px] leading-relaxed">
                    {jobResult.episode.transcript}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {preview && <DrivePreview item={preview} onClose={() => setPreview(null)} />}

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
                <X className="w-4 h-4 text-zinc-600 dark:text-zinc-400 hover:text-white" />
              </button>
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-black">Connect Specialist to Gateways</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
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

function OfficeRedirect({ onNavigate, format }) {
  React.useEffect(() => { onNavigate?.('pages', format); }, [onNavigate, format]);
  return null;
}
