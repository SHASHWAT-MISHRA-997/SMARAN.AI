import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function harness(fetch,storage=new Map()){
 const slots=[],effects=[];let cursor=0,first=true;
 const context=vm.createContext({console,document:{addEventListener(){},removeEventListener(){}},
  localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
  setInterval(){return 1;},clearInterval(){}});
 const react=new vm.SyntheticModule(['useRef','useState','useEffect'],function(){
  this.setExport('useRef',value=>{const i=cursor++;return slots[i]??=( {current:value});});
  this.setExport('useState',value=>{const i=cursor++;if(first)slots[i]=value;return [slots[i],next=>{slots[i]=next;}];});
  this.setExport('useEffect',effect=>{if(first)effects.push(effect);});
 },{context});
 const auth=new vm.SyntheticModule(['API_BASE','fetchWithAuth'],function(){this.setExport('API_BASE','');this.setExport('fetchWithAuth',fetch);},{context});
 const mod=new vm.SourceTextModule(await readFile(new URL('../src/utils/designProjects.js',import.meta.url),'utf8'),{context});
 await mod.link(name=>name==='react'?react:auth);await mod.evaluate();
 let snapshot={prompt:'',result:'',system:'',generating:false},restored;
 const render=next=>{if(next)snapshot=next;cursor=0;const value=mod.namespace.useDesignProjects(snapshot,next=>{snapshot=next;restored=next;});first=false;return value;};
 let library=render();effects.forEach(effect=>effect());await tick();
 return {render,get restored(){return restored;},get snapshot(){return snapshot;},storage,library};
}
const response=(body,status=200)=>({ok:status<400,status,json:async()=>body});
test('failed initial library load can be retried without creating an unsaved duplicate',async()=>{
 let fail=true,posts=0;
 const h=await harness(async(_url,init)=>{if(init.method==='POST')posts++;return fail?response({detail:'Offline'},503):response({projects:[]});});
 assert.equal(h.render().status,'Library unavailable');fail=false;
 await h.render().refresh();assert.equal(h.render().error,'');assert.equal(posts,0);
});
test('typing during a slow restore is kept as new work rather than overwritten',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),storage=new Map([['sm_design_active_project','old']]);
 const h=await harness(async url=>url.endsWith('/old')?(await gate,response({id:'old',version:1,prompt:'Old prompt',content:'Old canvas'})):response({projects:[]}),storage);
 h.render({prompt:'Newly typed prompt',result:'New canvas'});release();await tick();
 assert.equal(h.restored,undefined);assert.equal(h.snapshot.result,'New canvas');
});
test('a conflicting save preserves both designs by saving the current draft separately',async()=>{
 const writes=[];let content='Original';
 const h=await harness(async(url,init)=>{
  if(init.method==='GET')return response(url.endsWith('/old')?{id:'old',version:1,prompt:'Prompt',content,system:''}:{projects:[]});
  writes.push({url,body:JSON.parse(init.body)});
  if(init.method==='PUT')return response({detail:'Newer version'},409);
  return response({id:'copy',version:1});
 },new Map([['sm_design_active_project','old']]));
 h.render({...h.snapshot,result:'Current unsaved draft'});await h.render().flush();
 assert.equal(writes.length,2);assert.equal(writes[1].body.content,'Current unsaved draft');
 assert.equal(writes[1].body.name,'Recovered design draft');assert.equal(h.storage.get('sm_design_active_project'),'copy');
 assert.equal(content,'Original');
});
test('a deleted design is not recreated by a late save',async()=>{
 let creates=0;
 const h=await harness(async(url,init)=>{
  if(init.method==='GET')return response(url.endsWith('/old')?{id:'old',version:1,prompt:'Prompt',content:'Saved'}:{projects:[]});
  if(init.method==='POST')creates++;return response({detail:'Deleted'},404);
 },new Map([['sm_design_active_project','old']]));
 h.render({...h.snapshot,result:'Late edit'});await assert.rejects(h.render().flush(),/Deleted/);assert.equal(creates,0);
});
