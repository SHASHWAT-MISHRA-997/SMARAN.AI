const stages = [
  ['lead', 'Lead'], ['qualified', 'Qualified'], ['proposal', 'Proposal'],
  ['negotiation', 'Negotiation'], ['won', 'Closed Won'], ['lost', 'Closed Lost'],
].map(([id, label]) => ({ id, label }));

function metrics(deals, tasks) {
  const by_stage = stages.map(stage => {
    const entries = deals.filter(deal => deal.stage === stage.id);
    return { ...stage, count: entries.length, value: entries.reduce((sum, deal) => sum + (Number(deal.value) || 0), 0) };
  });
  const [won, lost] = by_stage.slice(-2);
  const active = by_stage.slice(0, -2);
  const open = tasks.filter(task => !task.done).length;
  return {
    by_stage,
    active_deals_count: active.reduce((sum, stage) => sum + stage.count, 0),
    total_pipeline_value: active.reduce((sum, stage) => sum + stage.value, 0),
    won_deals_count: won.count,
    won_revenue: won.value,
    win_rate_pct: won.count + lost.count ? Math.round(1000 * won.count / (won.count + lost.count)) / 10 : 0,
    open_tasks_count: open,
    completed_tasks_count: tasks.length - open,
  };
}

export function phoneCrmRequest(owner, path = '', options = {}, storage = localStorage) {
  const key = `smaran_phone_crm:${owner || 'local'}`;
  const saved = JSON.parse(storage.getItem(key) || '{}');
  const state = { deals: saved.deals || [], tasks: saved.tasks || [] };
  const method = options.method || 'GET';
  const [collection, id] = path.split('/').filter(Boolean).map(decodeURIComponent);
  let entry;
  if (method !== 'GET') {
    const rows = state[collection];
    if (!Array.isArray(rows)) throw new Error('This action needs the linked computer.');
    const changes = options.body ? JSON.parse(options.body) : {};
    if (method === 'POST') {
      entry = { ...changes, id: crypto.randomUUID(), created_at: Date.now() / 1000, ...(collection === 'tasks' ? { done: false } : {}) };
      rows.unshift(entry);
    } else {
      const index = rows.findIndex(item => item.id === id);
      if (index < 0) throw new Error('This record no longer exists.');
      if (method === 'PATCH') rows[index] = entry = { ...rows[index], ...changes };
      if (method === 'DELETE') {
        rows.splice(index, 1);
        if (collection === 'deals') state.tasks = state.tasks.map(task => task.deal_id === id ? { ...task, deal_id: '' } : task);
      }
    }
    storage.setItem(key, JSON.stringify(state));
  }
  return { stages, ...state, kpis: metrics(state.deals, state.tasks),
    ...(entry ? { [collection === 'deals' ? 'deal' : 'task']: entry } : {}) };
}
