/** Per-tab testing preference. It never changes server permissions, payments or the local model. */
const key='vel:intent:ai-enabled';
let initialized=false,enabled=true,revision=0;
const pending=new Set<AbortController>();
function initialize(){if(initialized)return;initialized=true;try{if(typeof window!=='undefined')enabled=window.sessionStorage.getItem(key)!=='0';}catch{/* Memory-only when storage is unavailable. */}}
export function getAiSessionState(){initialize();return {enabled,revision,inFlight:pending.size};}
function emit(){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('vel:ai-session',{detail:getAiSessionState()}));}
export function setAiSessionEnabled(value:boolean){
 initialize();if(value===enabled)return;
 enabled=value;revision++;
 try{if(typeof window!=='undefined')window.sessionStorage.setItem(key,value?'1':'0');}catch{/* Keep the preference in memory. */}
 if(!value)for(const controller of pending)controller.abort();
 emit();
}
export class AiSessionBlockedError extends Error {
 constructor(message='A IA está desligada nesta sessão. Use o motor local ou edite pelo card.'){super(message);this.name='AiSessionBlockedError';}
}
export function isAiSessionBlockedError(error:unknown):error is AiSessionBlockedError{return error instanceof AiSessionBlockedError;}
export function assertAiSessionEnabled(){if(!getAiSessionState().enabled)throw new AiSessionBlockedError();}
/** Keep the operation guarded through body parsing, so disabling/re-enabling cannot apply a late result. */
export async function runWithAiSession<T>(operation:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 assertAiSessionEnabled();const requestedRevision=revision,controller=new AbortController();pending.add(controller);emit();
 try{
  const result=await operation(controller.signal);
  if(controller.signal.aborted||requestedRevision!==revision)throw new AiSessionBlockedError(enabled?'Essa chamada de IA foi cancelada. Envie o pedido novamente.':undefined);
  return result;
 }catch(error){
  if(controller.signal.aborted||requestedRevision!==revision)throw new AiSessionBlockedError(enabled?'Essa chamada de IA foi cancelada. Envie o pedido novamente.':undefined);
  throw error;
 }finally{pending.delete(controller);emit();}
}
