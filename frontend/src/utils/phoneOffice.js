import { downloadedPhoneModels, streamPhoneReply } from './phoneModels';
import { getModel, getProvider } from './standalone';
import { saveMediaFile } from './saveMedia';
import { tidyDeck } from './deckTidy.js';
import { keepDrawable, subjectOf } from './officeMedia.js';

const directives = {
  word: 'Write a complete document in Markdown. Use headings, paragraphs and short lists. Where a section explains a '
    + 'process, workflow, system or comparison, add a ```mermaid flowchart (flowchart LR or TD, short quoted labels) after it.',
  excel: 'Return only valid CSV. Put column headings in the first row and quote any cell containing commas.',
  powerpoint: 'Write a slide deck and nothing else. Each slide is one line "# Slide title" followed by 3 to 5 lines '
    + 'starting with "- ", each under 15 words. If a number of slides is asked for, write exactly that many. No '
    + 'introduction, no "Slide 1" labels, no "---", no bold, no notes about visuals. Where a slide shows a process, '
    + 'workflow, system or comparison, put a ```mermaid flowchart (flowchart LR, short quoted labels) under its points.',
};

/** One Mermaid flowchart for a subject, checked by drawing it; '' when it will not draw. */
async function oneDiagram(modelId, subject) {
  let text = '';
  // Stopped as soon as the flowchart is whole: the model kept writing for
  // over a minute after it (phone, 2026-11-22).
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 60000);
  await streamPhoneReply({ model: modelId, messages: [
    { role: 'system', content: 'Reply with only a Mermaid flowchart: first line "flowchart LR", then 4 to 7 lines like '
      + 'A["Short label"] --> B["Short label"]. No code fence, no other text.' },
    { role: 'user', content: `A flowchart for: ${subject}` },
  ], signal: stop.signal, onToken: (token) => {
    text += token;
    if ((text.match(/-->/g) || []).length >= 6 || /```\s*$/.test(text.split('flowchart').pop() || '') && /-->/.test(text)) stop.abort();
  } }).catch(() => {});
  clearTimeout(timer);
  // From the "flowchart" line on, only lines a flowchart has.
  const start = text.search(/(^|\n)\s*(flowchart|graph)\s+(LR|TD|TB|RL|BT)/i);
  if (start < 0) return '';
  const lines = text.slice(start).replace(/```(?:mermaid)?/gi, '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const code = [lines[0].trim(), ...lines.slice(1).filter((l) => /-->|---|\[.*\]|subgraph|^\s*end\s*$/.test(l)).map((l) => `  ${l.trim()}`)].join('\n');
  if (!/-->/.test(code)) return '';
  const { renderMermaid } = await import('../components/MermaidDiagram.jsx');
  try { await renderMermaid(code); return code; } catch { return ''; }
}

/*
 * progress({ stage, percent }) as the draft is made: "Writing" counts the
 * words against what a draft of this size usually has, then the diagram and
 * the pictures. "Generating draft..." with nothing moving looked as though
 * nothing was happening (owner, 2026-11-22).
 */
export async function draftOnPhone(format, prompt, progress = () => {}) {
  const models = await downloadedPhoneModels();
  const choice = getProvider() === 'phone' ? getModel() : '';
  const model = models.find(item => item.id === choice) || models[0];
  if (!model) throw new Error('Download an offline model in Settings → AI Provider → On this phone.');
  let content = '';
  const slidesAsked = Number((/(\d+)\s*[- ]?slides?/i.exec(prompt) || [])[1]) || 6;
  const expectedChars = format === 'powerpoint' ? slidesAsked * 330 : format === 'excel' ? 900 : 2600;
  const writingShare = format === 'excel' ? 95 : 70;
  progress({ stage: 'Writing', percent: 1 });
  await streamPhoneReply({ model: model.id, messages: [
    { role: 'system', content: `${directives[format] || directives.word} Do not include an introduction to the user or wrap the draft in a code fence.` },
    { role: 'user', content: prompt },
  ], signal: AbortSignal.timeout(180000), onToken: token => { content += token;
    progress({ stage: 'Writing', percent: Math.round(writingShare * (1 - Math.exp(-1.6 * content.length / expectedChars))) }); } });
  content = content.trim().replace(/^```[^\n]*\n|\n```$/g, '').trim();
  if (!content) throw new Error('The phone model returned an empty draft.');
  // Pictures (and a GIF or video when asked) from the web, found quietly and
  // kept with the draft; a failed search leaves the words as they are.
  const { addMediaToDeck, addMediaToDocument } = await import('./officeMedia.js');
  if (format === 'powerpoint') {
    // A diagram the model wrote that will not draw is dropped; one that draws is added below.
    let deck = await keepDrawable(tidyDeck(content));
    // A deck has at least one diagram, as real ones do (owner, 2026-11-22):
    // a small model often writes none, so it is asked for one on its own.
    if (!/```mermaid/i.test(deck) && (deck.match(/^# /gm) || []).length >= 3) {
      progress({ stage: 'Drawing a flowchart', percent: 74 });
      const creep = setInterval(() => progress({ stage: 'Drawing a flowchart', percent: 79 }), 20000);
      let diagram = await oneDiagram(model.id, subjectOf(prompt) || prompt).catch(() => '');
      clearInterval(creep);
      if (!diagram) {
        // The deck's own path, drawn: a real flowchart from its slide titles.
        const titles = (deck.match(/^# .+/gm) || []).map((t) => t.slice(2).split(/[:(–—-]/)[0].trim().replace(/"/g, "'").slice(0, 32)).filter(Boolean);
        if (titles.length >= 3) diagram = ['flowchart LR', ...titles.slice(0, 6).map((t, i, all) => (i ? `  S${i - 1} --> S${i}["${t}"]` : `  S0["${t}"]`))].join('\n');
      }
      if (diagram) {
        const blocks = deck.split(/\n(?=# )/);
        const at = Math.min(blocks.length - 1, 1);
        blocks[at] = `${blocks[at].trimEnd()}\n\`\`\`mermaid\n${diagram}\n\`\`\``;
        deck = blocks.join('\n\n');
      }
    }
    progress({ stage: 'Finding pictures', percent: 80 });
    try {
      return await addMediaToDeck(deck, prompt, prompt, { signal: AbortSignal.timeout(60000),
        onProgress: (done, total) => progress({ stage: `Finding pictures ${done} of ${total}`, percent: 80 + Math.round(19 * done / total) }) });
    } catch { return deck; }
  }
  if (format === 'word') {
    content = await keepDrawable(content);
    progress({ stage: 'Finding pictures', percent: 75 });
    try {
      return await addMediaToDocument(content, prompt, { signal: AbortSignal.timeout(60000),
        onProgress: (done, total) => progress({ stage: `Finding pictures ${done} of ${total}`, percent: 75 + Math.round(24 * done / total) }) });
    } catch { return content; }
  }
  return content;
}

export async function exportOnPhone(format, title, content, slides, table) {
  if (format === 'excel') {
    const { utils, write } = await import('xlsx');
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, utils.aoa_to_sheet([table.headers, ...table.body]), 'Sheet1');
    return saveMediaFile(new Blob([write(workbook, { bookType: 'xlsx', type: 'array' })]), `${title}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  if (format === 'powerpoint') {
    const { default: PowerPoint } = await import('pptxgenjs');
    const deck = new PowerPoint();
    deck.layout = 'LAYOUT_WIDE';
    deck.title = title;
    const { download, cleanText } = await import('./officeMedia.js');
    // Each picture, GIF or clip is downloaded and put inside the file - the
    // deck works offline and shows no links (owner, 2026-11-22).
    const { mermaidPng } = await import('../components/MermaidDiagram.jsx');
    const asFile = async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const bitmap = await createImageBitmap(blob).catch(() => null);
      return { data: `image/png;base64,${btoa(binary)}`, bytes, mime: 'image/png', width: bitmap?.width || 1600, height: bitmap?.height || 900 };
    };
    const files = await Promise.all(slides.map(item => (item.diagram
      ? mermaidPng(item.diagram).then(asFile).catch(() => null)
      : item.media?.url ? download(item.media.url).catch(() => null) : Promise.resolve(null))));
    slides.forEach((item, index) => {
      const slide = deck.addSlide();
      const file = files[index];
      const textWidth = file ? 6.9 : 11.9;
      slide.addText(cleanText(item.title), { x: 0.7, y: 0.45, w: 11.9, h: 1, fontSize: 28, bold: true, fit: 'shrink' });
      const points = item.bullets.map(cleanText).filter(Boolean);
      // Real PowerPoint bullets: the "•" typed in front of each line doubled
      // up with the model's own "-", "**" and ticks.
      if (points.length) slide.addText(points.map(text => ({ text, options: { bullet: true, breakLine: true } })),
        { x: 0.8, y: 1.7, w: textWidth, h: 5.0, fontSize: 20, fit: 'shrink', valign: 'top', paraSpaceAfter: 6 });
      if (file) {
        const box = { x: 7.9, y: 1.7, w: 4.9, h: 4.3 };
        const scale = Math.min(box.w / (file.width || 16), box.h / (file.height || 9));
        const size = { w: (file.width || 16) * scale, h: (file.height || 9) * scale };
        const place = { x: box.x + (box.w - size.w) / 2, y: box.y + (box.h - size.h) / 2, ...size };
        if (file.mime.startsWith('video/')) slide.addMedia({ type: 'video', data: file.data, ...place, w: box.w, h: box.w * 9 / 16 });
        else slide.addImage({ data: file.data, ...place });
        if (item.credit && !item.diagram) slide.addText(`Source: ${item.credit}`, { x: 7.9, y: 6.1, w: 4.9, h: 0.5, fontSize: 9, color: '888888', fit: 'shrink' });
      }
    });
    return saveMediaFile(await deck.write({ outputType: 'blob' }), `${title}.pptx`,
      'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  }
  const { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } = await import('docx');
  const { download, cleanText, MEDIA_LINE } = await import('./officeMedia.js');
  // "**bold**" as bold, not as stars; the rest of a line as it reads.
  const runs = (line) => String(line).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(part => (/^\*\*[^*]+\*\*$/.test(part)
    ? new TextRun({ text: part.slice(2, -2), bold: true }) : new TextRun(part.replace(/\*\*|__|`/g, ''))));
  const children = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  const { mermaidPng } = await import('../components/MermaidDiagram.jsx');
  let fence = null;
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (fence) {
      if (!line.startsWith('```')) { fence.lines.push(raw); continue; }
      const done = fence; fence = null;
      if (/mermaid/i.test(done.lang)) {
        try {
          const blob = await mermaidPng(done.lines.join('\n'));
          const bitmap = await createImageBitmap(blob).catch(() => null);
          const width = Math.min(600, bitmap?.width || 600);
          children.push(new Paragraph({ children: [new ImageRun({ type: 'png', data: new Uint8Array(await blob.arrayBuffer()),
            transformation: { width, height: Math.round(width * (bitmap?.height || 9) / (bitmap?.width || 16)) } })] }));
        } catch { /* a diagram that will not draw is left out */ }
      } else {
        children.push(new Paragraph({ children: [new TextRun({ text: done.lines.join('\n'), font: 'Consolas' })] }));
      }
      continue;
    }
    if (line.startsWith('```')) { fence = { lang: line.slice(3).trim(), lines: [] }; continue; }
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line) || /^\|?\s*:?-{3,}/.test(line)) continue;
    const media = MEDIA_LINE.exec(line);
    if (media) {
      // The picture itself goes into the document; a clip cannot, so it is left out.
      const file = /^https?:/.test(media[3].trim()) && media[1].toLowerCase() !== 'video' ? await download(media[3].trim()).catch(() => null) : null;
      if (file && /^image\/(jpeg|png|gif)$/.test(file.mime)) {
        const width = Math.min(560, file.width || 560);
        children.push(new Paragraph({ children: [new ImageRun({ type: file.mime.split('/')[1].replace('jpeg', 'jpg'), data: file.bytes,
          transformation: { width, height: Math.round(width * (file.height || 9) / (file.width || 16)) } })] }));
      }
      continue;
    }
    if (/^source:/i.test(line)) { children.push(new Paragraph({ children: [new TextRun({ text: line, italics: true, size: 16, color: '777777' })] })); continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) { children.push(new Paragraph({ text: cleanText(heading[2]), heading: HeadingLevel[`HEADING_${Math.min(heading[1].length, 6)}`] })); continue; }
    if (/^[-*•]\s+/.test(line)) { children.push(new Paragraph({ children: runs(line.replace(/^[-*•]\s+/, '').replace(/^[✅❌✔️⚠️]\s*/u, '')), bullet: { level: 0 } })); continue; }
    if (/^\d+[.)]\s+/.test(line)) { children.push(new Paragraph({ children: runs(line), })); continue; }
    if (line.startsWith('|')) { children.push(new Paragraph({ children: runs(line.split('|').map(c => c.trim()).filter(Boolean).join(' – ')) })); continue; }
    children.push(new Paragraph({ children: runs(line.replace(/^>\s*/, '')) }));
  }
  return saveMediaFile(await Packer.toBlob(new Document({ sections: [{ children }] })), `${title}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
