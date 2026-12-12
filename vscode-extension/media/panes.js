/* The side panes: context meter, Changes, Files, Terminal, Side chat,
 * Background tasks, Environment, and the search over past conversations.
 *
 * Loaded after panel.js, which hands over the one VS Code API object a
 * webview may acquire and its screen switcher. Like panel.js, nothing is
 * assigned through innerHTML: file names, command output and model replies
 * all arrive here as text and are put on screen as text.
 */
(function () {
    const shared = window.__smaran;
    if (!shared) return;
    const vscode = shared.vscode;
    const $ = (id) => document.getElementById(id);

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function btn(label, className, onClick, title) {
        const b = el('button', className, label);
        b.type = 'button';
        if (title) b.title = title;
        b.addEventListener('click', onClick);
        return b;
    }

    const fmt = (n) => Number(n || 0).toLocaleString('en-US');
    const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));

    function ago(time) {
        const s = Math.max(0, Math.round((Date.now() - time) / 1000));
        if (s < 60) return `${s}s`;
        if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
        return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
    }

    function paneHead(title, extra) {
        const head = el('div', 'screen-head glass-head');
        head.appendChild(el('h3', null, title));
        const right = el('div', 'pane-head-actions');
        (extra || []).forEach((node) => right.appendChild(node));
        right.appendChild(btn('Done', 'tiny', () => shared.show('chat')));
        head.appendChild(right);
        return head;
    }

    // ── popovers ──────────────────────────────────────────────────────────

    let openPop = null;
    function closePop() {
        if (!openPop) return;
        const pop = openPop;
        openPop = null;
        pop.classList.remove('is-open');
        pop.classList.add('is-closing');
        setTimeout(() => { pop.hidden = true; pop.classList.remove('is-closing'); }, 180);
    }
    function togglePop(pop) {
        if (openPop === pop) { closePop(); return; }
        closePop();
        pop.hidden = false;
        // Next frame, so the opening transition starts from the closed state.
        requestAnimationFrame(() => pop.classList.add('is-open'));
        openPop = pop;
    }
    document.addEventListener('click', (event) => {
        if (!openPop) return;
        if (openPop.contains(event.target)) return;
        if (event.target.closest && event.target.closest('[data-pop-trigger]')) return;
        closePop();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closePop();
    });

    // ── context meter ─────────────────────────────────────────────────────

    const meterBtn = $('ctxMeter');
    const meterPop = $('ctxPop');
    let context = null;

    const PART_CLASS = {
        messages: 'c-messages', system: 'c-system', tools: 'c-tools',
        mcp: 'c-mcp', instructions: 'c-instr', attachments: 'c-attach',
    };

    function drawMeterButton() {
        if (!meterBtn) return;
        const pct = context ? context.percent : 0;
        meterBtn.style.setProperty('--pct', String(pct));
        meterBtn.classList.toggle('warn', !!context && pct >= 60 && pct < (context.compactAt || 80));
        meterBtn.classList.toggle('full', !!context && pct >= (context.compactAt || 80));
        const label = $('ctxPct');
        if (label) label.textContent = `${pct}%`;
        meterBtn.title = context
            ? `Context about ${pct}% used: ~${short(context.used)} of ${short(context.window)} tokens`
            : 'Context used';
    }

    function drawMeterPop() {
        if (!meterPop || !context) return;
        meterPop.replaceChildren();
        meterPop.appendChild(el('div', 'pop-title', 'Context'));
        const row = el('div', 'ctx-row');
        row.appendChild(el('span', 'ctx-big', `${context.percent}% used`));
        row.appendChild(el('span', 'ctx-of', `~${short(context.used)} / ${short(context.window)}`));
        meterPop.appendChild(row);

        const bar = el('div', 'ctx-bar');
        context.parts.forEach((part) => {
            if (!part.tokens) return;
            const seg = el('span', `ctx-seg ${PART_CLASS[part.id] || ''}`);
            seg.style.width = `${Math.max(0.6, (part.tokens / context.window) * 100)}%`;
            seg.title = `${part.label}: ~${fmt(part.tokens)}`;
            bar.appendChild(seg);
        });
        const mark = el('span', 'ctx-mark');
        mark.style.left = `${context.compactAt}%`;
        mark.title = `Auto-compact at ${context.compactAt}%`;
        bar.appendChild(mark);
        meterPop.appendChild(bar);

        const auto = el('div', 'ctx-auto');
        auto.appendChild(el('span', null, 'Auto-compact at'));
        const select = el('select', 'glass-select');
        [['off', 'Off'], ['70', '70%'], ['80', '80% (default)'], ['90', '90%']].forEach(([value, label]) => {
            const option = el('option', null, label);
            option.value = value;
            select.appendChild(option);
        });
        select.value = context.auto ? String([70, 80, 90].includes(context.compactAt) ? context.compactAt : 80) : 'off';
        select.addEventListener('change', () => {
            if (select.value === 'off') vscode.postMessage({ type: 'setCompact', auto: false });
            else vscode.postMessage({ type: 'setCompact', auto: true, at: Number(select.value) });
        });
        auto.appendChild(select);
        meterPop.appendChild(auto);
        meterPop.appendChild(el('p', 'ctx-note', context.auto
            ? 'When a finished run leaves the context past this point, older turns are summarised automatically.'
            : 'Auto-compact is off. Use Compact now when the meter gets high.'));

        const list = el('div', 'ctx-list');
        const total = context.window;
        context.parts.forEach((part) => {
            const line = el('div', 'ctx-line');
            line.appendChild(el('span', `ctx-dot ${PART_CLASS[part.id] || ''}`));
            line.appendChild(el('span', 'ctx-name', part.label));
            line.appendChild(el('span', 'ctx-num', `~${short(part.tokens)}`));
            line.appendChild(el('span', 'ctx-share', `${((part.tokens / total) * 100).toFixed(1)}%`));
            list.appendChild(line);
        });
        const free = el('div', 'ctx-line ctx-free');
        free.appendChild(el('span', 'ctx-dot c-free'));
        free.appendChild(el('span', 'ctx-name', 'Free space'));
        free.appendChild(el('span', 'ctx-num', `~${short(Math.max(0, total - context.used))}`));
        free.appendChild(el('span', 'ctx-share', `${Math.max(0, 100 - (context.used / total) * 100).toFixed(1)}%`));
        list.appendChild(free);
        meterPop.appendChild(list);

        const foot = el('div', 'ctx-foot');
        foot.appendChild(el('span', 'ctx-model', `${context.model || 'no model'}${context.estimated ? ' · window from the published size' : ' · window reported by the host'}`));
        foot.appendChild(btn('Compact now', 'tiny accent', () => {
            vscode.postMessage({ type: 'compactSession' });
            setTimeout(() => vscode.postMessage({ type: 'context' }), 400);
            closePop();
        }));
        meterPop.appendChild(foot);
        meterPop.appendChild(el('p', 'ctx-note dim', 'Token counts are estimates (about 4 characters a token).'));
    }

    if (meterBtn) {
        meterBtn.addEventListener('click', () => {
            vscode.postMessage({ type: 'context' });
            drawMeterPop();
            togglePop(meterPop);
        });
    }

    // ── panes menu ────────────────────────────────────────────────────────

    const panesBtn = $('panesBtn');
    const panesMenu = $('panesMenu');
    let changes = null;

    const PANES = [
        { id: 'changes', label: 'Changes', key: 'Ctrl+Shift+D' },
        { id: 'files', label: 'Files', key: 'Ctrl+Shift+F' },
        { id: 'terminal', label: 'Terminal', key: 'Ctrl+`' },
        { id: 'side', label: 'Side chat', key: 'Ctrl+;' },
        { id: 'tasks', label: 'Background tasks', key: '' },
        { id: 'environment', label: 'Environment', key: '' },
    ];

    function drawPanesMenu() {
        if (!panesMenu) return;
        panesMenu.replaceChildren();
        PANES.forEach((pane, index) => {
            const item = btn('', 'menu-item pane-item', () => { closePop(); openPane(pane.id); });
            item.style.setProperty('--i', String(index));
            item.appendChild(el('span', `pane-ico ico-${pane.id}`));
            item.appendChild(el('span', 'pane-label', pane.label));
            if (pane.id === 'changes' && changes && changes.isRepo && (changes.added || changes.removed)) {
                const stat = el('span', 'pane-stat');
                stat.appendChild(el('span', 'plus', `+${fmt(changes.added)}`));
                stat.appendChild(el('span', 'minus', ` −${fmt(changes.removed)}`));
                item.appendChild(stat);
            }
            if (pane.id === 'tasks' && runningJobs()) item.appendChild(el('span', 'pane-badge', String(runningJobs())));
            item.appendChild(el('span', 'pane-key', pane.key));
            panesMenu.appendChild(item);
            if (index === 3) panesMenu.appendChild(el('div', 'menu-sep'));
        });
    }

    if (panesBtn) {
        panesBtn.addEventListener('click', () => {
            vscode.postMessage({ type: 'changes' });
            vscode.postMessage({ type: 'jobs' });
            drawPanesMenu();
            togglePop(panesMenu);
        });
    }

    let currentPane = '';
    function openPane(id) {
        currentPane = id;
        shared.show(`pane-${id}`);
        if (id === 'changes') { drawChanges(); vscode.postMessage({ type: 'changes' }); }
        if (id === 'files') { drawFiles(); vscode.postMessage({ type: 'files', query: filesQuery }); }
        if (id === 'terminal') drawTerminal();
        if (id === 'side') drawSide();
        if (id === 'tasks') { drawTasks(); vscode.postMessage({ type: 'jobs' }); }
        if (id === 'environment') { drawEnvironment(); vscode.postMessage({ type: 'environment' }); }
    }
    shared.onShow = (which) => { if (!String(which).startsWith('pane-')) currentPane = ''; };

    // Keyboard shortcuts, inside the panel (the editor keeps its own).
    document.addEventListener('keydown', (event) => {
        if (!(event.ctrlKey || event.metaKey)) return;
        const k = event.key.toLowerCase();
        if (event.shiftKey && k === 'd') { event.preventDefault(); openPane('changes'); }
        else if (event.shiftKey && k === 'f') { event.preventDefault(); openPane('files'); }
        else if (!event.shiftKey && k === '`') { event.preventDefault(); openPane('terminal'); }
        else if (!event.shiftKey && k === ';') { event.preventDefault(); openPane('side'); }
    });

    // ── Changes ───────────────────────────────────────────────────────────

    const STATUS_NAME = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', '??': 'New', U: 'Conflict' };

    function drawChanges() {
        const pane = $('pane-changes');
        if (!pane) return;
        pane.replaceChildren(paneHead('Changes', [btn('Refresh', 'tiny', () => vscode.postMessage({ type: 'changes' }))]));
        if (!changes) { pane.appendChild(el('p', 'empty shimmer-text', 'Reading git status…')); return; }
        if (changes.problem) { pane.appendChild(el('p', 'empty', changes.problem)); return; }
        if (!changes.isRepo) { pane.appendChild(el('p', 'empty', 'This folder is not a git repository, so there are no changes to show.')); return; }
        const summary = el('div', 'changes-sum glass-card');
        summary.appendChild(el('span', 'branch', changes.branch || 'detached'));
        summary.appendChild(el('span', 'count', `${changes.files.length} file${changes.files.length === 1 ? '' : 's'}`));
        summary.appendChild(el('span', 'plus', `+${fmt(changes.added)}`));
        summary.appendChild(el('span', 'minus', `−${fmt(changes.removed)}`));
        pane.appendChild(summary);
        if (!changes.files.length) { pane.appendChild(el('p', 'empty', 'Working tree clean - nothing uncommitted.')); return; }
        const list = el('div', 'file-list');
        changes.files.forEach((file, index) => {
            const row = btn('', 'file-row', () => vscode.postMessage({ type: 'openChange', path: file.path, status: file.status }),
                `${STATUS_NAME[file.status] || STATUS_NAME[file.status[0]] || file.status}: open the diff`);
            row.style.setProperty('--i', String(Math.min(index, 20)));
            row.appendChild(el('span', `st st-${file.status === '??' ? 'new' : file.status[0].toLowerCase()}`, file.status === '??' ? 'U' : file.status[0]));
            const slash = file.path.lastIndexOf('/');
            const name = el('span', 'fname', file.path.slice(slash + 1));
            row.appendChild(name);
            row.appendChild(el('span', 'fdir', slash > 0 ? file.path.slice(0, slash) : ''));
            const stat = el('span', 'fstat');
            if (file.binary) stat.appendChild(el('span', 'dim', 'binary'));
            else {
                if (file.added) stat.appendChild(el('span', 'plus', `+${fmt(file.added)}`));
                if (file.removed) stat.appendChild(el('span', 'minus', ` −${fmt(file.removed)}`));
            }
            row.appendChild(stat);
            list.appendChild(row);
        });
        pane.appendChild(list);
    }

    // ── Files ─────────────────────────────────────────────────────────────

    let filesQuery = '';
    let filesList = null;
    let filesTimer = null;

    function drawFiles() {
        const pane = $('pane-files');
        if (!pane) return;
        if (!pane.firstChild) {
            pane.appendChild(paneHead('Files'));
            const input = el('input', 'glass-input');
            input.type = 'search';
            input.id = 'filesSearch';
            input.placeholder = 'Find a file by name or path';
            input.addEventListener('input', () => {
                filesQuery = input.value;
                clearTimeout(filesTimer);
                filesTimer = setTimeout(() => vscode.postMessage({ type: 'files', query: filesQuery }), 160);
            });
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' && filesList && filesList.length) {
                    vscode.postMessage({ type: 'openFile', path: filesList[0] });
                }
            });
            pane.appendChild(input);
            pane.appendChild(el('div', 'file-list', ''));
            setTimeout(() => input.focus(), 60);
        }
        const list = pane.querySelector('.file-list');
        list.replaceChildren();
        if (!filesList) { list.appendChild(el('p', 'empty shimmer-text', 'Listing files…')); return; }
        if (!filesList.length) { list.appendChild(el('p', 'empty', filesQuery ? 'No file matches that.' : 'No files here.')); return; }
        filesList.forEach((file, index) => {
            const row = btn('', 'file-row', () => vscode.postMessage({ type: 'openFile', path: file }), `Open ${file}`);
            row.style.setProperty('--i', String(Math.min(index, 20)));
            const slash = file.lastIndexOf('/');
            row.appendChild(el('span', 'fname', file.slice(slash + 1)));
            row.appendChild(el('span', 'fdir', slash > 0 ? file.slice(0, slash) : ''));
            row.appendChild(btn('@', 'tiny mention', (event) => {
                event.stopPropagation();
                const box = $('task');
                if (box) {
                    box.value = `${box.value}${box.value && !box.value.endsWith(' ') ? ' ' : ''}@${file} `;
                    shared.show('chat');
                    box.focus();
                }
            }, 'Mention this file in the message'));
            list.appendChild(row);
        });
    }

    // ── Terminal ──────────────────────────────────────────────────────────

    function drawTerminal() {
        const pane = $('pane-terminal');
        if (!pane) return;
        pane.replaceChildren(paneHead('Terminal'));
        const card = el('div', 'glass-card term-card');
        card.appendChild(el('p', null, 'Runs in VS Code\'s own terminal, in the project folder, so it is a real shell with your PATH and history.'));
        const row = el('div', 'term-row');
        const input = el('input', 'glass-input mono');
        input.placeholder = 'Command to type into the terminal (optional)';
        const go = () => {
            vscode.postMessage({ type: 'openTerminal', command: input.value });
            input.value = '';
        };
        input.addEventListener('keydown', (event) => { if (event.key === 'Enter') go(); });
        row.appendChild(input);
        row.appendChild(btn('Open terminal', 'tiny accent', go));
        card.appendChild(row);
        card.appendChild(el('p', 'dim', 'A typed command is put on the prompt, not run: press Enter in the terminal to run it.'));
        pane.appendChild(card);
        const recent = (jobs || []).filter((j) => j.kind === 'command').slice(0, 6);
        if (recent.length) {
            pane.appendChild(el('div', 'pane-sub', 'Commands the agent ran'));
            recent.forEach((job) => pane.appendChild(jobCard(job)));
        }
    }

    // ── Side chat ─────────────────────────────────────────────────────────

    const side = [];
    let sideWaiting = false;

    function drawSide() {
        const pane = $('pane-side');
        if (!pane) return;
        pane.replaceChildren(paneHead('Side chat', [btn('Clear', 'tiny', () => vscode.postMessage({ type: 'sideClear' }))]));
        pane.appendChild(el('p', 'pane-lead', 'Ask about the work without adding to it. The side chat reads the conversation but has no tools, and nothing here goes into the agent\'s history.'));
        const thread = el('div', 'side-thread');
        side.forEach((m) => {
            const bubble = el('div', `side-msg ${m.role}${m.error ? ' error' : ''}`);
            bubble.appendChild(el('div', 'side-text', m.text));
            if (m.model) bubble.appendChild(el('div', 'side-meta', m.model));
            thread.appendChild(bubble);
        });
        if (sideWaiting) {
            const typing = el('div', 'side-msg assistant typing');
            for (let i = 0; i < 3; i += 1) typing.appendChild(el('span', 'dot'));
            thread.appendChild(typing);
        }
        pane.appendChild(thread);
        const box = el('div', 'side-compose glass-card');
        const input = el('textarea', 'glass-input');
        input.rows = 2;
        input.placeholder = 'Ask a side question (Enter to send)';
        const send = () => {
            const text = input.value.trim();
            if (!text || sideWaiting) return;
            side.push({ role: 'user', text });
            sideWaiting = true;
            vscode.postMessage({ type: 'sideChat', text });
            drawSide();
        };
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); }
        });
        box.appendChild(input);
        box.appendChild(btn('Ask', 'tiny accent', send));
        pane.appendChild(box);
        thread.scrollTop = thread.scrollHeight;
        setTimeout(() => input.focus(), 40);
    }

    // ── Background tasks ──────────────────────────────────────────────────

    let jobs = [];
    let jobTicker = null;
    const runningJobs = () => jobs.filter((j) => j.state === 'running').length;
    const KIND = { run: 'Agent run', agent: 'Swarm', command: 'Command' };

    function jobCard(job) {
        const card = el('div', `job glass-card job-${job.state}`);
        const top = el('div', 'job-top');
        top.appendChild(el('span', `job-state s-${job.state}`));
        top.appendChild(el('span', 'job-kind', KIND[job.kind] || job.kind));
        top.appendChild(el('span', 'job-time', job.state === 'running' ? ago(job.startedAt) : `${job.state} · ${ago(job.startedAt)} ago`));
        if (job.state === 'running') {
            top.appendChild(btn('Stop', 'tiny danger', () => vscode.postMessage({ type: 'stopJob', id: job.id })));
        }
        card.appendChild(top);
        card.appendChild(el('div', 'job-label mono', job.label));
        if (job.tail) {
            const pre = el('pre', 'job-tail', job.tail.split('\n').slice(-12).join('\n'));
            card.appendChild(pre);
        }
        return card;
    }

    function drawTasks() {
        const pane = $('pane-tasks');
        if (!pane) return;
        pane.replaceChildren(paneHead('Background tasks'));
        if (!jobs.length) {
            pane.appendChild(el('p', 'empty', 'Nothing is running. Agent runs and the commands they start show here while they work, with a Stop button for each.'));
            return;
        }
        jobs.forEach((job) => pane.appendChild(jobCard(job)));
    }

    function tickJobs() {
        clearInterval(jobTicker);
        jobTicker = runningJobs() ? setInterval(() => {
            if (currentPane === 'tasks') drawTasks();
            if (!runningJobs()) clearInterval(jobTicker);
        }, 1000) : null;
    }

    // ── Environment ───────────────────────────────────────────────────────

    let env = null;

    function envRow(icon, label, value, action) {
        const row = el('div', 'env-row');
        row.appendChild(el('span', `env-ico ico-${icon}`));
        row.appendChild(el('span', 'env-label', label));
        const right = el('span', 'env-value', value || '');
        row.appendChild(right);
        if (action) row.appendChild(action);
        return row;
    }

    function drawEnvironment() {
        const pane = $('pane-environment');
        if (!pane) return;
        pane.replaceChildren(paneHead('Environment'));
        if (!env) { pane.appendChild(el('p', 'empty shimmer-text', 'Reading the environment…')); return; }
        const card = el('div', 'glass-card env-card');
        card.appendChild(envRow('local', 'Local', 'This computer'));
        card.appendChild(envRow('folder', env.folderName || 'No folder', env.folder || '',
            btn('Change', 'tiny', () => vscode.postMessage({ type: 'pickFolder' }))));
        card.appendChild(envRow('branch', env.branch || 'not a git repo', ''));
        card.appendChild(envRow('instructions', 'Instructions', env.instructions.length ? env.instructions.join(', ') : 'none',
            btn(env.instructions.includes('AGENTS.md') ? 'Edit' : 'Add', 'tiny', () => vscode.postMessage({ type: 'editInstructions', which: 'instructions' }))));
        card.appendChild(envRow('memory', 'Memory', env.memoryRules ? `${env.memoryRules} rule${env.memoryRules === 1 ? '' : 's'} learned` : 'nothing learned yet',
            btn('Open', 'tiny', () => vscode.postMessage({ type: 'editInstructions', which: 'memory' }))));
        card.appendChild(envRow('model', 'Model', `${env.provider || ''}${env.model ? ` · ${env.model}` : ''}`,
            btn('Setup', 'tiny', () => { const t = $('tabSetup'); if (t) t.click(); })));
        card.appendChild(envRow('mode', 'Permissions', env.policyLabel || ''));
        pane.appendChild(card);
        if (env.problem) pane.appendChild(el('p', 'empty warn', env.problem));

        pane.appendChild(el('div', 'pane-sub', 'Connectors (MCP servers)'));
        if (!env.mcp || !env.mcp.length) {
            const none = el('div', 'glass-card');
            none.appendChild(el('p', null, 'No MCP servers are configured.'));
            none.appendChild(btn('Add a server', 'tiny accent', () => vscode.postMessage({ type: 'openMcpSettings' })));
            pane.appendChild(none);
        } else {
            env.mcp.forEach((server) => {
                const row = el('div', 'glass-card mcp-row');
                row.appendChild(el('span', `job-state ${server.connected ? 's-done' : 's-failed'}`));
                row.appendChild(el('span', 'mcp-name', server.name));
                row.appendChild(el('span', 'mcp-meta', server.connected
                    ? `${server.tools.length} tool${server.tools.length === 1 ? '' : 's'}`
                    : (server.problem || 'not connected')));
                pane.appendChild(row);
            });
            pane.appendChild(btn('Edit MCP servers', 'tiny', () => vscode.postMessage({ type: 'openMcpSettings' })));
        }
    }

    // ── history search ────────────────────────────────────────────────────

    let historyQuery = '';
    let historyTimer = null;

    function addHistorySearch() {
        const history = $('history');
        if (!history || history.querySelector('.history-search')) return;
        const input = el('input', 'glass-input history-search');
        input.type = 'search';
        input.placeholder = 'Search all conversations';
        input.value = historyQuery;
        input.addEventListener('input', () => {
            historyQuery = input.value;
            clearTimeout(historyTimer);
            historyTimer = setTimeout(() => {
                if (historyQuery.trim()) vscode.postMessage({ type: 'searchSessions', query: historyQuery });
                else drawHits(null);
            }, 180);
        });
        const head = history.querySelector('.screen-head');
        if (head && head.nextSibling) history.insertBefore(input, head.nextSibling);
        else history.prepend(input);
        if (historyQuery.trim()) vscode.postMessage({ type: 'searchSessions', query: historyQuery });
    }

    function drawHits(hits) {
        const history = $('history');
        if (!history) return;
        const old = history.querySelector('.history-hits');
        if (old) old.remove();
        history.querySelectorAll('.session, .sync-note, .empty').forEach((node) => { node.hidden = !!hits; });
        if (!hits) return;
        const box = el('div', 'history-hits');
        if (!hits.length) box.appendChild(el('p', 'empty', 'No conversation mentions that.'));
        hits.forEach((hit, index) => {
            const row = btn('', 'hit glass-card', () => {
                vscode.postMessage({ type: 'openSession', id: hit.id });
                shared.show('chat');
            });
            row.style.setProperty('--i', String(Math.min(index, 20)));
            row.appendChild(el('span', 'hit-title', hit.title));
            if (hit.snippet) row.appendChild(el('span', 'hit-snippet', hit.snippet));
            box.appendChild(row);
        });
        const input = history.querySelector('.history-search');
        if (input && input.nextSibling) history.insertBefore(box, input.nextSibling);
        else history.appendChild(box);
    }

    // ── messages from the extension ───────────────────────────────────────

    window.addEventListener('message', (event) => {
        const message = event.data || {};
        switch (message.type) {
            case 'context':
                context = message;
                drawMeterButton();
                if (openPop === meterPop) drawMeterPop();
                break;
            case 'ready':
            case 'finished':
            case 'cleared':
            case 'restore':
                setTimeout(() => vscode.postMessage({ type: 'context' }), 50);
                if (message.type === 'finished' && currentPane === 'changes') vscode.postMessage({ type: 'changes' });
                break;
            case 'changes':
                changes = message;
                if (currentPane === 'changes') drawChanges();
                if (openPop === panesMenu) drawPanesMenu();
                break;
            case 'files':
                if (message.query === filesQuery) {
                    filesList = message.files || [];
                    if (currentPane === 'files') drawFiles();
                }
                break;
            case 'jobs':
                jobs = message.jobs || [];
                if (panesBtn) panesBtn.classList.toggle('has-jobs', runningJobs() > 0);
                if (currentPane === 'tasks') drawTasks();
                if (currentPane === 'terminal') drawTerminal();
                if (openPop === panesMenu) drawPanesMenu();
                tickJobs();
                break;
            case 'sideThinking':
                sideWaiting = true;
                if (currentPane === 'side') drawSide();
                break;
            case 'sideReply':
                sideWaiting = false;
                side.push(message.error
                    ? { role: 'assistant', text: message.error, error: true }
                    : { role: 'assistant', text: message.text, model: message.model });
                if (currentPane === 'side') drawSide();
                break;
            case 'sideCleared':
                side.length = 0;
                sideWaiting = false;
                if (currentPane === 'side') drawSide();
                break;
            case 'environment':
                env = message;
                if (currentPane === 'environment') drawEnvironment();
                break;
            case 'sessions':
                // panel.js has just redrawn the list; the search goes back on top.
                addHistorySearch();
                if (historyQuery.trim()) vscode.postMessage({ type: 'searchSessions', query: historyQuery });
                break;
            case 'sessionHits':
                if (message.query === historyQuery) drawHits(message.hits || []);
                break;
        }
    });

    // ── motion: press ripple and the glass highlight that follows the pointer

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    document.addEventListener('pointerdown', (event) => {
        if (reduceMotion) return;
        const target = event.target.closest && event.target.closest('button, .file-row, .hit');
        if (!target || target.disabled) return;
        const rect = target.getBoundingClientRect();
        const ripple = el('span', 'ripple');
        const size = Math.max(rect.width, rect.height) * 2;
        ripple.style.width = ripple.style.height = `${size}px`;
        ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
        ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
        target.classList.add('has-ripple');
        target.appendChild(ripple);
        setTimeout(() => ripple.remove(), 650);
    }, { passive: true });

    let glowFrame = 0;
    document.addEventListener('pointermove', (event) => {
        if (reduceMotion || glowFrame) return;
        glowFrame = requestAnimationFrame(() => {
            glowFrame = 0;
            const surface = event.target.closest && event.target.closest('.glass-card, .composer-capsule, .agy-popover, .glass-pop, header');
            if (!surface) return;
            const rect = surface.getBoundingClientRect();
            surface.style.setProperty('--mx', `${event.clientX - rect.left}px`);
            surface.style.setProperty('--my', `${event.clientY - rect.top}px`);
        });
    }, { passive: true });

    drawMeterButton();
    vscode.postMessage({ type: 'context' });
    vscode.postMessage({ type: 'jobs' });
})();
