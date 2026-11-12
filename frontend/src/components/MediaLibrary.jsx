import MediaGallery from './MediaGallery';
import React, { useCallback, useEffect, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

export default function MediaLibrary({ kind, revision, onEdit, onDelete, onCreate }) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const base = `${API_BASE}/api/${kind}`;
  const load = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`${base}/library`);
      if (!res.ok) throw new Error('Could not load the saved library.');
      setItems((await res.json()).items || []); setError('');
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, [base]);
  useEffect(() => { load(); }, [load, revision]);
  const change = async (item, remove, name) => {
    setBusy(item.id);
    try {
      const res = await fetchWithAuth(`${base}/library/${item.id}`, {
        method: remove ? 'DELETE' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        ...(remove ? {} : { body: JSON.stringify({ name }) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'The change could not be saved.');
      if (remove) onDelete?.(item.id);
      await load();
    } catch (err) { setError(err.message); return false; }
    finally { setBusy(''); }
  };
  return <MediaGallery kind={kind} items={items.map(item=>({...item,url:`${base}/file/${item.id}`}))}
    loading={loading} error={error} busy={busy} onRetry={load} onCreate={onCreate}
    onRename={(item,name)=>change(item,false,name)} onDelete={item=>change(item,true)} onEdit={onEdit}/>;
}
