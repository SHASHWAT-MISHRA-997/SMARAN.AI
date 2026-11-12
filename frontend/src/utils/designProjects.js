import { useEffect, useRef, useState } from 'react';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';

const ACTIVE='sm_design_active_project';
const bodyOf=value=>({prompt:value.prompt||'',content:value.result||'',system:value.system||'',code_mode:Boolean(value.codeMode),
  state:value.generating?'generating':value.result?'ready':'draft'});
async function api(path='',method='GET',body){
  const response=await fetchWithAuth(`${API_BASE}/api/design/projects${path}`,{method,
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(data.detail||'Design library is unavailable. Your current canvas is still open.');error.status=response.status;throw error;}
  return data;
}

export function useDesignProjects(snapshot,onRestore){
  const latest=useRef(snapshot);latest.current=snapshot;
  const restore=useRef(onRestore);restore.current=onRestore;
  const active=useRef(null),baseline=useRef(''),pending=useRef(null),ready=useRef(false),mounted=useRef(true),opening=useRef(null);
  const [projects,setProjects]=useState([]),[status,setStatus]=useState('Opening library…'),[error,setError]=useState('');
  const refresh=async()=>{const data=await api();if(mounted.current)setProjects(data.projects||[]);};
  const persist=async()=>{
    if(pending.current)return pending.current;
    const body=bodyOf(latest.current),stamp=JSON.stringify(body);
    if(!ready.current||(!body.prompt&&!body.content)||stamp===baseline.current)return;
    if(mounted.current)setStatus('Saving design…');
    const selected=active.current;
    const operation=(async()=>{
      try{
        let saved;
        try{saved=await api(selected?`/${selected.id}`:'',selected?'PUT':'POST',{...body,...(selected?{version:selected.version}:{})});}
        catch(failure){
          if(!selected||failure.status!==409)throw failure;
          // Keep both windows' work when a concurrent edit wins the race.
          saved=await api('','POST',{...body,name:'Recovered design draft'});
        }
        active.current={id:saved.id,version:saved.version};baseline.current=stamp;
        try{localStorage.setItem(ACTIVE,saved.id);}catch{}
        if(mounted.current){setStatus('Saved on this PC');setError('');await refresh().catch(()=>{});}
      }catch(failure){if(mounted.current){setStatus('Not saved');setError(failure.message);}throw failure;}
    })();
    pending.current=operation;
    try{await operation;}finally{pending.current=null;}
  };
  const persistRef=useRef(persist);persistRef.current=persist;
  const initialize=async()=>{
    if(ready.current)return refresh();
    if(opening.current)return opening.current;
    const initialStamp=JSON.stringify(bodyOf(latest.current));
    const operation=(async()=>{
      try{
        await refresh();
        let ident;try{ident=localStorage.getItem(ACTIVE);}catch{}
        if(ident&&!latest.current.handed){
          try{
            const saved=await api('/'+ident);
            const value={prompt:saved.prompt,result:saved.content,system:saved.system,codeMode:saved.code_mode,generating:false};
            // Do not replace edits made while the initial request was in flight.
            if(JSON.stringify(bodyOf(latest.current))===initialStamp){
              latest.current=value;active.current={id:saved.id,version:saved.version};baseline.current=JSON.stringify(bodyOf(value));
              if(mounted.current)restore.current(value);
            }
          }catch(failure){if(failure.status!==404)throw failure;try{localStorage.removeItem(ACTIVE);}catch{}}
        }
        if(mounted.current){setStatus('Saved projects ready');setError('');}
        ready.current=true;
      }catch(failure){if(mounted.current){setStatus('Library unavailable');setError(failure.message);}throw failure;}
    })();
    opening.current=operation;
    try{await operation;}finally{opening.current=null;}
  };
  const initializeRef=useRef(initialize);initializeRef.current=initialize;
  useEffect(()=>{
    mounted.current=true;
    initializeRef.current().catch(()=>{});
    const timer=setInterval(()=>{persistRef.current().catch(()=>{});},2000);
    const onHide=()=>{if(document.visibilityState==='hidden')persistRef.current().catch(()=>{});};
    document.addEventListener('visibilitychange',onHide);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onHide);persistRef.current().catch(()=>{});mounted.current=false;};
  },[]);
  const flush=async()=>{if(!ready.current)await initializeRef.current();if(pending.current)await pending.current;await persistRef.current();};
  const apply=value=>{
    latest.current=value;baseline.current=JSON.stringify(bodyOf(value));restore.current(value);
  };
  const open=async id=>{
    if(latest.current.generating)throw new Error('Stop the current generation before opening another design. Its saved progress stays in your library.');
    await flush();const saved=await api('/'+id);
    active.current={id:saved.id,version:saved.version};
    try{localStorage.setItem(ACTIVE,saved.id);}catch{}
    apply({prompt:saved.prompt,result:saved.content,system:saved.system,codeMode:saved.code_mode,generating:false});
  };
  const startNew=async(stopped=false)=>{
    if(latest.current.generating&&!stopped)throw new Error('Stop the current generation before starting a new design.');
    if(stopped)latest.current={...latest.current,generating:false};
    await flush();active.current=null;
    try{localStorage.removeItem(ACTIVE);}catch{}
    apply({prompt:'',result:'',system:latest.current.system,codeMode:false,generating:false});
    setStatus('New design — previous work remains in the library');
  };
  const rename=async(id,name)=>{await api('/'+id,'PATCH',{name});await refresh();};
  const remove=async id=>{
    if(latest.current.generating)throw new Error('Stop generation before deleting a design.');
    await flush();await api('/'+id,'DELETE');
    if(active.current?.id===id){active.current=null;try{localStorage.removeItem(ACTIVE);}catch{};apply({prompt:'',result:'',system:'',codeMode:false,generating:false});}
    await refresh();
  };
  return {projects,status,error,open,startNew,rename,remove,flush,refresh:initialize,activeId:active.current?.id};
}
