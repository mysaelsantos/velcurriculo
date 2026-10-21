import { validateExtractionPlan,type ExtractionPlan } from '../packages/intent-engine/src/extraction';

let worker:Worker|null=null,sequence=0;
const pending=new Map<number,{resolve:(plan:ExtractionPlan|null)=>void;cleanup:()=>void}>();
let idleTimer:ReturnType<typeof setTimeout>|undefined;
export function disposeLocalExtraction(){
  clearTimeout(idleTimer);worker?.terminate();worker=null;
  for(const p of pending.values()){p.cleanup();p.resolve(null);}pending.clear();
}
/** Never calls an external provider, including when AI is disabled or local loading fails. */
export async function extractOnDevice(message:string,signal?:AbortSignal):Promise<ExtractionPlan|null>{
  if(signal?.aborted)return null;
  clearTimeout(idleTimer);
  if(!worker){
    try{worker=new Worker(new URL('../workers/velExtraction.worker.ts',import.meta.url),{type:'module'});}
    catch{return null;}
    const instance=worker;
    worker.onmessage=event=>{
      if(worker!==instance)return;
      const data=event.data;
      if(data.type==='status'){window.dispatchEvent(new CustomEvent('vel:extraction-status',{detail:{state:data.state}}));return;}
      const p=pending.get(data.id);if(!p)return;p.cleanup();pending.delete(data.id);
      p.resolve(data.error?null:data.extraction);
      if(!pending.size)idleTimer=setTimeout(disposeLocalExtraction,300000);
    };
    worker.onerror=()=>{if(worker===instance)disposeLocalExtraction();};
    worker.onmessageerror=()=>{if(worker===instance)disposeLocalExtraction();};
  }
  const id=++sequence;
  const plan=await new Promise<unknown>(resolve=>{
    const finish=()=>{
      const p=pending.get(id);if(!p)return;
      p.cleanup();pending.delete(id);p.resolve(null);
      if(!pending.size)disposeLocalExtraction();
      else try{worker?.postMessage({type:'cancel',id});}catch{disposeLocalExtraction();}
    };
    // A timed-out worker may be stuck inside WASM. Recycling it also settles
    // queued requests so the next user turn can start a healthy instance.
    const timer=setTimeout(disposeLocalExtraction,60000);
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',finish);};
    pending.set(id,{resolve,cleanup});signal?.addEventListener('abort',finish,{once:true});
    if(signal?.aborted){finish();return;}
    try{worker!.postMessage({id,message});}catch{disposeLocalExtraction();}
  });
  if(signal?.aborted)return null;
  return validateExtractionPlan(plan,message);
}
if(import.meta.hot)import.meta.hot.dispose(disposeLocalExtraction);
