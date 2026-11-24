/* A slide deck as "# Title" and "- point" lines (used by the phone's Office Suite). */

const LABEL = /^\*{0,2}\s*(title|subtitle|visuals?|image|key (talking )?points|talking points|speaker notes|notes|content|bullets?|description|summary|explanation|details?)\s*:?\s*\*{0,2}\s*:?\s*/i;
const SLIDE_MARK = /^(?:#{1,4}\s*)?\*{0,2}\s*slide\s*\d+\s*[:.\-–—]\s*(.+?)\s*\*{0,2}\s*$/i;
/** "(Visual Suggestion: ...)", "*[Image: ...]*", "**Visual idea** - ..." - the model's note to itself. */
export const isVisualNote = (line) => /^[\s*_>([-]*(visual|image|picture|photo|graphic|illustration)s?\s*(suggestion|idea|note|description|prompt|cue)?s?\s*[*_]*\s*[:\]\-–]/i.test(String(line || ''));
const plain = (line) => line.replace(/\*\*|__/g, '').replace(/&#\d+;/g, '').replace(/^[#\s]+/, '').trim();

/**
 * A deck as "# Title" and "- point" lines, whatever shape the model wrote it
 * in. Asked for 4 slides, the phone model wrote "Here is a 4-slide deck...",
 * "### **Slide 1: Title & Introduction**", "**Title:** ...", "---", and every
 * line became a slide: 28 of them (phone, 2026-11-22).
 */
const MEDIA = /!\[(photo|image|picture|gif|video)\s*:\s*([^\]]*)\]\(\s*([^)]*)\)/i;

export function tidyDeck(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const marked = lines.some((line) => SLIDE_MARK.test(line.trim()));
  const slides = [];
  let current = null;
  let fence = null;                               // the diagram being read, line by line
  // A slide keeps its items in order - a point, the picture of that point
  // (one per thing compared), a table with its caption - as the owner asked
  // (2026-11-23): the AGV picture under the AGV point, a real table.
  const add = (item) => current.items.push(item);
  const figures = () => current.items.filter((i) => i.type === 'media').length;
  const points = () => current.items.filter((i) => i.type === 'point').length;
  for (const raw of lines) {
    const line = raw.trim();
    if (fence) {
      if (line.startsWith('```')) { if (current && !current.diagram && /mermaid/i.test(fence.lang)) current.diagram = fence.lines.join('\n'); fence = null; }
      else fence.lines.push(raw.replace(/\s+$/, ''));
      continue;
    }
    if (line.startsWith('```')) { fence = { lang: line.slice(3).trim(), lines: [] }; continue; }
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    const mark = SLIDE_MARK.exec(line);
    const heading = !marked && /^#{1,3}\s+/.test(line);
    if (mark || heading) {
      current = { title: plain(mark ? mark[1] : line), items: [] };
      slides.push(current);
      continue;
    }
    if (!current) continue;                       // an introduction before the first slide
    if (line.startsWith('|')) {
      // A Markdown table stays a table: header, "| --- |" and rows.
      const cells = line.split('|').slice(1, -1).map((c) => plain(c));
      const last = current.items[current.items.length - 1];
      const table = last?.type === 'table' ? last : null;
      if (cells.length && cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (!cells.length) continue;
      if (table) { if (table.rows.length < 13) table.rows.push(cells); } else add({ type: 'table', rows: [cells] });
      continue;
    }
    // "- Table: AGV vs AMR" is the caption of the table that follows.
    const caption = /^[-*•\s]*\**\s*table\s*\d*\s*[:.\-–]\s*(.+?)\**\s*$/i.exec(line);
    if (caption) { add({ type: 'tablecap', text: plain(caption[1]) }); continue; }
    // "- Flowchart: AMR navigation" - a diagram is wanted here; drawn later.
    const wanted = /^[-*•\s]*\**\s*(flowchart|flow chart|diagram|block diagram|process flow)\s*[:.\-–]\s*(.+?)\**\s*$/i.exec(line);
    if (wanted) { current.wantsDiagram = plain(wanted[2]); continue; }
    if (isVisualNote(line)) {                    // the model's note about a picture, in any wrapping
      if (/[:\]]\s*[*_)\]]*\s*$/.test(line)) current.skipVisual = true;
      continue;
    }
    // A picture line, alone or at the end of a point ("- AGVs follow paths ![photo: ...]()").
    const media = MEDIA.exec(line);
    const before = media ? line.slice(0, media.index).trim() : line;
    const label = LABEL.exec(before.replace(/^[-*•]\s*/, ''));
    let point = plain(before.replace(/^[-*•\d.)]+\s*/, ''));
    if (label) {
      point = plain(before.replace(/^[-*•]\s*/, '').slice(label[0].length));
      if (/^title$/i.test(label[1]) && point) { current.title = point; continue; }
      if (/^(visuals?|image)$/i.test(label[1])) { current.skipVisual = !point; continue; }   // a picture idea, not a point
    }
    if (current.skipVisual && !/^[-*•]/.test(line) && !media) { current.skipVisual = false; continue; }
    current.skipVisual = false;
    if (/^\(?\s*\[?\s*(visual|image|picture|photo|graphic|illustration|diagram)s?\s*(suggestion|idea|note|description|prompt)?s?\s*[:\]]/i.test(point)) point = '';
    // "Pros (Strengths):" - a heading inside the slide, not a point.
    if (point.endsWith(':') && point.split(/\s+/).length <= 4) point = '';
    point = point.replace(/^(?:\s|✅|❌|⚠️|✔️|•|\uFE0F)+/u, '').trim();
    if (point && points() < 5) add({ type: 'point', text: point.length > 140 ? `${point.slice(0, 137)}…` : point });
    if (media && figures() < 3) add({ type: 'media', text: `![${media[1].toLowerCase()}: ${plain(media[2]).replace(/[[\]]/g, '')}](${media[3].trim()})` });
  }
  // "Presentation Content: ..." / "Deck outline" is the model's heading for
  // the whole answer, not a slide (6 slides for 5).
  const real = slides.filter((slide, i) => !(i === 0 && slides.length > 1 && !slide.diagram
    && (/^(presentation|deck|slide deck) (content|outline|plan|overview|structure|title)s?\b[^:]*:/i.test(slide.title)
      || (!slide.items.some((x) => x.type === 'point') && /^(presentation|deck|slide deck|outline)\b[^:]*:/i.test(slide.title)))));
  slides.splice(0, slides.length, ...real);
  if (!slides.length) return String(text || '').trim();
  return slides.map((slide) => {
    const out = [`# ${slide.title || 'Slide'}`];
    for (const item of slide.items) {
      if (item.type === 'point') out.push(`- ${item.text}`);
      else if (item.type === 'media') out.push(item.text);
      else if (item.type === 'tablecap') out.push(`Table: ${item.text}`);
      else if (item.type === 'table') {
        const cols = Math.max(...item.rows.map((r) => r.length));
        const row = (r) => `| ${[...r, ...Array(cols - r.length).fill('')].join(' | ')} |`;
        out.push(row(item.rows[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...item.rows.slice(1).map(row));
      }
    }
    if (slide.diagram) out.push('```mermaid', slide.diagram, '```');
    else if (slide.wantsDiagram) out.push(`<!-- diagram: ${slide.wantsDiagram} -->`);
    return out.join('\n');
  }).join('\n\n');
}
