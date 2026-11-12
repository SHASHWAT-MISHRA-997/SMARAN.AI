import { loadKeys } from './standalone';

async function request(path, body, signal, fetchImpl) {
  const key = loadKeys().gemini;
  if (!key) throw new Error('Add your Gemini key in Model Hub first. Image/video API billing may be required.');
  const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/${path}`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(({403: 'Google API access or billing is not enabled.', 429: 'Google media API quota or rate limit reached. Check media quota and API billing.', 404: 'This Google model is unavailable to your account.'})[response.status] || `Google generation failed (HTTP ${response.status}).`);
  return response.json();
}
export async function googleImage(prompt, { aspect, imageSize = '1K', signal, fetchImpl = fetch } = {}) {
  const data = await request('models/gemini-3.1-flash-image:generateContent', {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ['TEXT','IMAGE'], imageConfig: { aspectRatio: aspect || '1:1', imageSize } },
  }, signal, fetchImpl);
  for (const candidate of data.candidates || []) for (const part of candidate.content?.parts || []) {
    const raw = part.inlineData || part.inline_data;
    if (raw?.data && (raw.mimeType || raw.mime_type || '').startsWith('image/'))
      return `data:${raw.mimeType || raw.mime_type};base64,${raw.data}`;
  }
  throw new Error('Google returned no image. Check the prompt and safety restrictions.');
}
export async function googleVideo(prompt, { aspect = '9:16', seconds = 10, resolution = '720p', signal, fetchImpl = fetch } = {}) {
  if (!['9:16','16:9'].includes(aspect) || seconds < 3 || seconds > 15) throw new Error('Choose 16:9 or 9:16 and 3–15 seconds for Google video.');
  const data = await request('interactions', {
    model: 'gemini-omni-1.2-flash', input: prompt,
    response_format: { type: 'video', aspect_ratio: aspect, duration: `${seconds}s`, resolution },
  }, signal, fetchImpl);
  for (const step of data.steps || []) if (step.type === 'model_output') {
    for (const part of step.content || []) if (part.type === 'video' && part.data)
      return `data:video/mp4;base64,${part.data}`;
  }
  throw new Error('Google returned no video. No substitute clip or narrator was added.');
}
