/**
 * Which model to use, and where the keys live.
 *
 * Keys go in VS Code's SecretStorage - the OS keychain - rather than in
 * settings.json. A key in settings.json is a key in a plain text file that
 * Settings Sync copies to every machine you sign in on and that anybody
 * screen-sharing your editor can read. The old `smaran.apiKeys` setting is
 * still read once and moved across, so nothing anyone already typed is lost,
 * and it is emptied afterwards so it does not sit there as a copy.
 *
 * Nothing here needs the SMARAN.AI app, and nothing here reads its keys: a key
 * is used by the extension only if it was entered in the extension.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { Choice, firstInstalledOllamaModel } from './agent/models';
import { PROVIDERS } from './providers';
import { McpServerConfig } from './agent/mcp';

const DEFAULT_OLLAMA = 'http://127.0.0.1:11434';
const DEFAULT_LM_STUDIO = 'http://127.0.0.1:1234/v1';
const SECRET = (provider: string) => `smaran.key.${provider}`;

/* The SMARAN.AI app's own key file used to be read here as a fallback, so
   the extension worked without being set up twice. It is gone: a provider
   nobody had touched showed KEY SAVED, and Remove could not remove it. If
   both are wanted, paste the key in both. */

export class Keys {
    constructor(private readonly secrets: vscode.SecretStorage) {}

    /** Move anything in the old plain-text setting into the keychain, once. */
    async migrate(): Promise<string[]> {
        const config = vscode.workspace.getConfiguration('smaran');
        const inSettings = config.get<Record<string, string>>('apiKeys') || {};
        const moved: string[] = [];

        for (const [name, value] of Object.entries(inSettings)) {
            const provider = name === 'openRouter' ? 'openrouter' : name;
            if (typeof value === 'string' && value.trim()) {
                await this.secrets.store(SECRET(provider), value.trim());
                moved.push(provider);
            }
        }
        if (moved.length) {
            try {
                await config.update('apiKeys', {}, vscode.ConfigurationTarget.Global);
            } catch {
                // A workspace-level setting cannot always be cleared from
                // here. The key is safe in the keychain either way.
            }
        }
        return moved;
    }

    /**
     * The key for a provider, from this panel and nowhere else.
     *
     * It used to fall back to the key the SMARAN.AI app on this machine had,
     * so the extension worked without being set up twice. That convenience
     * cost more than it gave: a provider you had never touched showed KEY
     * SAVED, with a Remove button that deleted a keychain entry which was not
     * there, so the badge came straight back. Reported as "I never entered
     * this key" - and that was exactly right.
     *
     * What this panel shows is now what this panel has.
     */
    async get(provider: string): Promise<string> {
        if (!provider) {
            return '';
        }
        return (await this.secrets.get(SECRET(provider))) || '';
    }

    async set(provider: string, key: string): Promise<void> {
        if (key.trim()) {
            await this.secrets.store(SECRET(provider), key.trim());
        } else {
            await this.secrets.delete(SECRET(provider));
        }
    }

    /**
     * Which providers have a key, and where that key came from.
     *
     * Two things were being reported as one. A key you pasted here lives in
     * the editor's keychain; a key the SMARAN.AI app on this machine already
     * has is borrowed from it, so the extension works without setting it up
     * twice. Both showed "KEY SAVED" with a Remove button beside them - and
     * Remove deletes a keychain entry that, for a borrowed key, is not there.
     * It looked like a key nobody had entered, because nobody had entered it.
     *
     * 'own'  - pasted into this panel, in the keychain
     * 'app'  - the desktop app on this machine has it
     *
     * The list is derived from PROVIDERS. It used to be seven ids typed in by
     * hand, and six providers had been added since without anyone coming back
     * here, so their keys saved and the panel was never told.
     */
    async configured(): Promise<Record<string, 'own'>> {
        const out: Record<string, 'own'> = {};
        for (const provider of PROVIDERS) {
            if (!provider.needsKey) continue;
            if (await this.secrets.get(SECRET(provider.id))) out[provider.id] = 'own';
        }
        return out;
    }
}

export interface Resolved extends Choice {
    /** Something a person can act on when there is no model to use at all. */
    problem?: string;
}

/**
 * The MCP servers configured for this window.
 *
 * Same record shape the desktop app stores, so a server described for one
 * works in the other without being rewritten.
 */
export function mcpServers(): McpServerConfig[] {
    const raw = vscode.workspace.getConfiguration('smaran').get<unknown[]>('mcpServers') || [];
    return raw
        .filter((entry): entry is McpServerConfig =>
            Boolean(entry && typeof entry === 'object'
                && typeof (entry as McpServerConfig).name === 'string'
                && typeof (entry as McpServerConfig).target === 'string'))
        .map((entry) => ({ ...entry, name: entry.name.trim(), target: entry.target.trim() }))
        .filter((entry) => entry.name && entry.target);
}

export function ollamaUrl(): string {
    return (vscode.workspace.getConfiguration('smaran').get<string>('ollamaUrl') || DEFAULT_OLLAMA).trim();
}

export function lmStudioUrl(): string {
    return (vscode.workspace.getConfiguration('smaran').get<string>('lmStudioUrl') || DEFAULT_LM_STUDIO).trim();
}

export async function resolveChoice(keys: Keys): Promise<Resolved> {
    const config = vscode.workspace.getConfiguration('smaran');
    const provider = (config.get<string>('provider') || '').trim();
    const url = ollamaUrl();
    let model = (config.get<string>('model') || '').trim();

    const lmStudio = lmStudioUrl();

    if (!provider) {
        // No provider means a model on this machine. Which one is worth
        // finding rather than demanding: most people have one and could not
        // tell you its exact tag.
        if (!model) {
            model = (await firstInstalledOllamaModel(url)) || '';
        }
        return {
            provider: '', model, apiKey: '', ollamaUrl: url, lmStudioUrl: lmStudio,
            problem: model ? undefined : 'no-model',
        };
    }

    // The local runners have no key to check; whether they are running is
    // something only the request itself can answer.
    if (provider === 'smaran') {
        return { provider, model: model || 'auto', apiKey: '', ollamaUrl: url, lmStudioUrl: lmStudio };
    }
    if (provider === 'lmstudio') {
        return {
            provider, model, apiKey: '', ollamaUrl: url, lmStudioUrl: lmStudio,
            problem: model ? undefined : 'no-model-chosen',
        };
    }

    const apiKey = await keys.get(provider);
    return {
        provider, model, apiKey, ollamaUrl: url, lmStudioUrl: lmStudio,
        problem: apiKey ? (model ? undefined : 'no-model-chosen') : 'no-key',
    };
}
