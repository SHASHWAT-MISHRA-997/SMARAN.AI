import React,{Suspense,lazy} from 'react';
import ErrorBoundary from './ErrorBoundary';

// Keep navigation and the rest of the app visible while a workspace loads.
// The workspace's code is fetched only when the user first opens it.
export function lazyWorkspace(load,{dialog=false}={}){
  return function DeferredWorkspace(props){
    const opened=React.useRef(false);
    const [attempt,setAttempt]=React.useState(0);
    // React.lazy caches rejected imports. An explicit retry needs a new lazy
    // instance, but normal dialog open/close must preserve the loaded state.
    const Workspace=React.useMemo(()=>lazy(load),[attempt]);
    if(dialog){if(props.isOpen)opened.current=true;if(!opened.current)return null;}
    const closed=dialog && props.isOpen===false;
    const frame=dialog?'fixed inset-0 z-[140] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm':'flex min-h-48 w-full items-center justify-center p-6';
    const failure=()=>closed?null:<div className={frame}><section role="alert" className="w-full max-w-md rounded-2xl border border-zinc-300 bg-white p-6 text-zinc-900 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"><h2 className="text-lg font-semibold">Could not open this screen</h2><p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">Try opening it again. Your saved work is still available.</p><div className="mt-5 flex gap-3"><button type="button" className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white" onClick={()=>setAttempt(value=>value+1)}>Try again</button>{dialog && props.onClose && <button type="button" className="rounded-lg border border-zinc-400 px-4 py-2 text-sm" onClick={props.onClose}>Close</button>}</div></section></div>;
    const fallback=props.isOpen===false?null:<div className={dialog?'fixed inset-0 z-[140] flex items-center justify-center gap-3 bg-black/50 text-sm text-white backdrop-blur-sm':'flex h-full min-h-40 w-full items-center justify-center gap-3 text-sm text-zinc-500 dark:text-zinc-400'}><span role="status" className="flex items-center gap-3"><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"/>Opening workspace…</span>{dialog && props.onClose && <button type="button" className="rounded-lg border border-white/50 px-3 py-2" onClick={props.onClose}>Close loading screen</button>}</div>;
    return <ErrorBoundary key={attempt} renderFallback={failure}><Suspense fallback={fallback}><Workspace {...props}/></Suspense></ErrorBoundary>;
  };
}
