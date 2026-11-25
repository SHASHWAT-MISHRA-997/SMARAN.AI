/**
 * SMARAN.AI Codex.
 *
 * The editor-menu commands are not a second engine. Each one writes a sentence
 * and hands it to the same agent the panel uses, so "write tests for this
 * file" reads the file, writes the tests, runs them and fixes what fails -
 * rather than printing a suggestion the previous version left you to apply
 * yourself.
 */

import * as team from './team';
import * as vscode from 'vscode';

import { APPROVALS, REACHES } from './agent/modes';
import { AgentPanel } from './agentPanel';
import { SessionStore } from './sessions';
import { Keys } from './settings';
import { setPreviewOpener, stopPreview } from './agent/preview';

export function activate(context: vscode.ExtensionContext): void {
    // Live preview: VS Code's Simple Browser, beside the editor, without
    // taking focus from the code. Older VS Code only has simpleBrowser.show.
    //
    // simpleBrowser.api.open with viewColumn Beside was ignored in a real
    // VS Code 1.138 run - the preview landed on top of the code. Moving to
    // the group on the right first (created if there is none), opening it
    // there, and handing focus back to the code works in every version.
    setPreviewOpener(async (url) => {
        await vscode.commands.executeCommand('workbench.action.focusSecondEditorGroup');
        await vscode.commands.executeCommand('simpleBrowser.show', url);
        await vscode.commands.executeCommand('workbench.action.focusFirstEditorGroup');
    });
    context.subscriptions.push({ dispose: () => { setPreviewOpener(undefined); void stopPreview(); } });

    const keys = new Keys(context.secrets);
    // Keys typed into settings.json by earlier versions are moved into the
    // keychain the first time this runs, and the setting is emptied.
    void keys.migrate().then((moved) => {
        if (moved.length) {
            void vscode.window.showInformationMessage(
                `SMARAN.AI moved ${moved.length} API key(s) out of settings.json into your keychain.`,
            );
        }
    });

    // Per workspace: the history that matters when you open a repository is
    // that repository's, not yesterday's work on something else.
    const panel = new AgentPanel(context.extensionUri, keys, new SessionStore(context.workspaceState), context.globalState);

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(AgentPanel.viewId, panel, {
            // The transcript of a run is expensive to lose - it is the record
            // of what was changed - so it survives the panel being collapsed.
            webviewOptions: { retainContextWhenHidden: true },
        }),
    );

    const open = () => vscode.commands.executeCommand('smaran-ai.chatView.focus');

    /** The file and selection the person is looking at, named for the agent. */
    const context_ = (): { file?: string; selection?: string } => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            return {};
        }
        const file = vscode.workspace.asRelativePath(editor.document.uri);
        const selected = editor.document.getText(editor.selection);
        return { file, selection: selected.trim() ? selected : undefined };
    };

    const task = async (build: (where: { file?: string; selection?: string }) => string | undefined) => {
        const where = context_();
        if (!where.file) {
            vscode.window.showInformationMessage('Open a file first.');
            return;
        }
        const sentence = build(where);
        if (sentence) {
            await panel.submit(sentence);
        }
    };

    team.register(context);

    /* A way in that is always on screen.
     *
     * The panel lives behind an activity-bar icon, and that icon can be hidden
     * (right-click → Hide, or a layout remembered from an older install). Then
     * the extension was installed and running and looked absent. The status
     * bar item opens the same panel from anywhere. */
    const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);
    statusItem.name = 'SMARAN.AI Codex';
    statusItem.text = '$(hubot) SMARAN.AI';
    statusItem.tooltip = 'Open SMARAN.AI Codex';
    statusItem.command = 'smaran.startAgent';
    statusItem.show();
    context.subscriptions.push(statusItem);

    // The first time each version runs, open the panel once so it is seen
    // rather than searched for. Revealing the container also brings back an
    // activity-bar icon that had been hidden.
    const version = String(context.extension?.packageJSON?.version ?? '');
    if (version && context.globalState.get<string>('smaran.lastOpenedVersion') !== version) {
        void context.globalState.update('smaran.lastOpenedVersion', version);
        void Promise.resolve(vscode.commands.executeCommand('workbench.view.extension.smaran-ai-sidebar'))
            .catch(() => open());
    }
    context.subscriptions.push(
        vscode.commands.registerCommand('smaran.startAgent', open),

        /* Put the last change back.
         *
         * The agent shows a diff of what it changed, which answers "what did
         * it do". This answers the next question, which is "put that back" -
         * and without it the only answer was the version control a project
         * may not have, or reading the diff and typing the old lines in again.
         *
         * It refuses when the file has moved on since the agent wrote it,
         * because restoring an older version over somebody’s own edit is a
         * worse outcome than the change staying. */
        vscode.commands.registerCommand('smaran.undoLastChange', async () => {
            const folder = vscode.workspace.workspaceFolders?.[0];
            if (!folder) {
                vscode.window.showWarningMessage('No folder is open, so there is nothing to undo.');
                return;
            }
            const tools = await import('./agent/tools');
            vscode.window.showInformationMessage(tools.undoLast(folder.uri.fsPath));
        }),

        /* Two questions, asked one after the other, because they are two
           questions. What it may touch is the one that can lose work, so it
           is asked first and on its own. */
        vscode.commands.registerCommand('smaran.switchMode', async () => {
            const config = vscode.workspace.getConfiguration('smaran');

            const reachNow = config.get<string>('reach');
            const reach = await vscode.window.showQuickPick(
                REACHES.map((item) => ({
                    label: item.label,
                    description: item.id === reachNow ? 'current' : undefined,
                    detail: item.description,
                    id: item.id as string,
                })),
                { title: 'What may the agent touch?' },
            );
            if (!reach) return;
            await config.update('reach', reach.id, vscode.ConfigurationTarget.Global);

            // Read-only has nothing to approve: there is nothing it can do.
            if (reach.id !== 'read') {
                const approvalNow = config.get<string>('approval');
                const approval = await vscode.window.showQuickPick(
                    APPROVALS.map((item) => ({
                        label: item.label,
                        description: item.id === approvalNow ? 'current' : undefined,
                        detail: item.description,
                        id: item.id as string,
                    })),
                    { title: 'When should it stop and ask?' },
                );
                if (approval) {
                    await config.update('approval', approval.id, vscode.ConfigurationTarget.Global);
                }
            }
            await open();
        }),

        vscode.commands.registerCommand('smaran.runTask', async () => {
            const text = await vscode.window.showInputBox({
                prompt: 'What should the agent do?',
                placeHolder: 'e.g. add a --json flag to the export command and test it',
            });
            if (text?.trim()) {
                await panel.submit(text.trim());
            }
        }),

        // Explaining changes nothing, and says so, or the agent would happily
        // "improve" the file while answering a question about it.
        vscode.commands.registerCommand('smaran.explainCode', () =>
            task(({ file, selection }) =>
                selection
                    ? `Read ${file} and explain this part of it. Do not change anything.\n\n${selection}`
                    : `Read ${file} and explain what it does. Do not change anything.`,
            ),
        ),

        vscode.commands.registerCommand('smaran.refactorCode', () =>
            task(({ file, selection }) =>
                selection
                    ? `In ${file}, refactor this code. Keep the behaviour identical, and run whatever tests cover it afterwards.\n\n${selection}`
                    : `Refactor ${file}. Keep the behaviour identical, and run whatever tests cover it afterwards.`,
            ),
        ),

        vscode.commands.registerCommand('smaran.generateTests', () =>
            task(({ file }) =>
                `Write tests for ${file}. Look at how the project's existing tests are written and match them. ` +
                `Run the tests when you are done and fix anything that fails.`,
            ),
        ),

        vscode.commands.registerCommand('smaran.fixDiagnostics', () =>
            task(({ file }) => {
                const editor = vscode.window.activeTextEditor;
                if (!editor) {
                    return undefined;
                }
                const problems = vscode.languages
                    .getDiagnostics(editor.document.uri)
                    .filter((d) => d.severity <= vscode.DiagnosticSeverity.Warning)
                    .map((d) => `line ${d.range.start.line + 1}: ${d.message}`);

                if (!problems.length) {
                    vscode.window.showInformationMessage(
                        `No errors or warnings are reported in ${file}.`,
                    );
                    return undefined;
                }
                // The real messages, not "fix the errors" - the agent should
                // be working from what the language server actually said.
                return `Fix these problems in ${file}, then check they are gone:\n\n${problems.join('\n')}`;
            }),
        ),
    );
}

export function deactivate(): void { /* nothing is left running */ }
