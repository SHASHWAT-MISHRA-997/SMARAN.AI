/**
 * One reply, from whichever model the settings point at.
 *
 * Three shapes cover everything reachable:
 *
 *   OpenAI-compatible  OpenAI, Groq, OpenRouter, DeepSeek, NVIDIA, LM Studio,
 *                      vLLM - one request shape, many hosts
 *   Gemini             different enough to need its own call
 *   Anthropic          likewise, and the system prompt sits outside the
 *                      message list
 *
 * Plus Ollama, for a model on this machine and no key at all.
 */

import * as http from 'http';
import * as https from 'https';
import { URL } from 'url';

export interface Message {
    role: 'system' | 'user' | 'assistant';
    content: string;
    /**
     * Pictures attached to this turn, base64 with their type.
     *
     * Every provider takes them in a different shape and the four shapes are
     * handled below. A model that cannot see will say so in its own words -
     * that is better than this file keeping a list of which models have eyes,
     * which would be wrong within a month.
     */
    images?: { data: string; mime: string }[];
}

export interface Choice {
    provider: string;
    model: string;
    apiKey: string;
    ollamaUrl: string;
    /** Where LM Studio's local server is, when that is the provider. */
    lmStudioUrl?: string;
    /** Room for one reply, in tokens, when the model's window is small. */
    maxTokens?: number;
}

export interface NativeTool {
    type: 'function';
    function: { name: string; description: string; parameters: { type: 'object'; properties: Record<string, { type: 'string' }>; required: string[] } };
}
export const NATIVE_CALL_PREFIX = 'SMARAN_TOOL_CALL_JSON\n';

export const OPENAI_COMPATIBLE: Record<string, string> = {
    openai: 'https://api.openai.com/v1',
    groq: 'https://api.groq.com/openai/v1',
    openrouter: 'https://openrouter.ai/api/v1',
    deepseek: 'https://api.deepseek.com/v1',
    nvidia: 'https://integrate.api.nvidia.com/v1',
    cerebras: 'https://api.cerebras.ai/v1',
    mistral: 'https://api.mistral.ai/v1',
    together: 'https://api.together.xyz/v1',
    cohere: 'https://api.cohere.ai/compatibility/v1',
    siliconflow: 'https://api.siliconflow.cn/v1',
};

/** Answered while busy; worth waiting out once. Refused is not. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** The context window asked of Ollama, in tokens (as the desktop agent does). */
export const OLLAMA_CONTEXT = 16384;

/** The window the model is actually running with, in tokens, where the host
 *  says (LM Studio loads models at 4-8K by default); undefined for cloud
 *  models, whose windows are far larger than one agent run. */
export async function contextWindow(choice: Choice): Promise<number | undefined> {
    if (choice.provider === '' || choice.provider === 'ollama') return OLLAMA_CONTEXT;
    if (choice.provider !== 'lmstudio') return undefined;
    const base = (choice.lmStudioUrl || 'http://127.0.0.1:1234/v1').replace(/\/v1\/?$/, '').replace(/\/+$/, '');
    return new Promise((resolve) => {
        const request = http.get(`${base}/api/v0/models/${encodeURIComponent(choice.model)}`, { timeout: 3000 }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (c) => chunks.push(c as Buffer));
            response.on('end', () => {
                try {
                    const info = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    const size = Number(info.loaded_context_length || info.max_context_length);
                    resolve(Number.isFinite(size) && size > 0 ? size : undefined);
                } catch { resolve(undefined); }
            });
        });
        request.on('error', () => resolve(undefined));
        request.on('timeout', () => { request.destroy(); resolve(undefined); });
    });
}

/** OpenAI-compatible hosts given native function tools on every step. */
const NATIVE_TOOL_HOSTS = new Set(['openrouter', 'groq']);

/** How long to wait before asking again: what the provider says, else 3 s. */
/** A native call's arguments. gpt-oss on Groq sometimes puts a file's raw
 *  newlines and tabs inside a JSON string, which JSON.parse refuses ("Bad
 *  control character in string literal") - and the web-app build stopped on
 *  it. Those are escaped and it is read again; anything still unreadable is
 *  reported as a garbled call, which is asked for again. */
export function toolArguments(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        const escaped = text.replace(/"(?:[^"\\]|\\.)*"/gs, (literal) => literal.replace(/[\u0000-\u001f]/g,
            (c) => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t' } as Record<string, string>)[c]
                ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
        try {
            return JSON.parse(escaped);
        } catch {
            throw new Error('Failed to parse tool call arguments as JSON.');
        }
    }
}

export function retryDelayMs(message: string): number {
    // Groq: "try again in 7.2s"; Gemini: "Please retry in 43.4s".
    const found = /(?:try again|retry) in\s*(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)(?![a-z])/i.exec(message || '');
    if (!found) return 3000;
    const minutes = Number(found[1] || 0);
    const amount = Number(found[2]);
    const ms = minutes * 60000 + (found[3].toLowerCase() === 'ms' ? amount : amount * 1000);
    return Math.min(30000, Math.max(1000, Math.ceil(ms) + 250));
}

const TIMEOUT_MS = 300_000;

const TRANSIENT_NETWORK = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENETUNREACH', 'EAI_AGAIN', 'ECONNABORTED']);

function post(url: string, payload: unknown, headers: Record<string, string>): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const target = new URL(url);
        const transport = target.protocol === 'https:' ? https : http;
        const data = JSON.stringify(payload);
        const request = transport.request(
            target,
            {
                method: 'POST',
                // A model on this computer is free and slow: qwen2.5-coder 7B on
                // a 6 GB card took over five minutes for one long file, and the
                // run ended "did not answer in time". Local hosts get 15 min.
                timeout: /^(127\.0\.0\.1|localhost|\[::1\])$/.test(target.hostname) ? 900_000 : TIMEOUT_MS,
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(data),
                    ...headers,
                },
            },
            (response) => {
                const chunks: Buffer[] = [];
                response.on('data', (chunk) => chunks.push(chunk as Buffer));
                response.on('end', () =>
                    resolve({
                        status: response.statusCode || 0,
                        body: Buffer.concat(chunks).toString('utf8'),
                    }),
                );
            },
        );
        request.on('timeout', () => request.destroy(new Error('the model did not answer in time')));
        request.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ECONNREFUSED' && target.port === '11434') {
                reject(new Error(
                    'Ollama is not running on this machine, and no cloud provider is configured. ' +
                    'Start Ollama, or choose a provider and paste its key in the Setup tab of the SMARAN.AI panel.',
                ));
                return;
            }
            // LM Studio stops its server on its own; "connect ECONNREFUSED
            // 127.0.0.1:1234" was all the panel said.
            if (error.code === 'ECONNREFUSED' && target.port === '1234') {
                reject(new Error(
                    `LM Studio's server is not running at ${target.hostname}:1234. Open LM Studio and press ` +
                    'Start Server (Developer tab), or run "lms server start" in a terminal, then send the task again.',
                ));
                return;
            }
            if (error.code === 'ECONNREFUSED') {
                reject(new Error(`Nothing is answering at ${target.hostname}:${target.port}. Start the model server there, or pick another provider in the Setup tab.`));
                return;
            }
            // A dropped connection ("read ECONNRESET") is the provider or the
            // network hanging up mid-request, not a bad request. Marked so the
            // caller asks again instead of ending the run on the first one.
            if (error.code && TRANSIENT_NETWORK.has(error.code)) {
                reject(Object.assign(
                    new Error(`The connection to ${target.hostname} dropped (${error.code}).`),
                    { transient: true },
                ));
                return;
            }
            reject(error);
        });
        request.write(data);
        request.end();
    });
}

function contentOrThrow(provider: string, status: number, body: string): unknown {
    if (status < 200 || status >= 300) {
        let detail = body.slice(0, 200);
        let failedGeneration: string | undefined;
        try {
            const parsed = JSON.parse(body);
            detail = parsed?.error?.message || parsed?.detail || detail;
            /* OpenRouter says only "Provider returned error" and puts what the
               model's host actually said in metadata.raw - "temporarily
               rate-limited upstream", for one. That is the part worth reading. */
            const raw = parsed?.error?.metadata?.raw;
            if (raw && /^provider returned error$/i.test(String(detail).trim())) {
                const said = typeof raw === 'string' ? raw : JSON.stringify(raw);
                const host = parsed?.error?.metadata?.provider_name;
                detail = `${host ? `${host}: ` : ''}${said.slice(0, 240)}`;
            }
            if (status === 429) {
                detail += ' This model is busy or rate-limited right now (free models often are) and waiting did '
                    + 'not help. Try again in a minute, or pick another model with the chip beside Send.';
            }
            // Groq hands back what the model wrote when it rejects a garbled
            // call; it is often readable with a little leniency.
            if (typeof parsed?.error?.failed_generation === 'string') failedGeneration = parsed.error.failed_generation;
        } catch { /* the body was not the error shape */ }
        // LM Studio lists a downloaded model even when it has no engine that
        // can run it, so choosing it looked fine until the first message.
        // Its own wording names the problem but not the fix.
        if (/No LM Runtime found/i.test(String(detail))) {
            detail += ' LM Studio has no engine installed for this model. In LM Studio open '
                + 'Settings → Runtime and install llama.cpp, or run `lms runtime get llama.cpp`, '
                + 'then send the task again.';
        }
        /* NVIDIA's catalogue lists models an account cannot call, and says so
           as "Function '<uuid>': Not found for account '<id>'" - an id that
           means nothing to anyone, and the account id is not theirs to see. */
        if (status === 404 && /not found for account|model .*(not found|does not exist)|no endpoints found/i.test(String(detail))) {
            detail = 'That model is listed, but your account cannot use it. Pick another model with the chip beside Send.';
        }
        const error = new Error(`${provider} refused the request (HTTP ${status}). ${detail}`);
        (error as Error & { status?: number }).status = status;
        (error as Error & { failedGeneration?: string }).failedGeneration = failedGeneration;
        throw error;
    }
    return JSON.parse(body);
}

/** A call the provider refused as unparseable, read leniently: the tool's
 *  name, then the outermost {...} after it, with raw newlines escaped.
 *  gpt-oss on Groq garbled the same large write_file three times running
 *  and the web-app build stopped with five of seven files written. */
export function salvageCall(generation: string, known: string[]): string | undefined {
    const text = generation || '';
    const named = /functions\.([a-z_]+)/i.exec(text) || /"name"\s*:\s*"([a-z_]+)/i.exec(text);
    const name = named && known.includes(named[1].toLowerCase()) ? named[1].toLowerCase() : undefined;
    if (!name) return undefined;
    let body = text.slice(named!.index + named![0].length);
    const argumentsAt = body.search(/"arguments"\s*:/);
    if (argumentsAt >= 0) body = body.slice(argumentsAt).replace(/^"arguments"\s*:\s*/, '');
    const open = body.indexOf('{');
    const close = body.lastIndexOf('}');
    if (open < 0 || close <= open) return undefined;
    let slice = body.slice(open, close + 1);
    for (let i = 0; i < 3; i += 1) {
        try {
            const args = toolArguments(slice) as Record<string, unknown>;
            if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined;
            // A wrapper around the arguments: {"name": ..., "arguments": {...}}.
            const inner = (args.arguments && typeof args.arguments === 'object') ? args.arguments as Record<string, unknown> : args;
            return NATIVE_CALL_PREFIX + JSON.stringify({ name, args: inner });
        } catch {
            // A trailing brace too many (the wrapper's): drop one and retry.
            const last = slice.lastIndexOf('}', slice.length - 2);
            if (last <= 0) return undefined;
            slice = slice.slice(0, last + 1);
        }
    }
    return undefined;
}

/** The OpenAI content-parts shape, used only when there is a picture. */
function toOpenAiMessage(message: Message): unknown {
    if (!message.images?.length) {
        return { role: message.role, content: message.content };
    }
    return {
        role: message.role,
        content: [
            { type: 'text', text: message.content },
            ...message.images.map((image) => ({
                type: 'image_url',
                image_url: { url: `data:${image.mime};base64,${image.data}` },
            })),
        ],
    };
}

async function openAiStyle(base: string, choice: Choice, messages: Message[], tools?: NativeTool[]): Promise<string> {
    // Native calls must be returned to the provider as assistant/tool pairs,
    // with the original call id. Plain user text is not a tool result and
    // some models repeat the same action indefinitely when it is used.
    let pendingCall: string | undefined;
    const wireMessages = messages.map((message, index) => {
        if (tools?.length && message.role === 'assistant' && message.content.startsWith(NATIVE_CALL_PREFIX)) {
            const call = JSON.parse(message.content.slice(NATIVE_CALL_PREFIX.length));
            pendingCall = call.id || `smaran_call_${index}`;
            return { role: 'assistant', content: null, tool_calls: [{ id: pendingCall, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] };
        }
        if (pendingCall && message.role === 'user' && message.content.startsWith('Result of ')) {
            const id = pendingCall;
            pendingCall = undefined;
            return { role: 'tool', tool_call_id: id, content: message.content };
        }
        pendingCall = undefined;
        return toOpenAiMessage(message);
    });
    const { status, body } = await post(
        `${base.replace(/\/+$/, '')}/chat/completions`,
        /* max_tokens matters more than it looks.
         *
         * Without it a host assumes the model's ceiling and reserves against
         * it. OpenRouter refused outright: "You requested up to 65536 tokens,
         * but can only afford 2845" - on a free account with a small balance,
         * asking for the maximum fails before a single token is generated.
         *
         * 4096 is more than any single step of this agent produces; a whole
         * file being written is well under it. */
        {
            model: choice.model,
            messages: wireMessages,
            temperature: 0.2,
            max_tokens: choice.maxTokens || 4096,
            ...(tools?.length ? { tools, parallel_tool_calls: false } : {}),
        },
        choice.apiKey ? { Authorization: `Bearer ${choice.apiKey}` } : {},
    );
    // Some OpenRouter routes expose text-only models. Fall back only when the
    // provider explicitly rejects function tools, never for auth/rate limits.
    if (tools?.length && [400, 404, 422].includes(status)
        && /(?:tool|function)[\s\S]{0,100}(?:not supported|unsupported|not available)|(?:not support|unsupported)[\s\S]{0,100}(?:tool|function)|no endpoints found[^\n]*tool/i.test(body)) {
        return openAiStyle(base, choice, messages.map(message => message.role === 'system'
            ? { ...message, content: message.content + '\nThis route has no native tools. Use the documented text tool_call tags for all actions.' }
            : message));
    }
    const data = contentOrThrow(choice.provider, status, body) as {
        choices?: {
            finish_reason?: string;
            message?: { content?: string; reasoning_content?: string; reasoning?: string; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] };
        }[];
    };
    const choiceOut = data.choices?.[0];
    const message = choiceOut?.message;
    if (choiceOut?.finish_reason === 'error' || choiceOut?.finish_reason === 'content_filter') {
        throw new Error(`${choice.model} could not complete its response (${choiceOut.finish_reason}). Try another model or retry the task.`);
    }
    if (message?.tool_calls?.length) {
        if (message.tool_calls.length !== 1 || choiceOut?.finish_reason === 'length') {
            throw new Error('The provider returned multiple or incomplete tool calls. Retry with one complete action per step.');
        }
        const call = message.tool_calls[0].function;
        const args = toolArguments(call?.arguments || '{}');
        if (!call?.name || !args || typeof args !== 'object' || Array.isArray(args)) {
            throw new Error('The provider returned an invalid tool call.');
        }
        const id = message.tool_calls[0].id;
        return NATIVE_CALL_PREFIX + JSON.stringify({ name: call.name, args, ...(id ? { id } : {}) });
    }
    // Reasoning can arrive before a provider fails. It is not a completed
    // answer or an executable tool call and must not end the run as success.
    const text = (message?.content || '').trim();
    if (text) return text;

    /* Still nothing. Saying so is the whole point - silence reads as the
     * extension being broken, and the reason is usually one of these two. */
    if (choiceOut?.finish_reason === 'length') {
        throw new Error(
            // "Before writing anything" was wrong mid-run: Gemma through LM
            // Studio had written three correct files when this reply came
            // back empty, and the message said it had done nothing.
            `${choice.model} ran out of room before finishing its reply. Anything it `
            + 'already wrote is kept. Ask it to continue, or try a model with a larger '
            + 'context.');
    }
    if (message?.reasoning_content || message?.reasoning) {
        throw new Error(`${choice.model} returned reasoning without a final answer. Retry the task or choose another model.`);
    }
    throw new Error(
        `${choice.model} returned an empty reply. That model may not be usable `
        + 'through this provider - pick another from the chip beside Send.');
}

async function gemini(choice: Choice, messages: Message[]): Promise<string> {
    // Gemini keeps the system prompt separately and calls the assistant
    // "model", so the conversation is rewritten rather than passed on.
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const contents = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [
                { text: m.content },
                // Gemini calls it inline_data, and wants the base64 bare.
                ...(m.images || []).map((image) => ({
                    inline_data: { mime_type: image.mime, data: image.data },
                })),
            ],
        }));

    const payload: Record<string, unknown> = { contents, generationConfig: { temperature: 0.2 } };
    if (system) {
        payload.systemInstruction = { parts: [{ text: system }] };
    }
    const { status, body } = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${choice.model}:generateContent?key=${encodeURIComponent(choice.apiKey)}`,
        payload,
        {},
    );
    const data = contentOrThrow('gemini', status, body) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}

/** Anthropic wants each picture as its own content block with a source. */
function toAnthropicMessage(message: Message): unknown {
    if (!message.images?.length) {
        return { role: message.role, content: message.content };
    }
    return {
        role: message.role,
        content: [
            { type: 'text', text: message.content },
            ...message.images.map((image) => ({
                type: 'image',
                source: { type: 'base64', media_type: image.mime, data: image.data },
            })),
        ],
    };
}

async function anthropic(choice: Choice, messages: Message[]): Promise<string> {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const payload: Record<string, unknown> = {
        model: choice.model,
        messages: messages.filter((m) => m.role !== 'system').map(toAnthropicMessage),
        max_tokens: 4096,
        temperature: 0.2,
    };
    if (system) {
        payload.system = system;
    }
    const { status, body } = await post('https://api.anthropic.com/v1/messages', payload, {
        'x-api-key': choice.apiKey,
        'anthropic-version': '2023-06-01',
    });
    const data = contentOrThrow('anthropic', status, body) as {
        content?: { type?: string; text?: string }[];
    };
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text || '').join('').trim();
}

async function ollama(choice: Choice, messages: Message[]): Promise<string> {
    const { status, body } = await post(
        `${choice.ollamaUrl.replace(/\/+$/, '')}/api/chat`,
        {
            model: choice.model,
            // Ollama takes pictures as a bare base64 array on the message.
            messages: messages.map((m) => (m.images?.length
                ? { role: m.role, content: m.content, images: m.images.map((i) => i.data) }
                : { role: m.role, content: m.content })),
            stream: false,
            // The window asked for. Unset, Ollama used its small default and
            // quietly dropped the start of the conversation - the instructions
            // and the tool list - so a local model forgot how to call tools.
            options: { temperature: 0.2, num_predict: 4096, num_ctx: OLLAMA_CONTEXT },
        },
        {},
    );
    const data = contentOrThrow('the local model', status, body) as { message?: { content?: string } };
    return (data.message?.content || '').trim();
}

/** Whatever is installed locally, so an empty model setting still works. */
export async function firstInstalledOllamaModel(ollamaUrl: string): Promise<string | undefined> {
    return new Promise((resolve) => {
        const request = http.get(`${ollamaUrl.replace(/\/+$/, '')}/api/tags`, { timeout: 3000 }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (c) => chunks.push(c as Buffer));
            response.on('end', () => {
                try {
                    const models = JSON.parse(Buffer.concat(chunks).toString('utf8')).models || [];
                    const names: string[] = models.map((m: { name: string }) => m.name);
                    // An embedding model cannot hold a conversation, and one
                    // picked here would fail in a way that reads as the agent
                    // being broken.
                    const usable = names.filter((n) => !/embed|bge-|minilm/i.test(n));
                    // A coding model first when there is one; it is the job.
                    resolve(usable.find((n) => /coder|code/i.test(n)) || usable[0]);
                } catch {
                    resolve(undefined);
                }
            });
        });
        request.on('error', () => resolve(undefined));
        request.on('timeout', () => { request.destroy(); resolve(undefined); });
    });
}

/** The SMARAN.AI app's routing: POST the conversation, get the best free
 *  model's reply. The app keeps the keys; only this computer may ask. */
async function smaranApp(messages: Message[]): Promise<string> {
    const vscode = await import('vscode');
    const base = (vscode.workspace.getConfiguration('smaran').get<string>('backendUrl') || 'http://127.0.0.1:3003').replace(/\/+$/, '');
    const payload = { messages: messages.map((m) => ({ role: m.role, content: m.content })) };
    let status: number;
    let body: string;
    try {
        ({ status, body } = await post(`${base}/api/code/complete`, payload, {}));
    } catch (error) {
        if (/ECONNREFUSED|ENOTFOUND|socket hang up/i.test((error as Error).message)) {
            throw new Error('The SMARAN.AI app is not running on this computer. Open it, then send the task again - or choose another provider in Setup.');
        }
        throw error;
    }
    if (status !== 200) {
        let detail = body.slice(0, 300);
        try { detail = JSON.parse(body).detail || detail; } catch { /* as it came */ }
        const error = new Error(`SMARAN.AI app: ${detail}`);
        (error as Error & { status?: number }).status = status;
        throw error;
    }
    const data = JSON.parse(body);
    lastAnsweredBy = String(data.model || '');
    return String(data.reply || '');
}

/** Which model answered the last request through the app, for the chip. */
export let lastAnsweredBy = '';

export async function complete(messages: Message[], choice: Choice, tools?: NativeTool[]): Promise<string> {
    const call = async (): Promise<string> => {
        // LM Studio speaks the OpenAI shape too; it just lives on this machine
        // and its address is a setting rather than a constant.
        if (choice.provider === 'smaran') {
            return smaranApp(messages);
        }
        if (choice.provider === 'lmstudio') {
            return openAiStyle(
                choice.lmStudioUrl || 'http://127.0.0.1:1234/v1', choice, messages);
        }
        if (choice.provider in OPENAI_COMPATIBLE) {
            const base = OPENAI_COMPATIBLE[choice.provider];
            try {
                // Native tools where the host supports them on every step. Groq is one:
                // offered them only after a refusal, gpt-oss then had a native call in
                // its history and no tools to continue with, and answered with nothing.
                return await openAiStyle(base, choice, messages, NATIVE_TOOL_HOSTS.has(choice.provider) ? tools : undefined);
            } catch (error) {
                /* gpt-oss on Groq reaches for its native tool calling even when
                   none is offered, and Groq rejects the whole reply: "Tool choice
                   is none, but model called a tool" (HTTP 400) - the run died on
                   its first step. Offered the tools, the same call is accepted. */
                if (tools?.length && !NATIVE_TOOL_HOSTS.has(choice.provider)
                        && /tool choice is none|model called a tool/i.test((error as Error).message)) {
                    return openAiStyle(base, choice, messages, tools);
                }
                throw error;
            }
        }
        if (choice.provider === 'gemini') {
            return gemini(choice, messages);
        }
        if (choice.provider === 'anthropic') {
            return anthropic(choice, messages);
        }
        return ollama(choice, messages);
    };

    let waitedMs = 0;
    for (const attempt of [1, 2, 3, 4, 5]) {
        try {
            return await call();
        } catch (error) {
            const status = (error as Error & { status?: number }).status;
            // A per-minute token limit (Groq's free tier: 8,000 a minute, about
            // three agent steps) is waited out, up to 90 s in all - a slow run
            // that finishes beats one that stops half-way.
            if (status === 429 && attempt < 5 && waitedMs < 90000) {
                const wait = retryDelayMs((error as Error).message);
                waitedMs += wait;
                await new Promise((r) => setTimeout(r, wait));
                continue;
            }
            // gpt-oss now and then returns only its hidden reasoning - no answer,
            // no tool call - mid-task. Asked again, it carries on.
            // Groq rejects a call the model itself garbled ("Failed to parse
            // tool call arguments as JSON", HTTP 400) - a sampling accident,
            // not a bad request. The web-app build stopped on one. Asked
            // again, the model writes it cleanly.
            const generation = (error as Error & { failedGeneration?: string }).failedGeneration;
            if (generation && tools?.length) {
                const salvaged = salvageCall(generation, tools.map((t) => t.function.name));
                if (salvaged) return salvaged;
            }
            if (attempt < 3 && /returned reasoning without a final answer|Failed to parse tool call|tool_use_failed/.test((error as Error).message)) {
                continue;
            }
            /* Out of room with nothing written: a thinking model (openrouter/free
               routes to them) spent the whole reply budget on its hidden
               reasoning. Asked again with twice the room, it gets to the answer. */
            if (attempt < 4 && /ran out of room before finishing its reply/.test((error as Error).message)
                    && (choice.maxTokens || 4096) < 32768) {
                choice = { ...choice, maxTokens: Math.min(32768, (choice.maxTokens || 4096) * 2) };
                continue;
            }
            if (attempt < 4 && (error as Error & { transient?: boolean }).transient) {
                await new Promise((r) => setTimeout(r, [2000, 5000, 10000][attempt - 1]));
                continue;
            }
            if (attempt < 5 && status && RETRYABLE.has(status)) {
                // The wait the provider asks for ("Please try again in 7.2s"),
                // up to 30 s. A fixed 3 s was shorter than Groq's per-minute
                // token window, so a free-tier run died half-way. With no
                // wait named - Gemini's "high demand" 503 - 5, 15, then 30 s:
                // two tries 3 s apart ended a web-app build half-written.
                const named = /(?:try again|retry) in/i.test((error as Error).message);
                await new Promise((r) => setTimeout(r, named ? retryDelayMs((error as Error).message) : [5000, 15000, 30000, 60000][attempt - 1]));
                continue;
            }
            throw error;
        }
    }
    throw new Error('No reply.');
}
