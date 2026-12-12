/**
 * Antigravity-compatible @ Mentions & / Actions engine for SMARAN.AI's composer.
 *
 * Pure parsing/filtering helpers stay DOM-free so they can be unit-tested in Node,
 * while loader and context-resolution helpers fetch real workspace files, agents,
 * plugins, MCP servers, Second Brain docs, sessions, and saved memory facts.
 */

export const MENTION_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'file', label: 'Files & Folders' },
  { id: 'agent', label: 'Agents' },
  { id: 'plugin', label: 'Plugins & MCP' },
  { id: 'doc', label: 'Docs & Notes' },
  { id: 'chat', label: 'Chats' },
  { id: 'memory', label: 'Memory & Rules' },
];

export const COMPOSER_ACTIONS = [
  {
    id: 'plan',
    command: '/plan',
    label: 'Plan',
    description: 'Create a step-by-step architectural & execution plan before changes',
    badge: 'Workflow',
    takesArgs: true,
    mode: 'workflow',
  },
  {
    id: 'teamwork',
    command: '/teamwork',
    label: 'Teamwork',
    description: 'Run multi-agent Team orchestration across planner, specialists & review',
    badge: 'Agents',
    takesArgs: true,
    mode: 'workflow',
  },
  {
    id: 'swarm',
    command: '/swarm',
    label: 'Swarm Orchestration',
    description: 'Fan out complex tasks across parallel specialist agents & verification',
    badge: 'Swarm',
    takesArgs: true,
    mode: 'workflow',
  },
  {
    id: 'goal',
    command: '/goal',
    label: 'Goal Mode',
    description: 'Deep autonomous execution until every step & check is verified',
    badge: 'Autonomous',
    takesArgs: true,
    mode: 'workflow',
  },
  {
    id: 'compact',
    command: '/compact',
    label: 'Compact Chat',
    description: 'Summarize & compress this long conversation to free up context',
    badge: 'Context',
    takesArgs: false,
    mode: 'compact',
  },
  {
    id: 'learn',
    command: '/learn',
    label: 'Learn & Remember',
    description: 'Persist a standing rule or lesson to SMARAN Memory for future tasks',
    badge: 'Memory',
    takesArgs: true,
    mode: 'learn',
  },
  {
    id: 'browser',
    command: '/browser',
    label: 'Live Browser Agent',
    description: 'Open SMARAN Live Browser Agent (optional task or URL after /browser)',
    badge: 'Browser',
    takesArgs: true,
    mode: 'navigate',
    target: 'browser',
  },
  {
    id: 'vision',
    command: '/vision',
    label: 'Live Vision Studio',
    description: 'Open optical camera & screen analysis HUD',
    badge: 'Vision',
    takesArgs: false,
    mode: 'navigate',
    target: 'live-vision',
  },
  {
    id: 'research',
    command: '/research',
    label: 'Deep Research',
    description: 'Turn on live web search & run cited multi-source research',
    badge: 'Web',
    takesArgs: true,
    mode: 'workflow',
  },
  {
    id: 'compare',
    command: '/compare',
    label: 'Compare Models',
    description: 'Compare multiple AI models side-by-side on your prompt',
    badge: 'Models',
    takesArgs: true,
    mode: 'compare',
  },
  {
    id: 'enhance',
    command: '/enhance',
    label: 'Enhance Prompt',
    description: 'Rewrite & sharpen the prompt currently in the input bar',
    badge: 'Prompt',
    takesArgs: true,
    mode: 'enhance',
  },
  {
    id: 'notes',
    command: '/notes',
    label: 'Notes',
    description: 'Open inline chat Notepad or Office Suite Notes',
    badge: 'Workspace',
    takesArgs: false,
    mode: 'app',
    target: 'notes',
  },
  {
    id: 'tasks',
    command: '/tasks',
    label: 'Tasks',
    description: 'Open inline To-Do checklist inside this conversation',
    badge: 'Workspace',
    takesArgs: false,
    mode: 'app',
    target: 'tasks',
  },
  {
    id: 'schedule',
    command: '/schedule',
    label: 'Schedule Automation',
    description: 'Create or inspect real recurring scheduled automations',
    badge: 'Automation',
    takesArgs: false,
    mode: 'app',
    target: 'schedule',
  },
  {
    id: 'image',
    command: '/image',
    label: 'Image Studio',
    description: 'Open Image Studio to generate or edit visuals',
    badge: 'Media',
    takesArgs: true,
    mode: 'navigate',
    target: 'images',
  },
  {
    id: 'video',
    command: '/video',
    label: 'Video Studio',
    description: 'Open Video Studio to generate video clips',
    badge: 'Media',
    takesArgs: true,
    mode: 'navigate',
    target: 'videos',
  },
  {
    id: 'new',
    command: '/new',
    label: 'New Conversation',
    description: 'Start a fresh conversation or coding mission',
    badge: 'Session',
    takesArgs: false,
    mode: 'new',
  },
];

const ACTION_ALIASES = {
  team: 'teamwork',
  clear: 'new',
  automation: 'schedule',
  automations: 'schedule',
  camera: 'vision',
  images: 'image',
  videos: 'video',
};

/**
 * Detect whether the cursor sits inside an active `/action` or `@mention` token.
 * Ignores emails (user@example.com) and already-inserted `@[kind:id]` tokens.
 */
export function detectComposerTrigger(text = '', cursorIndex = null) {
  const source = String(text || '');
  const end = typeof cursorIndex === 'number' && cursorIndex >= 0
    ? Math.min(cursorIndex, source.length)
    : source.length;
  const before = source.slice(0, end);

  // `/action` only at the start of the input, before any space/newline.
  if (before.startsWith('/') && !/\s/.test(before)) {
    return {
      mode: 'action',
      query: before.slice(1),
      start: 0,
      end,
    };
  }

  // `@mention` either at index 0 or immediately after whitespace.
  const mentionMatch = before.match(/(^|\s)@([^\s@\]]*)$/);
  if (mentionMatch) {
    const query = mentionMatch[2] || '';
    const leadingLen = mentionMatch[1] ? mentionMatch[1].length : 0;
    const atIndex = before.length - query.length - 1;
    // Ignore completed bracketed token prefixes `@[`
    if (!query.startsWith('[') && atIndex >= leadingLen - 1) {
      return {
        mode: 'mention',
        query,
        start: atIndex,
        end,
      };
    }
  }

  return null;
}

/** Replace the active `@query` or `/query` trigger slice with a selected token. */
export function applyTriggerSelection(text = '', trigger = null, replacement = '') {
  const source = String(text || '');
  if (!trigger || typeof trigger.start !== 'number' || typeof trigger.end !== 'number') {
    const prefix = source && !/\s$/.test(source) ? `${source} ` : source;
    const next = `${prefix}${replacement}`;
    return { text: next, cursor: next.length };
  }
  const head = source.slice(0, trigger.start);
  const tail = source.slice(trigger.end);
  const needsGap = tail && !/^\s/.test(tail) && !/\s$/.test(replacement);
  const insert = needsGap ? `${replacement} ` : replacement;
  const nextText = `${head}${insert}${tail}`;
  return {
    text: nextText,
    cursor: head.length + insert.length,
  };
}

export function filterComposerActions(query = '') {
  const term = String(query || '').trim().toLowerCase().replace(/^\//, '');
  if (!term) return COMPOSER_ACTIONS;
  return COMPOSER_ACTIONS.filter((item) => {
    const hay = `${item.id} ${item.command} ${item.label} ${item.description} ${item.badge}`.toLowerCase();
    return hay.includes(term);
  });
}

export function filterMentionCandidates(candidates = [], query = '', category = 'all') {
  const term = String(query || '').trim().toLowerCase();
  return (Array.isArray(candidates) ? candidates : []).filter((item) => {
    if (category && category !== 'all') {
      if (category === 'file' && item.kind !== 'file' && item.kind !== 'folder') return false;
      else if (category === 'plugin' && item.kind !== 'plugin' && item.kind !== 'mcp') return false;
      else if (category !== 'file' && category !== 'plugin' && item.kind !== category) return false;
    }
    if (!term) return true;
    const hay = `${item.label || ''} ${item.id || ''} ${item.subtitle || ''} ${item.kind || ''}`.toLowerCase();
    return hay.includes(term);
  });
}

export function formatMentionToken(item) {
  return `@[${item.kind}:${item.id}]`;
}

export function parseMentionTokens(text = '') {
  const found = [];
  const regex = /@\[([a-z]+):([^\]\r\n]+)\]/g;
  let match;
  while ((match = regex.exec(String(text || ''))) !== null) {
    found.push({ kind: match[1], id: match[2].trim(), token: match[0] });
  }
  return found;
}

export function parseSlashCommand(prompt = '') {
  const trimmed = String(prompt || '').trim();
  const match = trimmed.match(/^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (!match) return null;
  const rawName = match[1].toLowerCase();
  const id = ACTION_ALIASES[rawName] || rawName;
  const action = COMPOSER_ACTIONS.find((a) => a.id === id);
  if (!action) return null;
  return {
    action,
    args: (match[2] || '').trim(),
  };
}

export function buildWorkflowPrompt(actionId, args = '') {
  const cleanArgs = String(args || '').trim();
  if (!cleanArgs) return '';
  if (actionId === 'plan') {
    return `[PLAN MODE] Before making edits or final conclusions, analyze the problem carefully and present a concise, concrete, step-by-step plan covering files/components, risks, and verification steps.\n\nRequest:\n${cleanArgs}`;
  }
  if (actionId === 'teamwork') {
    return `[TEAMWORK ORCHESTRATION] Decompose this goal into clear roles (Planner, Implementer, Verifier), cover edge cases cleanly, and deliver a verified final result.\n\nGoal:\n${cleanArgs}`;
  }
  if (actionId === 'swarm') {
    return `[SWARM ORCHESTRATION] Orchestrate parallel specialist workers across planning, implementation, testing, and verification; aggregate results and verify everything before reporting.\n\nMission:\n${cleanArgs}`;
  }
  if (actionId === 'goal') {
    return `[AUTONOMOUS GOAL MODE] Work thoroughly through every requirement end-to-end, verify your output against edge cases, and do not stop until the full objective is satisfied.\n\nGoal:\n${cleanArgs}`;
  }
  if (actionId === 'research') {
    return `[DEEP RESEARCH] Perform thorough live research, cross-check claims across authoritative sources, and cite verified links/sources clearly.\n\nTopic:\n${cleanArgs}`;
  }
  return cleanArgs;
}

/**
 * How a workflow action changes the run, beyond the words sent.
 *  /plan      the agent may only look and plan: it is given read-only tools.
 *  /goal      the long run: 120 steps, planner and QA gate (factory).
 *  /teamwork, /swarm  the Team Director (planner, specialists, reviewer).
 *  /research  live web search on.
 */
export function workflowRunOptions(actionId = '') {
  switch (actionId) {
    case 'plan': return { agent: true, readOnly: true };
    case 'goal': return { agent: true, autonomy: 'factory' };
    case 'teamwork':
    case 'swarm': return { team: true };
    case 'research': return { webSearch: true };
    default: return {};
  }
}

export function buildCompactSummary(messages = []) {
  const completed = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && !m.isLoading && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim());
  if (!completed.length) return '';
  const recent = completed.slice(-8);
  const bullets = recent.map((m) => {
    const who = m.role === 'user' ? 'User' : 'Assistant';
    const text = String(m.content || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    return `- **${who}:** ${text}${String(m.content || '').length > 180 ? '…' : ''}`;
  });
  return [
    '### Conversation Compacted',
    `Condensed **${completed.length} messages** into a focused continuation brief:`,
    '',
    ...bullets,
  ].join('\n');
}

export const MENTION_SOURCE_TIMEOUT_MS = 3500;

const cacheState = {
  at: 0,
  key: '',
  items: [],
};

export function invalidateMentionCache() {
  cacheState.at = 0;
  cacheState.key = '';
  cacheState.items = [];
}

/**
 * Load real mentionable entities from SMARAN backend or local phone storage.
 * Short 15-second TTL keeps interactive typing responsive without stale lists.
 */
export async function loadMentionCandidates({
  apiBase = '',
  fetchWithAuth = fetch,
  pagesApi = null,
  workspaceOpen = false,
  workspaceRoot = '',
  noBackend = false,
  sessions = [],
  force = false,
} = {}) {
  const cacheKey = `${apiBase}|${noBackend ? 'phone' : 'pc'}|${workspaceOpen ? workspaceRoot || 'open' : 'closed'}|${sessions.length}`;
  if (!force && cacheState.items.length && cacheState.key === cacheKey && Date.now() - cacheState.at < 15000) {
    return cacheState.items;
  }

  const items = [];
  // Each source gets a few seconds. The list waited for all of them: the
  // plugin list took 7 s once after the server started, and the whole @ menu
  // said "Loading" until it came back.
  const jsonFetch = async (url) => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), MENTION_SOURCE_TIMEOUT_MS) : null;
    try {
      const res = await fetchWithAuth(url, { credentials: 'include', ...(controller ? { signal: controller.signal } : {}) });
      if (!res?.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  // Built-in Team orchestrator + active custom specialists
  items.push({
    kind: 'agent',
    id: 'team-director',
    label: 'Team Director',
    subtitle: 'Multi-agent planner, specialist builders & verifier',
    system_prompt: '',
    badge: 'Orchestrator',
  });

  if (noBackend) {
    try {
      const { listPhoneAgents } = await import('./phoneStudios.js');
      for (const a of listPhoneAgents('')) {
        items.push({
          kind: 'agent',
          id: a.id,
          label: a.name,
          subtitle: a.tagline || a.category || 'Specialist Agent',
          system_prompt: a.system_prompt || '',
          badge: a.category || 'Agent',
        });
      }
    } catch { /* phoneStudios unavailable in minimal tests */ }

    try {
      const { loadFacts, loadSessions } = await import('./localChat.js');
      for (const f of loadFacts()) {
        const text = String(f.content || f.fact || '').trim();
        if (!text) continue;
        items.push({
          kind: 'memory',
          id: String(f.id || text.slice(0, 24)),
          label: text.slice(0, 64),
          subtitle: 'Saved memory rule',
          fact: text,
          badge: 'Memory',
        });
      }
      const phoneSessions = Array.isArray(sessions) && sessions.length ? sessions : loadSessions();
      for (const s of phoneSessions.slice(0, 15)) {
        if (!s?.id) continue;
        items.push({
          kind: 'chat',
          id: String(s.id),
          label: s.title || 'Conversation',
          subtitle: s.section === 'code' ? 'Coding session' : 'Chat session',
          badge: 'Chat',
        });
      }
    } catch { /* ignore */ }
  } else {
    const [treeData, agentsData, pluginsData, mcpData, memData, sessData] = await Promise.all([
      workspaceOpen ? jsonFetch(`${apiBase}/api/workspace/tree?limit=600`) : Promise.resolve(null),
      jsonFetch(`${apiBase}/api/custom-agents`),
      jsonFetch(`${apiBase}/api/plugins`),
      jsonFetch(`${apiBase}/api/mcp/servers`),
      jsonFetch(`${apiBase}/api/memory`),
      sessions?.length ? Promise.resolve(sessions) : jsonFetch(`${apiBase}/api/chat/sessions`),
    ]);

    if (Array.isArray(treeData?.entries)) {
      const dirs = new Set();
      for (const entry of treeData.entries) {
        const rel = String(entry.path || '').replace(/\\/g, '/');
        if (!rel) continue;
        const parts = rel.split('/');
        const base = parts[parts.length - 1];
        items.push({
          kind: 'file',
          id: rel,
          label: base,
          subtitle: rel,
          text: entry.text !== false,
          badge: entry.text === false ? 'Asset' : 'File',
        });
        for (let i = 1; i < parts.length; i += 1) {
          dirs.add(parts.slice(0, i).join('/'));
        }
      }
      for (const d of Array.from(dirs).sort().slice(0, 120)) {
        const name = d.split('/').pop();
        items.push({
          kind: 'folder',
          id: d,
          label: `${name}/`,
          subtitle: d,
          badge: 'Folder',
        });
      }
    }

    const agents = Array.isArray(agentsData?.agents) ? agentsData.agents : [];
    for (const a of agents) {
      items.push({
        kind: 'agent',
        id: String(a.id),
        label: a.name,
        subtitle: a.tagline || a.category || 'Specialist Agent',
        system_prompt: a.system_prompt || '',
        badge: a.category || 'Agent',
      });
    }

    const rawPlugins = pluginsData?.plugins
      ? Object.entries(pluginsData.plugins).map(([k, v]) => ({ key: k, ...v }))
      : [];
    for (const p of rawPlugins) {
      // The id is the registry key: the agent reaches a plugin as
      // "plugin:<key>", and the display name can differ from it.
      const slug = p.key || p.name;
      if (!slug || slug === 'web-page-reader') continue;
      const shown = p.name || slug;
      items.push({
        kind: 'plugin',
        id: String(slug),
        label: String(shown).replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        subtitle: p.description || 'SMARAN Extension',
        status: p.runtime_status || (p.enabled ? 'active' : 'disabled'),
        description: p.description || '',
        capabilities: Array.isArray(p.capabilities) ? p.capabilities : (p.tags || []),
        badge: p.runtime_status === 'active' || p.runtime_status === 'connected' ? 'Running' : 'Plugin',
      });
    }

    const mcps = Array.isArray(mcpData?.servers) ? mcpData.servers : [];
    for (const m of mcps) {
      const name = m.name || m.id;
      if (!name) continue;
      items.push({
        kind: 'mcp',
        id: String(name),
        label: String(name),
        subtitle: m.description || `MCP Server (${m.state || 'configured'})`,
        status: m.state || 'configured',
        description: m.description || '',
        capabilities: Array.isArray(m.tools) ? m.tools.map((t) => t.name || t) : [],
        badge: 'MCP',
      });
    }

    if (Array.isArray(memData)) {
      for (const m of memData.slice(0, 40)) {
        const fact = String(m.fact || '').trim();
        if (!fact) continue;
        items.push({
          kind: 'memory',
          id: String(m.id),
          label: fact.slice(0, 64),
          subtitle: m.category_label || 'Memory Fact',
          fact,
          badge: 'Memory',
        });
      }
    }

    const sessionList = Array.isArray(sessData) ? sessData : [];
    for (const s of sessionList.slice(0, 15)) {
      if (!s?.id) continue;
      items.push({
        kind: 'chat',
        id: String(s.id),
        label: s.title || 'Untitled Chat',
        subtitle: s.section === 'code' ? 'Coding session' : 'Chat session',
        badge: s.section === 'code' ? 'Code' : 'Chat',
      });
    }
  }

  // Second Brain / Office Pages work identically on PC & standalone mobile via pagesApi
  if (pagesApi) {
    try {
      const pagesData = await pagesApi('');
      const pageList = Array.isArray(pagesData?.pages) ? pagesData.pages : [];
      for (const p of pageList.slice(0, 30)) {
        items.push({
          kind: 'doc',
          id: String(p.id),
          label: p.title || 'Untitled Page',
          subtitle: 'Second Brain · Document',
          badge: 'Doc',
        });
      }
    } catch { /* optional */ }
  }

  cacheState.at = Date.now();
  cacheState.key = cacheKey;
  cacheState.items = items;
  return items;
}

/**
 * Resolve every attached or typed `@[kind:id]` mention into real grounded context
 * before sending to `/api/chat`, Coding Agent, Director, or On-Device AI.
 */
export async function resolveMentionsForSend({
  prompt = '',
  attachedMentions = [],
  knownCandidates = [],
  apiBase = '',
  fetchWithAuth = fetch,
  pagesApi = null,
  noBackend = false,
} = {}) {
  const inline = parseMentionTokens(prompt);
  const byKey = new Map();

  for (const m of Array.isArray(attachedMentions) ? attachedMentions : []) {
    if (m?.kind && m?.id) byKey.set(`${m.kind}:${m.id}`, { ...m });
  }
  for (const tok of inline) {
    const key = `${tok.kind}:${tok.id}`;
    if (!byKey.has(key)) {
      const found = knownCandidates.find((c) => c.kind === tok.kind && String(c.id) === String(tok.id));
      byKey.set(key, found ? { ...found } : { kind: tok.kind, id: tok.id, label: tok.id });
    }
  }

  const mentions = Array.from(byKey.values());
  if (!mentions.length) {
    return {
      augmentedPrompt: prompt,
      displayPrompt: prompt,
      agentSystemPrompt: '',
      useTeamDirector: false,
      toolSources: [],
      resolvedCount: 0,
    };
  }

  const contextBlocks = [];
  const toolSources = [];
  let agentSystemPrompt = '';
  let useTeamDirector = false;

  // Build readable display prompt replacing `@[kind:path/to/file.js]` -> `@file.js`
  let displayPrompt = String(prompt || '');
  const unmatchedLabels = [];
  for (const m of mentions) {
    const token = formatMentionToken(m);
    const shortTag = `@${m.label || m.id}`;
    if (displayPrompt.includes(token)) {
      displayPrompt = displayPrompt.split(token).join(shortTag);
    } else {
      unmatchedLabels.push(shortTag);
    }
  }
  if (unmatchedLabels.length) {
    displayPrompt = `${unmatchedLabels.join(' ')} ${displayPrompt}`.trim();
  }

  for (const m of mentions) {
    if (m.kind === 'file' && !noBackend) {
      try {
        const res = await fetchWithAuth(`${apiBase}/api/workspace/file?path=${encodeURIComponent(m.id)}`, { credentials: 'include' });
        if (res?.ok) {
          const data = await res.json();
          const body = String(data?.text || '').slice(0, 24000);
          contextBlocks.push(`<mentioned_file path="${m.id}">\n${body}\n</mentioned_file>`);
        } else {
          contextBlocks.push(`<mentioned_file path="${m.id}">Could not read file directly; inspect path relative to workspace.</mentioned_file>`);
        }
      } catch {
        contextBlocks.push(`<mentioned_file path="${m.id}" />`);
      }
    } else if (m.kind === 'folder' && !noBackend) {
      const files = knownCandidates
        .filter((c) => c.kind === 'file' && String(c.id).startsWith(`${m.id}/`))
        .slice(0, 80)
        .map((c) => c.id);
      contextBlocks.push(`<mentioned_folder path="${m.id}">\n${files.length ? files.join('\n') : '(Folder referenced in workspace)'}\n</mentioned_folder>`);
    } else if (m.kind === 'doc' && pagesApi) {
      try {
        const doc = await pagesApi(`/${encodeURIComponent(m.id)}`);
        const text = String(doc?.content || doc?.markdown || '').slice(0, 20000);
        contextBlocks.push(`<mentioned_document title="${doc?.title || m.label}">\n${text}\n</mentioned_document>`);
      } catch {
        contextBlocks.push(`<mentioned_document title="${m.label}" />`);
      }
    } else if (m.kind === 'chat') {
      try {
        let msgs = [];
        if (noBackend) {
          const { loadMessages } = await import('./localChat.js');
          msgs = loadMessages(m.id);
        } else {
          const res = await fetchWithAuth(`${apiBase}/api/chat/sessions/${encodeURIComponent(m.id)}/messages`, { credentials: 'include' });
          if (res?.ok) msgs = await res.json();
        }
        const excerpt = (Array.isArray(msgs) ? msgs : [])
          .slice(-8)
          .map((x) => `${x.role}: ${String(x.content || '').slice(0, 400)}`)
          .join('\n');
        if (excerpt) {
          contextBlocks.push(`<mentioned_conversation title="${m.label}">\n${excerpt}\n</mentioned_conversation>`);
        }
      } catch {
        contextBlocks.push(`<mentioned_conversation title="${m.label}" />`);
      }
    } else if (m.kind === 'plugin' || m.kind === 'mcp') {
      // Used, not described: the request goes to the agent, which calls this
      // source's tools (integrations, then use_integration). Telling a chat
      // model that a plugin exists did nothing with it.
      const source = `${m.kind}:${m.id}`;
      toolSources.push(source);
      contextBlocks.push(
        `<mentioned_extension source="${source}" status="${m.status || 'registered'}">`
        + `The person wants this done with ${source}. Call integrations() to see its tools, then `
        + `use_integration(source="${source}", ...) to do it. If it is off or not set up, say so plainly `
        + `instead of answering without it.</mentioned_extension>`,
      );
    } else if (m.kind === 'memory') {
      contextBlocks.push(`<mentioned_memory>${m.fact || m.label}</mentioned_memory>`);
    } else if (m.kind === 'agent') {
      if (m.id === 'team-director') {
        useTeamDirector = true;
      } else if (m.system_prompt) {
        agentSystemPrompt = agentSystemPrompt
          ? `${agentSystemPrompt}\n\n${m.system_prompt}`
          : m.system_prompt;
      }
      contextBlocks.push(`<mentioned_agent id="${m.id}" name="${m.label}" />`);
    }
  }

  const cleanUserRequest = String(displayPrompt || prompt || '').trim();
  const augmentedPrompt = contextBlocks.length
    ? `<mentioned_context>\n${contextBlocks.join('\n')}\n</mentioned_context>\n\n${cleanUserRequest}`
    : cleanUserRequest;

  return {
    augmentedPrompt,
    displayPrompt: cleanUserRequest,
    agentSystemPrompt,
    useTeamDirector,
    toolSources,
    resolvedCount: mentions.length,
  };
}
