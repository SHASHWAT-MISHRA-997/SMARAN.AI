/* The panel's own script.
 *
 * It draws what the extension sends and nothing else - it has no idea where
 * any of it came from, which is why it is allowed to run at all under the
 * content security policy above it.
 *
 * Nothing is ever assigned through innerHTML. Everything below is text from a
 * model, a shell or a file, and all three are happy to contain a script tag.
 */

(function () {
    const vscode = acquireVsCodeApi();

    const $ = (id) => document.getElementById(id);
    const log = $('log');

    /* A diff, rendered line by line so the added and removed rows can be
       tinted. Anything that is not a diff falls through and is shown as it
       always was - the test is deliberately narrow, because a command's
       output full of lines beginning with a minus is not a diff and must not
       be painted red. */
    const DIFF_HEAD = /^\S.*: \+\d+ -\d+$/;

    function renderDiffBody(text) {
        const lines = String(text).split('\n');
        if (!DIFF_HEAD.test(lines[0] || '')) {
            return el('pre', null, text);
        }
        const pre = el('pre', null, '');
        lines.forEach((line, index) => {
            let cls = null;
            if (index === 0) cls = 'd-head';
            else if (line.startsWith('+ ')) cls = 'd-add';
            else if (line.startsWith('- ')) cls = 'd-del';
            else if (line.trimStart().startsWith('…')) cls = 'd-skip';
            pre.appendChild(el('span', cls, line + '\n'));
        });
        return pre;
    }

    /* The welcome goes as soon as there is anything real to show, and its
       examples put their own text in the box rather than sending it - the
       person can change it first, which is usually what they want. */
    function dismissWelcome() {
        const welcome = document.getElementById('welcome');
        if (welcome) welcome.remove();
    }

    document.addEventListener('click', (event) => {
        const button = event.target.closest && event.target.closest('.try');
        if (!button) return;
        const box = $('task');
        if (!box) return;
        box.value = button.textContent.trim();
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
    });
    const history = $('history');
    const setup = $('setup');
    const browserView = $('browserView');
    const composer = $('composer');
    const task = $('task');
    const attachments = $('attachments');
    const modeMenu = $('modeMenu');

    const DEFAULT_PRESETS = [
        { id: 'ask', label: 'Request Review', description: 'Every command requires approval.', policy: { reach: 'workspace', approval: 'always' }, short: 'Review' },
        { id: 'default', label: 'Default', description: 'Ask before sensitive operations.', policy: { reach: 'workspace', approval: 'commands' }, short: 'Default' },
        { id: 'own', label: 'Auto', badge: 'Default', description: 'Automatically decide if commands run.', policy: { reach: 'workspace', approval: 'risky' }, short: 'Auto' },
        { id: 'full', label: 'Turbo', description: 'Run all commands without restrictions.', policy: { reach: 'full', approval: 'never' }, short: 'Turbo' },
        { id: 'plan', label: 'Plan only', description: 'Reads and explains. Changes nothing.', policy: { reach: 'read', approval: 'never' }, short: 'Plan' },
    ];

    let reaches = [];
    let presets = DEFAULT_PRESETS.slice();
    let approvals = [];
    let policy = { reach: 'workspace', approval: 'risky' };
    let autonomy = 'standard';
    let isBusy = false;
    let scrollPending = false;
    let runStartedAt = 0;
    let stepsCollapsed = false;

    function setModelChipLabel(text) {
        const nameEl = $('modelName');
        const label = text || 'choose a model';
        if (nameEl) nameEl.textContent = label;
        else $('modelChip').textContent = label;
    }

    function shortPermLabel(pol) {
        if (!pol) return 'Auto';
        if (pol.reach === 'read') return 'Plan';
        if (pol.reach === 'full' || pol.approval === 'never') return 'Turbo';
        if (pol.approval === 'always') return 'Review';
        if (pol.approval === 'commands') return 'Default';
        return 'Auto';
    }

    function setModeChipLabel(pol, fallbackTitle) {
        const labelEl = $('modeLabel');
        const short = shortPermLabel(pol);
        if (labelEl) labelEl.textContent = short;
        else $('modeChip').textContent = fallbackTitle || short;
    }

    function formatElapsed(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        if (s < 60) return `${s}s`;
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return rem ? `${m}m ${rem}s` : `${m}m`;
    }

    const COMPOSER_ACTIONS = [
        { id: 'plan', cmd: '/plan', title: 'Plan first before editing', detail: 'Outline steps before modifying workspace files', immediate: false },
        { id: 'teamwork', cmd: '/teamwork', aliases: ['/team'], title: 'Run with multi-agent team', detail: 'Orchestrate specialist agents across the request', immediate: false },
        { id: 'swarm', cmd: '/swarm', title: 'Swarm Orchestration', detail: 'Fan out work across parallel specialist agents & verification', immediate: false },
        { id: 'goal', cmd: '/goal', title: 'Autonomous Factory Goal', detail: 'Enable Software Factory (120 steps + QA) and drive to completion', immediate: false },
        { id: 'enhance', cmd: '/enhance', title: 'Enhance current prompt', detail: 'Rewrite draft into a sharper engineering specification', immediate: true },
        { id: 'learn', cmd: '/learn', title: 'Save workspace rule', detail: 'Persist an instruction in .smaran/instructions.md', immediate: false },
        { id: 'compact', cmd: '/compact', title: 'Compact conversation', detail: 'Condense earlier turns into a focused summary', immediate: true },
        { id: 'browser', cmd: '/browser', title: 'Open Live Browser', detail: 'Switch to in-panel live browser and preview', immediate: true },
        { id: 'undo', cmd: '/undo', title: 'Undo last file change', detail: 'Revert the most recent agent edit in this folder', immediate: true },
        { id: 'new', cmd: '/new', aliases: ['/clear'], title: 'New conversation', detail: 'Start a fresh task thread', immediate: true },
    ];

    let activeMenuKind = '';
    let mentionItems = [];
    let mentionsLoadedAt = 0;
    let activeItemIdx = 0;
    let currentTrigger = null;
    let mentionFilter = 'all';
    let menuActionsList = [];

    function flashStatus(msg) {
        const bar = $('status');
        const txt = $('statusText');
        if (!bar || !txt || !msg) return;
        txt.textContent = msg;
        bar.hidden = false;
        setTimeout(() => {
            if (!isBusy) bar.hidden = true;
        }, 3500);
    }

    function detectTrigger() {
        const value = task.value || '';
        const caret = typeof task.selectionStart === 'number' ? task.selectionStart : value.length;
        const before = value.slice(0, caret);
        const m = before.match(/(?:^|\s)([@/])([^\s]*)$/);
        if (!m) return null;
        const sigil = m[1];
        const query = m[2] || '';
        const tokenStart = caret - query.length - 1;
        return { kind: sigil === '@' ? 'mentions' : 'actions', query, start: tokenStart, end: caret };
    }

    function replaceTrigger(replacement) {
        const cur = currentTrigger || detectTrigger();
        const val = task.value || '';
        if (cur) {
            const before = val.slice(0, cur.start);
            const after = val.slice(cur.end);
            const needsSpace = replacement && !replacement.endsWith(' ') && !after.startsWith(' ');
            const inserted = replacement + (needsSpace ? ' ' : '');
            task.value = before + inserted + after;
            const pos = (before + inserted).length;
            task.focus();
            if (typeof task.setSelectionRange === 'function') task.setSelectionRange(pos, pos);
        } else {
            task.value = replacement + (val ? ' ' + val : '');
            task.focus();
        }
        currentTrigger = null;
        modeMenu.hidden = true;
    }

    function requestMentionsIfNeeded(force) {
        const now = Date.now();
        if (force || !mentionsLoadedAt || now - mentionsLoadedAt > 4000) {
            mentionsLoadedAt = now;
            vscode.postMessage({ type: 'listMentions' });
        }
    }

    function moveMenuActive(delta) {
        if (!menuActionsList.length) return;
        const rows = modeMenu.querySelectorAll('.menu-item');
        if (!rows.length) return;
        activeItemIdx = (activeItemIdx + delta + rows.length) % rows.length;
        rows.forEach((r, idx) => r.classList.toggle('active', idx === activeItemIdx));
        rows[activeItemIdx]?.scrollIntoView({ block: 'nearest' });
    }

    // ── small builders ────────────────────────────────────────────────────

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function button(label, className, onClick) {
        const b = el('button', className, label);
        b.addEventListener('click', onClick);
        return b;
    }

    function scroll() {
        if (scrollPending) return;
        scrollPending = true;
        const schedule = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (fn) => setTimeout(fn, 16);
        schedule(() => {
            scrollPending = false;
            log.scrollTop = log.scrollHeight;
        });
    }

    /** How long ago, in the shape a person reads at a glance. */
    function ago(ms) {
        const seconds = Math.max(1, Math.round((Date.now() - ms) / 1000));
        if (seconds < 60) return 'now';
        const minutes = Math.round(seconds / 60);
        if (minutes < 60) return minutes + 'm';
        const hours = Math.round(minutes / 60);
        if (hours < 24) return hours + 'h';
        return Math.round(hours / 24) + 'd';
    }

    // ── the conversation ──────────────────────────────────────────────────

    /** Code fences become blocks with a copy button; the rest stays text. */
    function renderBody(container, text, formatted) {
        const parts = String(text).split(/```/);
        parts.forEach((part, index) => {
            if (!part) return;
            if (index % 2 === 1) {
                const firstBreak = part.indexOf('\n');
                const code = firstBreak >= 0 ? part.slice(firstBreak + 1) : part;
                const block = el('div', 'code');
                const pre = el('pre', null, code.replace(/\n$/, ''));
                const copy = button('Copy', 'tiny', () => {
                    navigator.clipboard.writeText(code).then(() => {
                        copy.textContent = 'Copied';
                        setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
                    });
                });
                block.appendChild(copy);
                block.appendChild(pre);
                container.appendChild(block);
            } else if (formatted) {
                const prose = el('div', 'md');
                markdown(prose, part.replace(/^\n|\n$/g, ''));
                container.appendChild(prose);
            } else {
                container.appendChild(el('pre', 'prose', part.replace(/^\n|\n$/g, '')));
            }
        });
    }

    /* ── a reply, as formatted text ────────────────────────────────────────
     *
     * Replies are markdown, and were shown as it: `stats.cjs` in backticks,
     * **bold** in asterisks, "1." lists as run-on lines. Read as a wall of
     * symbols, reported as unclear. This draws the common subset - headings,
     * lists, quotes, bold, italic, inline code, links as text - and it builds
     * DOM nodes only; no model text is ever parsed as HTML. */
    function inline(container, text) {
        const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
        let at = 0;
        let match;
        while ((match = pattern.exec(text))) {
            if (match.index > at) container.appendChild(document.createTextNode(text.slice(at, match.index)));
            const token = match[0];
            if (match[1]) container.appendChild(el('code', 'ic', token.slice(1, -1)));
            // Formatting inside formatting: **`stats.cjs`** showed its backticks.
            else if (match[2] || match[3]) { const b = el('strong'); inline(b, token.slice(2, -2)); container.appendChild(b); }
            else if (match[4]) { const i = el('em'); inline(i, token.slice(1, -1)); container.appendChild(i); }
            else {
                const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
                const a = el('span', 'link', link[1]);
                a.title = link[2];
                container.appendChild(a);
            }
            at = match.index + token.length;
        }
        if (at < text.length) container.appendChild(document.createTextNode(text.slice(at)));
    }

    function markdown(container, text) {
        const lines = String(text).replace(/\r/g, '').split('\n');
        let list = null;
        let paragraph = null;
        const close = () => { list = null; paragraph = null; };
        lines.forEach((line) => {
            const heading = /^(#{1,4})\s+(.*)$/.exec(line);
            const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
            const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
            const quote = /^>\s?(.*)$/.exec(line);
            if (!line.trim()) { close(); return; }
            if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { close(); container.appendChild(el('hr', 'rule')); return; }
            if (heading) {
                close();
                const h = el('div', 'h h' + heading[1].length);
                inline(h, heading[2]);
                container.appendChild(h);
                return;
            }
            if (bullet || numbered) {
                const tag = bullet ? 'ul' : 'ol';
                if (!list || list.tagName.toLowerCase() !== tag) {
                    paragraph = null;
                    list = el(tag, 'md-list');
                    if (numbered && numbered[1] !== '1') list.start = Number(numbered[1]);
                    container.appendChild(list);
                }
                const li = el('li');
                inline(li, bullet ? bullet[1] : numbered[2]);
                list.appendChild(li);
                return;
            }
            if (quote) {
                close();
                const q = el('div', 'quote');
                inline(q, quote[1]);
                container.appendChild(q);
                return;
            }
            if (list && /^\s{2,}\S/.test(line)) {       // a list item carried on
                const last = list.lastChild;
                last.appendChild(document.createTextNode(' '));
                inline(last, line.trim());
                return;
            }
            list = null;
            if (!paragraph) {
                paragraph = el('p', 'md-p');
                container.appendChild(paragraph);
            } else {
                paragraph.appendChild(el('br'));
            }
            inline(paragraph, line);
        });
    }

    // ── an action: the call and its result, as one line ───────────────────
    //
    // A call and its result were two unrelated boxes - "read_file / path:
    // README.md" and then, underneath, "▸ 25 characters" - so a run of ten
    // steps was twenty blocks and nothing said which result was which, or
    // whether it worked. Now it is one line that says what happened in
    // words ("Read README.md", "Created public/app.js  +118"), turns from a
    // spinner to a tick or a cross, and opens to show the diff or output.

    const ACTIONS = {
        read_file: ['Read', 'read'], list_files: ['Listed', 'read'], search: ['Searched', 'read'],
        write_file: ['Wrote', 'write'], edit_file: ['Edited', 'write'],
        run_command: ['Ran', 'run'], git: ['git', 'run'], delegate: ['Asked a helper', 'other'],
        open_browser: ['Opened', 'web'], browser_check: ['Checked the page', 'web'],
        browser_click: ['Clicked', 'web'], browser_type: ['Typed into', 'web'], browser_key: ['Pressed', 'web'],
        browser_reload: ['Reloaded', 'web'], preview: ['Previewed', 'web'], todo: ['Planned', 'other'],
    };

    let openAction = null;

    function actionTarget(entry) {
        if (entry.tool && entry.tool.target) return entry.tool.target;
        const named = /(?:^|, )(?:path|command|pattern|query|url|args): ([^,]+)/.exec(entry.body || '');
        return named ? named[1].trim() : '';
    }

    function addAction(entry) {
        const name = (entry.tool && entry.tool.name) || entry.title || 'tool';
        const [verb, family] = ACTIONS[name] || [name.replace(/_/g, ' '), 'other'];
        const item = el('div', 'item act ' + family + ' pending');
        const row = el('div', 'act-row');
        row.appendChild(el('span', 'act-mark'));
        row.appendChild(el('span', 'act-verb', verb));
        let target = actionTarget(entry);
        if (name === 'list_files' && (!target || target === '.' || target === './')) target = 'the project';
        const what = el(family === 'run' ? 'code' : 'span', 'act-target', target);
        what.title = target;
        row.appendChild(what);
        row.appendChild(el('span', 'act-meta'));
        item.appendChild(row);
        if (['write_file', 'edit_file', 'read_file'].includes(name) && target) {
            const open = button('open', 'tiny act-open', (event) => {
                event.stopPropagation();
                vscode.postMessage({ type: 'openFile', path: target });
            });
            row.appendChild(open);
        }
        openAction = { item, row, name, family };
        return item;
    }

    /** The result lands on its own action rather than in a box of its own. */
    function finishAction(entry, action) {
        const body = String(entry.body || '');
        const { item, row, name } = action;
        const exit = /^exit code (-?\d+)/.exec(body);
        const failed = (exit && exit[1] !== '0')
            || /^[a-z_]+ failed:|^(error|refused)\b|was not run|not found|could not|does not exist|is a folder, not a file|^there is no tool/i.test(body.split('\n')[0]);
        item.classList.remove('pending');
        // Declined by the person, or refused by the mode: not a failure of
        // the tool, and not a success either.
        item.classList.add(entry.kind === 'note' ? 'declined' : failed ? 'bad' : 'ok');
        const meta = row.querySelector('.act-meta');
        const diff = /: \+(\d+) -(\d+)$/m.exec(body);
        if (entry.kind === 'note') {
            meta.textContent = entry.body || 'declined';
        } else if (diff) {
            meta.appendChild(el('span', 'plus', '+' + diff[1]));
            if (diff[2] !== '0') meta.appendChild(el('span', 'minus', '−' + diff[2]));
            if (/^Created /.test(body)) row.querySelector('.act-verb').textContent = 'Created';
        } else if (exit) {
            meta.textContent = exit[1] === '0' ? 'exit 0' : 'exit ' + exit[1];
        } else if (failed) {
            meta.textContent = 'failed';
        } else {
            const lines = body.split('\n').filter((l) => l.trim()).length;
            meta.textContent = name === 'list_files' ? lines + ' items'
                : name === 'search' ? lines + ' matches'
                : lines > 1 ? lines + ' lines' : '';
        }
        if (!body || entry.kind === 'note') return;
        const detail = el('div', 'act-detail');
        const shown = /^Created [^\n]*\n/.test(body) ? body.replace(/^Created [^\n]*\n/, '') : body;
        detail.appendChild(DIFF_HEAD.test(shown.split('\n')[0] || '') ? renderDiffBody(shown) : el('pre', null, body));
        detail.hidden = true;
        item.appendChild(detail);
        item.classList.add('can-open');
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.setAttribute('aria-expanded', 'false');
        const toggle = () => {
            detail.hidden = !detail.hidden;
            item.classList.toggle('open', !detail.hidden);
            row.setAttribute('aria-expanded', String(!detail.hidden));
        };
        row.addEventListener('click', toggle);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        // A failure is opened by itself: it is the thing to read.
        if (failed && action.family !== 'read') toggle();
    }

    /** An action whose result never came - the run was stopped, or the
     *  conversation was saved mid-step - stops spinning when the run ends. */
    function settleActions() {
        log.querySelectorAll('.item.act.pending').forEach((item) => {
            item.classList.remove('pending');
            item.classList.add('quiet');
        });
        openAction = null;
    }

    /* "Finished in 8 steps / Tools that ran: read_file, list_files, ..." -
       a list of function names under a reply that has just said what was
       done. Now one quiet line: done, how many steps, what changed. */
    function drawDone(entry) {
        const item = el('div', 'item done-line');
        const tools = (/Tools that ran: (.*)$/.exec(entry.body || '') || [])[1] || '';
        const used = tools ? tools.split(', ') : [];
        const steps = (/(\d+) steps?/.exec(entry.title || '') || [])[1];
        const changed = used.filter((t) => t === 'write_file' || t === 'edit_file').length;
        const ran = used.filter((t) => t === 'run_command').length;
        item.appendChild(el('span', 'done-mark', '✓'));
        item.appendChild(el('span', 'done-word', 'Done'));
        const facts = [];
        if (steps) facts.push(steps + (steps === '1' ? ' step' : ' steps'));
        if (changed) facts.push(changed + (changed === 1 ? ' file change' : ' file changes'));
        if (ran) facts.push(ran + (ran === 1 ? ' command' : ' commands'));
        item.appendChild(el('span', 'done-facts', facts.join(' · ')));
        item.title = tools ? 'Tools that ran: ' + tools : '';
        return item;
    }

    /** The transient "thinking" row, so the next entry can replace it. */
    let thinkingRow = null;

    /** The published step list, drawn in place. */
    let stepsRow = null;

    function drawSteps(items) {
        const fresh = el('div', 'item steps agy-steps-wrap');
        const done = items.filter((s) => s.state === 'done').length;
        const elapsed = runStartedAt ? Math.max(1, Math.round((Date.now() - runStartedAt) / 1000)) : 0;

        const head = el('button', 'agy-steps-header');
        head.type = 'button';
        head.appendChild(el('span', null, elapsed > 0 ? `Worked for ${formatElapsed(elapsed)} ›` : 'Steps ›'));

        const svgNs = 'http://www.w3.org/2000/svg';
        const ring = document.createElementNS(svgNs, 'svg');
        ring.setAttribute('width', '14');
        ring.setAttribute('height', '14');
        ring.setAttribute('viewBox', '0 0 16 16');
        ring.setAttribute('class', 'agy-steps-ring');
        ring.setAttribute('aria-hidden', 'true');
        const r = 5.2;
        const circ = 2 * Math.PI * r;
        const ratio = items.length ? done / items.length : 0;
        const track = document.createElementNS(svgNs, 'circle');
        track.setAttribute('cx', '8');
        track.setAttribute('cy', '8');
        track.setAttribute('r', String(r));
        track.setAttribute('fill', 'none');
        track.setAttribute('stroke', 'currentColor');
        track.setAttribute('stroke-opacity', '0.25');
        track.setAttribute('stroke-width', '1.8');
        const arc = document.createElementNS(svgNs, 'circle');
        arc.setAttribute('cx', '8');
        arc.setAttribute('cy', '8');
        arc.setAttribute('r', String(r));
        arc.setAttribute('fill', 'none');
        arc.setAttribute('stroke', 'currentColor');
        arc.setAttribute('stroke-width', '1.8');
        arc.setAttribute('stroke-dasharray', circ.toFixed(2));
        arc.setAttribute('stroke-dashoffset', (circ * (1 - ratio)).toFixed(2));
        arc.setAttribute('stroke-linecap', 'round');
        ring.appendChild(track);
        ring.appendChild(arc);
        head.appendChild(ring);
        head.appendChild(el('span', null, `${done}/${items.length} steps`));

        const card = el('div', 'steplist agy-steps-card');
        card.hidden = stepsCollapsed;
        items.forEach((step) => {
            const row = el('div', 'step ' + step.state);
            row.appendChild(el('span', 'step-mark',
                step.state === 'done' ? '✓' : step.state === 'doing' ? '◔' : '○'));
            row.appendChild(el('span', 'step-text', step.text));
            card.appendChild(row);
        });

        head.addEventListener('click', () => {
            stepsCollapsed = !stepsCollapsed;
            card.hidden = stepsCollapsed;
        });

        fresh.appendChild(head);
        fresh.appendChild(card);

        if (stepsRow && stepsRow.isConnected) {
            stepsRow.replaceWith(fresh);
        } else {
            dismissWelcome();
            log.appendChild(fresh);
        }
        stepsRow = fresh;
        scroll();
    }

    /* Nothing whose whole content is markup ever reaches the screen.

       The parser already drops wrapper tags before showing what a model
       said, and <tool_calls> still appeared - so it is arriving by some
       path that check does not sit on. Rather than guess which, this
       refuses it here, at the one place everything passes through. A
       bare tag is never something a person needs to read: either it was
       a call, in which case it ran and is shown as an action, or it was
       malformed, in which case the note underneath already says so.

       Only when it is the entire content. A sentence containing a tag is
       a sentence, and is left alone. */
    const ONLY_TAGS = (text) => {
        const body = String(text == null ? '' : text).trim();
        if (!body) return false;
        return body.split('\n').every((line) =>
            !line.trim() || /^<\/?[a-z_][a-z0-9_-]*(\s[^>]*)?\/?>$/i.test(line.trim()));
    };

    function addEntry(entry) {
        if ((entry.kind === 'message' || entry.kind === 'note' || !entry.kind)
            && ONLY_TAGS(entry.body || entry.title)) {
            return;
        }

        // Whatever arrives next is the answer to the wait, so the wait goes.
        if (thinkingRow && entry.kind !== 'thinking') {
            thinkingRow.remove();
            thinkingRow = null;
        }

        /* The step list is drawn once and then updated where it stands.
           Adding a new copy for every tick would bury the run under its own
           progress - the thing the list exists to prevent. */
        if (entry.kind === 'steps') {
            drawSteps(entry.steps || []);
            const said = statusFor(entry);
            if (said) setStatus(said);
            return;
        }

        // Saved before 2.22.2: the edit's diff as a heading, shown again
        // by its result. Reopened conversations drop it the same way.
        if (entry.kind === 'note' && /^Proposed edit:/.test(entry.title || '')) return;

        // A result, or a refusal of the call just made, belongs to that call.
        if (openAction && openAction.item.isConnected && (entry.kind === 'result'
            || (entry.kind === 'note' && / was not run$/.test(entry.title || '')))) {
            const action = openAction;
            openAction = null;
            finishAction(entry, action);
            const said = statusFor(entry);
            if (said) setStatus(said);
            scroll();
            return action.item;
        }
        if (entry.kind === 'tool') {
            // The step list is drawn as a checklist; a line saying "todo"
            // above it, whose result is never shown, only spun forever.
            if (((entry.tool && entry.tool.name) || entry.title) === 'todo') return;
            const item = addAction(entry);
            const said = statusFor(entry);
            if (said) setStatus(said);
            dismissWelcome();
            log.appendChild(item);
            scroll();
            return item;
        }
        if (entry.kind === 'done') {
            const item = drawDone(entry);
            dismissWelcome();
            log.appendChild(item);
            scroll();
            return item;
        }

        const item = el('div', 'item ' + entry.kind);

        if (entry.title) {
            const head = el('div', 'title');
            head.appendChild(el('span', null, entry.title));

            // A step that touched a file gets a way straight to that file.
            const match = /^Step \d+ · (write_file|edit_file|read_file)$/.exec(entry.title);
            if (match && entry.body) {
                const named = /(?:^|\n)path: (.+)/.exec(entry.body);
                if (named) {
                    head.appendChild(button('open', 'tiny', () =>
                        vscode.postMessage({ type: 'openFile', path: named[1].trim() })));
                }
            }
            item.appendChild(head);
        }

        if (entry.body) {
            if (entry.kind === 'result') {
                /* A result is folded to one line by default.
                 *
                 * "list_files" on a real project is two hundred paths, and
                 * printing all of it pushed the answer off the screen and made
                 * a run look like a wall of output rather than a sequence of
                 * steps. The whole thing is still here, one click away - it is
                 * hidden, not thrown away. */
                const lines = String(entry.body).split(String.fromCharCode(10));
                const size = entry.body.length < 1024
                    ? entry.body.length + ' characters'
                    : Math.round(entry.body.length / 1024) + ' KB';
                const summary = lines.length > 1
                    ? lines.length + ' lines · ' + size
                    : size;

                const fold = el('div', 'fold');
                const pre = el('pre', null, entry.body);
                pre.hidden = true;
                const toggle = button('▸ ' + summary, 'tiny', () => {
                    pre.hidden = !pre.hidden;
                    toggle.textContent = (pre.hidden ? '▸ ' : '▾ ') + summary;
                    if (!pre.hidden) scroll();
                });
                fold.appendChild(toggle);
                fold.appendChild(pre);
                item.appendChild(fold);
            } else if (entry.kind === 'says') {
                renderBody(item, entry.body, true);
            } else {
                renderBody(item, entry.body);
            }
        }

        /* What was attached, shown with the message it was attached to.
           The chip above the composer goes when the run starts, so without
           this a question about a screenshot had no screenshot in sight. */
        if (entry.files && entry.files.length) {
            const strip = el('div', 'files');
            entry.files.forEach((file) => {
                if (file.image && file.mime) {
                    const shot = el('img', 'shot');
                    shot.src = 'data:' + file.mime + ';base64,' + file.image;
                    shot.alt = file.name || 'attached image';
                    shot.title = file.name || '';
                    strip.appendChild(shot);
                } else {
                    strip.appendChild(el('span', 'file', file.name || 'attachment'));
                }
            });
            item.appendChild(strip);
        }

        /* Copy and Edit, as the SMARAN app has them. Reported missing here.
           Shown on hover, out of the way. */
        if ((entry.kind === 'you' || entry.kind === 'says') && entry.body) {
            const tools = el('div', 'msg-tools');
            const copy = button('Copy', 'tiny', () => {
                navigator.clipboard.writeText(entry.body).then(() => {
                    copy.textContent = 'Copied';
                    setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
                });
            });
            tools.appendChild(copy);
            if (entry.kind === 'you') {
                tools.appendChild(button('Edit', 'tiny', () => {
                    task.value = entry.body;
                    task.focus();
                    task.setSelectionRange(task.value.length, task.value.length);
                    task.dispatchEvent(new Event('input'));
                }));
            }
            item.appendChild(tools);
        }

        const said = statusFor(entry);
        if (said) setStatus(said);

        dismissWelcome();
        log.appendChild(item);
        if (entry.kind === 'thinking') {
            thinkingRow = item;
            /* Counted, so it is visibly alive.
             *
             * A line that says "thinking" and then does not change for forty
             * seconds is indistinguishable from one that has stopped. The
             * seconds are the difference between waiting and wondering. */
            const started = Date.now();
            const label = item.querySelector('.title span');
            const base = label ? label.textContent : '';
            const tick = setInterval(() => {
                if (!item.isConnected) { clearInterval(tick); return; }
                const seconds = Math.round((Date.now() - started) / 1000);
                if (label) label.textContent = `${base}  ${seconds}s`;
            }, 1000);
        }
        scroll();
        return item;
    }

    /* The pinned strip: one line saying what is happening now. */
    const statusBar = $('status');
    const statusText = $('statusText');
    const statusTime = $('statusTime');
    let statusSince = 0;
    let statusTicker = null;

    function setStatus(text) {
        if (!text) {
            statusBar.hidden = true;
            if (statusTicker) { clearInterval(statusTicker); statusTicker = null; }
            return;
        }
        statusText.textContent = text;
        statusBar.hidden = false;
        statusSince = Date.now();
        statusTime.textContent = '0s';
        if (statusTicker) clearInterval(statusTicker);
        statusTicker = setInterval(() => {
            statusTime.textContent = Math.round((Date.now() - statusSince) / 1000) + 's';
        }, 1000);
    }

    /** What an entry means, in the words the strip should show. */
    function statusFor(entry) {
        if (entry.kind === 'thinking') return entry.title || 'Thinking…';
        if (entry.kind === 'tool') return 'Running ' + (entry.title || 'a tool');
        if (entry.kind === 'result') return 'Reading the result';
        if (entry.kind === 'says') return 'Writing an answer';
        if (entry.kind === 'steps') return 'Working through the steps';
        return null;
    }

    function busy(on) {
        isBusy = Boolean(on);
        if ($('send')) $('send').disabled = isBusy;
        if ($('steer')) $('steer').hidden = !isBusy;
        if ($('stop')) $('stop').hidden = !isBusy;
        if ($('attach')) $('attach').disabled = isBusy;
        if ($('beam')) $('beam').hidden = !isBusy;
        // The strip belongs to a run, and goes when the run does.
        if (!isBusy) setStatus('');
    }

    // ── screens ───────────────────────────────────────────────────────────

    function show(which) {
        log.hidden = which !== 'chat';
        history.hidden = which !== 'history';
        setup.hidden = which !== 'setup';
        browserView.hidden = which !== 'browser';
        composer.hidden = which !== 'chat';
        // The side panes (panes.js) are screens too: one shows at a time.
        if (typeof document.querySelectorAll === 'function') {
            document.querySelectorAll('.pane-screen').forEach((pane) => {
                pane.hidden = pane.id !== which;
            });
        }
        if (window.__smaran && typeof window.__smaran.onShow === 'function') window.__smaran.onShow(which);
        if (which === 'history') vscode.postMessage({ type: 'listSessions' });
        if (which === 'setup') vscode.postMessage({ type: 'setup' });
        if (which === 'browser') {
            drawBrowser();
            vscode.postMessage({ type: 'browserStatus' });
        }
    }

    /* Handed to panes.js: a webview may acquire the VS Code API only once,
       and the panes switch screens the same way the header tabs do. */
    window.__smaran = { vscode, show };

    $('tabBrowser').addEventListener('click', () =>
        show(browserView.hidden ? 'browser' : 'chat'));
    $('tabHistory').addEventListener('click', () =>
        show(history.hidden ? 'history' : 'chat'));
    $('tabSetup').addEventListener('click', () =>
        show(setup.hidden ? 'setup' : 'chat'));
    $('folder').addEventListener('click', () => vscode.postMessage({ type: 'pickFolder' }));

    $('newSession').addEventListener('click', () => {
        vscode.postMessage({ type: 'newSession' });
        show('chat');
    });

    // ── sending ───────────────────────────────────────────────────────────

    function runSlashCommand(rawText) {
        const match = rawText.match(/^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i);
        if (!match) return false;
        const cmd = match[1].toLowerCase();
        const rest = (match[2] || '').trim();
        if (cmd === 'compact') {
            task.value = '';
            vscode.postMessage({ type: 'compactSession' });
            return true;
        }
        if (cmd === 'browser') {
            task.value = '';
            if ($('tabBrowser')) $('tabBrowser').click();
            else show('browser');
            return true;
        }
        if (cmd === 'undo') {
            task.value = '';
            vscode.postMessage({ type: 'undoLast' });
            return true;
        }
        if (cmd === 'new' || cmd === 'clear') {
            task.value = '';
            vscode.postMessage({ type: 'newSession' });
            return true;
        }
        if (cmd === 'learn') {
            if (!rest) {
                flashStatus('Type a rule after /learn, e.g. /learn always run pytest');
                return true;
            }
            task.value = '';
            vscode.postMessage({ type: 'learnRule', rule: rest });
            return true;
        }
        if (cmd === 'enhance') {
            if (!rest) {
                flashStatus('Type a draft prompt after /enhance to rewrite it');
                return true;
            }
            if ($('enhanceBtn')) $('enhanceBtn').classList.add('loading');
            vscode.postMessage({ type: 'enhanceText', text: rest });
            return true;
        }
        if (cmd === 'teamwork' || cmd === 'team' || cmd === 'swarm') {
            if (!rest) {
                flashStatus(`Type a request after /${cmd} to run with Swarm/Team`);
                return true;
            }
            task.value = '';
            show('chat');
            // Parallel agents in this panel, with the model chosen here - not
            // a hand-off to the app that did nothing when the app was closed.
            vscode.postMessage({ type: 'swarm', text: rest });
            return true;
        }
        if (cmd === 'goal') {
            autonomy = 'factory';
            if ($('autonomyChip')) $('autonomyChip').textContent = 'Factory 120';
            vscode.postMessage({ type: 'setAutonomy', autonomy: 'factory' });
            if (!rest) {
                flashStatus('Software Factory (120 steps) enabled — type your goal');
                return true;
            }
            task.value = '';
            show('chat');
            vscode.postMessage({
                type: 'task',
                text: 'Work autonomously with full verification until this goal is complete:\n\n' + rest,
            });
            return true;
        }
        if (cmd === 'plan') {
            if (!rest) {
                flashStatus('Type your task after /plan');
                return true;
            }
            task.value = '';
            show('chat');
            vscode.postMessage({
                type: 'task',
                text: 'First inspect the workspace and outline a concise, numbered execution plan before making edits:\n\n' + rest,
            });
            return true;
        }
        return false;
    }

    function send() {
        const text = task.value.trim();
        if (!text) return;
        modeMenu.hidden = true;
        if (!isBusy && runSlashCommand(text)) return;
        task.value = '';
        task.style.height = '';
        show('chat');
        if (isBusy) {
            vscode.postMessage({ type: 'steer', text });
            return;
        }
        // Drawn by the extension, not here. Drawing it locally left the
        // question out of the saved transcript, so reopening a past
        // conversation showed the answers with nothing they were answering.
        vscode.postMessage({ type: 'task', text });
    }

    $('send').addEventListener('click', send);
    if ($('steer')) $('steer').addEventListener('click', send);
    $('stop').addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
    $('attach').addEventListener('click', (event) => {
        event.stopPropagation();
        if (!modeMenu.hidden && activeMenuKind === 'plus') {
            modeMenu.hidden = true;
            return;
        }
        openPlusMenu();
        modeMenu.hidden = false;
    });
    if ($('enhanceBtn')) {
        $('enhanceBtn').addEventListener('click', () => {
            const text = task.value.trim();
            if (!text) {
                flashStatus('Type a prompt first to enhance it');
                task.focus();
                return;
            }
            $('enhanceBtn').classList.add('loading');
            vscode.postMessage({ type: 'enhanceText', text });
        });
    }
    if ($('autonomyChip')) {
        $('autonomyChip').addEventListener('click', () => {
            const next = autonomy === 'factory' ? 'standard' : 'factory';
            autonomy = next;
            $('autonomyChip').textContent = next === 'factory' ? 'Factory 120' : 'Standard';
            vscode.postMessage({ type: 'setAutonomy', autonomy: next });
        });
    }

    /* An image on the clipboard.
     *
     * Pasting a screenshot did nothing at all, silently. It still cannot be
     * sent - every route out of here is a chat completion carrying text, and
     * the attachments are file paths the agent reads from disk - so the
     * honest thing is to say that rather than to swallow the paste and let it
     * look broken. Text pastes are untouched. */
    /* A screenshot on the clipboard becomes an attachment.
     *
     * It used to do nothing at all, and then it explained why it could do
     * nothing. Now it is sent: the four provider shapes for an image are all
     * handled, so whether it can be read depends on the model rather than on
     * this panel. A model without eyes will say so in its own words, which is
     * a better answer than a refusal written here. */
    task.addEventListener('paste', (event) => {
        const items = [...(event.clipboardData?.items || [])];
        const image = items.find((item) => item.type.startsWith('image/'));
        if (!image) return;
        event.preventDefault();
        const file = image.getAsFile();
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || '');
            const comma = url.indexOf(',');
            if (comma < 0) return;
            vscode.postMessage({
                type: 'attachImage',
                name: file.name || `pasted-${Date.now()}.png`,
                mime: file.type || 'image/png',
                data: url.slice(comma + 1),
            });
        };
        reader.readAsDataURL(file);
    });

    task.addEventListener('input', () => {
        task.style.height = 'auto';
        task.style.height = Math.min(task.scrollHeight, 160) + 'px';
        const trig = detectTrigger();
        currentTrigger = trig;
        if (trig && trig.kind === 'mentions') {
            requestMentionsIfNeeded(false);
            drawMentionsMenu(trig.query);
            modeMenu.hidden = false;
        } else if (trig && trig.kind === 'actions') {
            drawActionsMenu(trig.query);
            modeMenu.hidden = false;
        } else if (!modeMenu.hidden && (activeMenuKind === 'mentions' || activeMenuKind === 'actions')) {
            modeMenu.hidden = true;
        }
    });

    task.addEventListener('keydown', (event) => {
        const listOpen = !modeMenu.hidden
            && (activeMenuKind === 'mentions' || activeMenuKind === 'actions')
            && menuActionsList.length > 0;
        if (listOpen) {
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                moveMenuActive(1);
                return;
            }
            if (event.key === 'ArrowUp') {
                event.preventDefault();
                moveMenuActive(-1);
                return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                const fn = menuActionsList[activeItemIdx];
                if (typeof fn === 'function') fn();
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                modeMenu.hidden = true;
                return;
            }
        }
        if (event.key === 'Escape' && !modeMenu.hidden) {
            event.preventDefault();
            modeMenu.hidden = true;
            return;
        }
        if (event.key === 'Enter' && !event.isComposing && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            send();
        }
    });

    function appendMenuEntry(glyph, title, detail, onClick, isActive) {
        const row = el('button', 'menu-item' + (isActive ? ' active' : ''));
        row.type = 'button';
        const wrap = el('div', 'agy-menu-row');
        wrap.appendChild(el('span', 'agy-menu-glyph', glyph));
        const meta = el('div', 'agy-menu-meta');
        meta.appendChild(el('strong', null, title));
        if (detail) meta.appendChild(el('div', 'agy-menu-sub', detail));
        wrap.appendChild(meta);
        row.appendChild(wrap);
        row.addEventListener('click', (event) => onClick(event));
        modeMenu.appendChild(row);
        return row;
    }

    function openPlusMenu() {
        activeMenuKind = 'plus';
        menuActionsList = [];
        modeMenu.replaceChildren();
        modeMenu.appendChild(el('div', 'menu-title', 'Insert'));
        appendMenuEntry('@', 'Mentions', 'Workspace files, instructions & MCP servers', (ev) => {
            ev.stopPropagation();
            currentTrigger = detectTrigger();
            requestMentionsIfNeeded(true);
            drawMentionsMenu(currentTrigger?.query || '');
        });
        appendMenuEntry('/', 'Actions', '/plan, /teamwork, /goal, /enhance, /learn, /compact, /undo', (ev) => {
            ev.stopPropagation();
            currentTrigger = detectTrigger();
            drawActionsMenu(currentTrigger?.query || '');
        });
        modeMenu.appendChild(el('div', 'agy-divider'));
        modeMenu.appendChild(el('div', 'menu-title', 'Workspace & Tools'));
        appendMenuEntry('+', 'Attach files or images…', 'Pick files from disk or paste screenshots', () => {
            modeMenu.hidden = true;
            vscode.postMessage({ type: 'attach' });
        });
        appendMenuEntry('⌂', 'Choose project folder…', 'Switch active workspace root', () => {
            modeMenu.hidden = true;
            vscode.postMessage({ type: 'pickFolder' });
        });
        appendMenuEntry('✦', 'Enhance prompt', 'Sharpen draft request before sending', () => {
            modeMenu.hidden = true;
            const text = task.value.trim();
            if (!text) { flashStatus('Type a prompt first to enhance it'); return; }
            if ($('enhanceBtn')) $('enhanceBtn').classList.add('loading');
            vscode.postMessage({ type: 'enhanceText', text });
        });
        appendMenuEntry('⚡', 'Run with SMARAN Team', 'Execute with multi-agent team runner', () => {
            modeMenu.hidden = true;
            const text = task.value.trim();
            if (!text) {
                task.value = '/teamwork ';
                task.focus();
                return;
            }
            vscode.postMessage({ type: 'runTeamPrompt', text });
            flashStatus('Running request via SMARAN Team…');
        });
        appendMenuEntry('↩', 'Undo last file change', 'Revert most recent edit by the agent', () => {
            modeMenu.hidden = true;
            vscode.postMessage({ type: 'undoLast' });
        });
    }

    function drawMentionsMenu(query) {
        activeMenuKind = 'mentions';
        menuActionsList = [];
        activeItemIdx = 0;
        modeMenu.replaceChildren();
        modeMenu.appendChild(el('div', 'menu-title', '@ Mentions'));
        const tabs = el('div', 'agy-menu-tabs');
        [
            { id: 'all', label: 'All' },
            { id: 'file', label: 'Files' },
            { id: 'rule', label: 'Rules' },
            { id: 'mcp', label: 'MCP' },
        ].forEach((tab) => {
            const btn = el('button', 'agy-menu-tab' + (mentionFilter === tab.id ? ' on' : ''), tab.label);
            btn.type = 'button';
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                mentionFilter = tab.id;
                drawMentionsMenu(query);
            });
            tabs.appendChild(btn);
        });
        modeMenu.appendChild(tabs);

        const q = String(query || '').toLowerCase();
        const filtered = mentionItems
            .filter((item) => mentionFilter === 'all' || item.kind === mentionFilter)
            .filter((item) => !q
                || String(item.label || '').toLowerCase().includes(q)
                || String(item.detail || '').toLowerCase().includes(q))
            .slice(0, 30);

        if (!filtered.length) {
            modeMenu.appendChild(el('div', 'menu-note',
                mentionItems.length ? 'No matching mentions.' : 'Loading workspace files & rules…'));
            return;
        }

        filtered.forEach((item, idx) => {
            const glyph = item.kind === 'mcp' ? 'MCP' : item.kind === 'rule' ? 'RUL' : 'DOC';
            const apply = () => {
                const token = item.kind === 'mcp' ? '@mcp:' + item.label : '@' + item.label;
                replaceTrigger(token + ' ');
                if (item.kind === 'file' || item.kind === 'rule') {
                    vscode.postMessage({ type: 'attachWorkspaceFile', path: item.value });
                }
            };
            menuActionsList.push(apply);
            appendMenuEntry(glyph, item.label, item.detail, apply, idx === 0);
        });
    }

    function drawActionsMenu(query) {
        activeMenuKind = 'actions';
        menuActionsList = [];
        activeItemIdx = 0;
        modeMenu.replaceChildren();
        modeMenu.appendChild(el('div', 'menu-title', '[/] Actions'));
        const q = String(query || '').toLowerCase();
        const filtered = COMPOSER_ACTIONS.filter((a) => {
            if (!q) return true;
            const hay = [a.cmd, a.title, a.detail].concat(a.aliases || []).join(' ').toLowerCase();
            return hay.includes(q);
        });
        if (!filtered.length) {
            modeMenu.appendChild(el('div', 'menu-note', 'No matching actions.'));
            return;
        }
        filtered.forEach((act, idx) => {
            const apply = () => {
                if (act.immediate) {
                    const cur = currentTrigger || detectTrigger();
                    let remaining = task.value.trim();
                    if (cur) {
                        remaining = (task.value.slice(0, cur.start) + task.value.slice(cur.end)).trim();
                    }
                    modeMenu.hidden = true;
                    currentTrigger = null;
                    if (act.id === 'enhance') {
                        task.value = remaining;
                        if (!remaining) { flashStatus('Type a prompt first, then run /enhance'); return; }
                        runSlashCommand('/enhance ' + remaining);
                    } else {
                        task.value = remaining;
                        runSlashCommand(act.cmd);
                    }
                    return;
                }
                replaceTrigger(act.cmd + ' ');
            };
            menuActionsList.push(apply);
            appendMenuEntry('/', act.cmd + ' · ' + act.title, act.detail, apply, idx === 0);
        });
    }

    // ── the mode menu ─────────────────────────────────────────────────────

    /* Two dials, in one menu, with the one that can lose work on top.
       They are separate lists because they answer separate questions: no
       choice in the second can widen what the first allows. */
    function drawModeMenu() {
        activeMenuKind = 'shield';
        modeMenu.replaceChildren();

        /* One question, four one-line answers.

           This was two lists under two headings - seven options, a sentence
           under each, and a warning paragraph on top - which asked somebody
           to compose their own combination. Codex asks one question and
           gives three lines. The pair of dials still exists underneath; a
           preset just sets both. */
        modeMenu.appendChild(el('div', 'menu-title', 'Local Permissions'));

        const activePresets = (Array.isArray(presets) && presets.length) ? presets : DEFAULT_PRESETS;
        activePresets.forEach((preset) => {
            const chosen = preset.policy.reach === policy.reach
                && preset.policy.approval === policy.approval;
            const row = el('button', 'menu-item' + (chosen ? ' on' : ''));
            const line = el('div', 'menu-line');
            line.appendChild(el('strong', null, preset.label));
            if (preset.badge) line.appendChild(el('span', 'badge', preset.badge));
            if (chosen) line.appendChild(el('span', 'tick', '✓'));
            row.appendChild(line);
            row.appendChild(el('div', 'menu-note', preset.description));
            row.addEventListener('click', () => {
                policy = preset.policy;
                setModeChipLabel(preset.policy, preset.label);
                modeMenu.hidden = true;
                vscode.postMessage({ type: 'setPolicy', policy: preset.policy });
            });
            modeMenu.appendChild(row);
        });

        modeMenu.appendChild(el('div', 'agy-divider'));
        modeMenu.appendChild(el('div', 'menu-title', 'Step Budget'));
        [
            { id: 'standard', label: 'Standard (60 steps)', desc: 'Balanced step cap for normal edits and questions' },
            { id: 'factory', label: 'Software Factory (120 steps + QA)', desc: 'Extended autonomous verification loop' },
        ].forEach((opt) => {
            const chosen = autonomy === opt.id;
            const row = el('button', 'menu-item' + (chosen ? ' on' : ''));
            const line = el('div', 'menu-line');
            line.appendChild(el('strong', null, opt.label));
            if (chosen) line.appendChild(el('span', 'tick', '✓'));
            row.appendChild(line);
            row.appendChild(el('div', 'menu-note', opt.desc));
            row.addEventListener('click', () => {
                autonomy = opt.id;
                if ($('autonomyChip')) $('autonomyChip').textContent = opt.id === 'factory' ? 'Factory 120' : 'Standard';
                modeMenu.hidden = true;
                vscode.postMessage({ type: 'setAutonomy', autonomy: opt.id });
            });
            modeMenu.appendChild(row);
        });
    }
    $('modeChip').addEventListener('click', (event) => {
        event.stopPropagation();
        if (!modeMenu.hidden && activeMenuKind === 'shield') {
            modeMenu.hidden = true;
            return;
        }
        drawModeMenu();
        modeMenu.hidden = false;
    });
    /* The chip is the whole choice: provider and model, without leaving.
     *
     * It used to jump to Setup, which is where the key already is - so after
     * entering a key, clicking the model went back to the screen you had just
     * finished with, and looked like a loop. Then it opened a model list, but
     * only for whichever provider Setup was on, so changing provider still
     * meant the round trip. */
    $('modelChip').addEventListener('click', (event) => {
        event.stopPropagation();
        if (!modeMenu.hidden && activeMenuKind === 'model') { modeMenu.hidden = true; return; }
        // The provider list and which keys are saved come with the setup
        // message. Without asking, the menu is empty until Setup is opened
        // once - which is the trip this exists to avoid.
        vscode.postMessage({ type: 'setup' });
        drawModelMenu();
        modeMenu.hidden = false;
    });

    /* The whole choice, from the chip.
     *
     * This listed models for whichever provider Setup happened to be on, so
     * moving from Groq to OpenRouter meant leaving the conversation, finding
     * Setup, choosing there and coming back. Both halves of the decision live
     * here now: which provider, and which of its models. Setup is for keys. */
    function drawModelMenu() {
        activeMenuKind = 'model';
        modeMenu.replaceChildren();

        const providers = (setupState?.providers || []);
        const configured = setupState?.configured || {};
        // Only ones you can actually use right now: the two local runners, and
        // any provider whose key is saved. Listing the rest would be a menu of
        // things that fail when picked.
        const usable = providers.filter((p) => p.local || !p.needsKey || configured[p.id]);

        if (usable.length > 1) {
            modeMenu.appendChild(el('div', 'menu-title', 'Where it runs'));
            usable.forEach((p) => {
                const row = el('button', 'menu-item' + (p.id === setupState?.provider ? ' on' : ''));
                const line = el('div', 'menu-line');
                line.appendChild(el('strong', null, p.label));
                if (p.free) line.appendChild(el('span', 'badge', 'free tier'));
                if (p.id === setupState?.provider) line.appendChild(el('span', 'tick', '✓'));
                row.appendChild(line);
                row.addEventListener('click', () => {
                    modeMenu.hidden = true;
                    // Picks a model for the new provider and lands on the chat.
                    vscode.postMessage({ type: 'chooseProvider', provider: p.id });
                });
                modeMenu.appendChild(row);
            });
        }

        const provider = providerOf(setupState?.provider);
        const mixed = provider && provider.free_models === 'some';

        const head = el('div', 'menu-title', 'Model');
        modeMenu.appendChild(head);

        if (mixed) {
            const seg = el('div', 'seg');
            const free = button('Free', 'tiny' + (freeOnly !== false ? ' seg-on' : ''), (ev) => {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                freeOnly = true; drawModelMenu();
            });
            const all = button('All', 'tiny' + (freeOnly === false ? ' seg-on' : ''), (ev) => {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                freeOnly = false; drawModelMenu();
            });
            seg.appendChild(free);
            seg.appendChild(all);
            modeMenu.appendChild(seg);
        }

        const shown = modelState.models
            .filter((m) => (!mixed || freeOnly === false) ? true : m.free)
            .slice(0, 60);

        if (!shown.length) {
            modeMenu.appendChild(el('div', 'menu-note',
                modelState.loading ? 'Loading…' : (modelState.error || 'No models to show.')));
        }

        shown.forEach((m) => {
            const row = el('button', 'menu-item' + (m.id === setupState?.model ? ' on' : ''));
            const line = el('div', 'menu-line');
            line.appendChild(el('strong', null, m.id));
            if (m.free) line.appendChild(el('span', 'badge', 'free'));
            if (m.id === setupState?.model) line.appendChild(el('span', 'tick', '✓'));
            row.appendChild(line);
            row.addEventListener('click', () => {
                modeMenu.hidden = true;
                vscode.postMessage({ type: 'chooseModel', model: m.id });
            });
            modeMenu.appendChild(row);
        });

        modeMenu.appendChild(el('div', 'agy-divider'));
        const setupLink = el('button', 'agy-footer-link');
        setupLink.type = 'button';
        setupLink.appendChild(el('span', null, 'Model Hub & API Keys'));
        setupLink.appendChild(el('span', null, '›'));
        setupLink.addEventListener('click', () => {
            modeMenu.hidden = true;
            show('setup');
        });
        modeMenu.appendChild(setupLink);
    }

    /* Clicking away closes the menu - but not the chip that opens it.
     *
     * This named only the mode chip. The model chip's own handler opened the
     * menu, the same click then bubbled to here, the target was not the mode
     * chip, and the menu was hidden again in the same tick. So the model list
     * never appeared from the chip: you clicked it, saw a tooltip, and
     * nothing else. closest() rather than an identity check, because the
     * click usually lands on the text inside the button, not the button. */
    document.addEventListener('click', (event) => {
        const onAChip = event.target instanceof Element
            && event.target.closest('#modeChip, #modelChip, #attach, #enhanceBtn');
        if (!modeMenu.hidden && !modeMenu.contains(event.target) && !onAChip) {
            modeMenu.hidden = true;
        }
    });

    // ── history screen ────────────────────────────────────────────────────

    function drawSessions(sessions, sync) {
        history.replaceChildren();
        const head = el('div', 'screen-head');
        head.appendChild(el('h3', null, 'Past conversations'));
        if (sessions.length) {
            /* Asked by the editor, not by confirm().
             *
             * window.confirm does not exist in a webview - it is blocked, and
             * the call simply returns - so the branch below it never ran and
             * Clear all did nothing at all. The extension asks with a real
             * dialog, where an answer actually comes back. */
            head.appendChild(button('Clear all', 'tiny', () => {
                vscode.postMessage({ type: 'clearSessions' });
            }));
        }
        history.appendChild(head);

        /* Where this history lives. Shared with the SMARAN.AI app's Code
           section while the app is running on this computer, so a task begun
           there can be carried on here, and the other way round. */
        const linked = sync === 'connected';
        const note = el('div', 'sync-note ' + (linked ? 'on' : 'off'));
        note.appendChild(el('span', 'sync-dot'));
        note.appendChild(el('span', null, linked
            ? 'Shared with SMARAN.AI Code on this computer'
            : sync === 'conflict'
                ? 'Changed in both places - this copy is kept until it can be reconciled'
                : 'Saved here. Open the SMARAN.AI app to share it with its Code section'));
        history.appendChild(note);

        if (!sessions.length) {
            history.appendChild(el('p', 'empty',
                'Nothing yet. Conversations are saved per project on this computer.'));
            return;
        }

        sessions.forEach((session) => {
            const row = el('div', 'session');
            const open = button(session.title, 'session-open', () => {
                vscode.postMessage({ type: 'openSession', id: session.id });
                show('chat');
            });
            const meta = el('span', 'session-meta', ago(session.updatedAt));
            if (session.fromDesktop) {
                const tag = el('span', 'session-from', 'App');
                tag.title = 'Started in the SMARAN.AI app';
                open.prepend(tag);
            }
            const remove = button('×', 'tiny', () =>
                vscode.postMessage({ type: 'deleteSession', id: session.id }));
            row.appendChild(open);
            row.appendChild(meta);
            row.appendChild(remove);
            history.appendChild(row);
        });
    }

    // ── setup screen ──────────────────────────────────────────────────────

    let setupState = null;

    /* What has been typed into each key field but not saved yet.
     *
     * The whole Setup screen is rebuilt whenever anything changes - picking a
     * provider, choosing a model, saving a key - and a rebuild replaces every
     * input, taking its contents with it. So a key pasted before selecting the
     * provider simply vanished, and pressing Save on the emptied field stored
     * nothing. Held out here, the text survives the redraw. */
    const drafts = {};

    /** The provider whose key was just saved, so the panel can say so once. */
    let savedJust = null;

    /** Rows where the key box has been asked for, to replace one. */
    const replacingKey = {};

    function drawSetup() {
        if (!setupState) return;
        const { providers, configured, provider } = setupState;
        setup.replaceChildren();

        /* A way back. Setup was a dead end - the only route to the
           conversation was the New button, which throws the conversation
           away to get there. */
        const top = el('div', 'screen-head');
        top.appendChild(el('h3', null, 'Where the model runs'));
        top.appendChild(button('Done', 'tiny', () => show('chat')));
        setup.appendChild(top);
        providers.forEach((p) => {
            const row = el('div', 'provider' + (p.id === provider ? ' on' : ''));

            const pick = button('', 'provider-pick', () =>
                vscode.postMessage({ type: 'chooseProvider', provider: p.id }));
            const line = el('div', 'menu-line');
            line.appendChild(el('strong', null, p.label));
            if (p.free) line.appendChild(el('span', 'badge', 'free tier'));
            if (p.local) {
                // What is in it, now, so somebody with both runners installed
                // can see which is running without selecting each in turn.
                const status = (setupState.localStatus || {})[p.id];
                const running = status && status !== 'not running' && !/no keys/.test(status);
                line.appendChild(el('span', running ? 'badge ok' : 'badge', status || 'on this machine'));
            }
            /* One badge, and it only ever means a key entered here. The
               extension used to fall back to the desktop app's key file, so
               a provider nobody had touched showed this. It does not any
               more: what this panel shows is what this panel has. */
            if (configured[p.id]) {
                line.appendChild(el('span', 'badge ok', savedJust === p.id ? 'key saved ✓' : 'key saved'));
            }
            if (p.free_models === 'none') line.appendChild(el('span', 'badge paid', 'paid only'));
            if (p.id === provider) line.appendChild(el('span', 'tick', '✓'));
            pick.appendChild(line);
            pick.appendChild(el('div', 'menu-note', p.hint));
            row.appendChild(pick);

            if (p.needsKey) {
                const keyRow = el('div', 'key-row');

                /* The box only exists when there is a key to enter.
                 *
                 * Once one is saved there is nothing to type: an empty field
                 * sitting under a KEY SAVED badge reads as the save not
                 * having taken, and it was the second thing reported about
                 * this row. Replacing a key is rare, so it asks first. */
                const replacing = replacingKey[p.id];
                const showBox = !configured[p.id] || replacing;

                if (showBox) {
                    const input = el('input');
                    input.type = 'password';
                    input.value = drafts[p.id] || '';
                    input.placeholder = 'Paste your API key';
                    input.addEventListener('input', () => { drafts[p.id] = input.value; });
                    keyRow.appendChild(input);

                    const save = button('Save', 'tiny', () => {
                        if (!input.value.trim()) {
                            save.textContent = 'Empty';
                            setTimeout(() => { save.textContent = 'Save'; }, 1200);
                            return;
                        }
                        vscode.postMessage({ type: 'saveKey', provider: p.id, key: input.value });
                        delete drafts[p.id];
                        delete replacingKey[p.id];
                        savedJust = p.id;
                    });
                    keyRow.appendChild(save);

                    if (replacing) {
                        keyRow.appendChild(button('Cancel', 'tiny', () => {
                            delete replacingKey[p.id];
                            delete drafts[p.id];
                            drawSetup();
                        }));
                    }
                } else {
                    keyRow.appendChild(button('Replace key', 'tiny', () => {
                        replacingKey[p.id] = true;
                        drawSetup();
                    }));
                }

                // Remove only where there is something here to remove. On a
                // borrowed key it deleted a keychain entry that does not
                // exist, the app's key was still found, and the badge came
                // straight back - a button that appeared to do nothing.
                if (configured[p.id] === 'own') {
                    keyRow.appendChild(button('Remove', 'tiny', () => {
                        delete drafts[p.id];
                        delete replacingKey[p.id];
                        vscode.postMessage({ type: 'saveKey', provider: p.id, key: '' });
                    }));
                }
                if (p.keyUrl) {
                    keyRow.appendChild(button('Get key', 'tiny link', () =>
                        vscode.postMessage({ type: 'openLink', url: p.keyUrl })));
                }
                row.appendChild(keyRow);
            } else if (p.setupUrl) {
                const note = el('div', 'key-row');
                note.appendChild(button(p.setupLabel || 'Get it', 'tiny link', () =>
                    vscode.postMessage({ type: 'openLink', url: p.setupUrl })));
                row.appendChild(note);
            }

            /* Each provider's own models, inside its own card.
               One shared list underneath meant that with both Ollama and LM
               Studio installed there was nothing to say which models belonged
               to which - you had to remember what you had selected. */
            if (p.id === provider) {
                const models = el('div', 'models');
                models.id = 'models';
                row.appendChild(models);
            }

            setup.appendChild(row);
        });

        drawModels();
        drawMcp();

    }

    /* MCP servers, and whether they actually started.
     *
     * A tool the agent cannot reach is worse than one it does not have, so a
     * server that failed is shown with the reason it gave rather than left
     * out of the list. Configuring them is a settings file, not a form here:
     * the record has to match what the desktop app stores, and a half-built
     * editor for it would be the thing that drifts. */
    function drawMcp() {
        const servers = setupState?.mcp || [];
        setup.appendChild(el('h3', null, 'MCP servers'));

        if (!servers.length) {
            setup.appendChild(el('p', 'foot',
                'None configured. Add them in Settings under smaran.mcpServers - '
                + 'each is a name and either a command to run or an https address. '
                + 'Their tools are always shown and waited on before they run.'));
            setup.appendChild(button('Open settings', 'tiny', () =>
                vscode.postMessage({ type: 'openMcpSettings' })));
            return;
        }

        servers.forEach((server) => {
            const row = el('div', 'provider' + (server.connected ? ' on' : ''));
            const line = el('div', 'menu-line');
            line.appendChild(el('strong', null, server.name));
            line.appendChild(el('span', server.connected ? 'badge ok' : 'badge paid',
                server.connected
                    ? server.tools.length + (server.tools.length === 1 ? ' tool' : ' tools')
                    : 'not started'));
            row.appendChild(line);
            row.appendChild(el('div', 'menu-note', server.target));
            if (server.problem) row.appendChild(el('div', 'pull-failed', server.problem));
            if (server.tools.length) {
                row.appendChild(el('div', 'menu-note', server.tools.join(', ')));
            }
            setup.appendChild(row);
        });

        setup.appendChild(button('Reconnect', 'tiny', () =>
            vscode.postMessage({ type: 'setup' })));
    }

    let modelState = { loading: false, models: [], error: null };
    let pullState = { model: '', percent: -1, status: '', busy: false, failed: false };
    /** null until a provider with mixed pricing is first shown. */
    let freeOnly = null;

    const providerOf = (id) => (setupState?.providers || []).find((p) => p.id === id);

    /** Whether the model list is open. Closed until you go looking for it. */
    let modelsOpen = false;

    function drawModels() {
        const holder = document.getElementById('models');
        if (!holder) return;
        holder.replaceChildren();

        /* The list was always open, under whichever provider was selected,
           and there was no way to put it away. It is a drawer now: shut until
           you want to change the model, which is not most of the time. */
        const head = el('div', 'models-head');
        head.appendChild(button(
            modelsOpen ? 'Hide models' : `Choose model${setupState.model ? ' · ' + setupState.model : ''}`,
            'tiny',
            () => { modelsOpen = !modelsOpen; drawModels(); },
        ));
        if (modelsOpen) {
            head.appendChild(button('Refresh', 'tiny', () =>
                vscode.postMessage({ type: 'refreshModels', provider: setupState.provider })));
        }
        holder.appendChild(head);
        if (!modelsOpen) {
            return;
        }

        /* Installing a model, for Ollama only.
           LM Studio's local server has no endpoint for fetching or deleting
           one - it speaks the chat API and nothing else - so the buttons are
           not offered where they cannot work. */
        if (setupState.provider === '') {
            const pull = el('div', 'pull-row');
            const name = el('input');
            name.type = 'text';
            // The exact tag, because that is what Ollama's API takes. It
            // publishes no search endpoint, so this cannot offer to look one
            // up - Browse opens the library where the tags are.
            name.placeholder = 'Exact tag from the library, e.g. qwen2.5-coder:7b';
            name.value = pullState.model && pullState.busy ? pullState.model : '';
            name.disabled = pullState.busy;
            pull.appendChild(name);
            const go = button(pullState.busy ? 'Installing…' : 'Install', 'tiny', () => {
                if (!name.value.trim() || pullState.busy) return;
                vscode.postMessage({ type: 'pullModel', model: name.value.trim() });
            });
            go.disabled = pullState.busy;
            pull.appendChild(go);
            pull.appendChild(button('Browse', 'tiny link', () =>
                vscode.postMessage({ type: 'openLink', url: 'https://ollama.com/library' })));
            holder.appendChild(pull);

            if (pullState.status) {
                // Ollama's own words are exact but not helpful on their own:
                // "pull model manifest: file does not exist" means the tag was
                // not found, which is worth saying in those words.
                const notFound = /manifest|not found|does not exist/i.test(pullState.status);
                const text = pullState.failed && notFound
                    ? `Ollama has no model tagged "${pullState.model}". Tags look like `
                      + 'qwen2.5-coder:7b or llama3.2:3b — open Browse and copy one.'
                    : pullState.percent >= 0
                        ? `${pullState.model}: ${pullState.percent}% — ${pullState.status}`
                        : `${pullState.model}: ${pullState.status}`;
                holder.appendChild(el('p', pullState.failed ? 'empty pull-failed' : 'empty', text));
            }
        }

        if (modelState.loading) {
            holder.appendChild(el('p', 'empty', 'Asking the provider what it has…'));
            return;
        }
        if (modelState.error) {
            holder.appendChild(el('p', 'empty', modelState.error));
            return;
        }
        if (!modelState.models.length) {
            holder.appendChild(el('p', 'empty', 'No models came back.'));
            return;
        }

        /* Free-only, and on by default where it means anything.
         *
         * OpenRouter returns 419 models and most of them are billed. Picking
         * one by name and finding out it costs money when the answer fails is
         * not a discovery anyone should have to make. Its API is the only one
         * that publishes per-model pricing, so this is the only place the
         * filter can be honest - the others are said in words instead. */
        const provider = providerOf(setupState.provider);
        const mixed = provider && provider.free_models === 'some';
        if (mixed && freeOnly === null) freeOnly = true;

        const note = el('p', 'empty');
        note.textContent =
            provider?.free_models === 'all'
                ? (provider.id === 'smaran'
                    ? 'Free cloud models through the SMARAN.AI app, on the keys saved there. The app picks the best one answering and switches when one fails.'
                    : provider.local
                    ? 'Runs on this machine. Nothing here costs anything.'
                    : 'This provider’s free tier covers everything listed, up to its quota.')
                : provider?.free_models === 'none'
                    ? 'Every model here is billed to your account. There is no free tier.'
                    : 'Mixed. Only the ones marked free cost nothing.';
        holder.appendChild(note);

        if (mixed) {
            /* Two buttons, one of them lit. A single button labelled with the
               current state reads as an action - press "Showing free only"
               and you get everything, which is the opposite of what it says. */
            const choice = el('div', 'seg');
            const pick = (label, wanted) => {
                const b = button(label, 'tiny' + (freeOnly === wanted ? ' seg-on' : ''), () => {
                    freeOnly = wanted;
                    drawModels();
                });
                choice.appendChild(b);
            };
            pick('Free', true);
            pick('All', false);
            holder.appendChild(choice);
        }

        const filter = el('input');
        filter.type = 'text';
        const shown = mixed && freeOnly
            ? modelState.models.filter((m) => m.free).length
            : modelState.models.length;
        filter.placeholder = 'Filter ' + shown + ' models…';
        holder.appendChild(filter);

        const list = el('div', 'model-list');
        holder.appendChild(list);

        const draw = () => {
            const needle = filter.value.toLowerCase();
            list.replaceChildren();
            modelState.models
                .filter((m) => (!mixed || !freeOnly) ? true : m.free)
                .filter((m) => !needle || m.id.toLowerCase().includes(needle))
                .slice(0, 200)
                .forEach((m) => {
                    const line = el('div', 'model-line');
                    /* Choosing is the last thing anyone came to Setup to do,
                       so it ends here rather than leaving you on the screen
                       you have finished with. */
                    const row = button('', 'model' + (m.id === setupState.model ? ' on' : ''), () => {
                        vscode.postMessage({ type: 'chooseModel', model: m.id });
                        show('chat');
                    });
                    row.appendChild(el('span', null, m.id));
                    if (m.free) row.appendChild(el('span', 'badge', 'free'));
                    if (m.id === setupState.model) row.appendChild(el('span', 'tick', '✓'));
                    line.appendChild(row);
                    if (setupState.provider === '') {
                        line.appendChild(button('Delete', 'tiny', (event) => {
                            event.stopPropagation();
                            vscode.postMessage({ type: 'deleteModel', model: m.id });
                        }));
                    }
                    list.appendChild(line);
                });
        };
        filter.addEventListener('input', draw);
        draw();
    }

    // ── in-built browser ──────────────────────────────────────────────────

    let browserState = {
        open: false,
        url: 'http://localhost:3000',
        title: '',
        screenshot: '',
        elements: [],
        errors: [],
        text: '',
        error: '',
    };

    let browserOpening = false;

    function drawBrowser() {
        browserView.replaceChildren();
        const wrap = el('div', 'browser-pane');

        const titleRow = el('div', 'browser-head');
        titleRow.appendChild(el('strong', null, 'In-Built Browser & Live Preview'));
        if (browserState.open) {
            titleRow.appendChild(el('span', 'badge', 'Live'));
        }
        wrap.appendChild(titleRow);

        const bar = el('div', 'browser-bar');
        const urlBox = el('input');
        urlBox.type = 'text';
        urlBox.value = browserState.url || 'http://localhost:3000';
        urlBox.placeholder = 'http://localhost:3000 or https://...';
        let openBtn;
        const triggerOpen = () => {
            if (!urlBox.value.trim() || browserOpening) return;
            browserOpening = true;
            if (openBtn) {
                openBtn.disabled = true;
                openBtn.textContent = 'Opening…';
            }
            vscode.postMessage({ type: 'browserOpen', url: urlBox.value.trim() });
        };
        urlBox.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') triggerOpen();
        });
        bar.appendChild(urlBox);
        openBtn = button(browserOpening ? 'Opening…' : 'Open', null, triggerOpen);
        openBtn.disabled = browserOpening;
        bar.appendChild(openBtn);
        wrap.appendChild(bar);

        const controls = el('div', 'browser-controls');
        controls.appendChild(button('Split in Editor', 'ghost', () => {
            vscode.postMessage({ type: 'browserSplitPreview', url: urlBox.value.trim() || 'http://localhost:3000' });
        }));
        controls.appendChild(button('Reload', 'ghost', () => vscode.postMessage({ type: 'browserReload' })));
        controls.appendChild(button('Up', 'ghost', () => vscode.postMessage({ type: 'browserScroll', direction: 'up' })));
        controls.appendChild(button('Down', 'ghost', () => vscode.postMessage({ type: 'browserScroll', direction: 'down' })));
        if (browserState.open) {
            controls.appendChild(button('Close', 'ghost', () => vscode.postMessage({ type: 'browserClose' })));
        }
        wrap.appendChild(controls);

        if (browserState.error) {
            wrap.appendChild(el('div', 'browser-err', browserState.error));
        }

        if (browserState.title || (browserState.open && browserState.url)) {
            const meta = el('div', 'browser-meta');
            meta.textContent = (browserState.title ? browserState.title + ' — ' : '') + (browserState.url || '');
            wrap.appendChild(meta);
        }

        if (browserState.screenshot) {
            const img = el('img', 'browser-shot');
            img.src = browserState.screenshot;
            img.alt = 'In-Built Browser preview';
            wrap.appendChild(img);
        } else {
            wrap.appendChild(el('p', 'empty', browserState.open
                ? 'Page is open. Click Reload to capture a fresh view.'
                : 'Enter a dev server URL (e.g. http://localhost:3000) or any website above, or ask SMARAN to open & test a page.'));
        }

        if (browserState.errors && browserState.errors.length) {
            const errBox = el('div', 'browser-errors');
            errBox.appendChild(el('div', 'browser-sub', 'Errors & Warnings Detected (' + browserState.errors.length + ')'));
            browserState.errors.forEach((e) => errBox.appendChild(el('div', 'browser-err-line', e)));
            errBox.appendChild(button('Ask Agent to Fix Errors', null, () => {
                task.value = 'Inspect the open page errors and fix them in the codebase:\n' + browserState.errors.join('\n');
                show('chat');
                task.focus();
            }));
            wrap.appendChild(errBox);
        }

        if (browserState.elements && browserState.elements.length) {
            wrap.appendChild(el('div', 'browser-sub', 'Interactive Elements (click to trigger or fill)'));
            const elList = el('div', 'browser-els');
            browserState.elements.forEach((label) => {
                elList.appendChild(button(label, 'tiny', () => {
                    intoInput.value = label;
                    vscode.postMessage({ type: 'browserClick', text: label });
                }));
            });
            wrap.appendChild(elList);
        }

        const typeRow = el('div', 'browser-type');
        const intoInput = el('input');
        intoInput.type = 'text';
        intoInput.placeholder = 'Field label…';
        const valInput = el('input');
        valInput.type = 'text';
        valInput.placeholder = 'Text to type…';
        typeRow.appendChild(intoInput);
        typeRow.appendChild(valInput);
        typeRow.appendChild(button('Type + Enter', 'ghost', () => {
            if (intoInput.value.trim()) {
                vscode.postMessage({
                    type: 'browserType',
                    into: intoInput.value.trim(),
                    text: valInput.value,
                    enter: true,
                });
            }
        }));
        wrap.appendChild(typeRow);

        browserView.appendChild(wrap);
    }

    // ── from the extension ────────────────────────────────────────────────

    window.addEventListener('message', (event) => {
        const message = event.data;

        switch (message.type) {
            /* Setup finished by itself, having chosen something. Staying on
               Setup after that meant hunting for a way out through History or
               a new conversation. */
            case 'goChat':
                show('chat');
                break;

            case 'ready':
                $('folder').textContent = message.folderName || message.folder || 'Choose a folder…';
                $('folder').title = message.folder
                    ? `${message.folder} (click to change)`
                    : 'Click to choose the folder the agent works in';
                // "Ollama (on this machine) · qwen2.5-coder:3b" did not fit in
                // the composer and was cut mid-word. The model is the part
                // that changes; the full pair is on the tooltip.
                setModelChipLabel(message.model || 'choose a model');
                $('modelChip').title = message.model
                    ? `${message.provider || 'Local'} · ${message.model}`
                    : 'Pick where the model runs, and which one';
                reaches = message.reaches || [];
                if (Array.isArray(message.presets) && message.presets.length) {
                    presets = message.presets;
                }
                approvals = message.approvals || [];
                policy = message.policy || policy;
                autonomy = message.autonomy === 'factory' ? 'factory' : 'standard';
                if ($('autonomyChip')) {
                    $('autonomyChip').textContent = autonomy === 'factory' ? 'Factory 120' : 'Standard';
                }
                /* The chip has room for one of the two. Reach is the one that
                   can lose work, so that is the one on the button; both are
                   on the tooltip and both are in the menu. */
                const reach = reaches.find((r) => r.id === policy.reach);
                const approval = approvals.find((a) => a.id === policy.approval);
                setModeChipLabel(policy, reach ? reach.label : policy.reach);
                $('modeChip').title = 'Local Permissions: ' + (reach ? reach.label : policy.reach)
                    + (policy.reach === 'read' ? ''
                        : ' · asks ' + (approval ? approval.label.toLowerCase() : policy.approval));
                if (message.problem) show('setup');
                break;

            /* A run that had to change model to read a picture. The chip is
               how the panel says what is answering, so it says this too. */
            case 'usingModel':
                setModelChipLabel(message.model);
                $('modelChip').title = `${message.provider || 'Local'} · ${message.model}`;
                break;

            case 'entry':
                addEntry(message.entry);
                break;

            case 'restore':
                log.replaceChildren();
                stepsRow = null;
                openAction = null;
                log.classList.add('restoring');         // no entrance animation for old entries
                (message.entries || []).forEach(addEntry);
                // A reopened conversation is not running: drawing its entries
                // set the "Writing an answer" strip, and its timer ran on.
                setStatus('');
                settleActions();
                requestAnimationFrame(() => log.classList.remove('restoring'));
                break;

            case 'cleared':
                log.replaceChildren();
                stepsRow = null;
                openAction = null;
                break;

            case 'thinking':
                addEntry({ kind: 'thinking', title: 'Thinking…' });
                break;

            case 'started':
                runStartedAt = Date.now();
                stepsCollapsed = false;
                busy(true);
                break;

            case 'finished':
                busy(false);
                settleActions();
                break;

            case 'needsSetup':
                addEntry({
                    kind: 'error',
                    title: message.reason === 'no-key' ? 'That provider has no key yet'
                        : message.reason === 'no-model' ? 'No model to run on'
                        : 'No model chosen',
                    body: 'Open Setup and pick where the model runs.',
                });
                show('setup');
                break;

            case 'confirm': {
                // The run is paused until one of these is clicked. Nothing has
                // been written and no command has run.
                const item = addEntry({
                    kind: 'confirm',
                    title: 'Allow ' + message.name + '?',
                    body: [message.what, message.detail].filter(Boolean).join('\n'),
                });
                if (message.because) {
                    item.appendChild(el('div', 'risk', 'This ' + message.because + '.'));
                }
                const row = el('div', 'row');
                row.appendChild(button('Allow', null, () => {
                    row.replaceChildren(el('span', 'answered', 'Allowed'));
                    vscode.postMessage({ type: 'answer', allowed: true });
                }));
                row.appendChild(button('No', 'ghost', () => {
                    row.replaceChildren(el('span', 'answered', 'Declined'));
                    vscode.postMessage({ type: 'answer', allowed: false });
                }));
                item.appendChild(row);
                scroll();
                break;
            }

            case 'attachments': {
                /* A name was all a chip said, so an attached screenshot and an
                   attached file looked identical and neither showed whether it
                   had actually been read. */
                attachments.replaceChildren();
                const items = message.items
                    || (message.files || []).map((path) => ({ path, kind: 'text' }));
                items.forEach((item) => {
                    const chip = el('span', 'chip');
                    if (item.preview) {
                        const thumb = el('img', 'chip-thumb');
                        thumb.src = item.preview;
                        thumb.alt = '';
                        chip.appendChild(thumb);
                    }
                    chip.appendChild(el('span', null, item.path.split('/').pop() || item.path));
                    if (item.bytes) {
                        chip.appendChild(el('span', 'chip-size',
                            item.kind === 'image'
                                ? `${Math.max(1, Math.round(item.bytes / 1024))} KB image`
                                : `${item.bytes} chars${item.truncated ? ', trimmed' : ''}`));
                    }
                    chip.appendChild(button('×', 'tiny', () =>
                        vscode.postMessage({ type: 'unattach', path: item.path })));
                    attachments.appendChild(chip);
                });
                break;
            }

            case 'sessions':
                drawSessions(message.sessions || [], message.sync);
                break;

            case 'setup':
                setupState = message;
                drawSetup();
                // The chip's menu may be open and waiting for exactly this.
                if (!modeMenu.hidden && activeMenuKind === 'model') drawModelMenu();
                break;

            case 'pull':
                pullState = {
                    model: message.model, percent: message.percent,
                    status: message.status, busy: message.busy, failed: Boolean(message.failed),
                };
                drawModels();
                if (!modeMenu.hidden && activeMenuKind === 'model') drawModelMenu();
                break;

            case 'models':
                modelState = {
                    loading: message.loading,
                    models: message.models || [],
                    error: message.error || null,
                };
                drawModels();
                if (!modeMenu.hidden && activeMenuKind === 'model') drawModelMenu();
                break;

            case 'mentionsList':
                mentionItems = Array.isArray(message.items) ? message.items : [];
                if (!modeMenu.hidden && activeMenuKind === 'mentions') {
                    drawMentionsMenu(currentTrigger?.query || '');
                }
                break;

            case 'enhancedText':
                if ($('enhanceBtn')) $('enhanceBtn').classList.remove('loading');
                if (message.text) {
                    task.value = message.text;
                    task.style.height = 'auto';
                    task.style.height = Math.min(task.scrollHeight, 160) + 'px';
                    task.focus();
                    flashStatus('Prompt enhanced');
                }
                break;

            case 'learnDone':
                flashStatus('Saved rule to .smaran/instructions.md');
                break;

            case 'errorNotice':
                if ($('enhanceBtn')) $('enhanceBtn').classList.remove('loading');
                if (message.message) flashStatus(message.message);
                break;

            case 'browserState':
                browserOpening = false;
                browserState = {
                    open: Boolean(message.open),
                    url: message.url || browserState.url || 'http://localhost:3000',
                    title: message.title || '',
                    screenshot: message.screenshot || '',
                    elements: Array.isArray(message.elements) ? message.elements : [],
                    errors: Array.isArray(message.errors) ? message.errors : [],
                    text: message.text || '',
                    error: message.error || '',
                };
                if (!browserView.hidden) drawBrowser();
                break;
        }
    });

    /* Welcome typewriter prompt pill + Liquid Glass pointer caustic highlights */
    (function setupWelcomeEffects() {
        const phrases = [
            'Map codebase symbols & explain architecture',
            'Trace failing tests and patch the root cause',
            'Run live browser QA & fix console errors',
            'Orchestrate parallel /swarm code refactors',
        ];
        const btn = $('welcomeTyper');
        const textEl = $('welcomeTyperText');
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let idx = 0;
        let timer = 0;

        if (btn && textEl) {
            btn.addEventListener('click', () => {
                const box = $('task');
                if (!box) return;
                box.value = phrases[idx];
                box.focus();
                box.setSelectionRange(box.value.length, box.value.length);
            });

            /* Whole phrases, faded in turn. Typed letter by letter, the pill
               spent most of its time half-written - "Orchestrate parallel /sw" -
               which read as broken text (2026-12-11). */
            if (!reduced) {
                textEl.style.transition = 'opacity 260ms ease';
                const next = () => {
                    if (!$('welcome')) return;
                    textEl.style.opacity = '0';
                    timer = window.setTimeout(() => {
                        idx = (idx + 1) % phrases.length;
                        textEl.textContent = phrases[idx];
                        textEl.style.opacity = '1';
                        timer = window.setTimeout(next, 3600);
                    }, 280);
                };
                textEl.textContent = phrases[0];
                timer = window.setTimeout(next, 3600);
            }
        }

        if (!reduced && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
            const glassSelector = '.welcome-hero, .cap-card, .welcome-examples .try, .composer-capsule, .agy-steps-card, .item.tool, .item.you, .item.act';
            let activeEl = null;
            let rafId = 0;
            let lastEvent = null;

            const clearActive = () => {
                if (!activeEl) return;
                activeEl.removeAttribute('data-lg-hover');
                activeEl = null;
            };

            const applyFrame = () => {
                rafId = 0;
                const e = lastEvent;
                if (!e) return;
                const target = e.target instanceof Element ? e.target.closest(glassSelector) : null;
                if (!target) {
                    clearActive();
                    return;
                }
                if (activeEl && activeEl !== target) activeEl.removeAttribute('data-lg-hover');
                const rect = target.getBoundingClientRect();
                target.style.setProperty('--lg-x', `${Math.round(e.clientX - rect.left)}px`);
                target.style.setProperty('--lg-y', `${Math.round(e.clientY - rect.top)}px`);
                target.setAttribute('data-lg-hover', '1');
                activeEl = target;
            };

            document.addEventListener('pointermove', (e) => {
                lastEvent = e;
                if (!rafId) rafId = window.requestAnimationFrame(applyFrame);
            }, { passive: true });
            document.addEventListener('pointerleave', clearActive, { passive: true });
            window.addEventListener('blur', () => {
                clearActive();
                if (timer && !$('welcome')) window.clearTimeout(timer);
            }, { passive: true });
        }
    })();

    vscode.postMessage({ type: 'hello' });
})();
