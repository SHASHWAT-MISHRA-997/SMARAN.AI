// Isolated UI fixture. No real account, API keys, personal files or provider calls.
import React from 'react';
import {createRoot} from 'react-dom/client';
import '../src/index.css';
import CloudStudio from '../src/components/CloudStudio';
import StudioHeader from '../src/components/StudioHeader';
import PhoneStudio from '../src/components/PhoneStudio';
import MediaGallery from '../src/components/MediaGallery';
const kind = new URLSearchParams(location.search).get('kind') || 'image';
const items = [0,1,2].map((i)=>({id:`fixture${i}`,name:['Coastal light','After the rain','Quiet horizon'][i],prompt:'Layout test artwork — not an AI generation result.',created:Date.now()/1000-i*86400,bytes:1200000,provider:'UI test fixture'}));
const artwork='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#496b83"/><circle cx="600" cy="150" r="70" fill="#f0c99c"/><path d="M0 450L250 180L500 450L700 300L800 420V600H0Z" fill="#243e45"/><text x="30" y="560" fill="white" font-size="24">UI TEST ARTWORK</text></svg>');
const galleryItems=items.map((item,i)=>({...item,url:kind==='video'?'/tests/media-qa.mp4':artwork,name:i===0?'A deliberately long creation title with many words to verify that thumbnails, metadata and action buttons never cover the text':item.name}));
let status='running';
const reply = data => new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
const original = window.fetch.bind(window);
window.fetch = async (url,init={}) => {
 const path=String(url);
 if(!path.startsWith('/api/')) return original(url,init);
 if(path.includes('/file/')) return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="s" x2="0.7" y2="1"><stop stop-color="#426a84"/><stop offset="1" stop-color="#ddb999"/></linearGradient></defs><path fill="url(#s)" d="M0 0h800v600H0z"/><circle cx="590" cy="190" r="64" fill="#f5ddba"/><path d="M0 390 180 245 350 420 550 310 800 425V600H0" fill="#29474b"/><path d="M0 470Q300 360 800 490V600H0" fill="#1c343f"/><text x="30" y="560" fill="#dde7e9" font-family="sans-serif" font-size="20">UI TEST ARTWORK</text></svg>`,{headers:{'Content-Type':'image/svg+xml'}});
 if(path.endsWith('/cloud')) return reply({providers:[{id:kind==='image'?'nvidia':'huggingface',label:kind==='image'?'NVIDIA FLUX':'Hugging Face',cost:'free',ready:true,models:[{id:'fixture-model',label:'UI fixture model'}]}]});
 if(path.endsWith('/library')) return reply({items});
 if(path.includes('/library/')) {const id=path.split('/').pop();const i=items.findIndex(item=>item.id===id);if(init.method==='PATCH')items[i].name=JSON.parse(init.body).name;return reply({ok:true});}
 if(path.endsWith('/generate')) {status='running';await new Promise(resolve=>setTimeout(resolve,2500));return reply({job_id:'fixturejob'});}
 if(path.endsWith('/stop')) {status='stopped';return reply({status});}
 if(path.includes('/job/')) return reply({status,messages:[status==='stopped'?'Request cancelled. Existing library files are retained.':'Simulated provider waiting — no external call.']});
 return reply({});
};
createRoot(document.getElementById('root')).render(<div className="studio-shell min-h-screen p-4 sm:p-8" style={{backgroundColor:'#0e0d13',color:'#f4f1fa'}}><div className="studio-workspace space-y-5"><p className="text-xs text-amber-400">ISOLATED UI TEST · sample artwork · no provider calls</p><StudioHeader kind={kind}/>{new URLSearchParams(location.search).has('gallery')?<MediaGallery kind={kind} items={galleryItems} onRename={()=>{}} onDelete={()=>{}} onEdit={()=>{}}/>:new URLSearchParams(location.search).has('phone')?<PhoneStudio kind={kind}/>:<CloudStudio kind={kind}/>}</div></div>);
