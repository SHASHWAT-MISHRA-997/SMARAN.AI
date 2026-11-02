import React from 'react';
import { FileText } from 'lucide-react';
import { inlineTokens } from '../utils/pageBlocks';

/**
 * One line of a page with its inline formatting: bold, italic, strike, code,
 * web links and links to other pages. Shared by the Pages editor and Present
 * mode. `accent` colours links (a slide theme); without it the app's own.
 */
export default function PageInline({ text, onOpenPage, titles, accent }) {
  const linkStyle = accent ? { color: accent } : undefined;
  return inlineTokens(text).map((t, i) => {
    switch (t.kind) {
      case 'bold': return <strong key={i}>{t.text}</strong>;
      case 'italic': return <em key={i}>{t.text}</em>;
      case 'strike': return <s key={i}>{t.text}</s>;
      case 'code': return <code key={i} className="rounded bg-zinc-500/20 px-1 font-mono text-[0.9em]">{t.text}</code>;
      case 'link': return (
        <a key={i} href={t.url} target="_blank" rel="noopener noreferrer" style={linkStyle}
           className={accent ? 'underline' : 'text-indigo-600 underline dark:text-indigo-300'} onClick={(e) => e.stopPropagation()}>{t.text}</a>);
      case 'page': {
        const title = titles?.get(t.id) || t.text;
        if (!onOpenPage) return <span key={i} style={linkStyle} className="font-semibold">{title}</span>;
        return (
          <button key={i} type="button" onClick={(e) => { e.stopPropagation(); onOpenPage(t.id); }}
                  className="inline-flex items-center gap-1 rounded px-1 font-semibold text-indigo-600 underline decoration-indigo-400/50 hover:bg-indigo-500/10 dark:text-indigo-300">
            <FileText className="h-3.5 w-3.5" />{title}
          </button>);
      }
      default: return <React.Fragment key={i}>{t.text}</React.Fragment>;
    }
  });
}

/**
 * A model's reply shown as written text: one line each, "* " and "- " as
 * bullets, bold and links formatted. Dot reports and Ask across pages showed
 * the raw "**" and "* " marks.
 */
export function ReplyText({ text, className = '' }) {
  return (
    <div className={className}>
      {String(text || '').split('\n').map((line, i) => {
        const bullet = /^\s*[*-] /.exec(line);
        const body = bullet ? line.slice(bullet[0].length) : line;
        return <p key={i} className={`min-h-[1em] ${bullet ? 'pl-3 -indent-3' : ''}`}>{bullet && '• '}<PageInline text={body} /></p>;
      })}
    </div>
  );
}
