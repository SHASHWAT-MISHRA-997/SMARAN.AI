import { downloadedPhoneModels, streamPhoneReply } from './phoneModels';
import { getModel, getProvider } from './standalone';
import { saveMediaFile } from './saveMedia';
import { tidyDeck } from './deckTidy.js';

const directives = {
  word: 'Write a complete document in Markdown. Use headings, paragraphs and short lists.',
  excel: 'Return only valid CSV. Put column headings in the first row and quote any cell containing commas.',
  powerpoint: 'Write a slide deck and nothing else. Each slide is one line "# Slide title" followed by 3 to 5 lines '
    + 'starting with "- ", each under 15 words. If a number of slides is asked for, write exactly that many. No '
    + 'introduction, no "Slide 1" labels, no "---", no bold, no notes about visuals.',
};

export async function draftOnPhone(format, prompt) {
  const models = await downloadedPhoneModels();
  const choice = getProvider() === 'phone' ? getModel() : '';
  const model = models.find(item => item.id === choice) || models[0];
  if (!model) throw new Error('Download an offline model in Settings → AI Provider → On this phone.');
  let content = '';
  await streamPhoneReply({ model: model.id, messages: [
    { role: 'system', content: `${directives[format] || directives.word} Do not include an introduction to the user or wrap the draft in a code fence.` },
    { role: 'user', content: prompt },
  ], signal: AbortSignal.timeout(180000), onToken: token => { content += token; } });
  content = content.trim().replace(/^```[^\n]*\n|\n```$/g, '').trim();
  if (!content) throw new Error('The phone model returned an empty draft.');
  return format === 'powerpoint' ? tidyDeck(content) : content;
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
    for (const item of slides) {
      const slide = deck.addSlide();
      slide.addText(item.title, { x: 0.7, y: 0.5, w: 11.9, h: 1, fontSize: 28, bold: true, fit: 'shrink' });
      if (item.bullets.length) slide.addText(item.bullets.map(line => `• ${line}`).join('\n'),
        { x: 0.8, y: 1.75, w: 11.7, h: 5.15, fontSize: 20, fit: 'shrink', valign: 'top' });
    }
    return saveMediaFile(await deck.write({ outputType: 'blob' }), `${title}.pptx`,
      'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  }
  const { Document, HeadingLevel, Packer, Paragraph } = await import('docx');
  const children = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  for (const line of content.split('\n')) {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    children.push(heading ? new Paragraph({ text: heading[2], heading: HeadingLevel[`HEADING_${heading[1].length}`] })
      : /^[-*]\s/.test(line) ? new Paragraph({ text: line.slice(2), bullet: { level: 0 } }) : new Paragraph(line));
  }
  return saveMediaFile(await Packer.toBlob(new Document({ sections: [{ children }] })), `${title}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
