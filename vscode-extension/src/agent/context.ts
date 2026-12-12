/**
 * How full the model's context is, and with what.
 *
 * The panel had no way to say. A long conversation on a small local model
 * would start forgetting the beginning of the task - fitToWindow trims the
 * oldest output to make room - and nothing on screen explained why the agent
 * suddenly asked again what it was meant to be doing. This counts what the
 * next request will carry, part by part, against the window of the model that
 * will read it, so the meter can show it and Compact can be offered (or done
 * automatically) before the trimming starts.
 *
 * Tokens are estimated, not counted: every provider tokenises differently and
 * none of them is asked. Four characters to a token is the usual rule for
 * English and code; the panel says "about" for exactly this reason.
 */

import { Choice } from './models';

export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
    return Math.ceil((text || '').length / CHARS_PER_TOKEN);
}

/**
 * Published context windows, in tokens, for the cloud providers this
 * extension talks to. Where a provider serves many models of different
 * sizes, the smaller common size is used: overstating the room is the error
 * that hides a real problem, understating it only shows the meter fuller.
 */
const PROVIDER_WINDOWS: Record<string, number> = {
    gemini: 1_000_000,
    openai: 128_000,
    anthropic: 200_000,
    openrouter: 128_000,
    groq: 128_000,
    deepseek: 64_000,
    mistral: 128_000,
    together: 128_000,
    fireworks: 128_000,
    xai: 128_000,
    cerebras: 64_000,
    siliconflow: 64_000,
    smaran: 128_000,
};

/** Model names that say their own size, which beats the provider's default. */
const MODEL_WINDOWS: { pattern: RegExp; tokens: number }[] = [
    { pattern: /gemini-(1\.5|2|2\.5|3)/i, tokens: 1_000_000 },
    { pattern: /claude/i, tokens: 200_000 },
    { pattern: /gpt-4\.1|gpt-5/i, tokens: 400_000 },
    { pattern: /gpt-4o|o3|o4/i, tokens: 128_000 },
    { pattern: /llama-3\.[1-3]|llama-4/i, tokens: 128_000 },
    { pattern: /qwen/i, tokens: 32_000 },
];

/** The window to measure against. A known local size wins over any guess. */
export function windowFor(choice: Pick<Choice, 'provider' | 'model'>, known?: number): number {
    if (known && known > 0) return known;
    const byModel = MODEL_WINDOWS.find((m) => m.pattern.test(choice.model || ''));
    if (byModel) return byModel.tokens;
    return PROVIDER_WINDOWS[choice.provider] ?? 32_000;
}

export interface ContextPart {
    id: 'system' | 'tools' | 'mcp' | 'instructions' | 'messages' | 'attachments';
    label: string;
    tokens: number;
}

export interface ContextReport {
    window: number;
    used: number;
    /** 0-100, rounded. */
    percent: number;
    parts: ContextPart[];
    /** Where auto-compact triggers, as a percentage. */
    compactAt: number;
    /** The meter says the window is getting tight. */
    shouldCompact: boolean;
}

export interface ContextInputs {
    system: string;
    tools: string;
    mcp: string;
    instructions: string;
    messages: { content: string }[];
    attachments: string[];
}

export const DEFAULT_COMPACT_AT = 80;

export function measure(inputs: ContextInputs, window: number, compactAt = DEFAULT_COMPACT_AT): ContextReport {
    const parts: ContextPart[] = [
        { id: 'messages', label: 'Messages', tokens: inputs.messages.reduce((n, m) => n + estimateTokens(m.content), 0) },
        { id: 'system', label: 'System prompt', tokens: estimateTokens(inputs.system) },
        { id: 'tools', label: 'Built-in tools', tokens: estimateTokens(inputs.tools) },
        { id: 'mcp', label: 'MCP tools', tokens: estimateTokens(inputs.mcp) },
        { id: 'instructions', label: 'Project instructions', tokens: estimateTokens(inputs.instructions) },
        { id: 'attachments', label: 'Attached files', tokens: inputs.attachments.reduce((n, a) => n + estimateTokens(a), 0) },
    ];
    const used = parts.reduce((n, p) => n + p.tokens, 0);
    const safeWindow = Math.max(1, window);
    const percent = Math.min(100, Math.round((used / safeWindow) * 100));
    const threshold = Math.max(30, Math.min(95, compactAt));
    return { window: safeWindow, used, percent, parts, compactAt: threshold, shouldCompact: percent >= threshold };
}
