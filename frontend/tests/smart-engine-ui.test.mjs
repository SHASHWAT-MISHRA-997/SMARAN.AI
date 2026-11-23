import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components');
const cloudStudio = fs.readFileSync(path.join(ROOT, 'CloudStudio.jsx'), 'utf8');
const jobProgress = fs.readFileSync(path.join(ROOT, 'StudioJobProgress.jsx'), 'utf8');
const mediaGallery = fs.readFileSync(path.join(ROOT, 'MediaGallery.jsx'), 'utf8');

test('CloudStudio shows SMARAN Smart Engine on default composer and folds manual providers into Advanced Engine Settings', () => {
  assert.match(cloudStudio, /SMARAN Smart Engine · Auto/);
  assert.match(cloudStudio, /Advanced Engine Settings \(Optional\)/);

  // Split composer at the Advanced details disclosure: main composer before it must not leak raw free provider labels
  const advIdx = cloudStudio.indexOf('Advanced Engine Settings (Optional)');
  assert.ok(advIdx > 0);
  const preAdv = cloudStudio.slice(0, advIdx);
  // Ensure the open composer JSX (after `return (` and before Advanced Engine Settings) does not render provider pills or Hugging Face copy
  const formStart = preAdv.indexOf('<form onSubmit={start}');
  assert.ok(formStart > 0);
  const mainComposerForm = preAdv.slice(formStart);
  assert.equal(/\b(Hugging Face|AI Horde)\b/i.test(mainComposerForm), false);
  assert.equal(/\.map\(pill\)/.test(mainComposerForm), false);
  assert.match(cloudStudio, /providerLabel=\{displayEngineLabel\(job\.result\?\.where, provider\)\}/);
});

test('StudioJobProgress filters third-party provider names from stage details and messages while preserving real telemetry', () => {
  assert.match(jobProgress, /function cleanProgressMessage\(/);
  assert.match(jobProgress, /hugging\\s\*face\|ai\\s\*horde\|nvidia\|cloudflare/i);
  assert.match(jobProgress, /const detailText = cleanProgressMessage\(job\?\.stage_detail, kind\);/);
  assert.match(jobProgress, /aria-label="Elapsed time"/);
  assert.match(jobProgress, /aria-label="Progress percentage"/);
  assert.match(jobProgress, /Researched \{sources\.length\} web/);
});

test('MediaGallery maps free internal engines to SMARAN Studio while preserving honest Stock attribution', () => {
  assert.match(mediaGallery, /function providerLabel\(provider\)/);
  assert.match(mediaGallery, /if \(p === 'diagram' \|\| p === 'diagram-studio'\) return 'Research Figure'/);
  assert.match(mediaGallery, /if \(p\.startsWith\('stock-'\)\) return `Stock · \$\{p\.slice\(6\)\}`/);
  assert.match(mediaGallery, /if \(SMART_GALLERY_PROVIDERS\.has\(p\)\) return 'SMARAN Studio'/);
  assert.match(mediaGallery, /<span>\{providerLabel\(item\.provider\)\}/);
});
