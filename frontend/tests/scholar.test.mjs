import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abstractOf, bestPassages, jsonOf, keepCitations, paperOf, plain, tableMarkdown } from '../src/utils/scholar.js';

test('abstract rebuilt from the inverted index', () => {
  assert.equal(abstractOf({ Robots: [0], move: [1], goods: [2, 4], and: [3] }), 'Robots move goods and goods');
  assert.equal(abstractOf(null), '');
});

test('an OpenAlex work as a paper', () => {
  const p = paperOf({ id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1/x', display_name: 'A <i>study</i>', publication_year: 2020,
    authorships: [{ author: { display_name: 'Ann Lee' } }], cited_by_count: 5, type: 'review', open_access: { is_oa: true, oa_url: 'https://x/pdf' } });
  assert.deepEqual([p.id, p.doi, p.title, p.type, p.open, p.pdf], ['W1', '10.1/x', 'A study', 'Review', true, 'https://x/pdf']);
});

test('only citations of papers that exist are kept', () => {
  assert.equal(keepCitations('A [1]. B [7]. C [2, 3].', 3), 'A [1]. B . C [2, 3].');
});

test('JSON found inside a chatty reply', () => {
  assert.deepEqual(jsonOf('Sure!\n```json\n["yes","no"]\n```'), ['yes', 'no']);
  assert.equal(jsonOf('no json here'), null);
});

test('the passage that answers is found, with its page', () => {
  const pages = ['Introduction about warehouses and logistics in general.', 'We used a randomized controlled trial with 120 pickers to measure productivity.'];
  assert.equal(bestPassages(pages, 'what trial method and how many pickers')[0].page, 2);
});

test('model markdown becomes plain text', () => {
  assert.equal(plain('**Bold** text\n* item\n## Head'), 'Bold text\n• item\nHead');
});

test('review table as a captioned Markdown table', () => {
  const md = tableMarkdown([{ paper: { authors: ['Ann Lee', 'B C'], year: 2020 }, cells: ['RCT', 'a | b'] }], ['Method', 'Findings']);
  assert.match(md, /^Table: Literature review/);
  assert.match(md, /\| Lee et al\. \(2020\) \| RCT \| a \/ b \|/);
});

test('a small model\'s paragraph still gives a verdict and a finding', async () => {
  const { judgeLine } = await import('../src/utils/scholar.js');
  const a = judgeLine('Yes, according to the abstract, AMRs **improve productivity**.\n\nSpecifically, the SHRS protocol improved throughput by 36% compared to a cyclic tour benchmark.');
  assert.equal(a.answer, 'yes');
  assert.match(a.finding, /36%/);
  const b = judgeLine('The study focuses on job satisfaction. The abstract does not directly quantify productivity gains from AMRs.');
  assert.equal(b.answer, 'unrelated');
  assert.deepEqual(judgeLine('no | Robots slowed picking by 5% | field study'), { answer: 'no', finding: 'Robots slowed picking by 5%', design: 'field study' });
});
