import React, { useState } from 'react';
import { Pencil, RotateCcw, Trash2 } from 'lucide-react';

/** In-app dialogs also work in WebViews that do not implement window.prompt. */
export default function MediaItemActions({ item, busy, onRename, onDelete, onEdit }) {
  const [mode,setMode]=useState('');
  const [name,setName]=useState(item.name);
  const commit=async event => {
    event.preventDefault();
    if(mode==='rename' && !name.trim()) return;
    const result = mode==='delete' ? await onDelete() : await onRename(name.trim());
    if(result !== false) setMode('');
  };
  return <>
    <div className="media-action-strip">
      <button type="button" disabled={busy} onClick={()=>{setName(item.name);setMode('rename');}}><Pencil size={11}/>Rename</button>
      <button type="button" disabled={!item.prompt || busy} onClick={()=>onEdit(item.prompt)}><RotateCcw size={11}/>Edit prompt</button>
      <button type="button" disabled={busy} onClick={()=>setMode('delete')} aria-label="Delete permanently" title="Delete from this device"><Trash2 size={12}/></button>
    </div>
    {mode && <form onSubmit={commit} role="dialog" aria-label={mode==='delete'?'Delete saved media':'Rename saved media'}
      className="space-y-2 rounded-xl border border-zinc-300 p-3 dark:border-zinc-700">
      {mode==='rename' ? <label className="block text-xs">Name
        <input autoFocus value={name} maxLength={120} onChange={e=>setName(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-zinc-300 bg-transparent p-2 dark:border-zinc-700" />
      </label> : <p className="text-xs">Permanently delete “{item.name}” from this device? Exported copies and provider records are separate.</p>}
      <div className="flex gap-3 text-xs font-bold">
        <button type="submit" disabled={busy || (mode==='rename' && !name.trim())}
          className={mode==='delete'?'text-rose-500':'text-indigo-500'}>{busy?'Saving…':mode==='delete'?'Confirm delete from this device':'Save name'}</button>
        <button type="button" disabled={busy} onClick={()=>setMode('')}>Cancel</button>
      </div>
    </form>}
  </>;
}
