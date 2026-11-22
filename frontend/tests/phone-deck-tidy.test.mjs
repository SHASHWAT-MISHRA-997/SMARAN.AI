// The phone model's chatty outline became 28 slides for a 4-slide request.
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('a chatty outline becomes one slide per "Slide N"', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  if (!tidyDeck) return;   // module needs the browser; covered on the phone
  const out = tidyDeck([
    'Here is a 4-slide deck outline comparing AGV and AMR.', '---',
    '### **Slide 1: Title & Introduction**', '**Title:** AGV vs. AMR', '**Subtitle:** Navigating the future', '**Visuals:**',
    '---', '### **Slide 2: AGV**', '**Key Talking Points:**', '* Follows fixed paths', '* Needs tape or wires',
    '### **Slide 3: AMR**', '- Maps the floor with lidar', '- Plans its own route',
    '### **Slide 4: Which to choose**', '- Stable layouts: AGV', '- Changing layouts: AMR',
  ].join('\n'));
  const titles = out.split('\n').filter((l) => l.startsWith('# '));
  assert.deepEqual(titles, ['# AGV vs. AMR', '# AGV', '# AMR', '# Which to choose']);
  assert.ok(out.includes('- Navigating the future') && out.includes('- Follows fixed paths') && !out.includes('Visuals') && !out.includes('---'));
});

test('picture ideas, sub-headings and tables do not become clutter', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck([
    '### Slide 1: Intro', '**Visuals:**', 'An image collage showing an AGV and an AMR.', '- Two ways to move goods',
    '### Slide 2: AGV', '**Pros (Strengths):**', '* ✅ Reliable on fixed routes',
    '### Slide 3: Compare', '| Feature | AGV | AMR |', '| :--- | :--- | :--- |', '| Navigation | Fixed paths | Free roaming |',
  ].join('\n'));
  assert.ok(!/image collage|Pros|:---/.test(out), out);
  assert.ok(out.includes('- Two ways to move goods') && out.includes('- Reliable on fixed routes'), out);
  // A table stays a real table (owner, 2026-11-23).
  assert.ok(out.includes(['| Feature | AGV | AMR |', '| --- | --- | --- |', '| Navigation | Fixed paths | Free roaming |'].join('\n')), out);
});

test('a diagram stays with its slide', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck(['# How an AMR works', '- Maps the floor', '```mermaid', 'flowchart LR', '  A["Map"] --> B["Plan"] --> C["Drive"]', '```', '# Costs', '- AGV cheaper'].join('\n'));
  assert.ok(out.includes('```mermaid\nflowchart LR\n  A["Map"] --> B["Plan"] --> C["Drive"]\n```'), out);
  assert.equal((out.match(/^# /gm) || []).length, 2);
});

test('a heading for the whole answer is not a slide', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck(['# Presentation Content: AGV vs. AMR', '# AGV', '- fixed paths', '# AMR', '- free'].join('\n'));
  assert.equal((out.match(/^# /gm) || []).length, 2);
});

test('"Presentation Content:" with audience and goal is not a slide', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck(['# Presentation Content: AGV vs. AMR', '- Target Audience: managers', '- Goal: choose', '# AGV', '- fixed', '# AMR', '- free'].join('\n'));
  assert.equal((out.match(/^# /gm) || []).length, 2);
});

test('the model\'s notes about visuals are not points', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  const out = tidyDeck(['# AGV', '(Visual Suggestion: A picture of an AGV following tape.)', '- Follows fixed paths', '[Image: warehouse]'].join('\n'));
  assert.equal(out, '# AGV\n- Follows fixed paths');
});

test('visual notes in any wrapping are dropped', async () => {
  const { isVisualNote } = await import('../src/utils/deckTidy.js');
  for (const line of ['(Visual Suggestion: a split image)', '*   **(Visual Suggestion:** A picture)', '*[Image: a robot]*', '**Visual idea** - a chart', '> Visual: map'])
    assert.ok(isVisualNote(line), line);
  for (const line of ['- Visual inspection is done daily', 'Images help sell the idea'])
    assert.ok(!isVisualNote(line), line);
});

test('"Description:" labels go, their words stay', async () => {
  const { tidyDeck } = await import('../src/utils/deckTidy.js');
  assert.equal(tidyDeck('# AGV\n**Description:** AGVs follow fixed paths.'), '# AGV\n- AGVs follow fixed paths.');
});


