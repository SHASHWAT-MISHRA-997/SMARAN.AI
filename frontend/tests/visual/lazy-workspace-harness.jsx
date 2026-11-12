import React from 'react';
import { createRoot } from 'react-dom/client';
import { lazyWorkspace } from '../../src/components/LazyWorkspace';
import '../../src/index.css';

let release, attempts=0;
const Modal=lazyWorkspace(()=>new Promise(resolve=>{release=()=>resolve({default:Draft});}),{dialog:true});
const Recovery=lazyWorkspace(()=>++attempts===1?Promise.reject(new Error('Synthetic unavailable chunk')):Promise.resolve({default:()=> <p>Workspace recovered</p>}));
function Draft({isOpen,onClose}){
  const [text,setText]=React.useState('');
  return <section hidden={!isOpen} aria-label="Sample dialog"><label>Sample draft<input aria-label="Sample draft" value={text} onChange={e=>setText(e.target.value)}/></label><button onClick={onClose}>Close sample dialog</button></section>;
}
function Fixture(){
  const [open,setOpen]=React.useState(false),[recover,setRecover]=React.useState(false);
  return <main className="p-6"><h1>Isolated workspace recovery test</h1><nav className="flex gap-3 my-4"><button onClick={()=>setOpen(true)}>Open sample dialog</button><button onClick={()=>setOpen(false)}>Hide sample dialog</button><button onClick={()=>release?.()}>Complete sample loading</button><button onClick={()=>setRecover(true)}>Open recovery sample</button></nav><p>Navigation remains available</p><Modal isOpen={open} onClose={()=>setOpen(false)}/>{recover && <Recovery/>}</main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
