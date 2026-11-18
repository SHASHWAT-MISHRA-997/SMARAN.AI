/**
 * Report an AI reply to the developer, from inside the app.
 *
 * Google Play's policy for generative AI apps asks for a way to flag
 * offensive or harmful output without leaving the app. The report goes to
 * the website's existing "feedback" form (Vercel API, smaran-ai-os.vercel.app/api/feedback)
 * - the same place reviews and bug reports already arrive - so there is no
 * second inbox to watch. Only what the person sees in the report dialog is
 * sent: the reason, their note and the reply itself; never the chat around it.
 */

export const REPORT_ENDPOINT = 'https://smaran-ai-os.vercel.app/api/feedback';

export const REPORT_REASONS = [
  ['offensive', 'Offensive or hateful'],
  ['harmful', 'Harmful or dangerous'],
  ['sexual', 'Sexual content'],
  ['wrong', 'Wrong or misleading'],
  ['other', 'Something else'],
];

/** The form body, kept separate so it can be tested without a network. */
export function reportBody({ reason, note = '', reply, model = '' }) {
  const label = (REPORT_REASONS.find(([id]) => id === reason) || [reason, reason])[1];
  const lines = [`[AI reply report] ${label}`];
  if (note.trim()) lines.push(`Note: ${note.trim()}`);
  if (model) lines.push(`Model: ${model}`);
  lines.push('', 'Reply:', String(reply || '').slice(0, 4000));
  const message = lines.join('\n');
  return new URLSearchParams({ 'form-name': 'feedback', rating: '', name: 'In-app report', email: '', message }).toString();
}

/**
 * Send it. The form lives on another origin, so the request is sent
 * "no-cors": a network failure still throws, but the answer cannot be read.
 */
export async function sendReport(report, { fetchImpl = fetch } = {}) {
  await fetchImpl(REPORT_ENDPOINT, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: reportBody(report),
  });
}
