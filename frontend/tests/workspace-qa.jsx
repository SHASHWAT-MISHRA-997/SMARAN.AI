// Isolated synthetic workspace. No owner account, plugins or external requests.
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../src/index.css';
import DesignLibrary from '../src/components/DesignLibrary';
import ExtensionsHub from '../src/components/ExtensionsHub';
import {useDesignProjects} from '../src/utils/designProjects';
let projects=JSON.parse(sessionStorage.getItem('qa_designs')||'null')||[
 {id:'sample-1',version:1,name:'Coastal architecture portfolio',prompt:'A calm portfolio with generous typography and a responsive project gallery.',content:'<h1>Coastal studio</h1>',state:'ready',updated:Date.now()/1000,bytes:24000},
 {id:'sample-2',version:1,name:'An unfinished idea, safely kept',prompt:'A saved draft with a deliberately long title to check wrapping and action visibility.',content:'<h1>Draft</h1>',state:'generating',updated:Date.now()/1000,bytes:4000}
];
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
window.fetch=async(url,init={})=>{
 const path=String(url),body=init.body?JSON.parse(init.body):{},method=init.method||'GET';
 if(path.includes('/api/design/projects')){
  const id=path.split('/api/design/projects')[1].slice(1),item=projects.find(p=>p.id===id);
  let data;
  if(!id&&method==='GET')return reply({projects:projects.map(({content: _content,...rest})=>rest)});
  if(!id&&method==='POST'){data={...body,id:'qa-'+Date.now(),version:1,name:body.prompt.slice(0,65)||'New design'};projects.unshift(data);}
  else if(!item)return reply({detail:'Not found'},404);
  else if(method==='GET')return reply(item);
  else if(method==='PUT'){if(body.version!==item.version)return reply({detail:'Newer version exists'},409);Object.assign(item,body,{version:item.version+1});data=item;}
  else if(method==='PATCH'){item.name=body.name;data=item;}
  else if(method==='DELETE'){projects=projects.filter(p=>p.id!==id);data={ok:true};}
  if(data?.id){data.updated=Date.now()/1000;data.bytes=(data.content||'').length;}
  sessionStorage.setItem('qa_designs',JSON.stringify(projects));return reply(data);
 }
 if(path.endsWith('/api/plugins'))return reply({plugins:[
  {name:'document-workspace',description:'Create and refine documents in one focused workspace.',runtime_status:'active',capabilities:['Documents','Editing']},
  {name:'creative-toolkit',description:'A sample extension with a long description that must remain readable at narrow widths.',runtime_status:'setup_required',capabilities:['Images','Design']},
  {name:'research-notebook',description:'Keep research organised alongside your projects.',runtime_status:'disabled',capabilities:['Research']}
 ]});
 if(path.includes('/api/mcp/'))return reply({servers:[]});
 return reply({});
};
function App(){
 const [view,setView]=useState('library'),[snapshot,setSnapshot]=useState({prompt:'',result:'',system:'',generating:false});
 const library=useDesignProjects(snapshot,setSnapshot);
 return <main style={{minHeight:'100vh',padding:'clamp(12px,3vw,40px)',background:'#0e0d13',color:'#f4f1fa'}}>
  <p style={{color:'#e6c586',fontSize:12,marginBottom:16}}>ISOLATED UI TEST · synthetic projects and plugin states</p>
  <nav style={{display:'flex',gap:20,marginBottom:24}}><button onClick={()=>setView('library')}>Design library</button><button onClick={()=>setView('plugins')}>Plugins workspace</button></nav>
  {view==='plugins'?<div style={{height:900}}><ExtensionsHub embedded/></div>:<>
   <div style={{display:'grid',gap:12,marginBottom:24}}><label>Test design prompt<input aria-label="Test design prompt" style={{display:'block',background:'#211b2d',padding:12,width:'100%'}} value={snapshot.prompt} onChange={e=>setSnapshot({...snapshot,prompt:e.target.value})}/></label>
   <label>Test canvas<textarea aria-label="Test canvas" style={{display:'block',background:'#211b2d',padding:12,width:'100%'}} value={snapshot.result} onChange={e=>setSnapshot({...snapshot,result:e.target.value})}/></label></div>
   <DesignLibrary library={library} onOpened={()=>{}}/>
  </>}
 </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
