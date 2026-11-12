export function studioOptions(prompt) {
  const text = String(prompt || '');
  const explicit = text.match(/\b(9:16|16:9|1:1)\b/);
  const aspect = explicit?.[1] || (/\bvertical\b|portrait (?:mode|format)|reels? format/i.test(text) ? '9:16' : undefined);
  const duration = text.match(/\b(\d{1,2})\s*(?:seconds?|secs?|s)\b/i);
  const result = { aspect, duration: duration ? Number(duration[1]) : undefined };
  if (/\b4\s*k\b/i.test(text)) { result.imageSize = '4K'; result.videoResolution = '4k'; }
  else if (/\b2\s*k\b/i.test(text)) result.imageSize = '2K';
  if (/\b1080\s*p\b|\b(?:1080\s*[x×]\s*1920|1920\s*[x×]\s*1080)\b/i.test(text)) result.videoResolution = '1080p';
  return result;
}
