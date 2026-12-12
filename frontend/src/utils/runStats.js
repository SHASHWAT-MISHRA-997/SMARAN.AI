/* The stats a Code mode run reports when it finishes.
 *
 * The reply's stats card showed "—" for Speed, First token and Total tokens
 * in Code mode: the agent run never sent them. It now does, on its 'done'
 * event; this keeps only real, finite numbers so the card still shows "—"
 * for anything that was not measured instead of a 0 that looks measured.
 */
const NUMBER_KEYS = ['tokens_per_sec', 'first_token_ms', 'token_count', 'prompt_tokens',
  'total_tokens', 'execution_time_sec', 'response_time_ms'];

export function pickRunStats(event) {
  if (!event || typeof event !== 'object') return null;
  const out = {};
  for (const key of NUMBER_KEYS) {
    const value = event[key];
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) out[key] = n;
  }
  if (out.tokens_per_sec === 0) delete out.tokens_per_sec;
  if (!Object.keys(out).length) return null;
  if (event.tokens_estimated) out.tokens_estimated = true;
  return out;
}
