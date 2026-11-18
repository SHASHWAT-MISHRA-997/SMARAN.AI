import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  Brain,
  Briefcase,
  Calendar,
  Clock,
  FileText,
  Filter,
  FolderOpen,
  RefreshCw,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { todayLocalISO } from '../utils/localDate';

const numberOrZero = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const displayCount = (value) => numberOrZero(value).toLocaleString();

const displayLatency = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? `${parsed.toLocaleString()} ms` : '—';
};

export default function AnalyticsModal({ isOpen, onClose, token, apiBase }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [filterType, setFilterType] = useState('all');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
  const [selectedMonth, setSelectedMonth] = useState(
    `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
  );
  const [selectedDate, setSelectedDate] = useState(() => todayLocalISO());
  const refreshRef = useRef(null);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeFilterValue = useMemo(() => {
    if (filterType === 'year') return selectedYear;
    if (filterType === 'month') return selectedMonth;
    if (filterType === 'date') return selectedDate;
    return '';
  }, [filterType, selectedYear, selectedMonth, selectedDate]);

  const fetchAnalytics = async (background = false) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ filter_type: filterType });
      if (activeFilterValue) params.set('filter_value', activeFilterValue);
      const response = await fetch(`${apiBase || ''}/api/analytics/dashboard?${params.toString()}`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `Analytics request failed (${response.status})`);
      }
      setData(await response.json());
    } catch (requestError) {
      setError(requestError.message || 'Analytics could not be loaded.');
    } finally {
      if (!background) setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    fetchAnalytics(false);
    if (autoRefresh) refreshRef.current = window.setInterval(() => fetchAnalytics(true), 4000);
    return () => {
      if (refreshRef.current) window.clearInterval(refreshRef.current);
    };
  }, [isOpen, autoRefresh, token, apiBase, filterType, activeFilterValue]);

  const summary = data?.summary || {
    total_requests: 0,
    total_messages: 0,
    total_words: 0,
    prompt_words: 0,
    response_words: 0,
    avg_latency_ms: null,
    avg_tokens_per_sec: null,
    latency_samples: 0,
    total_documents: 0,
    total_chunks: 0,
    total_memories: 0,
    total_sessions: 0,
    total_pages: 0,
    total_drive_files: 0,
    total_crm_deals: 0,
    total_design_projects: 0,
    active_days: 0,
    active_hours: 0,
  };
  const dailyHistory = data?.daily_history || [];
  const modelBreakdown = data?.model_breakdown || [];
  const monthlyHistory = data?.monthly_history || [];
  const hourlyDistribution = data?.hourly_distribution || Array(24).fill(0);
  const recentActivity = data?.recent_activity || [];
  const modeCounts = data?.mode_breakdown?.counts || {};
  const modeEntries = Object.entries(modeCounts).filter(([, c]) => numberOrZero(c) > 0);
  const latestRecordedDate = data?.filter?.latest_recorded_date || null;

  const availableYears = useMemo(() => {
    const years = new Set([new Date().getFullYear().toString(), ...(data?.filter?.available_years || [])]);
    return Array.from(years).sort().reverse();
  }, [data?.filter?.available_years]);

  const availableMonths = useMemo(() => {
    const months = new Set([selectedMonth, ...(data?.filter?.available_months || [])]);
    return Array.from(months).sort().reverse();
  }, [data?.filter?.available_months, selectedMonth]);

  if (!isOpen) return null;

  const filteredRangeIsEmpty = filterType !== 'all' && numberOrZero(summary.total_requests) === 0;
  const maxVolume = Math.max(1, ...dailyHistory.map((row) => Math.max(numberOrZero(row.words), numberOrZero(row.prompts))));
  const maxRequests = Math.max(1, ...modelBreakdown.map((row) => numberOrZero(row.requests)));
  const maxHourly = Math.max(1, ...hourlyDistribution.map(numberOrZero));
  const formattedDate = currentTime.toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'short', day: 'numeric',
  });
  const formattedClock = currentTime.toLocaleTimeString();

  const tabClass = (tab, color) => `px-3.5 py-2 rounded-t-xl text-xs font-black transition-all border-t border-x cursor-pointer shrink-0 ${
    activeTab === tab
      ? `bg-zinc-950 border-zinc-800 ${color}`
      : 'bg-zinc-900/40 border-transparent text-zinc-400 hover:text-zinc-200'
  }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
      <div className="bg-zinc-950 border border-indigo-500/35 rounded-3xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-[0_0_90px_rgba(99,102,241,0.3)] overflow-hidden text-left">
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-400">
              <BarChart2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight">Deep Analytics &amp; Usage Telemetry</h2>
              <p className="text-[11px] text-zinc-400">Live SQLite logs, model speed metrics, and local workspace inventory</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((value) => !value)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[10px] font-black transition-all cursor-pointer ${
                autoRefresh ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
              {autoRefresh ? 'AUTO REFRESH' : 'PAUSED'}
            </button>
            <button type="button" onClick={() => fetchAnalytics(false)} disabled={loading} className="p-2 text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-xl disabled:opacity-40 cursor-pointer" aria-label="Refresh analytics">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button type="button" onClick={onClose} className="p-2 text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-xl cursor-pointer" aria-label="Close analytics">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-2 bg-indigo-950/25 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 font-mono text-indigo-300">
            <Calendar className="w-3.5 h-3.5" />
            <span>{formattedDate}</span>
            <span className="text-zinc-600">·</span>
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-emerald-300">{formattedClock}</span>
          </div>
          {summary.avg_tokens_per_sec ? (
            <span className="text-emerald-400 font-mono font-bold">Avg Speed: {summary.avg_tokens_per_sec} tok/s</span>
          ) : (
            <span className="text-zinc-400 font-mono">{displayCount(summary.active_hours)} active hours logged</span>
          )}
        </div>

        <div className="px-4 sm:px-5 py-2.5 bg-zinc-900/60 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-black text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-indigo-400" /> Filter
            </span>
            <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 overflow-x-auto max-w-full">
              {[
                ['all', 'All time'], ['year', 'Year'], ['month', 'Month'], ['date', 'Date'],
              ].map(([value, label]) => (
                <button key={value} type="button" onClick={() => setFilterType(value)} className={`px-2.5 py-1 rounded-lg text-[10px] font-black whitespace-nowrap cursor-pointer ${filterType === value ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-white'}`}>
                  {label}
                </button>
              ))}
            </div>
            {filterType === 'year' && (
              <select value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} className="bg-zinc-950 border border-indigo-500/40 text-indigo-300 rounded-xl px-2.5 py-1 text-xs">
                {availableYears.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            )}
            {filterType === 'month' && (
              <select value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="bg-zinc-950 border border-indigo-500/40 text-indigo-300 rounded-xl px-2.5 py-1 text-xs">
                {availableMonths.map((month) => <option key={month} value={month}>{month}</option>)}
              </select>
            )}
            {filterType === 'date' && (
              <input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} className="bg-zinc-950 border border-indigo-500/40 text-indigo-300 rounded-xl px-2.5 py-1 text-xs" />
            )}
          </div>
          {latestRecordedDate && (
            <span className="text-[10px] text-zinc-400 font-mono">Latest activity: {latestRecordedDate}</span>
          )}
        </div>

        <div className="px-4 sm:px-5 pt-2.5 pb-0.5 sm:pb-0 bg-zinc-900/40 border-b border-zinc-800 flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 sm:overflow-x-auto">
          <button type="button" onClick={() => setActiveTab('overview')} className={tabClass('overview', 'text-indigo-400')}>Overview</button>
          <button type="button" onClick={() => setActiveTab('daily')} className={tabClass('daily', 'text-emerald-400')}>Daily &amp; Hourly</button>
          <button type="button" onClick={() => setActiveTab('models')} className={tabClass('models', 'text-amber-400')}>Model Usage &amp; Latency</button>
          <button type="button" onClick={() => setActiveTab('records')} className={tabClass('records', 'text-cyan-400')}>Recent Activity ({recentActivity.length})</button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {error && <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs">{error}</div>}
          {loading && !data ? (
            <div className="py-20 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mx-auto" />
              <p className="text-xs text-zinc-400 font-bold">Loading local analytics &amp; telemetry...</p>
            </div>
          ) : (
            <>
              {filteredRangeIsEmpty && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>No requests recorded for this {filterType === 'date' ? 'day' : filterType}.</span>
                  {latestRecordedDate && (
                    <button
                      type="button"
                      onClick={() => {
                        if (filterType === 'date') setSelectedDate(latestRecordedDate);
                        else if (filterType === 'month') setSelectedMonth(latestRecordedDate.slice(0, 7));
                        else setFilterType('all');
                      }}
                      className="underline font-bold hover:text-amber-100 cursor-pointer"
                    >
                      Jump to {latestRecordedDate}
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  ['Total Requests', displayCount(summary.total_requests), `${displayCount(summary.total_messages)} saved chat messages`, BarChart2, 'text-indigo-400'],
                  ['Recorded Words', displayCount(summary.total_words), `${displayCount(summary.prompt_words)} prompt · ${displayCount(summary.response_words)} response`, FileText, 'text-amber-400'],
                  ['Avg Latency', displayLatency(summary.avg_latency_ms), `${displayCount(summary.latency_samples)} samples${summary.avg_tokens_per_sec ? ` · ${summary.avg_tokens_per_sec} tok/s` : ''}`, Clock, 'text-cyan-400'],
                  ['Active Days', displayCount(summary.active_days), `${displayCount(summary.active_hours)} active hourly buckets`, Calendar, 'text-emerald-400'],
                ].map(([label, value, note, Icon, color]) => (
                  <div key={label} className="bg-zinc-900/80 border border-zinc-800 p-4 rounded-2xl space-y-1 min-w-0">
                    <div className="flex items-center justify-between text-zinc-400 text-xs font-bold"><span>{label}</span><Icon className={`w-4 h-4 ${color}`} /></div>
                    <div className="text-xl sm:text-2xl font-black text-white break-words">{value}</div>
                    <div className="text-[10px] text-zinc-400 break-words">{note}</div>
                  </div>
                ))}
              </div>

              {activeTab === 'overview' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-zinc-900/60 border border-zinc-800 p-4 rounded-2xl space-y-2.5">
                      <h3 className="flex items-center gap-2 text-xs font-black text-white uppercase"><FileText className="w-4 h-4 text-purple-400" />Knowledge &amp; Documents</h3>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Uploaded documents</span><span className="text-white font-mono font-bold">{displayCount(summary.total_documents)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Indexed RAG chunks</span><span className="text-white font-mono font-bold">{displayCount(summary.total_chunks)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Drive files</span><span className="text-white font-mono font-bold">{displayCount(summary.total_drive_files)}</span></p>
                    </div>
                    <div className="bg-zinc-900/60 border border-zinc-800 p-4 rounded-2xl space-y-2.5">
                      <h3 className="flex items-center gap-2 text-xs font-black text-white uppercase"><Brain className="w-4 h-4 text-pink-400" />Second Brain &amp; Chat</h3>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Memory facts</span><span className="text-white font-mono font-bold">{displayCount(summary.total_memories)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Chat sessions</span><span className="text-white font-mono font-bold">{displayCount(summary.total_sessions)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Saved pages &amp; notes</span><span className="text-white font-mono font-bold">{displayCount(summary.total_pages)}</span></p>
                    </div>
                    <div className="bg-zinc-900/60 border border-zinc-800 p-4 rounded-2xl space-y-2.5">
                      <h3 className="flex items-center gap-2 text-xs font-black text-white uppercase"><Briefcase className="w-4 h-4 text-emerald-400" />Enterprise Workspaces</h3>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>CRM pipeline deals</span><span className="text-white font-mono font-bold">{displayCount(summary.total_crm_deals)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Design Studio sites</span><span className="text-white font-mono font-bold">{displayCount(summary.total_design_projects)}</span></p>
                      <p className="text-xs text-zinc-400 flex justify-between"><span>Models tracked</span><span className="text-white font-mono font-bold">{displayCount(modelBreakdown.length)}</span></p>
                    </div>
                  </div>

                  {modeEntries.length > 0 && (
                    <div className="bg-zinc-900/60 border border-zinc-800 p-4 rounded-2xl space-y-3">
                      <h3 className="flex items-center gap-2 text-xs font-black text-white uppercase"><FolderOpen className="w-4 h-4 text-indigo-400" />Interaction Mode Split</h3>
                      <div className="flex flex-wrap gap-2">
                        {modeEntries.map(([mode, count]) => (
                          <span key={mode} className="px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs font-bold text-indigo-200">
                            {mode}: <span className="font-mono text-white">{displayCount(count)}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'daily' && (
                <div className="space-y-5">
                  <div className="bg-zinc-900/70 border border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4">
                    <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2"><Clock className="w-4 h-4 text-cyan-400" />24-Hour Request Distribution</h3>
                    <div className="h-36 flex items-end gap-1 pt-6 pb-2 px-2 bg-zinc-950 rounded-xl border border-zinc-800">
                      {hourlyDistribution.map((count, hour) => {
                        const numericCount = numberOrZero(count);
                        const height = numericCount ? Math.max(6, (numericCount / maxHourly) * 100) : 0;
                        return (
                          <div key={hour} className="flex-1 flex flex-col items-center gap-1 group relative h-full justify-end">
                            <div className="absolute -top-7 opacity-0 group-hover:opacity-100 bg-zinc-800 text-white text-[9px] px-1.5 py-0.5 rounded whitespace-nowrap pointer-events-none">{hour}:00 — {numericCount}</div>
                            <div className="w-full rounded-t bg-gradient-to-t from-indigo-600 to-cyan-400 transition-all" style={{ height: `${height}%` }} />
                            <span className="text-[8px] text-zinc-500">{hour % 6 === 0 ? `${hour}h` : ''}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="bg-zinc-900/60 border border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4">
                    <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2"><TrendingUp className="w-4 h-4 text-emerald-400" />Daily Activity &amp; Latency</h3>
                    {dailyHistory.length === 0 ? <p className="py-8 text-center text-xs text-zinc-500">No recorded activity for this range.</p> : (
                      <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                        {dailyHistory.map((row) => {
                          const metric = Math.max(numberOrZero(row.words), numberOrZero(row.prompts));
                          const width = metric ? Math.max(6, (metric / maxVolume) * 100) : 0;
                          return (
                            <div key={row.date} className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                                <span className="text-zinc-200 font-black">{row.date}</span>
                                <div className="flex flex-wrap gap-3">
                                  <span className="text-indigo-400">{displayCount(row.prompts)} requests</span>
                                  <span className="text-cyan-400">{displayLatency(row.avg_latency_ms)} avg</span>
                                  <span className="text-emerald-400">{displayCount(row.words)} words</span>
                                </div>
                              </div>
                              <div className="h-2.5 bg-zinc-900 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-emerald-500 via-indigo-500 to-cyan-400" style={{ width: `${width}%` }} /></div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {monthlyHistory.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {monthlyHistory.map((row) => <div key={row.month} className="p-3.5 bg-zinc-900 rounded-xl border border-zinc-800"><span className="text-[10px] text-zinc-500 font-mono">{row.month}</span><div className="text-sm font-black text-indigo-300">{displayCount(row.prompts)} requests</div><div className="text-[10px] text-zinc-400">{displayCount(row.words)} words</div></div>)}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'models' && (
                <div className="bg-zinc-900/60 border border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4">
                  <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2"><Zap className="w-4 h-4 text-amber-400" />Model Usage, Latency &amp; Throughput</h3>
                  {modelBreakdown.length === 0 ? <p className="py-8 text-center text-xs text-zinc-500">No model runs recorded for this range.</p> : (
                    <div className="space-y-3">
                      {modelBreakdown.map((row, index) => {
                        const width = Math.max(6, (numberOrZero(row.requests) / maxRequests) * 100);
                        return (
                          <div key={`${row.model}-${index}`} className="p-3.5 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-black text-white break-all">{row.model}</span>
                              <div className="flex flex-wrap gap-3 text-[11px] font-mono">
                                <span className="text-indigo-300">{displayCount(row.requests)} requests</span>
                                <span className="text-cyan-400">{displayLatency(row.avg_latency_ms)} avg</span>
                                {row.avg_tokens_per_sec && <span className="text-emerald-400">{row.avg_tokens_per_sec} tok/s</span>}
                                {row.total_words > 0 && <span className="text-amber-400">{displayCount(row.total_words)} words</span>}
                              </div>
                            </div>
                            <div className="h-2 bg-zinc-900 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-amber-500 to-indigo-500" style={{ width: `${width}%` }} /></div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'records' && (
                <div className="bg-zinc-900/60 border border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4">
                  <div>
                    <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2"><Activity className="w-4 h-4 text-cyan-400" />Recent Requests &amp; Inference Records</h3>
                    <p className="text-[10px] text-zinc-500 mt-1">Showing up to 50 latest matching records across chats and model telemetry.</p>
                  </div>
                  {recentActivity.length === 0 ? <p className="py-8 text-center text-xs text-zinc-500">No records match this filter.</p> : (
                    <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1 font-mono text-xs">
                      {recentActivity.map((row) => (
                        <div key={row.id} className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap gap-2 text-[10px]">
                              <span className="text-emerald-400">{row.timestamp}</span>
                              <span className="text-indigo-300 break-all">{row.model}</span>
                              {row.mode && <span className="px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300">{row.mode}</span>}
                            </div>
                            <div className="text-zinc-200 text-[11px] truncate">{row.prompt_snippet}</div>
                          </div>
                          <div className="flex gap-2 text-[10px] shrink-0">
                            <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-400">{displayLatency(row.latency_ms)}</span>
                            {row.tokens_per_sec ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400">{row.tokens_per_sec} tok/s</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400">{displayCount(row.words)} words</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-zinc-800 bg-zinc-900/60 flex flex-wrap justify-end items-center text-[10px] text-zinc-400 font-mono gap-2 shrink-0">
          <button type="button" onClick={onClose} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl cursor-pointer">Close Dashboard</button>
        </div>
      </div>
    </div>
  );
}
