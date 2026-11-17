import React, {useEffect,useMemo,useState} from 'react';
import {FolderOpen, ArrowUpRight, Pencil, Trash2, Plus, Search, Code2} from 'lucide-react';
import './workspaceLibrary.css';

export default function DesignLibrary({library,generating=false,onOpened}){
  const [query,setQuery]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const [editing,setEditing]=useState(null),[name,setName]=useState(''),[deleting,setDeleting]=useState(null);
  useEffect(()=>{if(!generating&&/current generation|Stop generation/i.test(error))setError('');},[generating,error]);
  const shown=useMemo(()=>library.projects.filter(item=>`${item.name} ${item.prompt}`.toLowerCase().includes(query.toLowerCase())),[library.projects,query]);
  const act=async(id,action)=>{setBusy(id);setError('');try{await action();}catch(failure){setError(failure.message);}finally{setBusy('');}};
  return <section className="design-library" aria-label="Saved design projects">
    <header><div><p className="workspace-kicker"><FolderOpen size={14}/> YOUR WORKSPACE</p><h2>Design library <span>{library.projects.length}</span></h2><p>Keep ideas, drafts and finished designs together. Autosaved on this PC.</p></div>
      <button type="button" className="workspace-primary" disabled={Boolean(busy)} onClick={()=>act('new',async()=>{await library.startNew();onOpened();})}><Plus size={15}/>New design</button></header>
    <div className="design-library-tools"><label><Search size={16}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search your designs…" aria-label="Search saved designs"/></label><span role="status">{library.status}</span></div>
    {(error||library.error)&&<div className="workspace-error" role="alert"><p>{error||library.error}</p>{library.error?<button type="button" disabled={Boolean(busy)} onClick={()=>act('refresh',()=>library.refresh())}>Retry library</button>:<button type="button" onClick={()=>setError('')}>Dismiss</button>}</div>}
    {!shown.length?<div className="workspace-empty"><FolderOpen size={32}/><h3>{query?'No matching designs':'Your next idea starts here'}</h3><p>{query?'Try another search.':'Create a design above. Its prompt and canvas will appear here automatically, including saved progress.'}</p></div>
      :<div className="design-project-grid">{shown.map((item,index)=><article key={item.id} className={`design-project ${library.activeId===item.id?'is-current':''}`}>
        <div className="design-project-art" style={{'--project-hue':`${(index*53+245)%360}`}}><div/><Code2 size={32}/><span>{item.code_mode?'CODE':'VISUAL DESIGN'}</span></div>
        <div className="design-project-body"><p className="workspace-kicker">{item.state==='generating'?'SAVED DURING GENERATION':item.state==='ready'?'READY TO REFINE':'DRAFT'}</p><h3>{item.name}</h3><p>{item.prompt||'An open canvas, ready for your ideas.'}</p>
          <div className="design-project-meta"><span>{new Date(item.updated*1000).toLocaleDateString()}</span><span>{Math.ceil(item.bytes/1024)} KB saved</span></div>
          <footer><button type="button" disabled={Boolean(busy)} onClick={()=>act(item.id,async()=>{await library.open(item.id);onOpened();})}>Open & edit <ArrowUpRight size={14}/></button>
            <button type="button" aria-label={`Rename ${item.name}`} onClick={()=>{setEditing(item);setName(item.name);}}><Pencil size={14}/></button>
            <button type="button" aria-label={`Delete ${item.name}`} onClick={()=>setDeleting(item)}><Trash2 size={14}/></button></footer>
        </div></article>)}</div>}
    {(editing||deleting)&&<div className="workspace-dialog-backdrop"><form className="workspace-dialog" role="dialog" aria-modal="true" aria-label={editing?'Rename design':'Delete design'} onSubmit={event=>{event.preventDefault();const item=editing||deleting;act(item.id,async()=>{if(editing)await library.rename(item.id,name.trim());else await library.remove(item.id);setEditing(null);setDeleting(null);});}}>
      <h3>{editing?'Rename your design':'Delete this saved design?'}</h3>{editing?<input autoFocus value={name} maxLength={160} aria-label="Design name" onChange={event=>setName(event.target.value)}/>:<p>“{deleting.name}” will be removed from this library. Exported copies are separate. This cannot be undone.</p>}
      <footer><button type="button" onClick={()=>{setEditing(null);setDeleting(null);}}>Cancel</button><button type="submit" disabled={Boolean(busy)||(editing&&!name.trim())}>{busy?'Saving…':editing?'Save name':'Delete design'}</button></footer>
    </form></div>}
  </section>;
}
