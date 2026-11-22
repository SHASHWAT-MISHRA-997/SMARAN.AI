/*
 * References and citations for documents, as Mendeley / Zotero do them in
 * Word (owner, 2026-11-23): a library of references, "[@key]" in the text
 * where a work is cited, "[[bibliography]]" where the list goes, and one of
 * the usual styles. Same rules in backend/app/citations.py for exports.
 *
 * A reference: { key, type: article|book|chapter|conference|report|thesis|web,
 *   title, authors: [{ family, given }], year, container (journal / book /
 *   proceedings / site), volume, issue, pages, publisher, place, edition,
 *   doi, url, accessed }
 */

export const STYLES = [
  ['apa', 'APA 7th'], ['ieee', 'IEEE'], ['harvard', 'Harvard'], ['mla', 'MLA 9th'],
  ['vancouver', 'Vancouver'], ['chicago', 'Chicago (author-date)'],
];
export const NUMERIC = new Set(['ieee', 'vancouver']);
export const CITE = /\[@([A-Za-z0-9_:.\-]+(?:\s*;\s*@[A-Za-z0-9_:.\-]+)*)\]/g;

const initial = (given = '') => given.split(/[\s.-]+/).filter(Boolean).map((g) => `${g[0].toUpperCase()}.`).join(' ');
const initialsTight = (given = '') => given.split(/[\s.-]+/).filter(Boolean).map((g) => g[0].toUpperCase()).join('');
const fam = (a) => a.family || a.literal || '';

/** A citation key from the first author and the year: "smith2021", "smith2021b". */
export function makeKey(ref, taken = new Set()) {
  const base = `${(fam(ref.authors?.[0] || {}) || ref.title || 'ref').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'ref'}${ref.year || ''}`;
  let key = base;
  for (let n = 0; taken.has(key); n += 1) key = `${base}${String.fromCharCode(98 + n)}`;
  return key;
}

/** The order works are first cited in, for the numeric styles: Map(key -> n). */
export function citationOrder(text) {
  const order = new Map();
  for (const m of String(text || '').matchAll(CITE)) {
    for (const key of m[1].split(/\s*;\s*/).map((k) => k.replace(/^@/, ''))) if (!order.has(key)) order.set(key, order.size + 1);
  }
  return order;
}

function names(authors, style) {
  const list = (authors || []).filter((a) => fam(a));
  if (!list.length) return '';
  if (style === 'apa') {
    const f = list.map((a) => `${fam(a)}, ${initial(a.given)}`.trim().replace(/,\s*$/, ''));
    if (f.length === 1) return f[0];
    if (f.length <= 20) return `${f.slice(0, -1).join(', ')}, & ${f[f.length - 1]}`;
    return `${f.slice(0, 19).join(', ')}, … ${f[f.length - 1]}`;
  }
  if (style === 'ieee') {
    const f = list.map((a) => `${initial(a.given)} ${fam(a)}`.trim());
    if (f.length > 6) return `${f[0]} et al.`;
    return f.length <= 2 ? f.join(' and ') : `${f.slice(0, -1).join(', ')}, and ${f[f.length - 1]}`;
  }
  if (style === 'vancouver') {
    const f = list.map((a) => `${fam(a)} ${initialsTight(a.given)}`.trim());
    return f.length > 6 ? `${f.slice(0, 6).join(', ')}, et al` : f.join(', ');
  }
  if (style === 'harvard') {
    const f = list.map((a) => `${fam(a)}, ${initial(a.given)}`.trim().replace(/,\s*$/, ''));
    return f.length <= 1 ? f.join('') : `${f.slice(0, -1).join(', ')} and ${f[f.length - 1]}`;
  }
  // MLA and Chicago: first author inverted, the rest in order.
  const first = `${fam(list[0])}${list[0].given ? `, ${list[0].given}` : ''}`;
  if (list.length === 1) return first;
  if (style === 'mla' && list.length > 2) return `${first}, et al`;
  const rest = list.slice(1).map((a) => `${a.given ? `${a.given} ` : ''}${fam(a)}`);
  return list.length === 2 ? `${first}, and ${rest[0]}` : `${first}, ${rest.slice(0, -1).join(', ')}, and ${rest[rest.length - 1]}`;
}

const end = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
const doiUrl = (r) => (r.doi ? `https://doi.org/${String(r.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}` : r.url || '');

/** One entry of the reference list. `n` is its number in the numeric styles. */
export function formatReference(r, style = 'apa', n = 0) {
  const year = r.year || 'n.d.';
  const title = r.title || 'Untitled';
  const cont = r.container || '';
  const vol = r.volume || ''; const iss = r.issue || ''; const pages = r.pages || '';
  const link = doiUrl(r);
  const article = ['article', 'conference', 'chapter'].includes(r.type) || (cont && r.type !== 'book' && r.type !== 'web');
  switch (style) {
    case 'ieee': {
      const who = names(r.authors, 'ieee');
      const parts = [`[${n}]`, who ? `${who},` : '', article ? `"${title}," ${cont ? `${cont},` : ''}` : `${title}.`];
      if (r.type === 'book') parts.push(`${r.place ? `${r.place}: ` : ''}${r.publisher || ''}${r.publisher ? ',' : ''} ${year}.`);
      else if (r.type === 'web') parts.push(`${cont ? `${cont}. ` : ''}Accessed: ${r.accessed || year}. [Online]. Available: ${r.url || link}`);
      else parts.push([vol && `vol. ${vol}`, iss && `no. ${iss}`, pages && `pp. ${pages}`, year].filter(Boolean).join(', ') + (r.doi ? `, doi: ${r.doi}.` : '.'));
      return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').replace(/,\s*\./g, '.');
    }
    case 'vancouver': {
      const who = names(r.authors, 'vancouver');
      if (r.type === 'book') return `${n}. ${who ? `${who}. ` : ''}${end(title)} ${r.edition ? `${r.edition} ed. ` : ''}${r.place ? `${r.place}: ` : ''}${r.publisher || ''}; ${year}.`.replace(/\s+/g, ' ');
      return `${n}. ${who ? `${who}. ` : ''}${end(title)} ${cont ? `${cont}. ` : ''}${year}${vol ? `;${vol}` : ''}${iss ? `(${iss})` : ''}${pages ? `:${pages}` : ''}.${r.doi ? ` doi:${r.doi}` : ''}`.replace(/\s+/g, ' ');
    }
    case 'harvard': {
      const who = names(r.authors, 'harvard') || title;
      if (r.type === 'book') return `${who} (${year}) ${title}. ${r.edition ? `${r.edition} edn. ` : ''}${r.place ? `${r.place}: ` : ''}${r.publisher || ''}.`.replace(/\s+/g, ' ');
      return `${who} (${year}) '${title}', ${cont}${vol ? `, ${vol}` : ''}${iss ? `(${iss})` : ''}${pages ? `, pp. ${pages}` : ''}.${link ? ` Available at: ${link}` : ''}`.replace(/\s+/g, ' ');
    }
    case 'mla': {
      const who = names(r.authors, 'mla');
      if (r.type === 'book') return `${who ? `${end(who)} ` : ''}${end(title)} ${r.publisher ? `${r.publisher}, ` : ''}${year}.`.replace(/\s+/g, ' ');
      return `${who ? `${end(who)} ` : ''}"${end(title)}" ${cont ? `${cont}, ` : ''}${[vol && `vol. ${vol}`, iss && `no. ${iss}`, year, pages && `pp. ${pages}`].filter(Boolean).join(', ')}.${link ? ` ${link}.` : ''}`.replace(/\s+/g, ' ');
    }
    case 'chicago': {
      const who = names(r.authors, 'chicago');
      if (r.type === 'book') return `${who ? `${end(who)} ` : ''}${year}. ${end(title)} ${r.place ? `${r.place}: ` : ''}${r.publisher || ''}.`.replace(/\s+/g, ' ');
      return `${who ? `${end(who)} ` : ''}${year}. "${end(title)}" ${cont}${vol ? ` ${vol}` : ''}${iss ? ` (${iss})` : ''}${pages ? `: ${pages}` : ''}.${link ? ` ${link}.` : ''}`.replace(/\s+/g, ' ');
    }
    default: { // APA 7
      const who = names(r.authors, 'apa');
      const head = who ? `${who} (${year}). ` : `${end(title)} (${year}). `;
      const name = who ? end(title) : '';
      if (r.type === 'book') return `${head}${name ? `${name} ` : ''}${r.edition ? `(${r.edition} ed.). ` : ''}${r.publisher ? `${r.publisher}.` : ''}${link ? ` ${link}` : ''}`.replace(/\s+/g, ' ').trim();
      if (r.type === 'web') return `${head}${name ? `${name} ` : ''}${cont ? `${cont}. ` : ''}${r.url || link}`.replace(/\s+/g, ' ').trim();
      const where = `${cont}${vol ? `, ${vol}` : ''}${iss ? `(${iss})` : ''}${pages ? `, ${pages}` : ''}`.replace(/^,\s*/, '');
      return `${head}${name ? `${name} ` : ''}${where ? `${where}.` : ''}${link ? ` ${link}` : ''}`.replace(/\s+/g, ' ').trim();
    }
  }
}

/** "(Smith & Lee, 2021)", "[3]", "(Smith 2021)" ... for the keys cited together. */
export function formatCitation(keys, refs, style = 'apa', order = new Map()) {
  const byKey = new Map((refs || []).map((r) => [r.key, r]));
  if (NUMERIC.has(style)) {
    const nums = keys.map((k) => order.get(k)).filter(Boolean).sort((a, b) => a - b);
    return style === 'ieee' ? nums.map((n) => `[${n}]`).join(', ') || '[?]' : `(${nums.join(', ') || '?'})`;
  }
  const one = (k) => {
    const r = byKey.get(k);
    if (!r) return `${k}?`;
    const list = (r.authors || []).filter((a) => fam(a));
    const and = style === 'apa' ? '&' : 'and';
    const who = !list.length ? (r.title || k).split(' ').slice(0, 3).join(' ')
      : list.length === 1 ? fam(list[0])
        : list.length === 2 && style !== 'mla' ? `${fam(list[0])} ${and} ${fam(list[1])}`
          : list.length === 2 ? `${fam(list[0])} and ${fam(list[1])}` : `${fam(list[0])} et al.`;
    if (style === 'mla') return who;
    return style === 'apa' || style === 'harvard' ? `${who}, ${r.year || 'n.d.'}` : `${who} ${r.year || 'n.d.'}`;
  };
  return `(${keys.map(one).join('; ')})`;
}

/** The whole text with every "[@key]" written in the style. */
export function renderCitations(text, refs, style = 'apa', order = citationOrder(text)) {
  return String(text || '').replace(CITE, (_, body) => formatCitation(body.split(/\s*;\s*/).map((k) => k.replace(/^@/, '')), refs, style, order));
}

/** The reference list: cited works in citation order (numeric) or by author (the rest). */
export function bibliography(text, refs, style = 'apa') {
  const order = citationOrder(text);
  const cited = (refs || []).filter((r) => order.has(r.key));
  const list = cited.length ? cited : (refs || []);
  if (NUMERIC.has(style)) return list.slice().sort((a, b) => (order.get(a.key) || 999) - (order.get(b.key) || 999)).map((r, i) => formatReference(r, style, order.get(r.key) || i + 1));
  return list.slice().sort((a, b) => `${fam(a.authors?.[0] || {}) || a.title}`.localeCompare(`${fam(b.authors?.[0] || {}) || b.title}`)).map((r) => formatReference(r, style));
}

export const BIB_HEADING = { apa: 'References', ieee: 'References', harvard: 'Reference list', mla: 'Works Cited', vancouver: 'References', chicago: 'References' };

/* ── importing: BibTeX (Mendeley, Zotero, Google Scholar) and RIS ────────── */

const splitAuthors = (s) => String(s || '').split(/\s+and\s+/i).map((a) => {
  const t = a.replace(/[{}]/g, '').trim();
  if (!t) return null;
  if (t.includes(',')) { const [family, given] = t.split(/,\s*/); return { family: family.trim(), given: (given || '').trim() }; }
  const parts = t.split(/\s+/);
  return { family: parts.pop(), given: parts.join(' ') };
}).filter(Boolean);

const BIB_TYPE = { article: 'article', book: 'book', inbook: 'chapter', incollection: 'chapter', inproceedings: 'conference', conference: 'conference', techreport: 'report', phdthesis: 'thesis', mastersthesis: 'thesis', misc: 'web', online: 'web', electronic: 'web' };

export function parseBibtex(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\s*\}/g)) {
    const fields = {};
    for (const f of m[3].matchAll(/(\w+)\s*=\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g)) fields[f[1].toLowerCase()] = (f[3] ?? f[4] ?? f[5] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    out.push({ key: m[2], type: BIB_TYPE[m[1].toLowerCase()] || 'article', title: fields.title || '', authors: splitAuthors(fields.author || fields.editor),
      year: (fields.year || fields.date || '').slice(0, 4), container: fields.journal || fields.booktitle || fields.journaltitle || fields.howpublished || '',
      volume: fields.volume || '', issue: fields.number || fields.issue || '', pages: (fields.pages || '').replace(/-+/g, '–'),
      publisher: fields.publisher || fields.institution || fields.school || '', place: fields.address || '', edition: fields.edition || '',
      doi: fields.doi || '', url: fields.url || '', accessed: fields.urldate || '' });
  }
  return out;
}

const RIS_TYPE = { JOUR: 'article', BOOK: 'book', CHAP: 'chapter', CONF: 'conference', CPAPER: 'conference', RPRT: 'report', THES: 'thesis', ELEC: 'web', WEB: 'web' };

export function parseRis(text) {
  const out = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])\s+-\s?(.*)$/.exec(line);
    if (!m) continue;
    const [, tag, value] = m;
    if (tag === 'TY') { cur = { type: RIS_TYPE[value.trim()] || 'article', authors: [], title: '', year: '' }; continue; }
    if (!cur) continue;
    if (tag === 'ER') { out.push(cur); cur = null; continue; }
    if (['AU', 'A1', 'A2'].includes(tag)) cur.authors.push(...splitAuthors(value));
    else if (['TI', 'T1'].includes(tag)) cur.title = value.trim();
    else if (['JO', 'JF', 'T2', 'BT'].includes(tag)) cur.container = cur.container || value.trim();
    else if (['PY', 'Y1', 'DA'].includes(tag)) cur.year = cur.year || value.trim().slice(0, 4);
    else if (tag === 'VL') cur.volume = value.trim();
    else if (tag === 'IS') cur.issue = value.trim();
    else if (tag === 'SP') cur.pages = value.trim();
    else if (tag === 'EP') cur.pages = `${cur.pages || ''}–${value.trim()}`;
    else if (tag === 'PB') cur.publisher = value.trim();
    else if (tag === 'CY') cur.place = value.trim();
    else if (tag === 'DO') cur.doi = value.trim();
    else if (tag === 'UR') cur.url = value.trim();
  }
  return out;
}

/** BibTeX or RIS, whichever the text is; each gets a key that is not taken. */
export function parseReferences(text, taken = new Set()) {
  const list = /^\s*TY\s+-/m.test(text) ? parseRis(text) : parseBibtex(text);
  return list.map((r) => { const key = r.key && !taken.has(r.key) ? r.key : makeKey(r, taken); taken.add(key); return { ...r, key }; });
}

/** A Crossref work (api.crossref.org) as a reference. */
export function fromCrossref(w) {
  const type = { 'journal-article': 'article', book: 'book', 'book-chapter': 'chapter', 'proceedings-article': 'conference', report: 'report', dissertation: 'thesis' }[w.type] || 'article';
  const date = w.issued?.['date-parts']?.[0] || w.published?.['date-parts']?.[0] || [];
  return { type, title: (w.title || [''])[0], authors: (w.author || []).map((a) => ({ family: a.family || a.name || '', given: a.given || '' })),
    year: date[0] ? String(date[0]) : '', container: (w['container-title'] || [''])[0], volume: w.volume || '', issue: w.issue || '',
    pages: (w.page || '').replace(/-+/g, '–'), publisher: w.publisher || '', doi: w.DOI || '', url: w.URL || '' };
}
