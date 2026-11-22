import { splitAlign, withAlign } from './richText.js';
/**
 * A page's text as blocks and back: the Markdown subset Pages stores, one
 * block per line. The same rules as blocks() in backend/app/pages.py, which
 * reads this text for search and export.
 *
 *   # / ## / ###  headings         - text     bullet
 *   1. text       numbered          - [ ] / - [x]  to-do
 *   > text        quote             ---        divider
 *   ```lang ... ``` code            anything else: paragraph
 *   [[page:<id>|Title]]  a link to another page (inline)
 *   ![photo: what it shows](https://...)  a picture, GIF or video (media)
 */

export const BLOCK_TYPES = [
  { type: 'paragraph', label: 'Text', hint: 'Plain text' },
  { type: 'h1', label: 'Heading 1', hint: '#' },
  { type: 'h2', label: 'Heading 2', hint: '##' },
  { type: 'h3', label: 'Heading 3', hint: '###' },
  { type: 'bullet', label: 'Bulleted list', hint: '-' },
  { type: 'numbered', label: 'Numbered list', hint: '1.' },
  { type: 'todo', label: 'To-do', hint: '[]' },
  { type: 'quote', label: 'Quote', hint: '>' },
  { type: 'code', label: 'Code', hint: '```' },
  { type: 'divider', label: 'Divider', hint: '---' },
  { type: 'table', label: 'Table', hint: '3 × 3 grid' },
  { type: 'diagram', label: 'Diagram', hint: 'Flowchart, timeline…' },
  { type: 'media', label: 'Picture, GIF or video', hint: 'A link to the file' },
];

// local-asset:… is a file kept on a phone with no computer (utils/localPages.js).
const MEDIA_LINE = /^!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\/api\/pages\/assets\/[a-f0-9]{64}\.(?:png|jpg|gif|webp|mp4|webm)|local-asset:[a-z0-9]+)?\)\s*$/;

/** photo, gif or video: what the line says, else what the file is. Same as media_kind() in pages.py. */
export function mediaKind(alt, url) {
  const said = String(alt || '').split(':', 1)[0].trim().toLowerCase();
  const path = String(url || '').split('?', 1)[0].toLowerCase();
  // The file wins over the words: a .jpg labelled "video" was put in a
  // <video> player, which cannot play a picture, and the slide showed
  // "Media preview unavailable" instead of the photo.
  if (/\.(jpe?g|png|webp|svg|avif)$/.test(path)) return 'photo';
  if (path.endsWith('.gif')) return 'gif';
  if (said === 'gif' || said === 'video') return said;
  return /\.(mp4|webm|ogv|mov)$/.test(path) ? 'video' : path.endsWith('.gif') ? 'gif' : 'photo';
}

let nextKey = 0;
export const newBlock = (type = 'paragraph', text = '', extra = {}) => ({ key: `b${nextKey++}`, type, text, ...extra });

const TABLE_RULE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;

/** One Markdown table row as its cells (a pipe inside a cell is written \\|). Same as pages.py table_cells. */
export function tableCells(line) {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** A diagram is a code block in Mermaid; this is what a new one starts as. */
export const DIAGRAM_START = 'flowchart LR\n  Idea --> Draft --> Review --> Publish';
export const newDiagram = () => newBlock('code', DIAGRAM_START, { language: 'mermaid' });

/** A fresh table block: a header row and two empty rows. */
export const newTable = (rows = 3, cols = 3) => newBlock('table', '', {
  rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r === 0 ? `Column ${c + 1}` : ''))),
});

export function parseBlocks(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    // A paragraph's alignment rides at the end of its line (richText.js).
    const { text: line, align } = lines[i].startsWith('```') ? { text: lines[i], align: '' } : splitAlign(lines[i]);
    const before = out.length;
    if (line.trimStart().startsWith('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1].trim())) {
      const rows = [tableCells(line)];
      i += 2;
      while (i < lines.length && lines[i].trimStart().startsWith('|')) { rows.push(tableCells(lines[i])); i += 1; }
      i -= 1;
      const width = Math.max(...rows.map((r) => r.length));
      out.push(newBlock('table', '', { rows: rows.map((r) => [...r, ...Array(width - r.length).fill('')]) }));
      continue;
    }
    if (line.startsWith('```')) {
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) { body.push(lines[i]); i += 1; }
      out.push(newBlock('code', body.join('\n'), { language: line.slice(3).trim() }));
      continue;
    }
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    const media = MEDIA_LINE.exec(line.trim());
    if (media) out.push(newBlock('media', media[1], { url: media[2] || '', kind: mediaKind(media[1], media[2]) }));
    else if (heading) out.push(newBlock(`h${heading[1].length}`, heading[2]));
    // "* " as well as "- ": models write both, and the asterisks used to show.
    else if (/^[-*] \[( |x|X)\] /.test(line)) out.push(newBlock('todo', line.slice(6), { checked: /[xX]/.test(line[3]) }));
    else if (/^[-*] /.test(line)) out.push(newBlock('bullet', line.slice(2)));
    else if (/^\d+\. /.test(line)) out.push(newBlock('numbered', line.slice(line.indexOf('. ') + 2)));
    else if (line.startsWith('> ')) out.push(newBlock('quote', line.slice(2)));
    else if (line.trim() === '---') out.push(newBlock('divider', ''));
    else out.push(newBlock('paragraph', line));
    if (align && out.length > before) out[out.length - 1].align = align;
  }
  return out.length ? out : [newBlock()];
}

export function serializeBlocks(blocks) {
  let number = 0;
  return blocks.map((b) => {
    // One line per block: a newline typed into a text block would otherwise
    // split it into two blocks on the next load.
    const text = b.type === 'code' ? b.text : String(b.text ?? '').replace(/\n/g, ' ');
    number = b.type === 'numbered' ? number + 1 : 0;
    return withAlign(lineFor(b, text, number), ['code', 'media', 'divider', 'table'].includes(b.type) ? '' : b.align);
  }).join('\n');
}

function lineFor(b, text, number) {
    switch (b.type) {
      case 'h1': return `# ${text}`;
      case 'h2': return `## ${text}`;
      case 'h3': return `### ${text}`;
      case 'bullet': return `- ${text}`;
      case 'numbered': return `${number}. ${text}`;
      case 'todo': return `- [${b.checked ? 'x' : ' '}] ${text}`;
      case 'quote': return `> ${text}`;
      case 'divider': return '---';
      case 'table': {
        const rows = b.rows?.length ? b.rows : [['']];
        const cell = (v) => String(v ?? '').replace(/\n/g, ' ').replace(/\|/g, '\\|') || ' ';
        const line = (r) => `| ${r.map(cell).join(' | ')} |`;
        return [line(rows[0]), `|${rows[0].map(() => ' --- ').join('|')}|`, ...rows.slice(1).map(line)].join('\n');
      }
      case 'media': return b.url ? `![${text.replace(/[[\]]/g, '')}](${b.url})` : '';
      case 'code': return `\`\`\`${b.language || ''}\n${text}\n\`\`\``;
      default:
        // A paragraph that happens to start like another block keeps being a
        // paragraph: escaped with a zero-width space, which reads the same.
        return /^(#{1,3} |- |\d+\. |> |---$|```)/.test(text) ? `​${text}` : text;
    }
}

/**
 * Typing a Markdown prefix at the start of a text block turns it into that
 * block: "# " a heading, "- " a bullet, "[] " a to-do, and so on.
 * Returns the new {type, text, checked} or null.
 */
export function shortcutFor(text) {
  const rules = [
    [/^### /, 'h3'], [/^## /, 'h2'], [/^# /, 'h1'], [/^\[ ?\] /, 'todo'], [/^- \[ ?\] /, 'todo'],
    [/^[-*] /, 'bullet'], [/^1[.)] /, 'numbered'], [/^> /, 'quote'],
  ];
  for (const [pattern, type] of rules) {
    const m = pattern.exec(text);
    if (m) return { type, text: text.slice(m[0].length), checked: false };
  }
  if (text === '---') return { type: 'divider', text: '' };
  if (text === '```') return { type: 'code', text: '' };
  return null;
}

/** Inline pieces for display: bold, italic, strike, code, web links, page links. */
export function inlineTokens(text) {
  const pattern = /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\[\[page:[A-Za-z0-9_-]{8,32}\|[^\]\n]*\]\]|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*[^*\n]+\*)/g;
  const out = [];
  let last = 0;
  for (const m of String(text ?? '').matchAll(pattern)) {
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) });
    const part = m[0];
    if (part.startsWith('**')) out.push({ kind: 'bold', text: part.slice(2, -2) });
    else if (part.startsWith('~~')) out.push({ kind: 'strike', text: part.slice(2, -2) });
    else if (part.startsWith('`')) out.push({ kind: 'code', text: part.slice(1, -1) });
    else if (part.startsWith('[[page:')) {
      const [, id, title] = /^\[\[page:([^|]+)\|([^\]]*)\]\]$/.exec(part);
      out.push({ kind: 'page', id, text: title || 'Untitled' });
    } else if (part.startsWith('[')) {
      const [, label, url] = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
      out.push({ kind: 'link', text: label, url });
    } else out.push({ kind: 'italic', text: part.slice(1, -1) });
    last = m.index + part.length;
  }
  if (last < String(text ?? '').length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

export const pageLink = (id, title) => `[[page:${id}|${String(title || 'Untitled').replace(/[\]|\n]/g, ' ')}]]`;

/**
 * The page as a deck: a title slide (the page title and anything before the
 * first "# " heading), then one slide per heading. Same rule as slides() in
 * backend/app/pages.py, which makes the PowerPoint and slide PDF.
 */
export function splitSlides(title, blocks) {
  const deck = [{ title: title || 'Untitled', blocks: [], cover: true }];
  for (const block of blocks) {
    if (block.type === 'h1') deck.push({ title: block.text, blocks: [], cover: false });
    else if (block.type !== 'paragraph' || String(block.text).trim()) deck[deck.length - 1].blocks.push(block);
  }
  return deck;
}

/** What a new deck starts with: each "# " heading is a slide. */
export const DECK_TEMPLATE = '# First slide\n- A point\n- Another point\n# Second slide\n- Write here, or ask AI to draft the deck';
