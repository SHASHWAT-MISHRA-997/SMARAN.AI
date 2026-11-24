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
    // Where the paper really is: its DOI (the publisher's page), else the
    // landing page the index records, else its OpenAlex record.
    url: doi ? `https://doi.org/${doi}` : (w.primary_location?.landing_page_url || (w.id ? String(w.id) : '')),
    pdf: w.best_oa_location?.pdf_url || w.open_access?.oa_url || '',
    open: !!w.open_access?.is_oa,
    type: TYPES[w.type] || (w.type ? w.type[0].toUpperCase() + w.type.slice(1) : 'Article'),
    topics: (w.topics || []).slice(0, 3).map((t) => t.display_name),
  };
}

const FIELDS = 'id,doi,display_name,publication_year,authorships,primary_location,cited_by_count,abstract_inverted_index,best_oa_location,open_access,type,topics';

async function openalex(params) {
  const res = await oaFetch(`${OPENALEX}/works?${new URLSearchParams({ select: FIELDS, ...params })}`, { signal: AbortSignal.timeout(30000) });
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
  const res = await oaFetch(`${OPENALEX}/works/doi:${encodeURIComponent(doi.replace(/^https?:\/\/doi\.org\//i, ''))}?select=${FIELDS}`, { signal: AbortSignal.timeout(20000) });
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

/**
 * One paper's verdict from a small model's reply, whatever shape it took:
 * "yes | finding | design", or a paragraph starting "Yes, according to...".
 */
export function judgeLine(line) {
  const text = plain(line).replace(/:\s*•\s*/g, ': ').replace(/\s*•\s*/g, '. ').replace(/\s+/g, ' ').trim();
  if (text.includes('|')) {
    const [a, f, d] = text.split('|').map((x) => x.trim());
    const answer = (/^\W*(yes|possibly|no|unrelated)\b/i.exec(a) || [])[1]?.toLowerCase() || 'unrelated';
    return { answer, finding: (f || '').slice(0, 300), design: (d || '').slice(0, 60) };
  }
  let answer = (/^\W*(yes|possibly|partly|no|unrelated)\b/i.exec(text) || [])[1]?.toLowerCase() || '';
  if (answer === 'partly') answer = 'possibly';
  if (/\b(does not|doesn't) (directly )?(address|quantify|measure|state|mention|study)|not directly|focuses on [^.]* rather than/i.test(text)) answer = answer === 'no' ? 'no' : 'unrelated';
  if (!answer) answer = 'unrelated';
  // The finding: the first sentence that reports something, without the verdict words.
  const sentences = text.replace(/^\W*(yes|possibly|partly|no)\b[,.:]?\s*/i, '').split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^(according to|based on) (the )?(provided )?abstract,?\s*/i, '').replace(/^specifically,?\s*/i, '').trim())
    .filter((s) => s.length > 25 && !s.endsWith(':'));
  const finding = sentences.find((s) => /\d/.test(s)) || sentences.find((s) => /found|show|result|improv|reduc|increas|outperform/i.test(s)) || sentences[0] || '';
  const design = (/\b(meta-analysis|systematic review|review|survey|simulation|case study|experiment|field study|randomi[sz]ed|interview|model)\b/i.exec(text) || [])[1] || '';
  return { answer, finding: finding.charAt(0).toUpperCase() + finding.slice(1, 300), design };
}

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
  const judged = jsonOf(await ask([{ role: 'system', content: SNAPSHOT_SYSTEM }, { role: 'user', content: `Question: ${question}\n\n${listed}` }]).catch(() => '')) || [];
  for (const j of Array.isArray(judged) ? judged : []) {
    const p = papers[(Number(j.n) || 0) - 1];
    if (!p) continue;
    p.answer = ['yes', 'possibly', 'no'].includes(j.answer) ? j.answer : 'unrelated';
    p.finding = String(j.finding || '').slice(0, 300);
    p.design = String(j.design || '').slice(0, 60);
    p.sample = String(j.sample || '').slice(0, 80);
  }
  // A small model (the phone's own) often cannot fill the form for twelve
  // papers at once: then each paper is judged alone, in one simple line.
  if (papers.filter((p) => p.finding).length < Math.ceil(papers.length / 2)) {
    papers = papers.slice(0, 8);
    for (const [i, p] of papers.entries()) {
      if (p.finding) continue;
      onStep(`Reading paper ${i + 1} of ${papers.length}`, 35 + Math.round((35 * i) / papers.length));
      const line = await ask([
        { role: 'system', content: 'Read the abstract and reply in exactly one line: ANSWER | FINDING | DESIGN. ANSWER is yes, possibly, no or unrelated (does this paper support the question?). FINDING is its main finding on the question in one sentence from the abstract. DESIGN is the study type (survey, simulation, case study, experiment, review...). Nothing else.' },
        { role: 'user', content: `Question: ${question}\n\nTitle: ${p.title}\nAbstract: ${p.abstract.slice(0, 1400)}` },
      ]).catch(() => '');
      Object.assign(p, judgeLine(line));
    }
  }
  const used = papers.filter((p) => p.answer && p.answer !== 'unrelated' && p.finding);
  const meter = { yes: 0, possibly: 0, no: 0, total: used.length };
  for (const p of used) meter[p.answer] += 1;
  if (!used.length) {
    onStep('Done', 100);
    return { papers, meter, summary: 'The papers found do not answer this question directly. Try more specific words, or open a paper below.' };
  }
  onStep('Writing the summary', 75);
  let summary = keepCitations(plain(await ask([
    { role: 'system', content: 'Summarise what the research says, in 3-6 sentences of plain language. Use ONLY the findings given - never your own knowledge; after each claim put the paper number like [3]. Say where papers disagree. Plain text: no headings, no list, no asterisks.' },
    { role: 'user', content: `Question: ${question}\n\n${papers.map((p, i) => (used.includes(p) ? `[${i + 1}] (${p.answer}; ${p.design || 'study'}) ${p.finding}` : '')).filter(Boolean).join('\n')}` },
  ])), papers.length);
  // A summary that cites no paper is the model's own opinion: the findings instead.
  if (!/\[\d/.test(summary)) summary = used.map((p) => `${p.finding} [${papers.indexOf(p) + 1}]`).join(' ');
  onStep('Done', 100);
  return { papers, meter, summary };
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
  const data = await s2Get(`paper/${id}/citations?fields=title,year,url,externalIds,contexts,intents&limit=100`);
  const rows = (data.data || []).filter((r) => r.contexts?.length).slice(0, 40);
  const items = rows.map((r) => ({ title: r.citingPaper?.title || '', year: r.citingPaper?.year || '', url: r.citingPaper?.externalIds?.DOI ? `https://doi.org/${r.citingPaper.externalIds.DOI}` : (r.citingPaper?.url || ''), text: r.contexts[0].slice(0, 500), intents: r.intents || [] }));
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
  // Every key in every citation group checked, "[@a; @b]" too - a mistyped
  // "@lavika206" slipped through when only single citations were checked.
  const clean = text.replace(/\[(@[^\]]+)\]/g, (m, inner) => {
    const keys = inner.split(/\s*;\s*/).map((k) => k.replace(/^@/, '').trim()).filter((k) => valid.has(k));
    return keys.length ? `[${keys.map((k) => `@${k}`).join('; ')}]` : '';
  }).replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/, '$1');
  return clean.includes('[[bibliography]]') ? clean : `${clean.trim()}\n\n[[bibliography]]`;
}

/* ── research tools ─────────────────────────────────────────────────────── */

/** Semantic Scholar's one-line summary of a paper, or '' (not every paper has one). */
export async function tldrOf(paper) {
  const id = paper.doi ? `DOI:${paper.doi}` : '';
  if (!id) return '';
  try {
    const data = await s2Get(`paper/${id}?fields=tldr`);
    return data?.tldr?.text || '';
  } catch { return ''; }
}

/**
 * A map of the literature around one paper (as Connected Papers / Litmaps
 * draw): its references, the papers citing it and similar papers, with the
 * real citation links between all of them, from OpenAlex.
 * {nodes: [paper + {role, x, y, r}], edges: [[from, to]]}
 */
export async function paperMap(paper, { onStep = () => {} } = {}) {
  onStep('Finding its references, citations and similar papers', 15);
  const pick = async (how, n) => (await linked(paper, how).catch(() => ({ papers: [] }))).papers.slice(0, n);
  const [refs, citing, related] = await Promise.all([pick('references', 14), pick('citedBy', 14), pick('related', 10)]);
  const byId = new Map([[paper.id, { ...paper, role: 'center' }]]);
  for (const [list, role] of [[refs, 'reference'], [citing, 'citing'], [related, 'similar']]) {
    for (const p of list) if (!byId.has(p.id)) byId.set(p.id, { ...p, role });
  }
  const nodes = [...byId.values()];
  onStep('Reading which of them cite each other', 55);
  const edges = [];
  const ids = nodes.map((n) => n.id);
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const res = await oaFetch(`${OPENALEX}/works?${new URLSearchParams({ filter: `openalex_id:${chunk.join('|')}`, select: 'id,referenced_works', per_page: '50' })}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) continue;
    for (const w of (await res.json()).results || []) {
      const from = String(w.id).replace('https://openalex.org/', '');
      for (const ref of w.referenced_works || []) {
        const to = String(ref).replace('https://openalex.org/', '');
        if (byId.has(to) && to !== from) edges.push([from, to]);
      }
    }
  }
  onStep('Laying out the map', 85);
  layout(nodes, edges);
  onStep('Done', 100);
  return { nodes, edges };
}

/** A small force-directed layout in a 1000x700 box (deterministic). */
export function layout(nodes, edges) {
  const W = 1000; const H = 700;
  const maxCited = Math.max(1, ...nodes.map((n) => n.cited || 0));
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2;
    const ring = n.role === 'center' ? 0 : n.role === 'reference' ? 230 : n.role === 'citing' ? 300 : 170;
    n.x = W / 2 + Math.cos(a) * ring; n.y = H / 2 + Math.sin(a) * ring * 0.8;
    n.r = 7 + 17 * Math.sqrt((n.cited || 0) / maxCited);
  });
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  for (let step = 0; step < 220; step += 1) {
    const fx = nodes.map(() => 0); const fy = nodes.map(() => 0);
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const dx = nodes[i].x - nodes[j].x; const dy = nodes[i].y - nodes[j].y;
        const d2 = Math.max(80, dx * dx + dy * dy); const f = 9000 / d2;
        const d = Math.sqrt(d2);
        fx[i] += (f * dx) / d; fy[i] += (f * dy) / d; fx[j] -= (f * dx) / d; fy[j] -= (f * dy) / d;
      }
    }
    for (const [a, b] of edges) {
      const i = index.get(a); const j = index.get(b);
      const dx = nodes[j].x - nodes[i].x; const dy = nodes[j].y - nodes[i].y;
      const d = Math.max(1, Math.sqrt(dx * dx + dy * dy)); const f = (d - 140) * 0.02;
      fx[i] += (f * dx) / d; fy[i] += (f * dy) / d; fx[j] -= (f * dx) / d; fy[j] -= (f * dy) / d;
    }
    nodes.forEach((n, i) => {
      if (n.role === 'center') { n.x = W / 2; n.y = H / 2; return; }
      fx[i] += (W / 2 - n.x) * 0.004; fy[i] += (H / 2 - n.y) * 0.004;
      n.x = Math.min(W - 30, Math.max(30, n.x + Math.max(-12, Math.min(12, fx[i]))));
      n.y = Math.min(H - 30, Math.max(30, n.y + Math.max(-12, Math.min(12, fy[i]))));
    });
  }
  return nodes;
}

/**
 * Where to publish (as Jane / Elsevier Journal Finder): the journals and
 * conferences that publish the papers most like this abstract, ranked by how
 * many of those papers they hold, with their real figures from OpenAlex.
 */
export async function journalFinder(abstract, { onStep = () => {} } = {}) {
  onStep('Finding published papers like yours', 15);
  // A whole abstract matched nothing (the search wants every word); its key
  // terms, most telling first, are searched instead - fewer if too few match.
  const terms = keyTerms(abstract, 8);
  const year = new Date().getFullYear();
  let works = [];
  for (const n of [6, 4, 3]) {
    const res = await oaFetch(`${OPENALEX}/works?${new URLSearchParams({ search: terms.slice(0, n).join(' '), per_page: '100', filter: `publication_year:${year - 8}-${year}`, select: 'id,display_name,primary_location,publication_year,cited_by_count' })}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`The search failed (${res.status}). Try again in a moment.`);
    works = (await res.json()).results || [];
    if (works.length >= 40) break;
  }
  const venues = new Map();
  works.forEach((w, rank) => {
    const s = w.primary_location?.source;
    if (!s?.id || !['journal', 'conference'].includes(s.type)) return;
    const v = venues.get(s.id) || { id: s.id.replace('https://openalex.org/', ''), name: s.display_name, type: s.type, matches: 0, score: 0, examples: [] };
    v.matches += 1; v.score += 1 / (1 + rank / 15);
    if (v.examples.length < 3) v.examples.push({ title: w.display_name, year: w.publication_year });
    venues.set(s.id, v);
  });
  const top = [...venues.values()].sort((a, b) => b.score - a.score).slice(0, 10);
  onStep('Reading each venue’s figures', 60);
  if (top.length) {
    const r2 = await oaFetch(`${OPENALEX}/sources?${new URLSearchParams({ filter: `openalex_id:${top.map((v) => v.id).join('|')}`, per_page: '20', select: 'id,display_name,is_oa,is_in_doaj,apc_usd,homepage_url,host_organization_name,summary_stats,works_count' })}`, { signal: AbortSignal.timeout(30000) });
    if (r2.ok) {
      for (const s of (await r2.json()).results || []) {
        const v = top.find((x) => s.id.endsWith(x.id));
        if (!v) continue;
        Object.assign(v, {
          publisher: s.host_organization_name || '', open: !!s.is_oa, doaj: !!s.is_in_doaj, apc: s.apc_usd ?? null,
          homepage: s.homepage_url || '', hIndex: s.summary_stats?.h_index ?? null,
          meanCitedness: s.summary_stats?.['2yr_mean_citedness'] ?? null, works: s.works_count ?? null,
        });
      }
    }
  }
  onStep('Done', 100);
  return { venues: top, papersSearched: works.length };
}

export const DIAGRAM_KINDS = {
  flowchart: { label: 'Flowchart', rule: 'a Mermaid flowchart: first line "flowchart TD", then nodes A["Short label"] --> B["Short label"]; decisions as C{"Question?"} with labelled arrows -->|Yes|' },
  block: { label: 'Block diagram', rule: 'a Mermaid block diagram drawn as a flowchart: first line "flowchart LR", a subgraph for each part of the system (subgraph X["Name"] ... end), arrows for data or signal flow' },
  sequence: { label: 'Sequence diagram', rule: 'a Mermaid sequence diagram: first line "sequenceDiagram", participants, then messages A->>B: text' },
  mindmap: { label: 'Mind map', rule: 'a Mermaid mindmap: first line "mindmap", then "  root((Topic))" and indented branches' },
  timeline: { label: 'Timeline', rule: 'a Mermaid timeline: first line "timeline", "title ...", then lines "period : event"' },
  classDiagram: { label: 'Architecture / classes', rule: 'a Mermaid class diagram: first line "classDiagram", classes with key fields and relations' },
};

/** Text -> a diagram that draws: Mermaid written by the AI, checked by drawing it, corrected if it does not. */
export async function textToDiagram(text, kind = 'flowchart', { onStep = () => {} } = {}) {
  const { mermaidParses } = await import('../components/MermaidDiagram.jsx');
  const k = DIAGRAM_KINDS[kind] || DIAGRAM_KINDS.flowchart;
  const messages = [
    { role: 'system', content: `Turn the text into ${k.rule}. Use only what the text says; short labels (2-6 words); 4-14 nodes. Reply with the Mermaid code only - no fence, no explanation.` },
    { role: 'user', content: String(text).slice(0, 6000) },
  ];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    onStep(attempt ? 'Correcting the diagram' : 'Drawing the diagram', 25 + attempt * 25);
    const reply = await ask(messages);
    const code = String(reply || '').replace(/```(?:mermaid)?/gi, '').trim();
    if (code && await mermaidParses(code)) { onStep('Done', 100); return code; }
    messages.push({ role: 'assistant', content: reply }, { role: 'user', content: 'That Mermaid code does not draw (syntax error). Write it again: valid Mermaid only, simpler labels, no quotes or brackets inside labels.' });
  }
  throw new Error('A diagram that draws could not be made from this text. Try shorter, clearer steps.');
}

/** Rows of a CSV / Excel file (first sheet) as {columns, rows, sheet}. */
export async function readTable(file) {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null }).filter((r) => r.some((c) => c !== null && c !== ''));
  if (grid.length < 2) throw new Error('No table was found in that file.');
  const width = Math.max(...grid.slice(0, 20).map((r) => r.length));
  let h = grid.findIndex((r) => r.filter((c) => c !== null && c !== '').length >= Math.max(2, width * 0.5));
  if (h < 0) h = 0;
  const columns = Array.from({ length: width }, (_, i) => String(grid[h][i] ?? `Column ${i + 1}`).trim());
  const rows = grid.slice(h + 1).map((r) => columns.map((_, i) => {
    const v = r[i];
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'string' && /^[-+]?[₹$€£]?\s*[\d,]+(\.\d+)?%?$/.test(v.trim())) return Number(v.replace(/[^\d.-]/g, ''));
    return v;
  }));
  return { columns, rows, sheet: wb.SheetNames[0] };
}

/** A chart computed exactly from the rows: group by `x`, `agg` of `y` (count needs no y). */
export function chartFrom(table, { x, y, agg = 'sum', type = 'bar', top = 20 }) {
  const xi = table.columns.indexOf(x); const yi = y ? table.columns.indexOf(y) : -1;
  if (xi < 0) throw new Error('Choose a column to group by.');
  if (agg !== 'count' && yi < 0) throw new Error('Choose a number column to add up.');
  const groups = new Map();
  for (const r of table.rows) {
    const key = r[xi] === null || r[xi] === '' ? '(blank)' : String(r[xi]);
    const g = groups.get(key) || { n: 0, sum: 0, vals: 0, min: Infinity, max: -Infinity };
    g.n += 1;
    const v = yi >= 0 ? Number(r[yi]) : NaN;
    if (Number.isFinite(v)) { g.sum += v; g.vals += 1; g.min = Math.min(g.min, v); g.max = Math.max(g.max, v); }
    groups.set(key, g);
  }
  const value = (g) => ({ count: g.n, sum: g.sum, avg: g.vals ? g.sum / g.vals : 0, min: g.vals ? g.min : 0, max: g.vals ? g.max : 0 })[agg];
  let entries = [...groups.entries()].map(([k, g]) => [k, Math.round(value(g) * 100) / 100]);
  const dateLike = entries.every(([k]) => /^\d{4}(-\d{2}){0,2}$/.test(k));
  entries = dateLike || type === 'line' ? entries.sort((a, b) => a[0].localeCompare(b[0])) : entries.sort((a, b) => b[1] - a[1]).slice(0, top);
  const label = agg === 'count' ? 'Count of rows' : `${{ sum: 'Total', avg: 'Average', min: 'Minimum', max: 'Maximum' }[agg]} ${y}`;
  return { type, title: `${label} by ${x}`, labels: entries.map((e) => e[0]), datasets: [{ label, data: entries.map((e) => e[1]) }] };
}

/** Passages across many PDFs that best match a question: [{file, page, text}]. */
export function bestAcross(docs, question, k = 8) {
  const all = [];
  for (const d of docs) for (const p of bestPassages(d.pages, question, 4)) all.push({ ...p, file: d.name });
  return all.sort((a, b) => b.score - a.score).slice(0, k);
}

/** An answer across several PDFs, citing [file, p. n]. */
export async function askLibrary(docs, question, history = [], { onToken } = {}) {
  const passages = bestAcross(docs, question);
  if (!passages.length) return 'None of the PDFs mention this. Try other words.';
  return plain(await ask([
    { role: 'system', content: "Answer using ONLY the excerpts from the person's PDFs. After each claim cite the source as [file name, p. N]. Where the PDFs disagree, say so. If they do not answer it, say so plainly. Never use outside knowledge. Plain text, no asterisks." },
    ...history.slice(-6),
    { role: 'user', content: `Excerpts:\n${passages.map((p) => `[${p.file}, p. ${p.page}] ${p.text}`).join('\n\n')}\n\nQuestion: ${question}` },
  ], { onToken: onToken && ((t) => onToken(plain(t))) }));
}

/** Plain words or LaTeX -> clean LaTeX for one equation. */
export async function toLatex(text) {
  const reply = await ask([
    { role: 'system', content: 'Convert the input into one LaTeX math expression (no $ signs, no \\begin{equation}, no explanation). If it is already LaTeX, return it cleaned. Reply with the LaTeX only.' },
    { role: 'user', content: String(text).slice(0, 2000) },
  ]);
  return String(reply || '').replace(/^```(?:latex|tex)?\s*|\s*```$/g, '').replace(/^\$+|\$+$/g, '').trim();
}

const STOP = new Set('a an the and or of in on for to with by from at as is are was were be been this that these those we our it its their which using use used based study paper results show shows show proposed propose new approach method methods model models analysis data increasingly while compare compared improve improves improved between into than also can may more most such each other both however replacing reducing including providing increasing making making given using strategies approach towards toward via within without among across'.split(' '));

/** The words that say what a text is about, most telling first. */
export function keyTerms(text, n = 8) {
  const words = String(text || '').toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
  const counts = new Map();
  words.forEach((w, i) => {
    if (STOP.has(w)) return;
    // Earlier (title, first sentence) and longer words say more.
    counts.set(w, (counts.get(w) || 0) + 1 + (i < 25 ? 1 : 0) + (w.length > 7 ? 0.5 : 0));
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

/* ── OpenAlex key (optional) ──
   Without a key OpenAlex shares one small free daily budget between everyone
   on the same internet connection (its notice, 2026-11-23). A person who
   uses Research heavily can add their own free key in Settings; it stays on
   this device and goes only to OpenAlex. */
export const OPENALEX_KEY = 'sm_openalex_key';
export function oaUrl(url) {
  let key = '';
  try { key = localStorage.getItem(OPENALEX_KEY) || ''; } catch { /* none */ }
  return key ? `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}` : url;
}
export const oaFetch = (url, init) => fetch(oaUrl(url), init);

/* ── reference check (retracted / not found / wrong details) ── */

const simple = (s) => String(s || '').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function titleMatch(a, b) {
  const x = new Set(simple(a).split(' ').filter((w) => w.length > 2));
  const y = new Set(simple(b).split(' ').filter((w) => w.length > 2));
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both += 1;
  return both / Math.max(x.size, y.size);
}

/**
 * Each reference checked against the published record: [{ref, status:
 * 'ok'|'retracted'|'mismatch'|'not-found', found, note}]. A reference whose
 * DOI leads to a different title, or that cannot be found at all, is said so -
 * that is how invented or mistyped references are caught.
 */
export async function checkReferences(refs, { onStep = () => {} } = {}) {
  const out = [];
  for (const [i, ref] of refs.entries()) {
    onStep(`Checking ${i + 1} of ${refs.length}`, Math.round(5 + (90 * i) / Math.max(1, refs.length)));
    let found = null;
    try {
      if (ref.doi) {
        const res = await oaFetch(`${OPENALEX}/works/doi:${encodeURIComponent(String(ref.doi).replace(/^https?:\/\/doi\.org\//i, ''))}?select=id,display_name,publication_year,is_retracted,cited_by_count,doi`, { signal: AbortSignal.timeout(20000) });
        if (res.ok) found = await res.json();
      }
      if (!found && ref.title) {
        const res = await oaFetch(`${OPENALEX}/works?${new URLSearchParams({ search: String(ref.title).slice(0, 250), per_page: '3', select: 'id,display_name,publication_year,is_retracted,cited_by_count,doi' })}`, { signal: AbortSignal.timeout(20000) });
        if (res.ok) found = ((await res.json()).results || []).sort((a, b) => titleMatch(ref.title, b.display_name) - titleMatch(ref.title, a.display_name))[0] || null;
        if (found && titleMatch(ref.title, found.display_name) < 0.6) found = null;
      }
    } catch { /* checked as not found */ }
    let status = 'ok'; let note = '';
    if (!found) { status = 'not-found'; note = 'No published work matches this reference - check the title and DOI, it may be mistyped or invented.'; }
    else if (found.is_retracted) { status = 'retracted'; note = 'This paper has been RETRACTED. Remove it or cite the retraction.'; }
    else if (ref.title && titleMatch(ref.title, found.display_name) < 0.5) { status = 'mismatch'; note = `The DOI leads to a different paper: "${found.display_name}".`; }
    else if (ref.year && found.publication_year && Math.abs(Number(ref.year) - found.publication_year) > 1) { status = 'mismatch'; note = `Year differs: the record says ${found.publication_year}.`; }
    out.push({ ref, status, note, found: found && { title: found.display_name, year: found.publication_year, cited: found.cited_by_count, doi: (found.doi || '').replace(/^https?:\/\/doi\.org\//i, '') } });
  }
  onStep('Done', 100);
  return out;
}

/* ── author profiles ── */

/** People matching a name: [{id, name, institution, works, cited, hIndex}]. */
export async function findAuthors(name) {
  const res = await oaFetch(`${OPENALEX}/authors?${new URLSearchParams({ search: name, per_page: '8', select: 'id,display_name,works_count,cited_by_count,summary_stats,last_known_institutions,topics' })}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`The author search failed (${res.status}).`);
  return ((await res.json()).results || []).map((a) => ({
    id: String(a.id).replace('https://openalex.org/', ''), name: a.display_name,
    institution: (a.last_known_institutions || [])[0]?.display_name || '', country: (a.last_known_institutions || [])[0]?.country_code || '',
    works: a.works_count, cited: a.cited_by_count, hIndex: a.summary_stats?.h_index ?? null, i10: a.summary_stats?.i10_index ?? null,
    topics: (a.topics || []).slice(0, 4).map((t) => t.display_name),
  }));
}

/** One author's profile: figures, citations per year, most cited and latest papers. */
export async function authorProfile(author) {
  const [a, top, recent] = await Promise.all([
    oaFetch(`${OPENALEX}/authors/${author.id}?select=id,display_name,works_count,cited_by_count,summary_stats,last_known_institutions,counts_by_year,topics,orcid`).then((r) => r.json()),
    openalex({ filter: `author.id:${author.id}`, sort: 'cited_by_count:desc', per_page: '10' }),
    openalex({ filter: `author.id:${author.id}`, sort: 'publication_date:desc', per_page: '8' }),
  ]);
  return {
    ...author,
    orcid: a.orcid || '',
    institutions: (a.last_known_institutions || []).map((i) => i.display_name),
    perYear: (a.counts_by_year || []).filter((y) => y.year >= new Date().getFullYear() - 10).sort((x, y) => x.year - y.year)
      .map((y) => ({ year: y.year, works: y.works_count, cited: y.cited_by_count })),
    topCited: top.papers, latest: recent.papers,
  };
}

/* ── submission readiness ── */

const SECTION_NAMES = {
  abstract: /^abstract$/i, introduction: /^(\d+(\.\d+)*\.?\s*)?introduction$/i,
  methods: /^(\d+(\.\d+)*\.?\s*)?(methods?|methodology|materials and methods|proposed (method|approach|system)|system (design|model))$/i,
  results: /^(\d+(\.\d+)*\.?\s*)?(results?( and discussion)?|experiments?|evaluation)$/i,
  discussion: /^(\d+(\.\d+)*\.?\s*)?(discussion|results and discussion)$/i,
  conclusion: /^(\d+(\.\d+)*\.?\s*)?(conclusions?|conclusion and future work|summary)$/i,
  references: /^(references|bibliography|works cited|reference list)$/i,
};

/**
 * Is a paper ready to submit? Checks that are counted, not guessed:
 * words and abstract against the limits, sections present, every figure and
 * table numbered and referred to in the text, citations matched to the
 * library and a bibliography, acronyms defined at first use, keywords, and
 * (with refs) retracted or unverifiable references. [{level, item, detail}]
 */
export function submissionCheck(markdown, { wordLimit = 0, abstractLimit = 250, refs = [], needs = ['abstract', 'introduction', 'methods', 'results', 'conclusion'] } = {}) {
  const text = String(markdown || '');
  const out = [];
  const add = (level, item, detail) => out.push({ level, item, detail });
  const body = text.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  const words = (body.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  if (wordLimit) add(words > wordLimit ? 'fail' : 'pass', 'Length', `${words.toLocaleString()} words (limit ${wordLimit.toLocaleString()}).`);
  else add('info', 'Length', `${words.toLocaleString()} words.`);

  const headings = [...text.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim());
  const boldHeads = [...text.matchAll(/^\*\*([^*]{3,40})\*\*\s*$/gm)].map((m) => m[1].trim());
  const all = [...headings, ...boldHeads];
  for (const need of needs) {
    const ok = all.some((h) => SECTION_NAMES[need]?.test(h));
    add(ok ? 'pass' : 'fail', `${need[0].toUpperCase()}${need.slice(1)} section`, ok ? 'Present.' : 'Missing - most journals require it.');
  }

  const absMatch = /(?:^#{1,3}\s*abstract\s*$|^\*\*abstract\*\*\s*$)([\s\S]*?)(?=^#{1,3}\s|\n\*\*[A-Z][^*\n]{2,40}\*\*\s*\n|$)/im.exec(text);
  if (absMatch) {
    const n = (absMatch[1].match(/[\p{L}\p{N}]+/gu) || []).length;
    add(abstractLimit && n > abstractLimit ? 'fail' : 'pass', 'Abstract length', `${n} words${abstractLimit ? ` (limit ${abstractLimit})` : ''}.`);
  }
  add(/^\s*\**keywords?\**\s*[:—-]/im.test(text) ? 'pass' : 'warn', 'Keywords', /^\s*\**keywords?\**\s*[:—-]/im.test(text) ? 'Present.' : 'No "Keywords:" line - most journals ask for 4-6.');

  // Figures and tables: numbered in order of the editor's captions, each one mentioned in the text.
  const figs = (text.match(/!\[[^\]]*\]\([^)]+\)|```mermaid/g) || []).length;
  const tables = (text.match(/^\|[^\n]*\|\s*\n\|\s*:?-{3,}/gm) || []).length;
  for (const [kind, count, re] of [['Figure', figs, /\b(fig\.?|figure)\s*(\d+)/gi], ['Table', tables, /\btable\s*(\d+)/gi]]) {
    if (!count) continue;
    const mentioned = new Set([...body.matchAll(re)].map((m) => Number(m[m.length - 1])));
    const missing = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !mentioned.has(n));
    add(missing.length ? 'warn' : 'pass', `${kind}s referred to in the text`,
      missing.length ? `${kind} ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} never mentioned in the text ("as shown in ${kind} ${missing[0]}").` : `All ${count} are mentioned.`);
  }

  // Citations
  const cited = [...new Set([...text.matchAll(/\[@([\w:.-]+)/g)].map((m) => m[1]))];
  const numeric = (text.match(/\[\d+(?:[,–-]\s*\d+)*\]/g) || []).length;
  if (!cited.length && !numeric) add('fail', 'Citations', 'No citations found.');
  else {
    const keys = new Set(refs.map((r) => r.key));
    const unknown = cited.filter((k) => refs.length && !keys.has(k));
    add(unknown.length ? 'fail' : 'pass', 'Citations', unknown.length ? `Not in your References library: ${unknown.map((k) => `@${k}`).join(', ')}.` : `${cited.length || numeric} citations.`);
  }
  const hasBib = /\[\[bibliography\]\]/.test(text) || all.some((h) => SECTION_NAMES.references.test(h));
  add(hasBib ? 'pass' : 'fail', 'Reference list', hasBib ? 'Present.' : 'No reference list - insert one from References → Insert bibliography.');

  // Acronyms: defined - "Autonomous Mobile Robot (AMR)" - before or at first use.
  const firstUse = new Map();
  for (const m of body.matchAll(/\b([A-Z]{2,6}s?)\b/g)) if (!firstUse.has(m[1])) firstUse.set(m[1], m.index);
  const common = new Set(['AI', 'ID', 'OK', 'PDF', 'URL', 'USA', 'UK', 'EU', 'IEEE', 'ACM', 'DOI', 'II', 'III', 'IV']);
  const undefinedAcr = [...firstUse.entries()].filter(([a, at]) => !common.has(a.replace(/s$/, ''))
    && !new RegExp(`\\(\\s*${a.replace(/s$/, '')}s?\\s*\\)`).test(body.slice(0, at + a.length + 3))
    && (body.match(new RegExp(`\\b${a}\\b`, 'g')) || []).length >= 2).map(([a]) => a);
  if (undefinedAcr.length) add('warn', 'Acronyms', `Not spelled out at first use: ${undefinedAcr.slice(0, 10).join(', ')}.`);
  else add('pass', 'Acronyms', 'Every repeated acronym is defined at first use.');

  const placeholders = (text.match(/\[(?:placeholder|todo|tbd|citation needed|insert[^\]]*|xx+)\]/gi) || []).length;
  if (placeholders) add('fail', 'Unfinished parts', `${placeholders} placeholder${placeholders > 1 ? 's' : ''} left ([TODO], [placeholder]...).`);
  return out;
}

/* ── equation from a photo ── */

/** LaTeX of the equation in a photo or screenshot, read by a vision model. */
export async function latexFromImage(file) {
  const base64 = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const prompt = 'Write the mathematical expression in this image as LaTeX. Reply with the LaTeX only - no $ signs, no explanation. If there is no equation, reply NONE.';
  let keys = {};
  try { keys = JSON.parse(localStorage.getItem('sm_cloud_keys') || '{}'); } catch { /* none */ }
  let text = '';
  if (keys.gemini) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${encodeURIComponent(keys.gemini)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: file.type || 'image/png', data: base64 } }] }] }),
    });
    if (res.ok) text = ((await res.json()).candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  }
  if (!text && !(await noBackend())) {
    const res = await apiFetch('/api/scholar/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: base64, prompt }) });
    if (res.ok) text = (await res.json()).text || '';
    else if (res.status === 404 || res.status === 503) throw new Error((await res.json().catch(() => ({}))).detail || 'No vision model is available.');
  }
  if (!text) throw new Error('Reading equations from a photo needs a free Gemini key (Settings → AI Provider) or a vision model on the computer (e.g. gemma3 or llava in the Model Hub).');
  const latex = text.replace(/^```(?:latex|tex)?\s*|\s*```$/g, '').replace(/^\$+|\$+$/g, '').trim();
  if (/^none$/i.test(latex)) throw new Error('No equation was found in that picture.');
  return latex;
}
