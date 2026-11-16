/* Providers whose key is saved like any other but which do not hold a
   conversation: TypeSafe (Jev) returns typed
   decisions, not text. Offering their models for chat, Design or Compare -
   or trying them as a chat fallback - could only end in an error. */
export const REMOVED_CLOUD_PROVIDERS = new Set(['together', 'mistral', 'cerebras', 'pollinations']);

export const NOT_CHAT_PROVIDERS = new Set(['typesafe', 'pexels']);

export const isChatProvider = (provider) => !NOT_CHAT_PROVIDERS.has(String(provider || '').toLowerCase()) && !REMOVED_CLOUD_PROVIDERS.has(String(provider || '').toLowerCase());

/* "cloud:openrouter:meta/llama:free" -> { provider: 'openrouter', model: 'meta/llama:free' }.
   The one reading of a cloud pick; null for a local model, "auto" or nothing.
   The model part may itself contain colons, so only the first two split. */
export const parseCloudModel = (id) => {
  const [kind, provider, ...rest] = String(id || '').split(':');
  return kind === 'cloud' && provider && rest.length ? { provider, model: rest.join(':') } : null;
};
