import { API_BASE, fetchWithAuth } from '../context/AuthContext';

/**
 * Spoken audio for `text` from the backend (/api/tts/local), as a Blob. One
 * request for every reader: chat read-aloud and the screen buddy. The backend
 * also picks the language from the text itself, so `language` is a hint.
 * Throws when no audio comes back, so a caller can fall back.
 */
export async function fetchLocalSpeech({ text, language = 'en', speed = 1.0, gender, engine, headers }) {
  const response = await fetchWithAuth(`${API_BASE}/api/tts/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ text, language, speed, gender, engine }),
  });
  if (!response.ok) throw new Error(`Local TTS returned ${response.status}`);
  const blob = await response.blob();
  if (!blob.size) throw new Error('Local TTS returned empty audio');
  return blob;
}

export default fetchLocalSpeech;
