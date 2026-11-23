/**
 * Scholar: SMARAN's research assistant, the same code on the PC and the phone.
 *
 * What it does (the features people pay research tools for, free here):
 *  - search 250M+ papers (OpenAlex): filters for years, open access, type;
 *    sort by relevance, citations or date; cited-by, references, related;
 *  - a consensus meter: does the research say yes, possibly or no, from the
 *    papers' own abstracts, each paper's finding and study type shown;
 *  - smart citations: how later papers cite one (supporting, contrasting,
 *    mentioning), from the citing sentences (Semantic Scholar);
 *  - a literature-review table with any columns (method, sample, results...);
 *  - chat with a paper (PDF or abstract) with page references;
 *  - writing help: continue, paraphrase, academic tone, simplify, grammar
 *    check, translate - for the Office Suite and on its own.
 * Answers use only the papers' text; a paper is never invented, and a claim
 * names the paper [n] it came from.
 */
// Loaded when used, so the pure parts can be tested in Node.
async function apiFetch(path, options) {
  const { API_BASE, fetchWithAuth } = await import('../context/AuthContext');
  return fetchWithAuth(`${API_BASE}${path}`, options);
}

const OPENALEX = 'https://api.openalex.org';
const S2 = 'https://api.semanticscholar.org/graph/v1';

/** A Semantic Scholar call: the phone's native HTTP (no CORS), else the computer's proxy. */
async function s2Get(path) {
  const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
  if (Capacitor?.isNativePlatform?.() && CapacitorHttp && await noBackend()) {
    for (const wait of [0, 2000, 5000]) {
      await new Promise((r) => setTimeout(r, wait));
      const res = await CapacitorHttp.get({ url: `${S2}/${path}`, responseType: 'json', connectTimeout: 20000, readTimeout: 30000 });
      if (res.status === 429) continue;
      if (res.status === 404) throw new Error('No citing sentences are known for this paper yet.');
      if (res.status >= 300) throw new Error(`The citation service failed (${res.status}).`);
      return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    }
    throw new Error('The citation service is busy. Try again in a minute.');
  }
  const res = await apiFetch(`/api/scholar/s2?${new URLSearchParams({ path })}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || 'The citation service failed.');
  return res.json();
}

/* ── the model ── */

async function noBackend() {
  const { isNativeApp, loadLink } = await import('./hostLink');
  return isNativeApp() && !loadLink()?.url;
}

/** One reply from the AI: the computer's models on the PC, the phone's own AI on the phone. */
export async function ask(messages, { onToken } = {}) {
  if (await noBackend()) {
    const { getModel, getProvider, loadKeys, streamReply } = await import('./standalone.js');
    const provider = getProvider();
    if (!provider) throw new Error('Choose an AI in Settings → AI Provider.');
    return String(await streamReply({ provider, model: getModel(), key: loadKeys()[provider], messages, onToken }) || '').trim();
  }
  const res = await apiFetch('/api/scholar/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `The AI did not answer (${res.status}).`);
  return (await res.json()).text || '';
}

/** JSON out of a model reply (first [...] or {...}), or null. */
export function jsonOf(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  for (const [a, b] of [['[', ']'], ['{', '}']]) {
    const i = s.indexOf(a); const j = s.lastIndexOf(b);
    if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch { /* next */ } }
  }
  return null;
}

/* ── papers ── */

export function abstractOf(inverted) {
  if (!inverted) return '';
  const words = [];
  for (const [w, places] of Object.entries(inverted)) for (const p of places) words[p] = w;
  return words.filter(Boolean).join(' ');
}

const TYPES = { article: 'Article', review: 'Review', preprint: 'Preprint', 'book-chapter': 'Book chapter', book: 'Book', dissertation: 'Thesis', dataset: 'Dataset' };

export function paperOf(w) {
  const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//i, '');
  return {
    id: String(w.id || '').replace('https://openalex.org/', ''),
    title: (w.display_name || w.title || '').replace(/<[^>]+>/g, ''),
    year: w.publication_year || null,
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    venue: w.primary_location?.source?.display_name || '',
    cited: w.cited_by_count || 0,
    abstract: abstractOf(w.abstract_inverted_index),
    doi,
    pdf: w.best_oa_location?.pdf_url || w.open_access?.oa_url || '',
    open: !!w.open_access?.is_oa,
    type: TYPES[w.type] || (w.type ? w.type[0].toUpperCase() + w.type.slice(1) : 'Article'),
    topics: (w.topics || []).slice(0, 3).map((t) => t.display_name),
  };
}

const FIELDS = 'id,doi,display_name,publication_year,authorships,primary_location,cited_by_count,abstract_inverted_index,best_oa_location,open_access,type,topics';

async function openalex(params) {
  const res = await fetch(`${OPENALEX}/works?${new URLSearchParams({ select: FIELDS, ...params })}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Paper search failed (${res.status}). Try again in a moment.`);
  const data = await res.json();
  return { total: data.meta?.count || 0, papers: (data.results || []).map(paperOf) };
}

/**
 * Papers for a query. opts: {from, to, open, type ('review'|'article'|...),
 * sort ('relevance'|'cited'|'new'), page, per}
 */
export function search(query, opts = {}) {
  const filter = [];
  if (opts.from || opts.to) filter.push(`publication_year:${opts.from || 1800}-${opts.to || new Date().getFullYear()}`);
  if (opts.open) filter.push('open_access.is_oa:true');
  if (opts.type) filter.push(`type:${opts.type}`);
  const params = { search: query, per_page: String(opts.per || 20), page: String(opts.page || 1) };
  if (filter.length) params.filter = filter.join(',');
  if (opts.sort === 'cited') params.sort = 'cited_by_count:desc';
  if (opts.sort === 'new') params.sort = 'publication_date:desc';
  return openalex(params);
}

/** Papers that cite `paper`, papers it cites, or papers like it. */
export function linked(paper, how, page = 1) {
  const filter = { citedBy: `cites:${paper.id}`, references: `cited_by:${paper.id}`, related: `related_to:${paper.id}` }[how];
  return openalex({ filter, per_page: '20', page: String(page), sort: how === 'related' ? 'cited_by_count:desc' : 'cited_by_count:desc' });
}

/** The paper behind a DOI. */
export async function byDoi(doi) {
  const res = await fetch(`${OPENALEX}/works/doi:${encodeURIComponent(doi.replace(/^https?:\/\/doi\.org\//i, ''))}?select=${FIELDS}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('No paper with that DOI.');
  return paperOf(await res.json());
}

/** A paper as a reference for the Office Suite's library (utils/citations.js). */
export function asReference(p) {
  return {
    type: p.type === 'Book' ? 'book' : 'article', title: p.title, year: p.year ? String(p.year) : '',
    authors: p.authors.slice(0, 20).map((name) => { const parts = name.trim().split(/\s+/); return { family: parts.pop() || name, given: parts.join(' ') }; }),
    container: p.venue, doi: p.doi, url: p.doi ? `https://doi.org/${p.doi}` : '',
  };
}

/* ── the consensus meter ── */

const SNAPSHOT_SYSTEM = 'You read research abstracts for a question. For each numbered paper reply in a JSON array, one object per paper: '
  + '{"n": number, "answer": "yes"|"possibly"|"no"|"unrelated", "finding": "its main finding on the question in one plain sentence", '
  + '"design": "study design (e.g. RCT, meta-analysis, survey, simulation, case study, review) or \'\'", "sample": "population and size or \'\'"}. '
  + 'Judge ONLY from the abstract given. If the question is not yes/no, "yes" means the paper supports the main idea of the question. Reply with the JSON only.';

/**
 * Consensus for a question: {papers (with answer/finding/design/sample),
 * meter {yes, possibly, no, total}, summary (with [n] marks)}.
 */
export async function consensus(question, { onStep = () => {}, opts = {} } = {}) {
  onStep('Searching papers', 10);
  let { papers } = await search(question, { per: 25, ...opts });
  papers = papers.filter((p) => p.abstract.length > 120).slice(0, 12);
  if (!papers.length) return { papers: [], meter: { yes: 0, possibly: 0, no: 0, total: 0 }, summary: 'No papers with abstracts were found. Try other words.' };
  onStep(`Reading ${papers.length} abstracts`, 35);
  const listed = papers.map((p, i) => `[${i + 1}] ${p.title} (${p.year || 'n.d.'})\n${p.abstract.slice(0, 1400)}`).join('\n\n');
  const judged = jsonOf(await ask([{ role: 'system', content: SNAPSHOT_SYSTEM }, { role: 'user', content: `Question: ${question}\n\n${listed}` }])) || [];
  for (const j of Array.isArray(judged) ? judged : []) {
    const p = papers[(Number(j.n) || 0) - 1];
    if (!p) continue;
    p.answer = ['yes', 'possibly', 'no'].includes(j.answer) ? j.answer : 'unrelated';
    p.finding = String(j.finding || '').slice(0, 300);
    p.design = String(j.design || '').slice(0, 60);
    p.sample = String(j.sample || '').slice(0, 80);
  }
  const used = papers.filter((p) => p.answer && p.answer !== 'unrelated');
  const meter = { yes: 0, possibly: 0, no: 0, total: used.length };
  for (const p of used) meter[p.answer] += 1;
  onStep('Writing the summary', 70);
  const summary = await ask([
    { role: 'system', content: 'Summarise what the research says, in 4-6 sentences of plain language. Use ONLY the findings given; after each claim put the paper number like [3]. Say where papers disagree and what is still unknown. No headings, no list.' },
    { role: 'user', content: `Question: ${question}\n\n${papers.map((p, i) => (p.finding ? `[${i + 1}] (${p.answer}; ${p.design || 'study'}) ${p.finding}` : '')).filter(Boolean).join('\n')}` },
  ]);
  onStep('Done', 100);
  return { papers, meter, summary: keepCitations(summary, papers.length) };
}

/** [n] marks only for papers that exist. */
export function keepCitations(text, count) {
  return String(text || '').replace(/\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g, (m, inner) => {
    const ok = inner.split(/\s*[,–-]\s*/).every((n) => Number(n) >= 1 && Number(n) <= count);
    return ok ? m : '';
  });
}

/* ── smart citations ── */

/**
 * How later papers cite `paper`: {supporting, contrasting, mentioning, items
 * [{title, year, text, stance}]} from the citing sentences.
 */
export async function citationStances(paper, { onStep = () => {} } = {}) {
  onStep('Reading the sentences that cite it', 15);
  let id = paper.doi ? `DOI:${paper.doi}` : '';
  if (!id) {
    // No DOI: the same paper found by its title.
    const m = await s2Get(`paper/search/match?${new URLSearchParams({ query: paper.title.slice(0, 300), fields: 'title' })}`).catch(() => null);
    id = m?.data?.[0]?.paperId || '';
    if (!id) throw new Error('No citing sentences are known for this paper yet.');
  }
  const data = await s2Get(`paper/${id}/citations?fields=title,year,contexts,intents&limit=100`);
  const rows = (data.data || []).filter((r) => r.contexts?.length).slice(0, 40);
  const items = rows.map((r) => ({ title: r.citingPaper?.title || '', year: r.citingPaper?.year || '', text: r.contexts[0].slice(0, 500), intents: r.intents || [] }));
  if (!items.length) return { supporting: 0, contrasting: 0, mentioning: 0, items };
  onStep(`Classifying ${items.length} citations`, 45);
  const judged = jsonOf(await ask([
    { role: 'system', content: 'Each numbered sentence cites the paper titled below. Say how: "supporting" (its results agree with or confirm it), "contrasting" (disagree, fail to replicate, criticise), or "mentioning" (just refers to it). Reply with a JSON array of the words in order, nothing else.' },
    { role: 'user', content: `Cited paper: ${paper.title}\n\n${items.map((it, i) => `${i + 1}. ${it.text}`).join('\n')}` },
  ])) || [];
  const tally = { supporting: 0, contrasting: 0, mentioning: 0 };
  items.forEach((it, i) => {
    const s = String(judged[i] || '').toLowerCase();
    it.stance = s in tally ? s : 'mentioning';
    tally[it.stance] += 1;
  });
  onStep('Done', 100);
  return { ...tally, items };
}

/* ── literature review table ── */

export const DEFAULT_COLUMNS = ['Aim', 'Method', 'Sample / data', 'Key findings', 'Limitations'];

/** Rows of `columns` for each paper, from its abstract (or full text when given). */
export async function reviewTable(papers, columns = DEFAULT_COLUMNS, { onStep = () => {} } = {}) {
  const rows = [];
  for (let i = 0; i < papers.length; i += 5) {
    const part = papers.slice(i, i + 5);
    onStep(`Reading papers ${i + 1}-${i + part.length} of ${papers.length}`, Math.round(10 + (80 * i) / papers.length));
    const got = jsonOf(await ask([
      { role: 'system', content: `Fill a literature-review table. For each numbered paper return an object with exactly these keys: ${JSON.stringify(columns)}. Each value is a short phrase taken from the text; "Not reported" when the text does not say. Reply with a JSON array in paper order, nothing else.` },
      { role: 'user', content: part.map((p, k) => `[${k + 1}] ${p.title} (${p.year || 'n.d.'})\n${(p.fullText || p.abstract || '(no abstract)').slice(0, 2500)}`).join('\n\n') },
    ])) || [];
    part.forEach((p, k) => rows.push({ paper: p, cells: columns.map((c) => String((got[k] || {})[c] || 'Not reported')) }));
  }
  onStep('Done', 100);
  return rows;
}

/** The table as Markdown for the Office Suite (with a "Table:" caption line). */
export function tableMarkdown(rows, columns, caption = 'Literature review') {
  const cell = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ');
  return [`Table: ${caption}`, '', `| Paper | ${columns.join(' | ')} |`, `| --- | ${columns.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${cell(`${r.paper.authors[0]?.split(' ').pop() || ''}${r.paper.authors.length > 1 ? ' et al.' : ''} (${r.paper.year || 'n.d.'})`)} | ${r.cells.map(cell).join(' | ')} |`)].join('\n');
}

/* ── chat with a paper ── */

/** Pages of text of a PDF: uploaded `file`, or the open-access `url`. */
export async function pdfPages({ file, url }) {
  if (await noBackend()) throw new Error('Reading PDFs needs the SMARAN computer app linked to this phone. You can still chat about the abstract.');
  let res;
  if (file) {
    const form = new FormData(); form.append('file', file);
    res = await apiFetch('/api/scholar/pdf', { method: 'POST', body: form });
  } else {
    res = await apiFetch('/api/scholar/pdf-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || 'The PDF could not be read.');
  return (await res.json()).pages || [];
}

const words = (s) => String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || [];

/** The passages of `pages` that best match `question` (simple BM25). */
export function bestPassages(pages, question, k = 6) {
  const chunks = [];
  pages.forEach((text, p) => {
    const parts = String(text).split(/\n{2,}|(?<=\.)\s+(?=[A-Z])/).reduce((acc, s) => {
      if (!acc.length || acc[acc.length - 1].length > 700) acc.push(s); else acc[acc.length - 1] += ` ${s}`;
      return acc;
    }, []);
    for (const t of parts) if (t.trim().length > 40) chunks.push({ page: p + 1, text: t.trim() });
  });
  const q = [...new Set(words(question))];
  const df = Object.fromEntries(q.map((w) => [w, chunks.filter((c) => c.words?.has?.(w) || words(c.text).includes(w)).length]));
  const avg = chunks.reduce((a, c) => a + c.text.length, 0) / (chunks.length || 1);
  const scored = chunks.map((c) => {
    const ws = words(c.text);
    let score = 0;
    for (const w of q) {
      const tf = ws.filter((x) => x === w).length;
      if (!tf) continue;
      const idf = Math.log(1 + (chunks.length - df[w] + 0.5) / (df[w] + 0.5));
      score += idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * c.text.length) / avg)));
    }
    return { ...c, score };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, k).filter((c) => c.score > 0);
}

/** An answer about a paper, citing pages as (p. n). */
export async function askPaper(paper, pages, question, history = [], { onToken } = {}) {
  const passages = pages?.length ? bestPassages(pages, question) : [];
  const context = passages.length
    ? passages.map((c) => `(p. ${c.page}) ${c.text}`).join('\n\n')
    : `Abstract: ${paper.abstract || '(none)'}`;
  return ask([
    { role: 'system', content: `You answer questions about one research paper using ONLY the ${passages.length ? 'excerpts' : 'abstract'} given. ${passages.length ? 'Cite the page after each claim like (p. 4).' : 'Only the abstract is available, so do not cite pages; if the abstract does not say, tell the person to load the full text.'} If the text does not contain the answer, say so plainly. Explain jargon simply. Never guess. Plain text: no asterisks, no Markdown.` },
    ...history.slice(-6),
    { role: 'user', content: `Paper: ${paper.title} (${paper.year || 'n.d.'}), ${paper.authors.slice(0, 3).join(', ')}\n\nExcerpts:\n${context}\n\nQuestion: ${question}` },
  ], { onToken: onToken && ((t) => onToken(plain(t))) }).then(plain);
}

/** Model Markdown as plain text: no ** or __, bullets as •. */
export function plain(text) {
  return String(text || '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/^\s*[*-]\s+/gm, '• ').replace(/^#{1,6}\s+/gm, '').replace(/\*\*/g, '');
}

/* ── writing help ── */

export const WRITING_TOOLS = {
  continue: { label: 'Continue writing', system: 'Continue the text in the same voice for 2-4 sentences. Reply with only the new sentences.' },
  paraphrase: { label: 'Paraphrase', system: 'Paraphrase the text: same meaning, new wording, same length. Keep citations like [@key] or [3] exactly. Reply with only the new text.' },
  academic: { label: 'Make academic', system: 'Rewrite in a formal academic tone, precise and concise. Keep citations exactly. Reply with only the new text.' },
  simplify: { label: 'Simplify', system: 'Rewrite so a first-year student understands it. Keep citations exactly. Reply with only the new text.' },
  shorten: { label: 'Shorten', system: 'Shorten to about half, keeping every key point and citation. Reply with only the new text.' },
  expand: { label: 'Expand', system: 'Expand with more explanation and transitions, without inventing facts, data or sources. Keep citations exactly. Reply with only the new text.' },
  grammar: { label: 'Fix grammar', system: 'Correct grammar, spelling, punctuation and word choice. Change nothing else. Keep citations exactly. Reply with only the corrected text.' },
  check: {
    label: 'Language check',
    system: 'Check the text for grammar, spelling, clarity, wordiness, passive voice and informal words. Reply with a JSON array of {"original": exact words from the text, "suggestion": replacement, "why": short reason}. At most 25 items. JSON only.',
  },
  outline: { label: 'Outline', system: 'Write an outline for the topic as Markdown headings (#, ##) with one line under each saying what goes there.' },
  title: { label: 'Suggest titles', system: 'Suggest 5 titles for this text, one per line, no numbering.' },
  abstract: { label: 'Write abstract', system: 'Write a structured abstract (Background, Methods, Results, Conclusion) of 200-250 words from the text, using only what it says.' },
  translate: { label: 'Translate', system: 'Translate the text into LANGUAGE, keeping citations and the academic register. Reply with only the translation.' },
};

export async function write(tool, text, { language = 'English', onToken } = {}) {
  const t = WRITING_TOOLS[tool];
  if (!t) throw new Error('Unknown tool');
  const reply = await ask([{ role: 'system', content: t.system.replace('LANGUAGE', language) }, { role: 'user', content: text }], { onToken });
  if (tool === 'check') {
    const items = jsonOf(reply);
    return Array.isArray(items) ? items.filter((i) => i && i.original && text.includes(i.original) && i.suggestion !== i.original) : [];
  }
  const out = reply.replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/, '$1').trim();
  return tool === 'outline' ? out : plain(out);
}

/* ── research report (deep research into a document) ── */

/** A cited literature review in Markdown, from `papers`, ending with [[bibliography]]-ready keys. */
export async function literatureReview(question, papers, keys, { onStep = () => {}, onToken } = {}) {
  onStep('Writing the review', 50);
  const listed = papers.map((p, i) => `@${keys[i]}: ${p.title} (${p.year || 'n.d.'}). ${p.finding || p.abstract.slice(0, 700)}`).join('\n\n');
  const text = await ask([
    { role: 'system', content: 'Write a literature review in Markdown with "#" section headings: Introduction, themes (2-4 sections named for the themes), Gaps and future research, Conclusion. Use ONLY the works given; cite them as [@key] after each claim. Put a comparison as a Markdown table with a "Table: ..." line above. End with a line "[[bibliography]]".' },
    { role: 'user', content: `Topic: ${question}\n\nWorks:\n${listed}` },
  ], { onToken });
  const valid = new Set(keys);
  const clean = text.replace(/\[@([\w:-]+)\]/g, (m, k) => (valid.has(k) ? m : '')).replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/, '$1');
  return clean.includes('[[bibliography]]') ? clean : `${clean.trim()}\n\n[[bibliography]]`;
}
