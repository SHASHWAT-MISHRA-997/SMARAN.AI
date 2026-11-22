/* A slide deck as "# Title" and "- point" lines (used by the phone's Office Suite). */

const LABEL = /^\*{0,2}\s*(title|subtitle|visuals?|image|key (talking )?points|talking points|speaker notes|notes|content|bullets?|description|summary|explanation|details?)\s*:?\s*\*{0,2}\s*:?\s*/i;
const SLIDE_MARK = /^(?:#{1,4}\s*)?\*{0,2}\s*slide\s*\d+\s*[:.\-–—]\s*(.+?)\s*\*{0,2}\s*$/i;
/** "(Visual Suggestion: ...)", "*[Image: ...]*", "**Visual idea** - ..." - the model's note to itself. */
export const isVisualNote = (line) => /^[\s*_>(\[-]*(visual|image|picture|photo|graphic|illustration)s?\s*(suggestion|idea|note|description|prompt|cue)?s?\s*[*_]*\s*[:\]\-–]/i.test(String(line || ''));
const plain = (line) => line.replace(/\*\*|__/g, '').replace(/&#\d+;/g, '').replace(/^[#\s]+/, '').trim();

/**
 * A deck as "# Title" and "- point" lines, whatever shape the model wrote it
 * in. Asked for 4 slides, the phone model wrote "Here is a 4-slide deck...",
 * "### **Slide 1: Title & Introduction**", "**Title:** ...", "---", and every
 * line became a slide: 28 of them (phone, 2026-11-22).
 */
export function tidyDeck(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const marked = lines.some((line) => SLIDE_MARK.test(line.trim()));
  const slides = [];
  let current = null;
  let fence = null;                               // the diagram being read, line by line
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
      current = { title: plain(mark ? mark[1] : line), points: [] };
      slides.push(current);
      continue;
    }
    if (!current) continue;                       // an introduction before the first slide
    if (isVisualNote(line)) {                    // the model's note about a picture, in any wrapping
      // "**Visuals:**" alone: its description is on the next line.
      if (/[:\]]\s*[*_)\]]*\s*$/.test(line)) current.skipVisual = true;
      continue;
    }
    if (line.startsWith('|')) {
      // A Markdown table: the header and "| :--- |" go, each row becomes
      // "Navigation: fixed paths vs free roaming".
      const cells = line.split('|').map((c) => plain(c)).filter(Boolean);
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) { current.header = true; continue; }
      if (!current.header) continue;             // the header row comes before its "---" line
      if (cells.length >= 2 && current.points.length < 5) {
        current.points.push(cells.length === 2 ? `${cells[0]}: ${cells[1]}` : `${cells[0]}: ${cells.slice(1).join(' vs ')}`);
      }
      continue;
    }
    const label = LABEL.exec(line.replace(/^[-*•]\s*/, ''));
    let point = plain(line.replace(/^[-*•\d.)]+\s*/, ''));
    if (label) {
      point = plain(line.replace(/^[-*•]\s*/, '').slice(label[0].length));
      if (/^title$/i.test(label[1]) && point) { current.title = point; continue; }
      if (/^(visuals?|image)$/i.test(label[1])) { current.skipVisual = !point; continue; }   // a picture idea, not a point
      if (!point) continue;                       // "**Key Talking Points:**" with nothing after it
    }
    if (current.skipVisual && !/^[-*•]/.test(line)) { current.skipVisual = false; continue; }
    current.skipVisual = false;
    // "(Visual Suggestion: a split image ...)" is the model's note to itself,
    // not a point - it was the first bullet of every slide (2026-11-23).
    if (/^\(?\s*\[?\s*(visual|image|picture|photo|graphic|illustration|diagram)s?\s*(suggestion|idea|note|description|prompt)?s?\s*[:\]]/i.test(point)) continue;
    // "Pros (Strengths):" - a heading inside the slide, not a point.
    if (/:$/.test(point) && point.split(/\s+/).length <= 4) continue;
    point = point.replace(/^[✅❌⚠️✔️•\s]+/u, '').trim();
    if (point && current.points.length < 5) current.points.push(point.length > 140 ? `${point.slice(0, 137)}…` : point);
  }
  // "Presentation Content: ..." / "Deck outline" with nothing under it is
  // the model's heading for the whole answer, not a slide (6 slides for 5).
  const real = slides.filter((slide, i) => !(i === 0 && slides.length > 1 && !slide.diagram
    && (/^(presentation|deck|slide deck) (content|outline|plan|overview|structure|title)s?\b[^:]*:/i.test(slide.title)
      || (!slide.points.length && /^(presentation|deck|slide deck|outline)\b[^:]*:/i.test(slide.title)))));
  slides.splice(0, slides.length, ...real);
  if (!slides.length) return String(text || '').trim();
  return slides.map((slide) => [`# ${slide.title || 'Slide'}`, ...slide.points.map((p) => `- ${p}`),
    ...(slide.diagram ? ['```mermaid', slide.diagram, '```'] : [])].join('\n')).join('\n\n');
}
