/*
 * Pictures, GIFs and short videos for a deck or document made on the phone.
 *
 * A deck asked for "with images, video and GIF" on the phone came out as text
 * only: the computer's Office Suite searches for media, the phone did not
 * (owner, 2026-11-22). The phone asks Wikimedia Commons - openly licensed,
 * answers browsers directly - quietly in the background. Each file found is
 * written into the draft as ![photo: what it shows](address) so the preview
 * shows it, and the export downloads it and puts the file itself inside the
 * .pptx / .docx, with a credit line, not a link.
 */

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
export const MEDIA_LINE = /^!\[(photo|image|picture|gif|video)\s*:\s*([^\]]*)\]\(\s*([^)]*)\)\s*$/i;

const FILLER = new Set(('a an the of in on at with and for to vs versus how what why which who is are was were be by from into '
  + 'about over between their its this that these those your our my slide deck presentation overview introduction summary '
  + 'conclusion key points comparison compare compared choosing choose right future main part').split(' '));

// Short names a slide uses and a picture's caption spells out (as app/media_subject.py).
const ACRONYMS = { agv: 'automated guided vehicle', agvs: 'automated guided vehicle', amr: 'autonomous mobile robot',
  amrs: 'autonomous mobile robot', ev: 'electric vehicle', evs: 'electric vehicle', iot: 'internet of things',
  uav: 'unmanned aerial vehicle', plc: 'programmable logic controller', cnc: 'CNC machine' };

const words = (text) => String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9-]+/g) || [];
const keyWords = (text) => words(text).filter((w) => w.length > 2 && !FILLER.has(w));
const spelledOut = (text) => String(text || '').replace(/[A-Za-z]+/g, (w) => ACRONYMS[w.toLowerCase()] || w);

/** The subject of a request, without the words that only ask for a format:
 *  "A 5 slide deck on AGV vs AMR with pictures, a gif and a flowchart" -> "AGV vs AMR". */
export function subjectOf(request) {
  return String(request || '')
    .replace(/\b(a|an|the|make|create|write|generate|build|give|me|please|\d+[- ]?(slides?|pages?)|slides?|deck|presentation|ppt|pptx|document|doc|docx|report|essay|word|with|and|on|about|for|including|includes?|pictures?|images?|photos?|gifs?|videos?|clips?|flowcharts?|flow charts?|diagrams?|block diagrams?|charts?|visuals?|graphics?)\b/gi, ' ')
    .replace(/[,.;:]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Is the file about this? It names the query's key words, and at least two
 *  of the subject's (one when the subject has fewer than three): a 1981 snow
 *  vehicle matched "AGV vs AMR" on the single word "vehicle" (phone, 2026-11-22). */
/** The things a subject names: "AGV vs AMR in warehouses" -> agv, "automated
 *  guided vehicle", amr, "autonomous mobile robot", warehouse. */
export function subjectThings(topic) {
  const things = [];
  for (const word of String(subjectOf(topic)).match(/[A-Za-z][A-Za-z0-9-]+/g) || []) {
    const low = word.toLowerCase();
    if (ACRONYMS[low]) things.push(low.replace(/s$/, ''), ACRONYMS[low].toLowerCase());
    else if (low.length > 3 && !FILLER.has(low)) things.push(low.replace(/s$/, ''));
  }
  return [...new Set(things)];
}

export function relevant(about, query, topic = '') {
  const have = new Set(words(spelledOut(about)).map((w) => w.replace(/s$/, '')));
  // The picture names one of the subject's things - a phrase as a phrase. A
  // 1939 Packard and a snow tractor shared only "vehicle" with "automated
  // guided vehicle" (phone, 2026-11-22).
  const text = ` ${words(about).join(' ')} `;
  const things = subjectThings(topic);
  if (things.length && !things.some((thing) => (thing.includes(' ') ? text.includes(` ${thing}`) : have.has(thing)))) return false;
  const need = [...new Set(keyWords(spelledOut(query)).map((w) => w.replace(/s$/, '')))];
  const subject = [...new Set(keyWords(spelledOut(subjectOf(topic))).map((w) => w.replace(/s$/, '')))];
  if (!need.length) return false;
  const hits = need.filter((w) => have.has(w)).length;
  const subjectHits = subject.filter((w) => have.has(w)).length;
  const onSubject = !subject.length || subjectHits >= Math.min(2, subject.length);
  return onSubject && hits >= Math.min(2, need.length);
}

async function commons(query, kind, topic, used, signal) {
  const filter = kind === 'gif' ? 'filemime:image/gif' : kind === 'video' ? 'filetype:video' : 'filetype:bitmap';
  const params = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6', gsrlimit: '12',
    gsrsearch: `${query} ${filter}`, prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata',
    ...(kind === 'photo' ? { iiurlwidth: '1280' } : {}),
  });
  const res = await fetch(`${COMMONS}?${params}`, { signal });
  if (!res.ok) return null;
  const pages = Object.values((await res.json())?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));
  for (const page of pages) {
    const info = page.imageinfo?.[0] || {};
    const meta = info.extmetadata || {};
    const title = String(page.title || '').replace(/^File:/, '');
    const about = `${title} ${String(meta.ImageDescription?.value || '').replace(/<[^>]+>/g, ' ')}`;
    if (!info.url || used.has(info.url) || !relevant(about, query, topic)) continue;
    const mime = info.mime || '';
    if (kind === 'gif' && (mime !== 'image/gif' || info.size > 8e6)) continue;
    if (kind === 'video' && (mime !== 'video/mp4' || info.size > 15e6)) continue;   // PowerPoint plays MP4
    if (kind === 'photo' && !/^image\/(jpeg|png|webp)$/.test(mime)) continue;
    const url = kind === 'photo' && info.thumburl ? info.thumburl : info.url;
    used.add(info.url);
    const artist = String(meta.Artist?.value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    const licence = String(meta.LicenseShortName?.value || '').replace(/<[^>]+>/g, '').trim();
    return { url, credit: [title.replace(/\.[a-z0-9]+$/i, ''), licence, artist].filter(Boolean).join(' · ').slice(0, 160) };
  }
  return null;
}

/** A file for one slide: the slide's own words first, then with the deck's subject, then the subject alone. */
export async function findMedia(kind, query, topic = '', used = new Set(), signal) {
  topic = subjectOf(topic);
  const tries = [spelledOut(query), `${spelledOut(topic)} ${spelledOut(query)}`, ...keyWords(spelledOut(query)).length > 3
    ? [keyWords(spelledOut(query)).slice(0, 3).join(' ')] : [], spelledOut(topic),
    // Last, each thing the subject names on its own ("automated guided
    // vehicle", "autonomous mobile robot"): a slide like "Which fits your
    // operation?" still gets a picture of the subject (2026-11-23).
    ...subjectThings(topic).filter((thing) => thing.includes(' ')),
    ...subjectThings(topic).filter((thing) => !thing.includes(' ') && thing.length > 3 && !ACRONYMS[thing]).map((thing) => `${thing} robot`),
  ].filter((q, i, all) => q.trim() && all.indexOf(q) === i);
  for (const attempt of tries) {
    try {
      const hit = await commons(attempt.slice(0, 120), kind, topic, used, signal);
      if (hit) return hit;
    } catch { /* offline or blocked: the slide keeps its words */ }
  }
  return null;
}

/** Which kinds the request named: "with images, a gif and a video". */
export function wantedKinds(request) {
  const text = String(request || '');
  return {
    gif: /\bgifs?\b/i.test(text),
    video: /\b(videos?|clips?|animation)\b/i.test(text),
  };
}

/**
 * Every slide of a "# Title / - point" deck gets a picture line found on the
 * web; one slide gets the GIF and one the video if they were asked for.
 * Returns the deck with ![kind: what](address) lines and "Source:" credits.
 */
export async function addMediaToDeck(deck, topic, request, { signal, onProgress } = {}) {
  const blocks = String(deck || '').split(/\n(?=# )/);
  const want = wantedKinds(request);
  const used = new Set();
  // Every empty picture line is filled with what it describes - several a
  // slide, each under its own point (AGV | AMR). A slide with none gets one
  // picture of its title, unless it already shows a table or a diagram.
  const jobs = [];
  blocks.forEach((block, b) => {
    const lines = block.split('\n');
    const hasFigure = lines.some((l) => /^```mermaid/i.test(l.trim()) || l.trim().startsWith('|') || l.trim().startsWith('<!-- diagram:'));
    let empty = 0;
    lines.forEach((line, l) => {
      const m = MEDIA_LINE.exec(line.trim());
      if (m && !m[3].trim()) { jobs.push({ b, l, kind: m[1].toLowerCase() === 'image' || m[1].toLowerCase() === 'picture' ? 'photo' : m[1].toLowerCase(), what: m[2].trim() }); empty += 1; }
    });
    if (!empty && !hasFigure && !lines.some((l) => MEDIA_LINE.test(l.trim()))) {
      jobs.push({ b, l: -1, kind: 'photo', what: (lines[0] || '').replace(/^#\s*/, '') });
    }
  });
  // The GIF and the video the request named go to the first fitting pictures.
  if (want.gif) { const j = jobs.find((x) => x.kind === 'photo' && x.l >= 0) || jobs.find((x) => x.kind === 'photo'); if (j) j.kind = 'gif'; }
  if (want.video) { const j = jobs.slice().reverse().find((x) => x.kind === 'photo'); if (j) j.kind = 'video'; }
  let done = 0;
  const results = await Promise.all(jobs.map(async (job) => {
    let hit = await findMedia(job.kind, job.what, topic, used, signal);
    // No clip of this on Commons: a picture of it is better than nothing.
    if (!hit && job.kind !== 'photo') hit = await findMedia('photo', job.what, topic, used, signal).then((h) => (h ? { ...h, as: 'photo' } : null));
    done += 1; onProgress?.(done, jobs.length);
    return hit;
  }));
  const rows = blocks.map((block) => block.split('\n'));
  // Last line first, so the line numbers stay right.
  jobs.map((job, i) => ({ ...job, hit: results[i] })).sort((x, y) => y.b - x.b || y.l - x.l).forEach(({ b, l, kind, what, hit }) => {
    const caption = what.replace(/[[\]]/g, '');
    if (!hit) { if (l >= 0) rows[b].splice(l, 1); return; }      // nothing fits: the empty line goes
    const lines = [`![${hit.as || kind}: ${caption}](${hit.url})`, `Source: ${hit.credit}`];
    if (l >= 0) rows[b].splice(l, 1, ...lines); else rows[b].push(...lines);
  });
  return rows.map((r) => r.join('\n')).join('\n');
}

/** A document gets a picture under its title and under up to two section headings. */
export async function addMediaToDocument(text, topic, { signal, onProgress } = {}) {
  const lines = String(text || '').split('\n');
  const spots = lines.map((line, i) => (/^#{1,2}\s+/.test(line) ? i : -1)).filter((i) => i >= 0).slice(0, 3);
  const used = new Set();
  let done = 0;
  const found = await Promise.all(spots.map(async (i) => {
    const hit = await findMedia('photo', lines[i].replace(/^#+\s*/, ''), topic, used, signal);
    done += 1; onProgress?.(done, spots.length);
    return hit;
  }));
  for (let k = spots.length - 1; k >= 0; k -= 1) {
    const hit = found[k];
    if (hit) lines.splice(spots[k] + 1, 0, `![photo: ${lines[spots[k]].replace(/^#+\s*/, '').replace(/[[\]]/g, '')}](${hit.url})`, `Source: ${hit.credit}`);
  }
  return lines.join('\n');
}

/** The file itself, for putting inside a .pptx or .docx: { data: 'image/png;base64,...', bytes, mime, width, height }. */
export async function download(url, { maxBytes = 16e6 } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  const blob = await res.blob();
  if (blob.size > maxBytes) throw new Error('too large');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const mime = blob.type || (/\.gif$/i.test(url) ? 'image/gif' : /\.mp4$/i.test(url) ? 'video/mp4' : 'image/jpeg');
  let width = 1280; let height = 720;
  if (mime.startsWith('image/') && typeof createImageBitmap === 'function') {
    try { const bitmap = await createImageBitmap(blob); width = bitmap.width; height = bitmap.height; bitmap.close?.(); } catch { /* keep 16:9 */ }
  }
  return { data: `${mime};base64,${btoa(binary)}`, bytes, mime, width, height };
}

/** Text as a slide or document shows it: no Markdown marks, list signs, emoji ticks or table bars. */
export function cleanText(line) {
  return String(line || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(?:[-*•–—]+|\d+[.)])\s+/, '')
    .replace(/^(?:\s|✅|❌|✔️|☑️|⚠️|👉|➡️|🔹|🔸|▪️|•|\uFE0F)+/u, '')
    .replace(/^\s*\|+|\|+\s*$/g, '')
    .replace(/\s*\|\s*/g, ' – ')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Every ```mermaid block in `text` that draws, kept; one that does not is
 * removed. A model-written flowchart with a stray "C --> ----" showed
 * "Syntax error in text" on the slide (phone, 2026-11-23).
 */
export async function keepDrawable(text) {
  const source = String(text || '');
  if (!/```mermaid/i.test(source)) return source;
  // Parsed, not drawn: drawing can fail on a phone for reasons that are not
  // the diagram's, and a good flowchart was dropped (2026-11-23).
  const { mermaidParses } = await import('../components/MermaidDiagram.jsx');
  const parts = source.split(/(```mermaid[^\n]*\n[\s\S]*?\n```)/i);
  const out = [];
  for (const part of parts) {
    const m = /^```mermaid[^\n]*\n([\s\S]*?)\n```$/i.exec(part);
    if (!m) { out.push(part); continue; }
    if (await mermaidParses(m[1])) out.push(part);
  }
  return out.join('').replace(/\n{3,}/g, '\n\n');
}
