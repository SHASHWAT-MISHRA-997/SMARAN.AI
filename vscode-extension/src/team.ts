import * as vscode from 'vscode';

/* Team: the SMARAN.AI app's orchestrator for this folder.
 *
 * The app picks the team - the strongest reasoning model plans the work and
 * reviews it, the best coders (local, cloud or both) build each part - and
 * stages every change as a diff in the app. This command hands the request
 * over and reports progress here, so the same orchestrator serves the app's
 * Code section and VS Code. It needs the app running. */

const out = vscode.window.createOutputChannel('SMARAN Team');

function backend(): string {
    return vscode.workspace.getConfiguration('smaran').get<string>('backendUrl') || 'http://127.0.0.1:3003';
}

async function call(path: string, init?: RequestInit, timeoutMs = 30000): Promise<any> {
    const res = await fetch(new URL(path, backend()).toString(), {
        ...init,
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.detail ? String(data.detail) : `SMARAN.AI answered HTTP ${res.status}.`);
    }
    return data;
}

/** A clearer coding brief from a rough request (the app's Enhance, code mode). */
export async function enhance(text: string): Promise<string> {
    const data = await call('/api/prompt/enhance', { method: 'POST', body: JSON.stringify({ text, mode: 'code' }) }, 60000);
    return String(data?.text || text);
}

export async function runTeam(request: string, apply: boolean): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) {
        vscode.window.showInformationMessage('Open a folder first - the team writes there.');
        return;
    }
    out.show(true);
    out.appendLine(`\n▶ Team run in ${folder}`);
    out.appendLine(`  ${request}`);
    let run: any;
    try {
        run = await call('/api/orchestrator/runs', {
            method: 'POST',
            body: JSON.stringify({ request, root: folder, models: [], auto_team: true, allow_paid: true, apply_changes: apply }),
        });
    } catch (err: any) {
        // Starting a run is kept to the signed-in SMARAN window (it reads and
        // writes the project). Hand the request over: the window opens the
        // Director with it filled in, and Start is pressed there.
        if (/signed-in SMARAN window/i.test(String(err?.message))) {
            try {
                await call('/api/orchestrator/handoff', { method: 'POST', body: JSON.stringify({ request, root: folder }) });
                out.appendLine('→ Sent to the SMARAN.AI window. Press "Start the run" in the Director there; the files land in this folder.');
                vscode.window.showInformationMessage('Sent to SMARAN.AI: press "Start the run" in the Director window that opened.');
                return;
            } catch (handErr: any) {
                err = handErr;
            }
        }
        const msg = /fetch failed|ECONNREFUSED|abort/i.test(String(err?.message))
            ? `SMARAN.AI is not running at ${backend()}. Start the app, then try again.` : String(err?.message || err);
        out.appendLine(`✖ ${msg}`);
        vscode.window.showErrorMessage(msg);
        return;
    }
    let seen = 0;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'SMARAN Team', cancellable: true },
        async (progress, token) => {
            token.onCancellationRequested(() => { void call(`/api/orchestrator/runs/${run.id}/cancel`, { method: 'POST' }).catch(() => {}); });
            while (!['done', 'failed', 'cancelled'].includes(run.state)) {
                await new Promise((r) => setTimeout(r, 2000));
                run = await call(`/api/orchestrator/runs/${run.id}`);
                const events: any[] = run.events || [];
                for (const event of events.slice(seen)) {
                    out.appendLine(`  · ${event.message || event.kind}`);
                }
                if (events.length > seen) {
                    progress.report({ message: String(events[events.length - 1].message || run.state).slice(0, 90) });
                }
                seen = events.length;
            }
        });
    const changes: any[] = Array.isArray(run.changes) ? run.changes : Object.values(run.changes || {});
    out.appendLine(run.state === 'done'
        ? `✔ Done. ${changes.length} file change(s) ${apply ? 'written' : 'staged - review and apply them in the app (Director)'}.`
        : `✖ ${run.state}${run.error ? ': ' + run.error : ''}`);
    if (run.state === 'done') {
        vscode.window.showInformationMessage(`SMARAN Team finished: ${changes.length} change(s) ${apply ? 'written' : 'staged in the app'}.`);
    }
}

export function register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('smaran.runTeam', async () => {
            let text = await vscode.window.showInputBox({
                prompt: 'What should the team build? An orchestrator plans it, the best models build it, and it is reviewed.',
                placeHolder: 'e.g. a REST API for todos with tests',
            });
            if (!text?.trim()) { return; }
            const pick = await vscode.window.showQuickPick(
                [{ label: 'Stage the changes', description: 'review them first (recommended)', apply: false },
                 { label: 'Write the files', description: 'apply as the team finishes', apply: true }],
                { placeHolder: 'How should the changes land?' });
            if (!pick) { return; }
            await runTeam(text.trim(), pick.apply);
        }),
        vscode.commands.registerCommand('smaran.enhancePrompt', async () => {
            const text = await vscode.window.showInputBox({ prompt: 'Your request - Enhance turns it into a clear coding brief' });
            if (!text?.trim()) { return; }
            try {
                const better = await vscode.window.withProgress(
                    { location: vscode.ProgressLocation.Notification, title: 'Enhancing…' }, () => enhance(text.trim()));
                const doc = await vscode.workspace.openTextDocument({ content: better, language: 'markdown' });
                await vscode.window.showTextDocument(doc, { preview: true });
                const next = await vscode.window.showInformationMessage('Enhanced brief ready.', 'Run with Team', 'Copy');
                if (next === 'Run with Team') { await runTeam(better, false); }
                if (next === 'Copy') { await vscode.env.clipboard.writeText(better); }
            } catch (err: any) {
                vscode.window.showErrorMessage(`Enhance needs the SMARAN.AI app running: ${err?.message || err}`);
            }
        }),
    );
}
