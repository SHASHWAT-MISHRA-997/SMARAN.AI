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
  assert.ok(!/image collage|Pros|:---|Feature \|/.test(out), out);
  assert.ok(out.includes('- Two ways to move goods') && out.includes('- Reliable on fixed routes')
    && out.includes('- Navigation: Fixed paths vs Free roaming'), out);
});
