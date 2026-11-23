import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, FileCode2, Film, FolderOpen, Grid2X2, Image as ImageIcon, LayoutList, Play, Search, SlidersHorizontal, X } from 'lucide-react';
import MediaItemActions from './MediaItemActions';
import { saveMediaFile } from '../utils/saveMedia';
import './mediaStudio.css';
import { API_BASE } from '../context/AuthContext';
import { mediaIsRemote, useAuthedSrc } from '../utils/authedSrc';

function Media({ video, url, alt, thumb, ...rest }) {
  const src = useAuthedSrc(url);
  if (!src) return <span className="media-skeleton block w-full h-full" aria-label={alt} />;
  return video ? <video {...rest} src={thumb ? `${src}#t=0.1` : src} /> : <img {...rest} src={src} alt={alt} />;
}

const sizeLabel = bytes => !bytes ? '' : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
const dateValue = item => item.created > 1e12 ? item.created : item.created * 1000;
const displayName = item => /^Image [a-f0-9]{12}|^Video [a-f0-9]{12}/.test(item.name || '') && item.prompt
  ? item.prompt.replace(/\s+/g, ' ').slice(0, 72) : item.name;
const SMART_GALLERY_PROVIDERS = new Set(['huggingface', 'aihorde', 'nvidia', 'cloudflare', 'storyboard']);

function providerLabel(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p) return 'Saved creation';
  if (p === 'local-dream') return 'Local Model (Offline)';
  if (p === 'diagram' || p === 'diagram-studio') return 'Research Figure';
  if (p === 'gemini') return 'Gemini API';
  if (p === 'local') return 'Local GPU';
  if (p.startsWith('stock-')) return `Stock · ${p.slice(6)}`;
  if (SMART_GALLERY_PROVIDERS.has(p)) return 'SMARAN Studio';
  return provider;
}

export default function MediaGallery({ kind, items, loading, error, busy, onRetry, onRename, onDelete, onEdit, onCreate }) {
  const video = kind === 'video';
  const Icon = video ? Film : ImageIcon;
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [view, setView] = useState('grid');
  const [preview, setPreview] = useState(null);
  const [savedNotice, setSavedNotice] = useState('');
  const [downloading, setDownloading] = useState(false);
  const closeRef = useRef(null);
  const handleDownload = async (e, item) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const mime = item.blob?.type || (video ? 'video/mp4' : 'image/png');
    const ext = mime.includes('webm') ? 'webm' : mime.includes('webp') ? 'webp' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : (video ? 'mp4' : 'png');
    const filename = item.downloadName || `smaran-${item.id}.${ext}`;
    setDownloading(true);
    setSavedNotice('');
    try {
      await saveMediaFile(item.blob || item.url, filename, mime);
      setSavedNotice('Saved to your Downloads folder');
      setTimeout(() => setSavedNotice(''), 3500);
    } catch {
      setSavedNotice('Could not save — please try again');
      setTimeout(() => setSavedNotice(''), 4000);
    } finally {
      setDownloading(false);
    }
  };
  const handleSvgDownload = async (e, item) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setDownloading(true);
    setSavedNotice('');
    try {
      await saveMediaFile(`${API_BASE}/api/image/svg/${item.id}`, `smaran-${item.id}.svg`, 'image/svg+xml');
      setSavedNotice('SVG vector saved to Downloads');
      setTimeout(() => setSavedNotice(''), 3500);
    } catch {
      setSavedNotice('Could not save SVG — please try again');
      setTimeout(() => setSavedNotice(''), 4000);
    } finally {
      setDownloading(false);
    }
  };
  const shown = useMemo(() => items.filter(item => `${item.name} ${item.prompt || ''}`.toLowerCase().includes(search.toLowerCase())).sort((a,b) =>
    sort === 'name' ? displayName(a).localeCompare(displayName(b)) : (dateValue(b) - dateValue(a)) * (sort === 'oldest' ? -1 : 1)), [items, search, sort]);
  useEffect(() => {
    if (!preview) return;
    const previous = document.activeElement;
    closeRef.current?.focus();
    const key = event => {
      if (event.key === 'Escape') setPreview(null);
      if (event.key === 'Tab') {
        const buttons = closeRef.current?.closest('[role="dialog"]')?.querySelectorAll('button,a[href],video[controls]');
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length-1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); previous?.focus?.(); };
  }, [preview]);
  useEffect(() => { if (preview && !items.some(item => item.id === preview.id)) setPreview(null); }, [items, preview]);
  return <section className="media-gallery" aria-label={`${video ? 'Video' : 'Image'} library`}>
    <header className="media-gallery-heading">
      <div><p className="studio-eyebrow"><FolderOpen size={13} /> YOUR COLLECTION</p>
        <h2>{video ? 'Video' : 'Image'} library <span className="media-count">{items.length}</span></h2>
        <p className="media-subtitle">Your ideas, saved. Pick up where you left off.</p></div>
      <span className="media-local-badge"><Check size={12} /> {mediaIsRemote() ? 'On your PC' : 'On this device'}</span>
    </header>
    <div className="media-gallery-toolbar">
      <label className="media-search"><Search size={16} /><input aria-label="Search saved creations" placeholder="Search your creations…" value={search} onChange={e=>setSearch(e.target.value)} /></label>
      <label className="media-sort"><SlidersHorizontal size={14} /><select aria-label="Sort creations" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option></select></label>
      <div className="media-view-switch" aria-label="Library view"><button type="button" aria-label="Grid view" aria-pressed={view==='grid'} onClick={()=>setView('grid')}><Grid2X2 size={15}/></button><button type="button" aria-label="List view" aria-pressed={view==='list'} onClick={()=>setView('list')}><LayoutList size={16}/></button></div>
    </div>
    {savedNotice && <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200" role="status">{savedNotice}</div>}
    {error && <div className="media-library-error" role="alert">{error} {onRetry && <button type="button" onClick={onRetry}>Try again</button>}</div>}
    {loading && !items.length ? <div className="media-gallery-grid" aria-label="Loading library">{[1,2,3].map(i=><div key={i} className="media-skeleton" />)}</div>
      : !shown.length ? <div className="media-empty"><div className="media-empty-art"><span/><Icon size={34}/><span/></div><h3>{search ? 'No matching creations' : 'Make something worth keeping.'}</h3><p>{search ? 'Try another name or a word from your prompt.' : `Finished ${video ? 'videos' : 'images'} appear here automatically. Preview, rename and make new versions in one place.`}</p>{!search && onCreate && <button type="button" className="media-create-link" onClick={onCreate}>Create your first {kind} <ArrowUpRight size={15}/></button>}</div>
      : <div className={`media-gallery-grid ${view==='list' ? 'media-gallery-list' : ''}`}>{shown.map(item=><article key={item.id} className={`media-creation-card ${view === 'list' ? 'media-creation-card-list' : ''}`}>

        <div className="media-preview-wrap"><button type="button" className="media-preview-button" onClick={()=>setPreview(item)} aria-label={`Preview ${displayName(item)}`}>
          {video ? <><Media video thumb url={item.url} preload="metadata" muted playsInline /><span className="media-play"><Play size={20} fill="currentColor" /></span></> : <Media url={item.url} loading="lazy" alt={displayName(item)} />}
          <span className="media-preview-hint">{video ? 'Play video' : 'View image'} <ArrowUpRight size={13}/></span>
        </button><span className="media-kind-label"><Icon size={11}/>{video ? 'VIDEO' : 'IMAGE'}</span><button type="button" className="media-card-download" onClick={(e)=>handleDownload(e, item)} aria-label={`Download ${displayName(item)}`}><ArrowDownToLine size={15}/></button></div>
        <div className="media-card-content"><h3 title={displayName(item)}>{displayName(item)}</h3><p className="media-card-meta"><span>{providerLabel(item.provider)}{item.dpi ? ` · ${item.dpi} DPI` : ''}</span><span>{new Date(dateValue(item)).toLocaleDateString(undefined,{month:'short',day:'numeric'})}{item.bytes || item.blob?.size ? ` · ${sizeLabel(item.bytes || item.blob.size)}` : ''}</span></p>
          {item.prompt && <p className="media-card-prompt" title={item.prompt}>{item.prompt}</p>}
          <MediaItemActions item={item} busy={busy===item.id} onRename={name=>onRename(item,name)} onDelete={()=>onDelete(item)} onEdit={onEdit}/>
        </div></article>)}</div>}
    {!!items.length && <p className="media-library-footnote">Editing a prompt creates a new version. Deleting here removes this device’s copy.</p>}
    {preview && <div className="media-lightbox" onClick={()=>setPreview(null)}><div className="media-lightbox-dialog" role="dialog" aria-modal="true" aria-label={`Preview ${displayName(preview)}`} onClick={e=>e.stopPropagation()}><header><div><p className="studio-eyebrow">{video?'VIDEO':'IMAGE'} PREVIEW</p><h3>{displayName(preview)}</h3></div><button ref={closeRef} type="button" aria-label="Close preview" onClick={()=>setPreview(null)}><X size={22}/></button></header><div className="media-lightbox-stage">{video ? <Media video url={preview.url} controls controlsList="nodownload" autoPlay playsInline/> : <Media url={preview.url} alt={displayName(preview)}/>}</div><footer><div className="min-w-0 flex-1 space-y-1.5"><p className="truncate text-xs text-zinc-300">{preview.prompt || 'Saved on this device'}</p>{savedNotice && <div className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${savedNotice.startsWith('Could not') ? 'border-rose-500/40 bg-rose-500/15 text-rose-200' : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'}`} role="status"><Check size={13}/>{savedNotice}</div>}</div><div className="flex shrink-0 items-center gap-2">{!video && preview.has_svg && <button type="button" disabled={downloading} onClick={(e)=>handleSvgDownload(e, preview)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-600/20 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-600/30 disabled:opacity-60"><FileCode2 size={15}/> SVG</button>}<button type="button" disabled={downloading} onClick={(e)=>handleDownload(e, preview)} className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition disabled:opacity-60 ${savedNotice && !savedNotice.startsWith('Could not') ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-violet-600 hover:bg-violet-500'}`}><ArrowDownToLine size={16}/> {downloading ? 'Saving…' : savedNotice && !savedNotice.startsWith('Could not') ? 'Saved ✓' : 'Download'}</button></div></footer></div></div>}
  </section>;
}
