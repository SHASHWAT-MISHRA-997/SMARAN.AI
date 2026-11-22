// Pictures under their own points, real tables, a wanted diagram (owner, 2026-11-23).
import assert from 'node:assert/strict';
import { test } from 'node:test';

test("a picture at the end of a point becomes that point's own figure", async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck([
    '# AGV vs AMR',
    '- AGVs follow fixed paths. ![photo: AGV following a line]()',
    '- AMRs roam. ![photo: AMR in an aisle]()',
    '- Table: AGV vs AMR',
    '| A | B |',
    '| --- | --- |',
    '| x | y |',
    '- Flowchart: AMR navigation',
  ].join('\n'));
  assert.equal(out, [
    '# AGV vs AMR',
    '- AGVs follow fixed paths.',
    '![photo: AGV following a line]()',
    '- AMRs roam.',
    '![photo: AMR in an aisle]()',
    'Table: AGV vs AMR',
    '| A | B |',
    '| --- | --- |',
    '| x | y |',
    '<!-- diagram: AMR navigation -->',
  ].join('\n'));
});
