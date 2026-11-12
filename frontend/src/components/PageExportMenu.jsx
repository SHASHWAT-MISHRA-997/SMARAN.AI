import React from 'react';
import { Download, Loader2 } from 'lucide-react';

/** The Export menu of a page or a sheet: `choices` is [[format, label], ...]. */
export default function PageExportMenu({ choices, busy, onPick }) {
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download / Export
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
        {choices.map(([format, label]) => (
          <button key={format} type="button" disabled={busy}
                  onClick={(e) => { e.currentTarget.closest('details').open = false; onPick(format); }}
                  className="block w-full px-3 py-1.5 text-left text-sm text-zinc-700 hover:bg-indigo-500/10 disabled:opacity-50 dark:text-zinc-200">{label}</button>
        ))}
      </div>
    </details>
  );
}
