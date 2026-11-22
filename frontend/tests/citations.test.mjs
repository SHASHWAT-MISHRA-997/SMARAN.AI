import assert from 'node:assert/strict';
import { test } from 'node:test';

const ref = { key: 'smith2021', type: 'article', title: 'Autonomous mobile robots in warehouses', authors: [{ family: 'Smith', given: 'John Andrew' }, { family: 'Lee', given: 'Mina' }],
  year: '2021', container: 'Journal of Logistics', volume: '12', issue: '3', pages: '45–67', doi: '10.1000/jl.2021.3' };
const book = { key: 'kumar2019', type: 'book', title: 'Industrial Automation', authors: [{ family: 'Kumar', given: 'Ravi' }], year: '2019', publisher: 'Springer', place: 'Cham' };

test('reference list entries in each style', async () => {
  const { formatReference } = await import('../src/utils/citations.js');
  assert.equal(formatReference(ref, 'apa'), 'Smith, J. A., & Lee, M. (2021). Autonomous mobile robots in warehouses. Journal of Logistics, 12(3), 45–67. https://doi.org/10.1000/jl.2021.3');
  assert.equal(formatReference(ref, 'ieee', 1), '[1] J. A. Smith and M. Lee, "Autonomous mobile robots in warehouses," Journal of Logistics, vol. 12, no. 3, pp. 45–67, 2021, doi: 10.1000/jl.2021.3.');
  assert.equal(formatReference(ref, 'vancouver', 1), '1. Smith JA, Lee M. Autonomous mobile robots in warehouses. Journal of Logistics. 2021;12(3):45–67. doi:10.1000/jl.2021.3');
  assert.match(formatReference(ref, 'harvard'), /^Smith, J. A. and Lee, M. \(2021\) 'Autonomous mobile robots in warehouses', Journal of Logistics, 12\(3\), pp. 45–67\./);
  assert.match(formatReference(ref, 'mla'), /^Smith, John Andrew, and Mina Lee\. "Autonomous mobile robots in warehouses\." Journal of Logistics, vol\. 12, no\. 3, 2021, pp\. 45–67\./);
  assert.equal(formatReference(book, 'apa'), 'Kumar, R. (2019). Industrial Automation. Springer.');
});

test('in-text citations and numbering by first citation', async () => {
  const { renderCitations, bibliography } = await import('../src/utils/citations.js');
  const text = 'AMRs are flexible [@smith2021]. Automation grows [@kumar2019; @smith2021].';
  assert.equal(renderCitations(text, [ref, book], 'apa'), 'AMRs are flexible (Smith & Lee, 2021). Automation grows (Kumar, 2019; Smith & Lee, 2021).');
  assert.equal(renderCitations(text, [ref, book], 'ieee'), 'AMRs are flexible [1]. Automation grows [1], [2].');
  assert.deepEqual(bibliography(text, [book, ref], 'ieee').map((e) => e.slice(0, 3)), ['[1]', '[2]']);
  assert.match(bibliography(text, [ref, book], 'apa')[0], /^Kumar/);   // by author
});

test('BibTeX from Mendeley and RIS import', async () => {
  const { parseReferences } = await import('../src/utils/citations.js');
  const bib = '@article{Smith2021,\n  author = {Smith, John and Lee, Mina},\n  title = {{Autonomous mobile robots}},\n  journal = {Journal of Logistics},\n  year = {2021},\n  volume = {12},\n  pages = {45--67},\n  doi = {10.1000/x}\n}\n';
  const [r] = parseReferences(bib);
  assert.equal(r.key, 'Smith2021'); assert.equal(r.authors[1].family, 'Lee'); assert.equal(r.pages, '45–67'); assert.equal(r.title, 'Autonomous mobile robots');
  const ris = 'TY  - JOUR\nAU  - Smith, John\nTI  - A title\nJO  - A journal\nPY  - 2020\nER  - \n';
  const [s] = parseReferences(ris, new Set(['smith2020']));
  assert.equal(s.key, 'smith2020b'); assert.equal(s.container, 'A journal');
});
