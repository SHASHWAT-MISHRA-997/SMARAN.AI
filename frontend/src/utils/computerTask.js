/**
 * A task done on the computer from chat or Speak - "Chrome kholo", "resume
 * dhoondo", "volume kam karo" - through the same engine as Whole computer
 * (POST /api/computer/run, NDJSON). Chat and Speak used to answer these with
 * instructions for doing it yourself.
 */

/** Read the run's NDJSON stream, calling onProgress(steps, status) as it goes. */
export async function readComputerRun(response, onProgress = () => {}) {
  const out = { steps: [], summary: '', question: '', error: '', stopped: false };
  if (!response.body?.getReader) {
    const text = await response.text();
    text.split('\n').forEach((line) => apply(line));
    return out;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  function apply(line) {
    if (!line.trim()) return;
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'step') {
      const mark = ev.ok === false ? '✗' : '✓';
      out.steps.push(`${mark} ${ev.label || ev.action || 'Step'}${ev.result ? ` — ${String(ev.result).slice(0, 220)}` : ''}`);
      onProgress(out.steps, '');
    } else if (ev.type === 'status') {
      onProgress(out.steps, ev.message || '');
    } else if (ev.type === 'question') {
      out.question = ev.question || 'What should I do next?';
    } else if (ev.type === 'done') {
      out.summary = ev.summary || 'Done.';
    } else if (ev.type === 'stopped') {
      out.stopped = true;
    } else if (ev.type === 'error') {
      out.error = ev.message || 'It could not be done.';
    }
  }
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(apply);
  }
  apply(buffer);
  return out;
}

/** The chat message for a run, while it works and when it ends. */
export function computerTaskMessage(goal, steps, status, out) {
  const head = `🖥️ **On your computer:** ${goal}`;
  const list = steps.length ? `\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '';
  let tail;
  if (!out) tail = `_${status || 'Working on it…'}_`;
  else if (out.error) tail = `**Could not do it:** ${out.error}`;
  else if (out.question) tail = `**I need you:** ${out.question}\n\n_Reply here and I will carry on._`;
  else if (out.stopped) tail = '**Stopped.**';
  else tail = `**Done:** ${out.summary || 'Done.'}`;
  return `${head}${list}\n\n${tail}`;
}

/** What to say aloud at the end of a run. */
export function computerTaskSpoken(out) {
  if (out.error) return `I could not do that. ${out.error}`;
  if (out.question) return out.question;
  if (out.stopped) return 'Stopped.';
  return out.summary || 'Done.';
}
