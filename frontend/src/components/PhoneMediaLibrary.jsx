import MediaGallery from './MediaGallery';
import React, { useEffect, useState } from 'react';
import { listLocalMedia, deleteLocalMedia, renameLocalMedia } from '../utils/localMediaLibrary';
export default function PhoneMediaLibrary({ kind, revision, onEdit, onDelete, onCreate }) {
  const [items,setItems] = useState([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState('');
  const [refresh,setRefresh] = useState(0);
  const [loading,setLoading] = useState(true);
  useEffect(() => {
    let alive = true; const urls = [];
    listLocalMedia(kind).then(rows => {
      if (!alive) return;
      setItems(rows.map(row => { const url = URL.createObjectURL(row.blob); urls.push(url); return {...row,url}; }));
      setError('');
    }).catch(() => { if (alive) setError('Could not read this device’s media library.'); })
      .finally(()=>{if(alive)setLoading(false);});
    return () => { alive = false; urls.forEach(url => URL.revokeObjectURL(url)); };
  },[kind,revision,refresh]);
  const change = async (item, remove, name) => {
    setBusy(item.id);
    try {
      if (remove) { await deleteLocalMedia(item.id); onDelete?.(); }
      else await renameLocalMedia(item.id,name);
      setRefresh(v => v+1);
    } catch { setError('The library change could not be saved.'); return false; }
    finally { setBusy(''); }
  };
  return <MediaGallery kind={kind} items={items} loading={loading} error={error} busy={busy}
    onRetry={()=>setRefresh(v=>v+1)} onCreate={onCreate} onRename={(item,name)=>change(item,false,name)}
    onDelete={item=>change(item,true)} onEdit={onEdit}/>;
}
