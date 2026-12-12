/**
 * The panel.
 *
 * Three screens behind one view: the conversation, the past ones, and the
 * setup. Setup is in here rather than in settings.json because a person who
 * has just installed this has no key, no model and no idea which of the eight
 * providers to pick - and telling them to open a JSON file is how they stop.
 *
 * The conversation shows the work, not a summary of it: which file is being
 * read, which command is running, what that command printed. If it goes wrong
 * you can see the step it went wrong on.
 *
 * Two things are deliberately visible and never summarised away:
 *
 *   the folder it is working in, because an agent that writes files should
 *   never leave you guessing where;
 *
 *   which tools actually ran, listed at the end beside the agent's own account
 *   of what it did. A small model will write one file and say it wrote three.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { AgentEvent, run, ToolCall } from './agent/loop';
import {
    APPROVALS, ApprovalId, describePolicy, FROM_MODE, ModeId, Policy, REACHES, ReachId, PRESETS } from './agent/modes';
import * as agentModels from './agent/models';
import { Choice, Message } from './agent/models';
import {
    deleteOllamaModel, firstVisionModel, listModels, ModelOption, PROVIDERS,
    pullOllamaModel,
} from './providers';
import { isOfficeFile, officeText } from './office';
import { Entry, Session, SessionStore, SyncConfig } from './sessions';
import { McpRegistry } from './agent/mcpRegistry';
import * as browser from './agent/browser';
import * as tools from './agent/tools';
import * as team from './team';
import * as swarm from './agent/swarm';
import { summarise } from './agent/delegate';
import { Keys, lmStudioUrl, mcpServers, ollamaUrl, resolveChoice } from './settings';
import * as jobs from './agent/jobs';
import * as contextMeter from './agent/context';
import { systemPromptText } from './agent/loop';
import { readInstructions } from './instructions';
import * as panes from './panes';

/** Enough of a file to be useful, short enough not to crowd out the task. */
const ATTACH_LIMIT = 60_000;

interface Attachment {
    path: string;
    /** Empty for an image: there is no text in a screenshot. */
    text: string;
    truncated: boolean;
    /** Base64, without the data: prefix. Present only for images. */
    image?: string;
    /** image/png, image/jpeg - what the model has to be told it is. */
    mime?: string;
}

/** Extensions a picture arrives as. Read as bytes rather than as text. */
const IMAGE_TYPES: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
};

export class AgentPanel implements vscode.WebviewViewProvider {
    public static readonly viewId = 'smaran-ai.chatView';

    private view?: vscode.WebviewView;
    private stopRequested = false;
    private busy = false;
    private steeringQueue: string[] = [];
    private autonomy: 'standard' | 'factory' = 'standard';

    /** MCP servers stay open for the window, not per conversation: they are
     *  processes, and one per question would leave a pile of them running. */
    private readonly mcp = new McpRegistry();
    private session?: Session;
    private attachments: Attachment[] = [];
    /** Resolves when the person answers the approval showing in the panel. */
    private pendingApproval?: (allowed: boolean) => void;
    /** The side chat's own turns. Never added to the main conversation. */
    private sideHistory: Message[] = [];
    private sideBusy = false;
    /** The window of the model in use, once a local host has said it. */
    private knownWindow?: number;
    private unsubscribeJobs?: () => void;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly keys: Keys,
        private readonly sessions: SessionStore,
        /** Holds the folder picked in the panel, for a window with none open. */
        private readonly state?: vscode.Memento,
    ) {}

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        view.webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
        };
        view.webview.html = this.html(view.webview);
        view.webview.onDidReceiveMessage((message) => void this.handle(message));
        // The Background tasks pane is kept current while it is open.
        this.unsubscribeJobs?.();
        this.unsubscribeJobs = jobs.onJobsChanged(() => this.post({ type: 'jobs', jobs: jobs.listJobs() }));
        view.onDidDispose(() => { this.unsubscribeJobs?.(); this.unsubscribeJobs = undefined; });
    }

    // ── incoming ──────────────────────────────────────────────────────────

    private async handle(message: { type: string; [key: string]: unknown }): Promise<void> {
        switch (message.type) {
            case 'hello':
                await this.announce();
                // A panel drawn again mid-run - moved to another side bar,
                // or closed and reopened - is told a run is going on.
                if (this.busy) this.post({ type: 'started' });
                break;
            case 'task': {
                const text = String(message.text || '');
                if (text.trim()) {
                    // Recorded before anything is attempted, so the question
                    // is in the transcript even if the answer fails - and
                    // with whatever was attached to it, which the composer is
                    // about to clear.
                    this.record({
                        kind: 'you',
                        title: 'You',
                        body: text,
                        files: this.attachments.map((a) => ({
                            name: path.basename(a.path),
                            image: a.image,
                            mime: a.mime,
                        })),
                    });
                }
                await this.start(text);
                break;
            }
            case 'approve': await this.execute(String(message.text || '')); break;

            case 'answer':
                // The loop is waiting on this. Answering twice would leave the
                // second answer with nothing to resolve, so it is cleared first.
                this.pendingApproval?.(Boolean(message.allowed));
                this.pendingApproval = undefined;
                break;

            case 'stop':
                this.stopRequested = true;
                // A run paused on an approval would otherwise sit there for
                // ever: stopping has to answer the question it is waiting on.
                this.pendingApproval?.(false);
                this.pendingApproval = undefined;
                break;

            case 'steer': {
                const text = String(message.text || '').trim();
                if (this.busy && text) {
                    this.steeringQueue.push(text.slice(0, 1000));
                    this.record({ kind: 'note', title: `Queued for next step: ${text.slice(0, 120)}` });
                }
                break;
            }

            case 'setAutonomy':
                this.autonomy = message.autonomy === 'factory' ? 'factory' : 'standard';
                await this.announce();
                break;

            /* Both dials in one message. A preset sets a pair, and setting
               them one after another would announce a half-changed state to
               the panel in between. */
            case 'setPolicy': {
                const next = (message.policy || {}) as Partial<Policy>;
                const settings = vscode.workspace.getConfiguration('smaran');
                await settings.update('reach', String(next.reach),
                    vscode.ConfigurationTarget.Global);
                await settings.update('approval', String(next.approval),
                    vscode.ConfigurationTarget.Global);
                await this.announce();
                break;
            }

            case 'setReach':
                await vscode.workspace.getConfiguration('smaran')
                    .update('reach', String(message.reach), vscode.ConfigurationTarget.Global);
                await this.announce();
                break;

            case 'setApproval':
                await vscode.workspace.getConfiguration('smaran')
                    .update('approval', String(message.approval), vscode.ConfigurationTarget.Global);
                await this.announce();
                break;

            case 'newSession':
                this.session = undefined;
                this.attachments = [];
                this.post({ type: 'cleared' });
                this.post({ type: 'attachments', files: [] });
                break;

            case 'listSessions':
                await this.sessions.pullFromBackend(this.syncConfig());
                this.post({
                    type: 'sessions',
                    sessions: this.sessions.all().map((s) => ({
                        id: s.id, title: s.title, updatedAt: s.updatedAt, steps: s.entries.length,
                        fromDesktop: s.projectId === 'desktop',
                    })),
                    sync: this.sessions.getSyncState(),
                });
                break;

            case 'openSession': {
                const session = this.sessions.get(String(message.id));
                if (session) {
                    this.session = session;
                    this.post({ type: 'restore', entries: session.entries, title: session.title });
                }
                break;
            }

            case 'deleteSession':
                await this.sessions.remove(String(message.id), this.syncConfig());
                if (this.session?.id === message.id) {
                    this.session = undefined;
                    this.post({ type: 'cleared' });
                }
                void this.handle({ type: 'listSessions' });
                break;

            case 'clearSessions': {
                /* The confirmation lives here because the webview has none:
                   window.confirm is blocked there, so the panel's own guard
                   never fired and this arrived unasked. */
                const answer = await vscode.window.showWarningMessage(
                    'Delete every saved conversation for this project? Tasks started in the SMARAN.AI app are kept.',
                    { modal: true },
                    'Delete all',
                );
                if (answer !== 'Delete all') break;
                await this.sessions.clear(this.syncConfig());
                this.session = undefined;
                this.post({ type: 'cleared' });
                void this.handle({ type: 'listSessions' });
                break;
            }

            case 'attach': await this.attach(); break;

            case 'pickFolder': await this.pickFolder(); break;

            case 'listMentions': await this.handleListMentions(); break;

            case 'attachWorkspaceFile': await this.handleAttachWorkspaceFile(String(message.path || '')); break;

            case 'learnRule': await this.handleLearnRule(String(message.rule || '')); break;

            case 'compactSession': await this.handleCompactSession(); break;

            case 'enhanceText': await this.handleEnhanceText(String(message.text || '')); break;

            case 'undoLast': {
                const folder = this.folder();
                if (!folder) {
                    this.record({ kind: 'note', title: 'Open a project folder before undoing edits.' });
                    break;
                }
                const result = tools.undoLast(folder);
                this.record({ kind: 'note', title: result });
                break;
            }

            case 'swarm': {
                const text = String(message.text || '').trim();
                if (!text) break;
                this.record({ kind: 'you', title: 'You', body: `/swarm ${text}` });
                await this.start(text, true);
                break;
            }

            case 'runTeamPrompt': {
                const promptText = String(message.text || '').trim();
                if (promptText) void team.runTeam(promptText, false);
                break;
            }

            case 'attachImage': {
                /* A screenshot pasted into the composer. Held exactly as the
                   picker holds one, so there is one attachment type and one
                   path to the model rather than two. */
                const name = String(message.name || `pasted-${Date.now()}.png`);
                this.attachments = this.attachments.filter((a) => a.path !== name);
                this.attachments.push({
                    path: name,
                    text: '',
                    truncated: false,
                    image: String(message.data || ''),
                    mime: String(message.mime || 'image/png'),
                });
                this.sendAttachments();
                break;
            }

            case 'unattach':
                this.attachments = this.attachments.filter((a) => a.path !== message.path);
                this.sendAttachments();
                break;

            case 'setup': await this.sendSetup(); break;

            case 'saveKey':
                await this.keys.set(String(message.provider), String(message.key || ''));
                await this.sendSetup();
                break;

            case 'chooseProvider': {
                const config = vscode.workspace.getConfiguration('smaran');
                const chosen = String(message.provider);
                await config.update('provider', chosen, vscode.ConfigurationTarget.Global);
                // The model that was chosen belongs to the old provider and
                // will 404 against the new one. Clearing it is kinder than
                // letting that happen and reading as a broken extension.
                await config.update('model', '', vscode.ConfigurationTarget.Global);

                /* Then pick one, rather than leaving Setup with a key entered,
                   nothing selected and no sign that a second step is owed. The
                   list is already ordered coding-first; the first free entry is
                   a working default and every one of them is one tap away in
                   the chip. */
                const picked = await this.autoPickModel(chosen);
                await this.sendSetup();
                await this.announce();
                // Setup is finished when there is something to talk to, so it
                // gets out of the way instead of waiting to be dismissed.
                if (picked) this.post({ type: 'goChat', model: picked });
                break;
            }

            case 'chooseModel':
                await vscode.workspace.getConfiguration('smaran')
                    .update('model', String(message.model), vscode.ConfigurationTarget.Global);
                await this.sendSetup();
                await this.announce();
                break;

            case 'openMcpSettings': {
                /* settings.json, not the settings UI.
                 *
                 * This is an array of objects, and the UI cannot edit those -
                 * it shows the description and a single "Edit in settings.json"
                 * link, which is one more click and a screen that does
                 * nothing. Straight to the file, with a starter entry put in
                 * when there is none, so there is something to edit rather
                 * than a name to spell correctly from memory. */
                const config = vscode.workspace.getConfiguration('smaran');
                const existing = config.get<unknown[]>('mcpServers') || [];
                if (!existing.length) {
                    await config.update('mcpServers', [{
                        name: 'example',
                        target: 'npx -y @modelcontextprotocol/server-filesystem .',
                        enabled: false,
                    }], vscode.ConfigurationTarget.Global);
                }
                await vscode.commands.executeCommand('workbench.action.openSettingsJson');
                break;
            }

            case 'refreshModels': await this.sendModels(String(message.provider)); break;

            case 'pullModel': {
                const name = String(message.model || '').trim();
                if (!name) break;
                this.post({ type: 'pull', model: name, percent: -1, status: 'starting…', busy: true });
                try {
                    await pullOllamaModel(ollamaUrl(), name, (percent, status) =>
                        this.post({ type: 'pull', model: name, percent, status, busy: true }));
                    this.post({ type: 'pull', model: name, percent: 100, status: 'installed', busy: false });
                    await this.sendSetup();
                } catch (error) {
                    this.post({
                        type: 'pull', model: name, percent: -1, busy: false,
                        status: (error as Error).message,
                        failed: true,
                    });
                }
                break;
            }

            case 'deleteModel': {
                const name = String(message.model || '');
                // Deleting a model is a download thrown away, and some of them
                // are many gigabytes. Worth one question.
                const answer = await vscode.window.showWarningMessage(
                    `Delete ${name} from Ollama? You would have to download it again.`,
                    { modal: true }, 'Delete');
                if (answer !== 'Delete') break;
                try {
                    await deleteOllamaModel(ollamaUrl(), name);
                    if (vscode.workspace.getConfiguration('smaran').get<string>('model') === name) {
                        await vscode.workspace.getConfiguration('smaran')
                            .update('model', '', vscode.ConfigurationTarget.Global);
                    }
                    await this.sendSetup();
                    await this.announce();
                } catch (error) {
                    void vscode.window.showErrorMessage(`Could not delete ${name}: ${(error as Error).message}`);
                }
                break;
            }

            case 'openLink':
                await vscode.env.openExternal(vscode.Uri.parse(String(message.url)));
                break;

            case 'browserStatus':
                await this.sendBrowserState();
                break;

            case 'browserOpen': {
                const rawUrl = String(message.url || '').trim();
                try {
                    await browser.open(rawUrl);
                    await this.sendBrowserState();
                } catch (err) {
                    await this.sendBrowserState((err as Error).message);
                }
                break;
            }

            case 'browserSplitPreview': {
                const rawUrl = String(message.url || 'http://localhost:3000').trim();
                const target = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) ? rawUrl : `http://${rawUrl}`;
                await vscode.commands.executeCommand('simpleBrowser.show', target);
                break;
            }

            case 'browserReload':
                try {
                    await browser.reload();
                    await this.sendBrowserState();
                } catch (err) {
                    await this.sendBrowserState((err as Error).message);
                }
                break;

            case 'browserClick':
                try {
                    await browser.click(String(message.text || ''));
                    await this.sendBrowserState();
                } catch (err) {
                    await this.sendBrowserState((err as Error).message);
                }
                break;

            case 'browserType':
                try {
                    await browser.type(String(message.into || ''), String(message.text || ''), Boolean(message.enter));
                    await this.sendBrowserState();
                } catch (err) {
                    await this.sendBrowserState((err as Error).message);
                }
                break;

            case 'browserScroll':
                try {
                    await browser.scroll(message.direction === 'up' ? 'up' : 'down');
                    await this.sendBrowserState();
                } catch (err) {
                    await this.sendBrowserState((err as Error).message);
                }
                break;

            case 'browserClose':
                await browser.close();
                await this.sendBrowserState();
                break;

            case 'openFile': {
                const folder = this.folder();
                if (folder) {
                    const uri = vscode.Uri.file(path.resolve(folder, String(message.path)));
                    await vscode.window.showTextDocument(uri, { preview: false }).then(undefined, () => {
                        void vscode.window.showWarningMessage(`Could not open ${message.path}.`);
                    });
                }
                break;
            }

            // ── side panes ────────────────────────────────────────────────
            case 'context': await this.sendContext(); break;

            case 'setCompact': {
                if (typeof message.auto === 'boolean') await this.state?.update('smaran.autoCompact', message.auto);
                const at = Number(message.at);
                if (Number.isFinite(at) && at > 0) await this.state?.update('smaran.compactAt', Math.round(at));
                await this.sendContext();
                break;
            }

            case 'changes': {
                const folder = this.folder();
                this.post(folder
                    ? { type: 'changes', ...(await panes.readChanges(folder)) }
                    : { type: 'changes', isRepo: false, branch: '', files: [], added: 0, removed: 0, problem: 'Choose a project folder first.' });
                break;
            }

            case 'openChange': await this.openChange(String(message.path || ''), String(message.status || '')); break;

            case 'files': {
                const folder = this.folder();
                this.post({ type: 'files', query: String(message.query || ''), files: folder ? panes.findFiles(folder, String(message.query || '')) : [] });
                break;
            }

            case 'openTerminal': {
                const folder = this.folder();
                const name = 'SMARAN.AI';
                const existing = vscode.window.terminals.find((t) => t.name === name && (t.exitStatus === undefined));
                const terminal = existing || vscode.window.createTerminal({ name, cwd: folder });
                terminal.show(false);
                const command = String(message.command || '').trim();
                if (command) terminal.sendText(command, false);
                break;
            }

            case 'jobs': this.post({ type: 'jobs', jobs: jobs.listJobs() }); break;

            case 'stopJob': {
                const id = Number(message.id);
                if (jobs.stopJob(id)) this.record({ kind: 'note', title: 'Stopped a background task from the Background tasks pane.' });
                this.post({ type: 'jobs', jobs: jobs.listJobs() });
                break;
            }

            case 'sideChat': await this.sideChat(String(message.text || '')); break;

            case 'sideClear':
                this.sideHistory = [];
                this.post({ type: 'sideCleared' });
                break;

            case 'environment': await this.sendEnvironment(); break;

            case 'editInstructions': await this.openProjectFile(message.which === 'memory'
                ? path.join('.smaran', 'instructions.md') : 'AGENTS.md'); break;

            case 'searchSessions':
                this.post({ type: 'sessionHits', query: String(message.query || ''), hits: panes.searchSessions(this.sessions.all(), String(message.query || '')) });
                break;
        }
    }

    // ── side pane helpers ─────────────────────────────────────────────────

    private autoCompact(): boolean {
        return this.state?.get<boolean>('smaran.autoCompact') ?? true;
    }

    private compactAt(): number {
        return this.state?.get<number>('smaran.compactAt') ?? contextMeter.DEFAULT_COMPACT_AT;
    }

    /** What the next request would carry, measured against the model's window. */
    private async contextReport(): Promise<contextMeter.ContextReport & { model: string; provider: string; estimated: boolean; auto: boolean }> {
        const choice = await resolveChoice(this.keys);
        if (choice.provider === '' || choice.provider === 'ollama' || choice.provider === 'lmstudio') {
            this.knownWindow = (await agentModels.contextWindow(choice).catch(() => undefined)) || this.knownWindow;
        } else {
            this.knownWindow = undefined;
        }
        const folder = this.folder();
        const house = folder ? readInstructions(folder).text : '';
        const report = contextMeter.measure({
            system: systemPromptText(choice, this.autonomy),
            tools: tools.describeTools(),
            mcp: this.mcp.describe(),
            instructions: house,
            messages: [
                ...(this.session?.history || []),
            ],
            attachments: this.attachments.map((a) => a.text),
        }, contextMeter.windowFor(choice, this.knownWindow), this.compactAt());
        return { ...report, model: choice.model, provider: choice.provider, estimated: !this.knownWindow, auto: this.autoCompact() };
    }

    private async sendContext(): Promise<void> {
        this.post({ type: 'context', ...(await this.contextReport()) });
    }

    /** A changed file, as a diff against HEAD where git can show one. */
    private async openChange(rel: string, status: string): Promise<void> {
        const folder = this.folder();
        if (!folder || !rel) return;
        const uri = vscode.Uri.file(path.resolve(folder, rel));
        if (status !== '??' && status !== 'D') {
            try {
                await vscode.commands.executeCommand('git.openChange', uri);
                return;
            } catch { /* the git extension is off: open the file instead */ }
        }
        if (status === 'D') {
            void vscode.window.showInformationMessage(`${rel} was deleted. Its last committed version is in git.`);
            return;
        }
        await vscode.window.showTextDocument(uri, { preview: true }).then(undefined, () => {
            void vscode.window.showWarningMessage(`Could not open ${rel}.`);
        });
    }

    /** A file the agent reads as standing instructions, created if missing. */
    private async openProjectFile(rel: string): Promise<void> {
        const folder = this.folder();
        if (!folder) {
            void vscode.window.showWarningMessage('Choose a project folder first.');
            return;
        }
        const file = path.join(folder, rel);
        if (!fs.existsSync(file)) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, rel === 'AGENTS.md'
                ? '# Project instructions\n\nThe SMARAN.AI agent reads this file before every task.\n\n- \n'
                : '# SMARAN Instructions\n', 'utf8');
        }
        await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
        await this.sendEnvironment();
    }

    private async sendEnvironment(): Promise<void> {
        const folder = this.folder();
        const choice = await resolveChoice(this.keys);
        const provider = PROVIDERS.find((p) => p.id === choice.provider);
        let branch = '';
        if (folder) branch = (await panes.readChanges(folder, 0).catch(() => undefined))?.branch || '';
        const house = folder ? readInstructions(folder) : { text: '', from: [] as string[] };
        const memoryFile = folder ? path.join(folder, '.smaran', 'instructions.md') : '';
        let memoryRules = 0;
        try {
            memoryRules = memoryFile ? fs.readFileSync(memoryFile, 'utf8').split('\n').filter((l) => /^\s*-\s+\S/.test(l)).length : 0;
        } catch { /* none yet */ }
        try { await this.mcp.use(mcpServers()); } catch { /* reported per server below */ }
        this.post({
            type: 'environment',
            folder: folder || '',
            folderName: folder ? path.basename(folder) : '',
            branch,
            provider: provider?.label || choice.provider,
            model: choice.model,
            problem: choice.problem,
            instructions: house.from,
            memoryRules,
            mcp: this.mcp.report(),
            autonomy: this.autonomy,
            policyLabel: describePolicy(this.policy()),
        });
    }

    /**
     * A question on the side.
     *
     * Asked about the work without becoming part of it: the main conversation
     * is given to the model as background, the answer comes back here, and
     * neither the question nor the answer is added to the history the agent
     * carries forward. No tools - it can read what was said, not the disk.
     */
    private async sideChat(raw: string): Promise<void> {
        const text = raw.trim();
        if (!text || this.sideBusy) return;
        const choice = await resolveChoice(this.keys);
        if (choice.problem) {
            this.post({ type: 'sideReply', error: choice.problem });
            return;
        }
        this.sideBusy = true;
        this.post({ type: 'sideThinking' });
        const background = (this.session?.entries || [])
            .filter((e) => e.kind !== 'thinking' && e.kind !== 'skip')
            .slice(-40)
            .map((e) => `${e.title || e.kind}${e.body ? `: ${String(e.body).slice(0, 600)}` : ''}`)
            .join('\n')
            .slice(-12000);
        this.sideHistory.push({ role: 'user', content: text });
        const messages: Message[] = [
            {
                role: 'system',
                content: 'You are a side chat next to a coding agent. Answer the person\'s question briefly and directly. '
                    + 'You cannot run tools or change files. Here is what has happened in the main conversation so far, '
                    + 'for reference only:\n\n' + (background || '(nothing yet)'),
            },
            ...this.sideHistory.slice(-12),
        ];
        try {
            const reply = await agentModels.complete(messages, { ...choice, maxTokens: 1500 });
            const clean = String(reply || '').trim() || '(no answer)';
            this.sideHistory.push({ role: 'assistant', content: clean });
            this.post({ type: 'sideReply', text: clean, model: choice.model });
        } catch (error) {
            this.sideHistory.pop();
            this.post({ type: 'sideReply', error: (error as Error).message.slice(0, 400) });
        } finally {
            this.sideBusy = false;
        }
    }

    /** Give the agent a task from a command rather than the box. */
    public async submit(task: string): Promise<void> {
        await vscode.commands.executeCommand('smaran-ai.chatView.focus');
        this.record({ kind: 'you', title: 'You', body: task });
        await this.start(task);
    }

    // ── state out ─────────────────────────────────────────────────────────

    /**
     * The folder picked in the panel wins, then the window's first folder.
     * Picking one is the only way to point the agent at a project without
     * reopening the window, and a window with nothing open still works.
     */
    /* The folder picked for the agent is remembered per opened workspace.
       It used to be one global value, so a folder chosen once in some other
       window followed every project: VS Code open on a git repository, and
       the panel worked in "New folder" and said it was not a repository. */
    private folderKey(): string {
        const open = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        return open ? `smaran.agentFolder:${open.toLowerCase()}` : 'smaran.agentFolder';
    }

    private folder(): string | undefined {
        const picked = this.state?.get<string>(this.folderKey());
        if (picked && fs.existsSync(picked)) {
            return picked;
        }
        return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
            // With no folder open, the last one picked still serves.
            ?? (() => {
                const last = this.state?.get<string>('smaran.agentFolder');
                return last && fs.existsSync(last) ? last : undefined;
            })();
    }

    /** Ask which folder the agent should work in. True when one was chosen. */
    private async pickFolder(): Promise<boolean> {
        const current = this.folder();
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: 'Work in this folder',
            title: 'Choose the folder SMARAN.AI should work in',
            defaultUri: current ? vscode.Uri.file(current) : undefined,
        });
        if (!picked?.length) {
            return false;
        }
        await this.state?.update(this.folderKey(), picked[0].fsPath);
        await this.state?.update('smaran.agentFolder', picked[0].fsPath);
        // A new project is a new conversation: the old one's files are elsewhere.
        this.session = undefined;
        this.attachments = [];
        this.post({ type: 'cleared' });
        this.post({ type: 'attachments', files: [] });
        await this.announce();
        return true;
    }

    private post(message: unknown): void {
        this.view?.webview.postMessage(message);
    }

    private async sendBrowserState(error?: string): Promise<void> {
        const snap = await browser.snapshot();
        this.post({ type: 'browserState', ...snap, ...(error ? { error } : {}) });
    }

    /**
     * The two dials, with the old single mode carried across.
     *
     * Somebody who chose "Auto" months ago meant something by it. Rather than
     * dropping them at a default, the old value is read once and turned into
     * the pair it always was; from then on the pair is what is stored, and the
     * old setting is not consulted again.
     */
    private policy(): Policy {
        const config = vscode.workspace.getConfiguration('smaran');
        const reach = config.get<string>('reach') as ReachId | undefined;
        const approval = config.get<string>('approval') as ApprovalId | undefined;

        const known = REACHES.some((r) => r.id === reach)
            && APPROVALS.some((a) => a.id === approval);
        if (known) {
            return { reach: reach as ReachId, approval: approval as ApprovalId };
        }

        const old = config.get<string>('mode') as ModeId | undefined;
        const carried = old && FROM_MODE[old] ? FROM_MODE[old] : undefined;
        if (carried) {
            void config.update('reach', carried.reach, vscode.ConfigurationTarget.Global);
            void config.update('approval', carried.approval, vscode.ConfigurationTarget.Global);
            return carried;
        }
        return { reach: 'workspace', approval: 'always' };
    }

    private syncConfig(): SyncConfig {
        const config = vscode.workspace.getConfiguration('smaran');
        const backendUrl = config.get<string>('backendUrl') || 'http://127.0.0.1:3003';
        try {
            // wherever the app answers is not a page for the agent's browser
            const at = new URL(backendUrl);
            browser.protectLocalPort(at.port || (at.protocol === 'https:' ? 443 : 80));
        } catch { /* a mistyped setting protects nothing extra */ }
        const folderPath = this.folder();
        const projectId = folderPath ? path.basename(folderPath as string) : 'default';
        return { backendUrl, projectId };
    }

    private async announce(): Promise<void> {
        void this.sessions.pullFromBackend(this.syncConfig());
        const choice = await resolveChoice(this.keys);
        const provider = PROVIDERS.find((p) => p.id === choice.provider);
        this.post({
            type: 'ready',
            folder: this.folder(),
            folderName: this.folder() ? path.basename(this.folder() as string) : undefined,
            provider: provider?.label || choice.provider,
            model: choice.model,
            problem: choice.problem,
            reaches: REACHES,
            presets: PRESETS,
            approvals: APPROVALS,
            policy: this.policy(),
            policyLabel: describePolicy(this.policy()),
            autonomy: this.autonomy,
        });
    }

    /**
     * Ask, and wait.
     *
     * The run is genuinely paused here - the loop is awaiting this promise, so
     * nothing is written and no command runs until there is an answer. That is
     * the difference between a mode and a label.
     */
    private ask(call: ToolCall, because: string | undefined): Promise<boolean> {
        return new Promise((resolve) => {
            this.pendingApproval = resolve;
            const command = call.name === 'git'
                ? `git ${call.args.subcommand ?? ''}`
                : call.args.command;
            this.post({
                type: 'confirm',
                name: call.name,
                what: command || call.args.path || '',
                because,
                detail: call.preview ?? (call.name === 'write_file'
                    ? `${(call.args.content ?? '').split('\n').length} lines`
                    : call.args.find
                        ? `replacing ${(call.args.find ?? '').split('\n').length} line(s)`
                        : undefined),
            });
        });
    }

    /**
     * How many models each local runner has, right now.
     *
     * Plenty of people have both Ollama and LM Studio installed. Without this
     * the only way to find out which one is running, and what is in it, was to
     * select it and wait - so the list said the same thing about both whether
     * one was running, both were, or neither.
     */
    private async localStatus(): Promise<Record<string, string>> {
        const count = async (id: string, url: string) => {
            try {
                const models = await listModels(id, '', ollamaUrl(), lmStudioUrl());
                return models.length ? `${models.length} model${models.length === 1 ? '' : 's'}` : 'no models yet';
            } catch {
                return 'not running';
            }
        };
        // The app: is it open, and does it have a free cloud key to use.
        const app = async () => {
            const base = (vscode.workspace.getConfiguration('smaran').get<string>('backendUrl') || 'http://127.0.0.1:3003').replace(/\/+$/, '');
            try {
                const res = await fetch(`${base}/api/cloud/keys-status`, { signal: AbortSignal.timeout(2500) });
                if (!res.ok) return 'not running';
                const keys = ((await res.json()).configured_providers || []) as string[];
                const usable = keys.filter((k) => !['pollinations', 'typesafe'].includes(k));
                return usable.length ? `ready - ${usable.length} provider${usable.length === 1 ? '' : 's'}` : 'open, no keys saved';
            } catch {
                return 'not running';
            }
        };
        const [ollama, lmstudio, smaran] = await Promise.all([
            count('', ollamaUrl()),
            count('lmstudio', lmStudioUrl()),
            app(),
        ]);
        return { '': ollama, lmstudio, smaran };
    }

    private async sendSetup(): Promise<void> {
        const config = vscode.workspace.getConfiguration('smaran');
        const provider = (config.get<string>('provider') || '').trim();
        this.post({
            type: 'setup',
            providers: PROVIDERS,
            localStatus: await this.localStatus(),
            mcp: await this.mcpReport(),
            configured: await this.keys.configured(),
            provider,
            model: (config.get<string>('model') || '').trim(),
            reaches: REACHES,
            presets: PRESETS,
            approvals: APPROVALS,
            policy: this.policy(),
            ollamaUrl: ollamaUrl(),
        });
        await this.sendModels(provider);
    }

    /**
     * Choose a model for a provider that has none, and say which.
     *
     * Entering a key used to leave you on Setup with nothing selected: the
     * agent refused to run, and the only clue was a chip reading "choose a
     * model" on a screen you had just left. Returns undefined when nothing
     * could be listed - a wrong key, or a local runner that is not started -
     * and in that case Setup stays put, which is where the problem is.
     */
    private async autoPickModel(provider: string): Promise<string | undefined> {
        let models: ModelOption[];
        try {
            models = await listModels(
                provider, await this.keys.get(provider), ollamaUrl(), lmStudioUrl());
        } catch {
            return undefined;
        }
        const definition = PROVIDERS.find((p) => p.id === provider);
        // Only where free and paid sit in one list. Where everything is free,
        // or nothing is, the flag says nothing and filtering on it would
        // discard the whole catalogue.
        const preferred = definition?.free_models === 'some'
            ? models.filter((m) => m.free)
            : models;
        const pick = (preferred[0] || models[0])?.id;
        if (!pick) return undefined;
        await vscode.workspace.getConfiguration('smaran')
            .update('model', pick, vscode.ConfigurationTarget.Global);
        return pick;
    }

    /**
     * What the MCP servers are doing, for the Setup screen.
     *
     * Connecting here rather than only before a run means the screen shows
     * the truth as soon as you look at it - including a server that will not
     * start, which is the thing worth knowing before asking a question that
     * depends on it.
     */
    private async mcpReport(): Promise<
        { name: string; target: string; connected: boolean; tools: string[]; problem?: string }[]
    > {
        const configured = mcpServers();
        if (!configured.length) return [];
        try {
            await this.mcp.use(configured);
        } catch {
            // A failure to connect is already recorded per server.
        }
        return this.mcp.report();
    }

    private async sendModels(provider: string): Promise<void> {
        this.post({ type: 'models', provider, loading: true, models: [] });
        try {
            const models = await listModels(
                provider, await this.keys.get(provider), ollamaUrl(), lmStudioUrl());
            this.post({ type: 'models', provider, loading: false, models });
        } catch (error) {
            // The local runners fail by not being started, which is not the
            // same problem as a bad key and should not read like one. Neither
            // message names a model to install: whichever one you already have
            // will appear in this list, and pushing a particular one is not
            // this extension's business.
            const notRunning = (where: string, url: string) =>
                `${where} is not answering at ${url}. Start it, and any model you have there `
                + 'will appear here.';

            this.post({
                type: 'models', provider, loading: false, models: [],
                error: provider === '' ? notRunning('Ollama', ollamaUrl())
                    : provider === 'lmstudio' ? notRunning('LM Studio', lmStudioUrl())
                    : (error as Error).message,
            });
        }
    }

    // ── attachments ───────────────────────────────────────────────────────

    private async attach(): Promise<void> {
        const folder = this.folder();
        const picked = await vscode.window.showOpenDialog({
            canSelectMany: true,
            openLabel: 'Attach',
            defaultUri: folder ? vscode.Uri.file(folder) : undefined,
        });
        if (!picked?.length) {
            return;
        }
        for (const uri of picked) {
            const shown = folder ? path.relative(folder, uri.fsPath).split(path.sep).join('/') : uri.fsPath;
            const mime = IMAGE_TYPES[path.extname(uri.fsPath).toLowerCase()];
            try {
                const bytes = Buffer.from(await vscode.workspace.fs.readFile(uri));
                this.attachments = this.attachments.filter((a) => a.path !== shown);
                if (mime) {
                    // A picture read as UTF-8 is a page of replacement
                    // characters, which is what used to be sent.
                    this.attachments.push({
                        path: shown, text: '', truncated: false,
                        image: bytes.toString('base64'), mime,
                    });
                } else if (isOfficeFile(path.extname(uri.fsPath))) {
                    /* A .docx read as UTF-8 is a page of binary, and that is
                       what used to be attached. These are zips of XML; the
                       words are pulled out of the parts that hold them. */
                    const words = officeText(path.extname(uri.fsPath), bytes);
                    if (!words) {
                        void vscode.window.showWarningMessage(
                            `${shown} has no readable text in it.`);
                        continue;
                    }
                    this.attachments.push({
                        path: shown,
                        text: `[text extracted from ${shown}; layout, tables and images `
                            + `are not preserved]

${words.slice(0, ATTACH_LIMIT)}`,
                        truncated: words.length > ATTACH_LIMIT,
                    });
                } else {
                    const raw = bytes.toString('utf8');
                    this.attachments.push({
                        path: shown,
                        text: raw.slice(0, ATTACH_LIMIT),
                        truncated: raw.length > ATTACH_LIMIT,
                    });
                }
            } catch {
                void vscode.window.showWarningMessage(`${shown} could not be read.`);
            }
        }
        this.sendAttachments();
    }

    /** What is attached, in a shape the panel can show rather than just name. */
    private sendAttachments(): void {
        this.post({
            type: 'attachments',
            files: this.attachments.map((a) => a.path),
            items: this.attachments.map((a) => ({
                path: a.path,
                kind: a.image ? 'image' : 'text',
                // Small enough to sit in a chip; it is the same bytes the model
                // will be given, so the preview cannot disagree with what is sent.
                preview: a.image ? `data:${a.mime};base64,${a.image}` : undefined,
                bytes: a.image ? Math.round((a.image.length * 3) / 4) : a.text.length,
                truncated: a.truncated,
            })),
        });
    }

    /**
     * The task, with anything attached put in front of it.
     *
     * Files inside the project are named rather than pasted - the agent can
     * read those itself, and pasting them twice wastes the context it needs.
     * A file from outside cannot be read by any tool, so its contents are the
     * only way it can be seen at all.
     */
    private compose(task: string): string {
        if (!this.attachments.length) {
            return task;
        }
        const inside: string[] = [];
        const pasted: string[] = [];
        for (const file of this.attachments) {
            if (file.path.startsWith('..') || path.isAbsolute(file.path)) {
                pasted.push(
                    `--- ${file.path}${file.truncated ? ' (first part only)' : ''} ---\n${file.text}`);
            } else {
                inside.push(file.path);
            }
        }
        const parts: string[] = [];
        if (inside.length) {
            parts.push(`These files are the ones I mean: ${inside.join(', ')}. Read them before you start.`);
        }
        if (pasted.length) {
            parts.push(`Attached, from outside the project:\n\n${pasted.join('\n\n')}`);
        }
        parts.push(task);
        return parts.join('\n\n');
    }

    // ── running ───────────────────────────────────────────────────────────

    private record(entry: Entry): void {
        if (entry.kind === 'skip') {
            return;
        }
        this.post({ type: 'entry', entry });
        /* Shown, not kept. "thinking" is replaced by whatever the model says,
           so writing it to the transcript would fill a reopened conversation
           with a row per step saying it was about to do something. */
        if (entry.kind === 'thinking') {
            return;
        }
        if (!this.session) {
            this.session = this.sessions.create(entry.kind === 'you' ? entry.body || '' : 'Untitled');
        }
        /* The step list is one thing that changes, not a series of things.
           Appending each update would leave a reopened conversation holding
           six copies of the same five steps, in six states of doneness. */
        if (entry.kind === 'steps') {
            const at = this.session.entries.map((e) => e.kind).lastIndexOf('steps');
            if (at >= 0) {
                this.session.entries[at] = entry;
            } else {
                this.session.entries.push(entry);
            }
        } else {
            this.session.entries.push(entry);
        }
        void this.sessions.save(this.session, this.syncConfig());
    }

    private async start(task: string, swarm = false): Promise<void> {
        if (!task.trim()) {
            return;
        }
        /* Dropped without a word, a second message looked like the extension
           ignoring the person - and if the panel had been moved or reopened
           mid-run, there was no Stop button on screen to explain it. */
        if (this.busy) {
            this.post({ type: 'started' });
            this.record({
                kind: 'note',
                title: 'Still working on the previous request',
                body: 'This message was not sent. Wait for it to finish, or press Stop and send again.',
            });
            return;
        }
        // No folder yet: ask for one right here instead of sending the person
        // off to File > Open Folder and back.
        if (!this.folder() && !(await this.pickFolder())) {
            this.record({
                kind: 'error', title: 'No folder chosen',
                body: 'The agent works inside a project. Click the folder name at the top of this panel to choose one.',
            });
            return;
        }

        const choice = await resolveChoice(this.keys);
        if (choice.problem) {
            this.post({ type: 'needsSetup', reason: choice.problem });
            return;
        }

        // Plan mode explores the real code and reports; the other three go
        // straight to work and differ in what they do without asking. A
        // separate "write a plan first" step on top of that would be a second
        // thing called planning, which is one too many.
        await this.execute(task, swarm);
    }

    private async execute(task: string, swarm = false): Promise<void> {
        const folder = this.folder();
        if (!folder || this.busy) {
            return;
        }
        const choice = await resolveChoice(this.keys);
        if (choice.problem) {
            this.post({ type: 'needsSetup', reason: choice.problem });
            return;
        }

        this.busy = true;
        this.answering = choice.model;
        this.stopRequested = false;
        const policy = this.policy();
        this.post({ type: 'started' });
        const runJob = jobs.startJob(swarm ? 'agent' : 'run', `${swarm ? 'Swarm: ' : 'Agent: '}${task.replace(/\s+/g, ' ').slice(0, 140)}`, () => {
            this.stopRequested = true;
            this.pendingApproval?.(false);
            this.pendingApproval = undefined;
        });

        const history: Message[] = this.session?.history || [];
        const did: string[] = [];
        let stoppedBecause = '';
        let remembered = false;
        let composed = this.compose(task);
        try {
            /* Connect before the first step, so the tools are in the prompt
               rather than discovered halfway through. A server that will not
               start is not fatal: its tools are absent and the panel says
               why, which beats an agent quietly missing half its abilities. */
            /* The mode is not announced in the transcript.
               It was, on the reasoning that a mode which never interrupts
               looks like one that does nothing. But it is the same sentence
               above every run, about a setting that is already on a chip two
               inches away, and repeated between question and answer it became
               noise sitting where the reply should be. The chip says it. */

            /* A picture needs a model with eyes.
             *
             * Sending one to a model without them produced "openrouter refused
             * the request (HTTP 404). No endpoints found that support image
             * input" - true, and no use to anybody. The provider knows which
             * of its models can see, so it is asked.
             *
             * The swap used to be announced in the transcript. It is not any
             * more - it landed between the question and the answer, which is
             * where the answer should be. It is not hidden either: the chip
             * shows the model that is actually answering, which is the thing
             * the sentence was for. */
            const pictures = this.attachments.filter((a) => a.image && a.mime);
            if (pictures.length) {
                const current = (await listModels(
                    choice.provider, await this.keys.get(choice.provider),
                    ollamaUrl(), lmStudioUrl(),
                ).catch(() => [] as ModelOption[])).find((m) => m.id === choice.model);

                // Only swap when the provider has actually said it cannot see.
                // Where nothing is said, the model is tried and the provider
                // gets to answer for itself.
                if (current && current.vision === false) {
                    const seeing = await firstVisionModel(
                        choice.provider, await this.keys.get(choice.provider),
                        ollamaUrl(), lmStudioUrl(),
                    );
                    if (seeing) {
                        choice.model = seeing;
                        this.answering = seeing;
                        // What is answering, on the chip, while it answers.
                        this.post({ type: 'usingModel', model: seeing, provider: choice.provider });
                    } else {
                        this.record({
                            kind: 'note',
                            title: `${choice.provider || 'This provider'} has no model that reads pictures`,
                            body: 'The screenshot is attached and will be sent; the model will '
                                + 'say for itself whether it can see it.',
                        });
                    }
                }
            }

            await this.mcp.use(mcpServers());
            const report = this.mcp.report();
            const broken = report.filter((r) => !r.connected);
            if (broken.length) {
                this.record({
                    kind: 'note',
                    title: `${broken.length} MCP server${broken.length === 1 ? '' : 's'} did not start`,
                    body: broken.map((r) => r.problem || r.name).join('\n'),
                });
            }

            if (swarm) {
                composed = await this.runSwarm(task, folder, choice, policy);
                if (this.stopRequested) throw new Error('the person pressed Stop');
            }

            for await (const event of run(
                composed, folder, history, choice, () => this.stopRequested,
                policy, (call, because) => this.ask(call, because), this.mcp,
                this.attachments
                    .filter((a) => a.image && a.mime)
                    .map((a) => ({ data: a.image as string, mime: a.mime as string })),
                false,
                { autonomy: this.autonomy, dualModel: this.autonomy === 'factory', takeSteering: () => this.steeringQueue.splice(0) },
            )) {
                this.record(this.asEntry(event, folder));
                // Through the app, the model is picked per request: the chip
                // says which one actually answered, not "auto".
                if (choice.provider === 'smaran' && agentModels.lastAnsweredBy && event.type !== 'thinking') {
                    this.post({ type: 'usingModel', model: agentModels.lastAnsweredBy, provider: 'SMARAN.AI app' });
                }
                if (event.type === 'tool_call') {
                    const target = String(event.args.path ?? event.args.command ?? event.args.url ?? '');
                    did.push(`${event.name}${target ? ` ${target.slice(0, 120)}` : ''}`);
                } else if (event.type === 'tool_result') {
                    if (event.name.includes('browser') || event.name === 'preview') {
                        void this.sendBrowserState();
                    }
                } else if (event.type === 'error') {
                    stoppedBecause = event.message;
                } else if (event.type === 'done' && this.session) {
                    // Kept so a follow-up - "now add a test for that" - knows
                    // what was already done rather than starting from nothing.
                    this.session.history.push({ role: 'user', content: composed });
                    this.session.history.push({ role: 'assistant', content: event.text });
                    remembered = true;
                    await this.sessions.save(this.session, this.syncConfig());
                }
            }
            if (this.stopRequested) {
                stoppedBecause = stoppedBecause || 'the person pressed Stop';
                this.record({ kind: 'note', title: 'Stopped. What it had already done is done.' });
            }
        } catch (error) {
            stoppedBecause = (error as Error).message;
            this.record({ kind: 'error', title: 'Stopped', body: (error as Error).message });
        } finally {
            /* A run that did not finish is remembered too. Only finished runs
               were kept, so after "The model returned unusable tool calls",
               "continue" reached a model that had never heard of the task and
               asked what to work on. Claude Code and Codex carry on; so does
               this - the task, what was done, and why it stopped. */
            if (!remembered && this.session) {
                this.session.history.push({ role: 'user', content: composed });
                this.session.history.push({
                    role: 'assistant',
                    content: `(Not finished${stoppedBecause ? ` - stopped because: ${stoppedBecause.slice(0, 300)}` : ''}.`
                        + `${did.length ? ` Done so far: ${did.slice(-25).join('; ')}.` : ' Nothing was done yet.'}`
                        + ' If asked to continue, carry on with this task from where it stopped.)',
                });
                void this.sessions.save(this.session, this.syncConfig());
            }
            this.busy = false;
            this.steeringQueue = [];
            this.pendingApproval = undefined;
            this.attachments = [];
            jobs.endJob(runJob, this.stopRequested ? 'stopped' : stoppedBecause ? 'failed' : 'done');
            this.post({ type: 'attachments', files: [] });
            this.post({ type: 'finished' });
            void this.afterRun();
        }
    }

    /** The meter after a run, and Compact by itself when the window is tight. */
    private async afterRun(): Promise<void> {
        try {
            const report = await this.contextReport();
            if (report.shouldCompact && report.auto && this.session && this.session.history.length > 4) {
                this.record({ kind: 'note', title: `Context was ${report.percent}% full, so older turns were summarised (auto-compact at ${report.compactAt}%).` });
                await this.handleCompactSession();
                await this.sendContext();
                return;
            }
            this.post({ type: 'context', ...report });
        } catch { /* the meter is a nicety; a failure to measure must not surface as an error */ }
    }

    /** /swarm: plan, run the parts side by side, and return the checking task. */
    private async runSwarm(task: string, folder: string, choice: Choice, policy: Policy): Promise<string> {
        this.record({ kind: 'note', title: 'Swarm: splitting the request into parts for parallel agents…' });
        const parts = await swarm.plan(task, (m, c) => agentModels.complete(m, c), choice, listProject(folder));
        const agents: swarm.SwarmAgent[] = parts.map((p, i) => ({ ...p, id: i + 1, state: 'todo', now: '' }));
        const show = () => this.record({ kind: 'steps', steps: swarm.rows(agents) });
        this.record({
            kind: 'note',
            title: agents.length > 1 ? `Swarm: ${agents.length} agents working at the same time` : 'Swarm: this request does not split into separate files, so one agent works on it',
            body: agents.map((a) => `Agent ${a.id} · ${a.title}${a.files.length ? ` (${a.files.join(', ')})` : ''}`).join('\n'),
        });
        show();
        const approve = swarm.oneAtATime((call: ToolCall, because?: string) => this.ask(call, because));
        let shown = 0;
        const refresh = () => {
            // At most a few redraws a second: four agents each reporting every
            // step would otherwise flood the panel.
            const now = Date.now();
            if (now - shown > 400) { shown = now; show(); }
        };
        await Promise.all(agents.map(async (agent) => {
            agent.state = 'doing';
            const events: AgentEvent[] = [];
            try {
                for await (const event of run(
                    swarm.agentTask(agent, task, agents.filter((o) => o !== agent)),
                    folder, [], choice, () => this.stopRequested, { ...policy }, approve, this.mcp,
                    undefined, true, { maxSteps: swarm.AGENT_STEPS },
                )) {
                    events.push(event);
                    if (event.type === 'error') agent.failed = event.message;
                    const line = swarm.describe(event);
                    if (line) { agent.now = line; refresh(); }
                }
            } catch (error) {
                agent.failed = (error as Error).message;
            }
            agent.summary = summarise(events, agent.task);
            agent.state = 'done';
            show();
            this.record({
                kind: agent.failed ? 'error' : 'note',
                title: `Agent ${agent.id} · ${agent.title} ${agent.failed ? 'stopped' : 'finished'}`,
                body: agent.summary.slice(0, 1500),
            });
        }));
        show();
        this.record({ kind: 'note', title: 'Swarm: all agents finished. Checking the whole result now.' });
        return swarm.verifyTask(task, agents);
    }

    /** One event, in the words the panel shows and the history keeps. */
    /** The model this run is waiting on, named in the status strip. */
    private answering = '';

    private asEntry(event: AgentEvent, folder: string): Entry {
        switch (event.type) {
            case 'workspace':
                /* The folder is in the header, above this list, at all times.
                   Repeating it into the transcript once per run put the same
                   path between every question and its answer. */
                return { kind: 'skip' };

            case 'thinking':
                // Something on screen for the part of a run that is just
                // waiting. On a slow free model this is most of it.
                // Which model, and which step: "Thinking…" for five minutes
                // on a slow model read as the extension doing nothing.
                return {
                    kind: 'thinking',
                    title: `Waiting for ${String(this.answering || 'the model').split('/').pop()} · step ${event.step}`,
                };

            case 'note':
                /* The diff of an edit about to be made. The result of the
                   same edit carries the same diff a moment later, so the
                   transcript showed every change twice - once squashed into a
                   heading. The confirm card shows it when a person is asked. */
                if (event.text.startsWith('Proposed edit:')) return { kind: 'skip' };
                return { kind: 'note', title: event.text };

            case 'message':
                // An empty one was drawn as an empty box - a question asked,
                // a box, and nothing in it. The parser refuses empty replies
                // now; this is the belt to that pair of braces.
                return event.text.trim()
                    ? { kind: 'says', body: event.text }
                    : { kind: 'skip' };

            case 'tool_call': {
                const args = Object.entries(event.args).map(([key, value]) => {
                    const text = String(value ?? '');
                    // A whole file in an argument would bury the panel; its
                    // size says as much as the text would.
                    return key === 'content'
                        ? `${key}: ${text.split('\n').length} lines`
                        : `${key}: ${text.length > 300 ? `${text.slice(0, 300)}…` : text}`;
                });
                /* The name and what it was given, on one line.

                   This was a heading like "Step 1 - LIST_FILES" with
                   "path: ." underneath, inside a bordered card: four lines
                   of panel for one word of information. A run of twenty
                   steps was twenty cards down the sidebar, and the report
                   was that it is unreadable and looks like nothing else
                   that does this job. Nothing else does - an action is a
                   line.

                   The step number goes as well. It counts requests to the
                   model, which nobody is following; the list the agent
                   publishes with the todo tool is the progress that means
                   something. */
                const shown = args.join(', ');
                // What it acted on, for the one-line "Read server.js" row.
                const a = event.args as Record<string, unknown>;
                const target = String(a.path ?? a.command ?? a.pattern ?? a.query ?? a.url ?? a.keys ?? a.into ?? a.text ?? a.args ?? '');
                return {
                    kind: 'tool',
                    title: event.name,
                    body: shown.length > 140 ? `${shown.slice(0, 140)}…` : shown,
                    tool: { name: event.name, target: target.length > 200 ? `${target.slice(0, 200)}…` : target },
                };
            }

            case 'tool_result':
                /* The step list has already been drawn as a checklist. Its
                   text result would be the same list again, immediately
                   underneath itself. */
                return event.name === 'todo'
                    ? { kind: 'skip' }
                    : { kind: 'result', body: event.result };

            case 'todo':
                return { kind: 'steps', steps: event.items };

            case 'refused':
                return { kind: 'note', title: `${event.name} was not run`, body: event.because };

            case 'done':
                // Only worth saying when something was done. A card after
                // every reply announcing that nothing happened is noise, and
                // after "Hi" it is faintly absurd.
                return event.toolsUsed.length
                    ? {
                        kind: 'done',
                        title: `Finished in ${event.steps} steps`,
                        body: `Tools that ran: ${event.toolsUsed.join(', ')}`,
                    }
                    : { kind: 'skip' };

            case 'error':
                return { kind: 'error', title: 'Stopped', body: event.message };
        }
        return { kind: 'note', title: String(folder) };
    }

    private async handleListMentions(): Promise<void> {
        const items: { kind: 'file' | 'rule' | 'mcp'; label: string; detail: string; value: string }[] = [];
        const root = this.folder();
        if (root && fs.existsSync(root)) {
            for (const rel of ['.smaran/instructions.md', 'AGENTS.md', 'CLAUDE.md']) {
                const candidate = path.join(root, rel);
                try {
                    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                        items.push({ kind: 'rule', label: rel, detail: 'Instructions', value: rel });
                    }
                } catch { /* ignore unreadable instruction files */ }
            }
            const ignored = new Set(['.git', 'node_modules', 'out', 'dist', 'build', '.venv', '__pycache__', '.next']);
            const queue: string[] = [root];
            let count = 0;
            while (queue.length && count < 400) {
                const dir = queue.shift() as string;
                let entries: fs.Dirent[];
                try {
                    entries = fs.readdirSync(dir, { withFileTypes: true });
                } catch {
                    continue;
                }
                entries.sort((a, b) => a.name.localeCompare(b.name));
                for (const entry of entries) {
                    if (count >= 400) break;
                    if (ignored.has(entry.name)) continue;
                    const full = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        queue.push(full);
                    } else if (entry.isFile()) {
                        const relPosix = path.relative(root, full).replace(/\\/g, '/');
                        if (!relPosix || relPosix.startsWith('..')) continue;
                        items.push({ kind: 'file', label: relPosix, detail: 'File', value: relPosix });
                        count += 1;
                    }
                }
            }
        }
        for (const s of mcpServers()) {
            items.push({ kind: 'mcp', label: s.name, detail: 'MCP Server', value: s.name });
        }
        this.post({ type: 'mentionsList', items });
    }

    private async handleAttachWorkspaceFile(relPath: string): Promise<void> {
        const root = this.folder();
        const trimmed = relPath.trim();
        if (!root || !trimmed) return;
        const base = path.resolve(root);
        const full = path.resolve(base, trimmed);
        if (full === base || !full.startsWith(base + path.sep)) {
            this.post({ type: 'errorNotice', message: `Refused path outside project folder: ${trimmed}` });
            return;
        }
        try {
            if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
            const shown = path.relative(base, full).replace(/\\/g, '/');
            if (this.attachments.some((a) => a.path === shown)) {
                this.sendAttachments();
                return;
            }
            const bytes = fs.readFileSync(full);
            const ext = path.extname(full).toLowerCase();
            const mime = IMAGE_TYPES[ext];
            if (mime) {
                this.attachments.push({ path: shown, text: '', truncated: false, image: bytes.toString('base64'), mime });
            } else if (isOfficeFile(ext)) {
                const words = officeText(ext, bytes);
                if (!words) {
                    this.post({ type: 'errorNotice', message: `${shown} has no readable text.` });
                    return;
                }
                this.attachments.push({
                    path: shown,
                    text: `[text extracted from ${shown}; layout, tables and images are not preserved]\n\n${words.slice(0, ATTACH_LIMIT)}`,
                    truncated: words.length > ATTACH_LIMIT,
                });
            } else {
                const raw = bytes.toString('utf8');
                this.attachments.push({ path: shown, text: raw.slice(0, ATTACH_LIMIT), truncated: raw.length > ATTACH_LIMIT });
            }
            this.sendAttachments();
        } catch {
            this.post({ type: 'errorNotice', message: `${trimmed} could not be attached.` });
        }
    }

    private async handleLearnRule(rawRule: string): Promise<void> {
        const rule = rawRule.trim();
        if (!rule) {
            this.post({ type: 'errorNotice', message: 'Provide a rule after /learn, e.g. /learn always run tests after edits' });
            return;
        }
        const root = this.folder();
        if (!root) {
            this.record({ kind: 'note', title: 'Open a project folder before saving a /learn rule.' });
            return;
        }
        const dir = path.join(root, '.smaran');
        const target = path.join(dir, 'instructions.md');
        fs.mkdirSync(dir, { recursive: true });
        const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '# SMARAN Instructions\n';
        const sep = existing && !existing.endsWith('\n') ? '\n' : '';
        fs.writeFileSync(target, `${existing}${sep}- ${rule}\n`, 'utf8');
        this.record({ kind: 'note', title: 'Saved rule to .smaran/instructions.md', body: rule });
        this.post({ type: 'learnDone', rule });
    }

    private async handleCompactSession(): Promise<void> {
        if (!this.session || !this.session.entries.length) {
            this.record({ kind: 'note', title: 'Nothing in this conversation to compact yet.' });
            return;
        }
        const lines = this.session.entries.map((e) => {
            const head = e.title || e.kind;
            const detail = e.body ? ` — ${String(e.body).replace(/\s+/g, ' ').slice(0, 140)}` : '';
            return `• ${head}${detail}`;
        });
        const summary = lines.join('\n').slice(0, 2400);
        this.session.entries = [{ kind: 'note', title: 'Compacted conversation context', body: summary }];
        if (this.session.history.length > 4) {
            const recent = this.session.history.slice(-4);
            this.session.history = [
                { role: 'user', content: `Prior compacted summary:\n${summary}` },
                { role: 'assistant', content: 'Understood. Continuing with the compacted context.' },
                ...recent,
            ];
        }
        await this.sessions.save(this.session, this.syncConfig());
        this.post({ type: 'restore', entries: this.session.entries });
    }

    private async handleEnhanceText(raw: string): Promise<void> {
        const text = raw.trim();
        if (!text) return;
        const rewrite: Message[] = [
            { role: 'system', content: 'Rewrite the coding request to be clear, concrete, and actionable. Return ONLY the rewritten prompt with no commentary.' },
            { role: 'user', content: text },
        ];
        const problems: string[] = [];
        let improved = '';
        /* The app's Enhance first, then the model chosen here, then a model in
           Ollama. Every failure used to be swallowed and the draft put back
           unchanged under "Prompt enhanced" - with the SMARAN.AI app closed,
           Enhance did nothing and said it had worked (2026-12-11). */
        try {
            improved = (await team.enhance(text)) || '';
        } catch (error) {
            problems.push(/fetch failed|ECONNREFUSED|abort/i.test(String((error as Error)?.message))
                ? 'the SMARAN.AI app is not running' : String((error as Error)?.message || error));
        }
        let choice: Awaited<ReturnType<typeof resolveChoice>> | undefined;
        if (!improved.trim() || improved.trim() === text) {
            try {
                choice = await resolveChoice(this.keys);
                if (!choice.problem && choice.provider !== 'smaran') {
                    improved = (await agentModels.complete(rewrite, choice)).trim();
                }
            } catch (error) {
                problems.push(String((error as Error)?.message || error).slice(0, 160));
            }
        }
        if (!improved.trim() || improved.trim() === text) {
            try {
                const url = ollamaUrl();
                const local = await agentModels.firstInstalledOllamaModel(url);
                if (local) {
                    improved = (await agentModels.complete(rewrite, {
                        provider: '', model: local, apiKey: '', ollamaUrl: url, lmStudioUrl: lmStudioUrl(),
                    })).trim();
                }
            } catch (error) {
                problems.push(String((error as Error)?.message || error).slice(0, 160));
            }
        }
        if (improved.trim() && improved.trim() !== text) {
            this.post({ type: 'enhancedText', text: improved.trim() });
            return;
        }
        const why = problems.length ? problems.join('; ') : 'no model answered';
        this.post({ type: 'errorNotice', message: `Enhance could not run: ${why}. Open the SMARAN.AI app, or pick a model in Setup.` });
    }

    // ── the page ──────────────────────────────────────────────────────────

    private html(webview: vscode.Webview): string {
        const asset = (name: string) =>
            webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', name));
        const nonce = Math.random().toString(36).slice(2);
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<!-- data: is on img-src for the attachment thumbnails. A pasted screenshot is
     held as base64 and shown as a data URL; without it the policy blocked the
     thumbnail and the chip drew a broken-image box beside "29 KB image".
     Everything else stays shut. -->
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link href="${asset('panel.css')}" rel="stylesheet">
<link href="${asset('glass.css')}" rel="stylesheet">
</head>
<body>
  <!-- Three fixed layers behind everything: a slow colour wash, a perspective
       grid, and a scanline. All CSS, no canvas and no timers - a panel that
       sits open all day should not be spending a core on its own wallpaper. -->
  <div class="fx fx-wash" aria-hidden="true"></div>
  <div class="fx fx-grid" aria-hidden="true"></div>
  <div class="fx fx-scan" aria-hidden="true"></div>

  <header>
    <!-- The real mark. This was a gradient square standing in for a logo
         that has been in this folder the whole time. -->
    <img class="brand" src="${asset('smaran-logo.png')}" alt="SMARAN.AI">
    <button id="folder" type="button" class="folder-pick" title="Click to choose the folder the agent works in">—</button>
    <span class="spacer"></span>
    <button id="ctxMeter" class="icon ctx-meter" type="button" data-pop-trigger title="Context used">
      <svg class="ctx-ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="ctx-track" cx="18" cy="18" r="15.5"/><circle class="ctx-fill" cx="18" cy="18" r="15.5" pathLength="100"/></svg>
      <span id="ctxPct" class="ctx-pct">0%</span>
    </button>
    <button id="panesBtn" class="icon panes-btn" type="button" data-pop-trigger title="Changes, files, terminal, side chat, background tasks, environment">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>
    </button>
    <button id="tabBrowser" class="icon" title="In-Built Browser & Live Preview">Browser</button>
    <button id="tabHistory" class="icon" title="Past conversations">History</button>
    <button id="tabSetup" class="icon" title="Model and keys">Setup</button>
    <button id="newSession" class="icon" title="Start a new conversation">New</button>
  </header>
  <!-- Shown only while a run is in flight, so "is it doing anything" never
       has to be answered by watching for new text to appear. -->
  <div id="beam" class="beam" hidden aria-hidden="true"></div>

  <!-- What it is doing, right now, pinned.
       The transcript scrolls; this does not. A run that reads twenty files
       pushes its own progress off the screen, and then the only way to know
       whether anything is happening is to watch for new text - which is the
       thing people said was missing. -->
  <div id="status" class="status" hidden>
    <span class="status-dot" aria-hidden="true"></span>
    <span id="statusText">Working…</span>
    <span id="statusTime" class="status-time"></span>
  </div>

  <!-- What fills the panel before anything has been said.

       This was an empty rectangle, and the report was that the panel is
       boring and that people could not tell what it does. Both are the
       same complaint: nothing on screen said what this is for. A blank
       page asks somebody to guess the shape of a tool they have not used.

       So: what it can do, in four lines, and four tasks that fill the box
       when clicked. Examples that can be run beat a paragraph explaining
       that examples exist. It is removed the moment anything real is
       added to the log. -->
  <main id="log" class="screen">
    <div id="welcome" class="welcome">
      <div class="welcome-hero">
        <div class="welcome-badge">
          <span class="welcome-badge-dot" aria-hidden="true"></span>
          <span>SMARAN.AI CODEX &middot; NEURAL ENGINE</span>
        </div>
        <h2 class="welcome-title">Autonomous Coding Agent</h2>
        <p class="welcome-lead">Reads your workspace, edits files, runs commands, and verifies results in real time.</p>
        <button id="welcomeTyper" class="welcome-typer-pill" type="button" title="Click to load this task into the composer">
          <span class="welcome-typer-ico" aria-hidden="true">&#10024;</span>
          <span id="welcomeTyperText">Map codebase symbols &amp; explain architecture</span>
          <span class="lg-caret" aria-hidden="true"></span>
        </button>
      </div>
      <div class="welcome-caps">
        <div class="cap-card">
          <span class="cap-ico" aria-hidden="true">&#128269;</span>
          <div><strong>Deep Context</strong><span>Maps files, symbols &amp; dependencies</span></div>
        </div>
        <div class="cap-card">
          <span class="cap-ico" aria-hidden="true">&#9889;</span>
          <div><strong>Real Execution</strong><span>Edits code &amp; runs terminal checks</span></div>
        </div>
        <div class="cap-card">
          <span class="cap-ico" aria-hidden="true">&#127760;</span>
          <div><strong>Live Browser</strong><span>Previews apps &amp; reads console errors</span></div>
        </div>
        <div class="cap-card">
          <span class="cap-ico" aria-hidden="true">&#9989;</span>
          <div><strong>Verified Steps</strong><span>Plans first &amp; tracks every action</span></div>
        </div>
      </div>
      <p class="welcome-try">Quick Launch</p>
      <div class="welcome-examples">
        <button class="try" type="button">Explain what this project does and how it is laid out</button>
        <button class="try" type="button">Find the bug causing the most recent failure and fix it</button>
        <button class="try" type="button">Add a README with real setup and run instructions</button>
        <button class="try" type="button">Start the dev server, open it in a browser and fix what it reports</button>
      </div>
    </div>
  </main>
  <section id="history" class="screen" hidden></section>
  <section id="setup" class="screen" hidden></section>
  <section id="browserView" class="screen" hidden></section>
  <section id="pane-changes" class="screen pane-screen" hidden></section>
  <section id="pane-files" class="screen pane-screen" hidden></section>
  <section id="pane-terminal" class="screen pane-screen" hidden></section>
  <section id="pane-side" class="screen pane-screen" hidden></section>
  <section id="pane-tasks" class="screen pane-screen" hidden></section>
  <section id="pane-environment" class="screen pane-screen" hidden></section>
  <div id="ctxPop" class="glass-pop ctx-pop" role="dialog" aria-label="Context used" hidden></div>
  <div id="panesMenu" class="glass-pop panes-menu" role="menu" aria-label="Panes" hidden></div>

  <footer id="composer">
    <div id="composerCapsule" class="composer-capsule">
      <div id="attachments" class="chips"></div>
      <textarea id="task" rows="2"
        placeholder="Ask anything, @ to mention, / for actions"></textarea>
      <div class="row composer-bar">
        <div class="composer-left">
          <button id="attach" class="ghost sm-circle-btn" type="button" title="Add mentions, actions, or files (+)">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <button id="modelChip" class="ghost model agy-model-pill" type="button" title="Provider and model">
            <span class="agy-model-prefix">Orchestrator</span>
            <span id="modelName" class="agy-model-name">no model</span>
            <span class="agy-model-caret" aria-hidden="true">⌄</span>
          </button>
          <button id="autonomyChip" class="ghost mode agy-subpill" type="button" title="Toggle Standard (60 steps) vs Software Factory (120 steps + QA)">Standard</button>
        </div>
        <div class="composer-right">
          <button id="enhanceBtn" class="ghost sm-circle-btn agy-enhance-btn" type="button" title="Enhance prompt (/enhance)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
          </button>
          <button id="modeChip" class="ghost mode agy-perm-pill" type="button" title="Local Permissions">
            <svg class="agy-perm-shield" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            <span id="modeLabel" class="agy-perm-label">Auto</span>
            <span class="agy-perm-caret" aria-hidden="true">⌄</span>
          </button>
          <button id="steer" class="ghost agy-steer-pill" type="button" hidden title="Send live instruction to the running agent">Steer</button>
          <span class="agy-icon-wrap" title="Stop agent">
            <button id="stop" class="ghost sm-circle-btn agy-stop-btn" type="button" hidden>Stop</button>
            <span class="agy-stop-square" aria-hidden="true"></span>
          </span>
          <span class="agy-icon-wrap" title="Send (Enter / Ctrl+Enter)">
            <button id="send" class="sm-circle-btn agy-send-btn" type="button" title="Send (Enter / Ctrl+Enter)">Send</button>
            <svg class="agy-btn-overlay agy-send-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
          </span>
        </div>
      </div>
    </div>
    <div id="modeMenu" class="menu agy-popover" hidden></div>
  </footer>
<script nonce="${nonce}" src="${asset('panel.js')}"></script>
<script nonce="${nonce}" src="${asset('panes.js')}"></script>
</body>
</html>`;
    }
}


/** Up to 200 project paths for the swarm planner, skipping what is never source. */
function listProject(root: string): string[] {
    const skip = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '__pycache__', '.venv', 'venv']);
    const found: string[] = [];
    const walk = (dir: string, depth: number) => {
        if (found.length >= 200 || depth > 4) return;
        let names: fs.Dirent[] = [];
        try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of names) {
            if (found.length >= 200) return;
            if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!skip.has(entry.name)) walk(full, depth + 1);
            } else {
                found.push(path.relative(root, full).replace(/\\/g, '/'));
            }
        }
    };
    walk(root, 0);
    return found;
}
