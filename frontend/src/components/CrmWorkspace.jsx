import React, { useState } from 'react';
import {
  CheckSquare, Columns3, Download, FileSpreadsheet, MessageSquare,
  Palette, Plus, RefreshCw, Search, Table2, Trash2, TrendingUp, X,
} from 'lucide-react';
import { handOffToStudio } from '../utils/studioHandoff';

const STAGE_STYLE = {
  lead: { dot: 'bg-slate-400', badge: 'border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  qualified: { dot: 'bg-sky-400', badge: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300' },
  proposal: { dot: 'bg-indigo-400', badge: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' },
  negotiation: { dot: 'bg-amber-400', badge: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300' },
  won: { dot: 'bg-emerald-500', badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300' },
  lost: { dot: 'bg-rose-500', badge: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300' },
};

/** Clean Kanban-first Executive Dashboards & Client Revenue CRM workspace. */
export default function CrmWorkspace({
  crmData,
  crmBusy,
  crmNotice,
  crmError,
  loadCrm,
  formatMoney,
  newDeal,
  setNewDeal,
  createDeal,
  updateDealStage,
  removeDeal,
  newTaskTitle,
  setNewTaskTitle,
  newTaskDealId,
  setNewTaskDealId,
  newTaskDue,
  setNewTaskDue,
  createCrmTask,
  toggleCrmTask,
  removeCrmTask,
  followUpDealWhatsApp,
  syncCrmToSheet,
  onNavigate,
}) {
  const [workspaceTab, setWorkspaceTab] = useState('kanban'); // kanban | table | tasks
  const [crmSearch, setCrmSearch] = useState('');
  const [crmStageFilter, setCrmStageFilter] = useState('all');
  const [crmAddOpen, setCrmAddOpen] = useState(false);
  const [showLostCol, setShowLostCol] = useState(false);

  const kpis = crmData.kpis || {
    total_pipeline_value: 0, won_revenue: 0, lost_value: 0,
    active_deals_count: 0, won_deals_count: 0, total_deals_count: 0,
    win_rate_pct: 0, avg_deal_size: 0, open_tasks_count: 0, completed_tasks_count: 0,
    by_stage: [],
  };

  const stages = crmData.stages?.length ? crmData.stages : [
    { id: 'lead', label: 'Lead' },
    { id: 'qualified', label: 'Qualified' },
    { id: 'proposal', label: 'Proposal' },
    { id: 'negotiation', label: 'Negotiation' },
    { id: 'won', label: 'Closed Won' },
    { id: 'lost', label: 'Closed Lost' },
  ];
  const stageLabels = Object.fromEntries(stages.map((s) => [s.id, s.label]));

  const q = crmSearch.trim().toLowerCase();
  const filteredDeals = (crmData.deals || []).filter((d) => {
    if (crmStageFilter !== 'all' && d.stage !== crmStageFilter) return false;
    if (!q) return true;
    return [d.title, d.company, d.contact_name, d.contact_email, d.next_action]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });

  const handleCreateSubmit = async (e) => {
    await createDeal(e);
    setCrmAddOpen(false);
  };

  const lostDealsCount = (crmData.deals || []).filter((d) => d.stage === 'lost').length;
  const visibleColumns = stages.filter((s) => s.id !== 'lost' || showLostCol || crmStageFilter === 'lost');
  const closedCount = (kpis.won_deals_count || 0) + lostDealsCount;

  return (
    <div className="space-y-5 text-xs">
      {crmNotice && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {crmNotice}
        </p>
      )}
      {crmError && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
          {crmError}
        </p>
      )}

      {/* 4 Crisp Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#14161f] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 dark:text-indigo-400">Open Pipeline</span>
            <span className="text-[10px] font-mono text-zinc-400">{kpis.active_deals_count} active</span>
          </div>
          <div className="text-2xl font-black text-zinc-900 dark:text-white mt-1.5">{formatMoney(kpis.total_pipeline_value)}</div>
          <p className="text-[11px] text-zinc-500 mt-0.5">Deals currently in Lead → Negotiation</p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#14161f] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Closed Won</span>
            <span className="text-[10px] font-mono text-zinc-400">{kpis.won_deals_count} won</span>
          </div>
          <div className="text-2xl font-black text-zinc-900 dark:text-white mt-1.5">{formatMoney(kpis.won_revenue)}</div>
          <p className="text-[11px] text-zinc-500 mt-0.5">Confirmed revenue closed locally</p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#14161f] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">Win Rate</span>
            <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-zinc-900 dark:text-white mt-1.5">{kpis.win_rate_pct}%</div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {closedCount > 0 ? `${kpis.won_deals_count} won / ${closedCount} closed · Avg ${formatMoney(kpis.avg_deal_size)}` : 'No closed deals yet'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setWorkspaceTab('tasks')}
          className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#14161f] p-4 text-left hover:border-cyan-500/50 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-400">Follow-Ups</span>
            <CheckSquare className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-2xl font-black text-zinc-900 dark:text-white mt-1.5">{kpis.open_tasks_count} Open</div>
          <p className="text-[11px] text-zinc-500 mt-0.5">{kpis.completed_tasks_count} done · Click to manage tasks</p>
        </button>
      </div>

      {/* Navigation Tabs + Single Unified Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        <div className="inline-flex rounded-2xl bg-zinc-100 dark:bg-zinc-900 p-1 border border-zinc-200 dark:border-zinc-800">
          {[
            ['kanban', 'Pipeline Kanban', Columns3],
            ['table', 'All Deals Table', Table2],
            ['tasks', `Follow-Up Tasks (${kpis.open_tasks_count})`, CheckSquare],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setWorkspaceTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition cursor-pointer ${
                workspaceTab === id
                  ? 'bg-white dark:bg-[#22242e] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {workspaceTab !== 'tasks' && (
            <label className="flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2">
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <input
                value={crmSearch}
                onChange={(e) => setCrmSearch(e.target.value)}
                placeholder="Search company, deal, contact..."
                className="bg-transparent outline-none w-44 sm:w-52"
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => setCrmAddOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 font-black text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {crmAddOpen ? 'Close Form' : 'New Deal / Lead'}
          </button>
          <button
            type="button"
            disabled={crmBusy}
            onClick={() => syncCrmToSheet(true)}
            title="Download full pipeline as Excel (.xlsx)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-2 font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> .xlsx
          </button>
          <button
            type="button"
            disabled={crmBusy}
            onClick={() => syncCrmToSheet(false)}
            title="Open live pipeline table inside Smart Workbook"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 font-bold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Workbook
          </button>
          <button
            type="button"
            onClick={() => {
              handOffToStudio('design', 'Build a custom executive revenue dashboard UI with KPI cards and pipeline funnel.');
              onNavigate?.('design');
            }}
            title="Generate custom HTML analytics dashboard in Design Studio"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 font-bold cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5 text-amber-400" /> UI
          </button>
          <button
            type="button"
            onClick={loadCrm}
            disabled={crmBusy}
            aria-label="Refresh CRM data"
            className="rounded-xl border border-zinc-300 dark:border-zinc-700 p-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${crmBusy ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Collapsible New Deal Modal/Drawer */}
      {crmAddOpen && (
        <form onSubmit={handleCreateSubmit} className="rounded-2xl border border-indigo-500/35 bg-indigo-500/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-black text-xs text-indigo-500 dark:text-indigo-400 uppercase tracking-wider">Add Deal or Lead</p>
            <button type="button" onClick={() => setCrmAddOpen(false)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input required value={newDeal.company} onChange={(e) => setNewDeal({ ...newDeal, company: e.target.value })} placeholder="Company / Client name *" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
            <input required value={newDeal.title} onChange={(e) => setNewDeal({ ...newDeal, title: e.target.value })} placeholder="Deal title (e.g. 25-Seat Rollout) *" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
            <input type="number" min="0" value={newDeal.value} onChange={(e) => setNewDeal({ ...newDeal, value: e.target.value })} placeholder="Deal value (e.g. 250000)" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select value={newDeal.stage} onChange={(e) => setNewDeal({ ...newDeal, stage: e.target.value })} className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none">
              {stages.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
            </select>
            <select value={newDeal.priority} onChange={(e) => setNewDeal({ ...newDeal, priority: e.target.value })} className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none">
              <option value="High">High Priority</option>
              <option value="Medium">Medium Priority</option>
              <option value="Low">Low Priority</option>
            </select>
            <input value={newDeal.contact_name} onChange={(e) => setNewDeal({ ...newDeal, contact_name: e.target.value })} placeholder="Contact person" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
            <input value={newDeal.contact_phone} onChange={(e) => setNewDeal({ ...newDeal, contact_phone: e.target.value })} placeholder="WhatsApp / Phone (+country code)" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none font-mono" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input value={newDeal.contact_email} onChange={(e) => setNewDeal({ ...newDeal, contact_email: e.target.value })} placeholder="Contact email" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
            <input value={newDeal.next_action} onChange={(e) => setNewDeal({ ...newDeal, next_action: e.target.value })} placeholder="Next step (e.g. Send pricing deck)" className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none" />
          </div>
          <button type="submit" disabled={crmBusy} className="rounded-xl bg-indigo-600 px-4 py-2 font-black text-white cursor-pointer">
            Save Deal
          </button>
        </form>
      )}

      {/* Stage Filter Chips (shown for Kanban & Table) */}
      {workspaceTab !== 'tasks' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCrmStageFilter('all')}
              className={`rounded-xl px-3 py-1 text-[11px] font-bold cursor-pointer transition ${
                crmStageFilter === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70'
              }`}
            >
              All Stages ({(crmData.deals || []).length})
            </button>
            {(kpis.by_stage || []).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setCrmStageFilter(crmStageFilter === st.id ? 'all' : st.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-[11px] font-bold cursor-pointer transition ${
                  crmStageFilter === st.id
                    ? 'bg-indigo-600 text-white'
                    : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${STAGE_STYLE[st.id]?.dot || 'bg-zinc-400'}`} />
                <span>{st.label}</span>
                <span className="opacity-70 font-mono">({st.count} · {formatMoney(st.value)})</span>
              </button>
            ))}
          </div>
          {workspaceTab === 'kanban' && (
            <button
              type="button"
              onClick={() => setShowLostCol((v) => !v)}
              className="text-[11px] font-bold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
            >
              {showLostCol ? 'Hide Closed Lost column' : `Show Closed Lost (${lostDealsCount})`}
            </button>
          )}
        </div>
      )}

      {/* TAB 1: Real Column-Based Pipeline Kanban */}
      {workspaceTab === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 items-start">
          {visibleColumns
            .filter((col) => crmStageFilter === 'all' || col.id === crmStageFilter)
            .map((col) => {
              const colDeals = filteredDeals.filter((d) => d.stage === col.id);
              const colTotal = colDeals.reduce((acc, d) => acc + Number(d.value || 0), 0);
              const st = STAGE_STYLE[col.id] || STAGE_STYLE.lead;
              return (
                <div
                  key={col.id}
                  className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-3 space-y-2.5 min-h-44"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} />
                      <h4 className="font-black text-xs truncate">{col.label}</h4>
                    </div>
                    <span className="text-[10px] font-mono font-bold text-zinc-500 shrink-0">
                      {colDeals.length} · {formatMoney(colTotal)}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {colDeals.map((deal) => (
                      <div
                        key={deal.id}
                        className="rounded-xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#1a1c25] p-3 space-y-2 shadow-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 dark:text-indigo-400 truncate">
                            {deal.company}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-black shrink-0 ${
                            deal.priority === 'High' ? 'bg-rose-500/15 text-rose-500' : 'bg-zinc-500/15 text-zinc-400'
                          }`}>
                            {deal.priority}
                          </span>
                        </div>
                        <p className="font-black text-xs text-zinc-900 dark:text-white leading-snug">{deal.title}</p>
                        <div className="font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                          {formatMoney(deal.value, deal.currency)}
                        </div>
                        {deal.contact_name && (
                          <p className="text-[11px] text-zinc-500 truncate">
                            {deal.contact_name}{deal.contact_phone ? ` · ${deal.contact_phone}` : ''}
                          </p>
                        )}
                        {deal.next_action && (
                          <p className="rounded-lg bg-zinc-100 dark:bg-zinc-900/90 px-2.5 py-1.5 text-[10px] text-zinc-600 dark:text-zinc-300">
                            Next: {deal.next_action}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800">
                          <select
                            aria-label={`Stage for ${deal.title}`}
                            value={deal.stage}
                            onChange={(e) => updateDealStage(deal.id, e.target.value)}
                            className="flex-1 min-w-0 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-1 text-[10px] font-bold outline-none"
                          >
                            {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                          </select>
                          {deal.contact_phone && (
                            <button
                              type="button"
                              onClick={() => followUpDealWhatsApp(deal)}
                              title="Message via WhatsApp"
                              className="rounded-lg bg-emerald-600/15 border border-emerald-500/30 p-1.5 text-emerald-500 hover:bg-emerald-600/25 cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeDeal(deal.id)}
                            title="Delete deal"
                            className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {!colDeals.length && (
                      <p className="py-6 text-center text-[11px] text-zinc-400">No deals in {col.label}</p>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* TAB 2: Structured Table View */}
      {workspaceTab === 'table' && (
        <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left border-collapse">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-[10px] font-black uppercase text-zinc-500">
              <tr>
                <th className="p-3">Company</th>
                <th className="p-3">Deal</th>
                <th className="p-3">Stage</th>
                <th className="p-3">Value</th>
                <th className="p-3">Contact &amp; Next Step</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
              {filteredDeals.map((deal) => (
                <tr key={deal.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                  <td className="p-3 font-bold">{deal.company}</td>
                  <td className="p-3 font-semibold">{deal.title}</td>
                  <td className="p-3">
                    <select
                      aria-label={`Stage for ${deal.title}`}
                      value={deal.stage}
                      onChange={(e) => updateDealStage(deal.id, e.target.value)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${STAGE_STYLE[deal.stage]?.badge || ''}`}
                    >
                      {stages.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                    </select>
                  </td>
                  <td className="p-3 font-mono font-bold text-emerald-500">{formatMoney(deal.value, deal.currency)}</td>
                  <td className="p-3 text-zinc-500">
                    <div>{deal.contact_name || stageLabels[deal.stage] || '—'}</div>
                    {deal.next_action && <div className="text-[10px] text-zinc-400">Next: {deal.next_action}</div>}
                  </td>
                  <td className="p-3 text-right space-x-2">
                    {deal.contact_phone && (
                      <button type="button" onClick={() => followUpDealWhatsApp(deal)} className="text-emerald-500 hover:underline font-bold cursor-pointer">
                        WhatsApp
                      </button>
                    )}
                    <button type="button" onClick={() => removeDeal(deal.id)} className="text-rose-500 hover:underline font-bold cursor-pointer">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {!filteredDeals.length && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-zinc-500">No deals match your filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Focused Follow-Up Tasks */}
      {workspaceTab === 'tasks' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#13151d] p-4 space-y-4">
          <form onSubmit={createCrmTask} className="flex flex-wrap gap-2">
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Follow-up action item (e.g. Send revised commercial quote)..."
              className="flex-1 min-w-52 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2 outline-none"
            />
            <select
              value={newTaskDealId}
              onChange={(e) => setNewTaskDealId(e.target.value)}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none"
            >
              <option value="">General task</option>
              {(crmData.deals || []).map((d) => <option key={d.id} value={d.id}>{d.company}</option>)}
            </select>
            <input
              type="date"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 outline-none"
            />
            <button type="submit" disabled={!newTaskTitle.trim()} className="rounded-xl bg-indigo-600 text-white px-4 py-2 font-black disabled:opacity-40 cursor-pointer">
              Add Task
            </button>
          </form>

          <div className="space-y-2">
            {(crmData.tasks || []).map((task) => (
              <div key={task.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#1a1c25] px-3.5 py-2.5">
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
            {!(crmData.tasks || []).length && (
              <p className="py-8 text-center text-zinc-500">No follow-up tasks yet. Add one above.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
