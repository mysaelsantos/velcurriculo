import { interpret, VEL_CATALOG_VERSION,velEditableFields } from '../packages/intent-engine/src/vel';
import { catalogAsset,validateBank } from '../packages/intent-engine/src/assets';
import type { Embed, InterpretRequest, SemanticBank } from '../packages/intent-engine/src/index';
import type { ResumeData } from '../types';
import { canUseSemanticModel } from '../packages/intent-engine/src/modelPolicy';
import {activeIntentTrial,recordIntentLoad,resetIntentLoad,startIntentLoad,updateIntentTrial,type IntentLoadTrigger} from './velIntentTelemetry';

let worker: Worker | null = null;
let bankPromise: Promise<SemanticBank | null> | null = null;
let bankAbort:AbortController|null=null;
let sequence = 0;
let preparation:Promise<void>|null=null;
let engineEpoch=0;
const status={state:'idle',mode:'',model:'',inferences:0,error:''};
export function getIntentEngineStatus(){return {...status};}
function report(values:Partial<typeof status>){Object.assign(status,values);window.dispatchEvent(new CustomEvent('vel:intent-status',{detail:getIntentEngineStatus()}));}
const pending = new Map<number, { resolve:(v:number[][])=>void; reject:(e:Error)=>void; timer:ReturnType<typeof setTimeout>; trial?:number; cleanup:()=>void }>();
export function disposeIntentEngine(failure?:string) {
  preparation=null;
  engineEpoch++;
  bankAbort?.abort();bankAbort=null;bankPromise=null;
  worker?.terminate(); worker = null;
  for (const item of pending.values()) { clearTimeout(item.timer); item.cleanup();item.reject(new Error(failure||'Interpretação cancelada.')); }
  pending.clear();
  if(failure){recordIntentLoad({event:'error'});report({state:'error',error:failure});}
  else{resetIntentLoad();report({state:'idle',mode:'',model:'',inferences:0,error:''});}
}
async function loadBank(trigger:IntentLoadTrigger='request'): Promise<SemanticBank | null> {
  if (import.meta.env.VITE_VEL_INTENT_SEMANTIC !== '1') return null;
  startIntentLoad(trigger);
  if (!bankPromise) {
   const epoch=engineEpoch,controller=new AbortController();bankAbort=controller;
   const timer=setTimeout(()=>controller.abort(new DOMException('Tempo de carregamento do catálogo excedido.','TimeoutError')),30000);
   const current=()=>{if(epoch!==engineEpoch||controller.signal.aborted)throw controller.signal.reason||new DOMException('Preparação cancelada.','AbortError');};
   bankPromise = (async () => {
    const response = await fetch('/models/vel-intent/manifest.json', { cache:'no-store',signal:controller.signal });current();
    if (!response.ok) throw new Error('Manifesto do modelo indisponível.');
    const manifest = await response.json();current();
    if (!canUseSemanticModel(manifest,true,import.meta.env.VITE_VEL_INTENT_EXPERIMENTAL==='1',location.hostname,import.meta.env.VITE_VEL_INTENT_PRODUCTION_TEST==='1')) throw new Error('Modelo incompatível com a configuração.');
    const asset=catalogAsset(manifest,VEL_CATALOG_VERSION);
    const result = await fetch(`/models/vel-intent/${asset.path}`, { signal:controller.signal });current();
    if (!result.ok) throw new Error('Catálogo semântico indisponível.');
    const rawBank=await result.text();current();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(rawBank)))).map(b=>b.toString(16).padStart(2,'0')).join('');
    current();if(digest!==asset.sha256) throw new Error('Integridade do catálogo semântico inválida.');
    const bank: SemanticBank = JSON.parse(rawBank);
    validateBank(bank,manifest,VEL_CATALOG_VERSION,velEditableFields.map(d=>d.id));
    report({state:status.state==='ready'?'ready':'loading',mode:manifest.approved?'approved':'experimental',model:bank.model,error:''});
    return bank;
   })().catch(error => {if(epoch===engineEpoch){recordIntentLoad({event:'error'});report({state:'error',error:String(error)});}return null;})
    .finally(()=>{clearTimeout(timer);if(bankAbort===controller)bankAbort=null;});
  }
  const request=bankPromise,bank=await request;if(!bank&&bankPromise===request)bankPromise=null;return bank;
}
function embedding(model: string, trial?:number): Embed {
  return (texts, signal) => new Promise((resolve,reject) => {
    if (signal?.aborted) { reject(new Error('Cancelado.')); return; }
    if (!worker) {
      try{worker = new Worker(new URL('../workers/velIntent.worker.ts', import.meta.url), {type:'module'});}
      catch(error){recordIntentLoad({event:'error'});report({state:'error',error:String(error)});reject(error);return;}
      const instance=worker,epoch=engineEpoch;
      instance.onmessage = event => {
        if(worker!==instance||epoch!==engineEpoch)return;
        if(event.data.type==='telemetry'){recordIntentLoad(event.data.event==='ready'?{...event.data,event:'loaded'}:event.data);return;}
        const item = pending.get(event.data.id); if (!item) return;
        clearTimeout(item.timer);item.cleanup(); pending.delete(event.data.id);
        if (event.data.error) {
          if(event.data.fatal!==false)disposeIntentEngine(String(event.data.error));
          else if(event.data.modelReady!==false)report({state:'ready',error:''});
          item.reject(new Error(event.data.error));
        }
        else {updateIntentTrial(item.trial,{inferenceMs:event.data.inferenceMs});if(status.state!=='ready')recordIntentLoad({event:'ready',model:status.model});report({state:'ready',inferences:status.inferences+1,error:''});item.resolve(event.data.vectors);}
      };
      instance.onerror = () => {if(worker!==instance||epoch!==engineEpoch)return;disposeIntentEngine('Falha ao iniciar o motor local.');};
    }
    const id = ++sequence;
    const timer = setTimeout(() => disposeIntentEngine('Tempo de carregamento excedido. Tente novamente.'), status.state==='ready'?15000:120000);
    const abort=()=>{const item=pending.get(id);if(!item)return;clearTimeout(item.timer);item.cleanup();pending.delete(id);item.reject(new Error('Cancelado.'));};
    pending.set(id,{resolve,reject,timer,trial,cleanup:()=>signal?.removeEventListener('abort',abort)});
    signal?.addEventListener('abort',abort,{once:true});
    try{worker.postMessage({id,texts,model});}catch(error){disposeIntentEngine(String(error));}
  });
}
if(import.meta.hot)import.meta.hot.dispose(disposeIntentEngine);
export function prepareIntentEngine(trigger:IntentLoadTrigger='manual'):Promise<void>{
 if(preparation)return preparation;
 if(status.state==='ready'&&worker)return Promise.resolve();
 const epoch=engineEpoch;
 const request=(async()=>{const bank=await loadBank(trigger);if(epoch!==engineEpoch)throw new Error('Preparação cancelada.');if(!bank)throw new Error(status.error||'Motor indisponível nesta versão.');await embedding(bank.model)(['nome completo']);})();
 preparation=request;
 void request.finally(()=>{if(preparation===request)preparation=null;}).catch(()=>{});
 return request;
}
export async function interpretLocally(request: InterpretRequest<ResumeData>, signal?: AbortSignal) {
  const started=performance.now(),trial=activeIntentTrial();
  const epoch=engineEpoch;
  const rules = await interpret(request);
  let result=rules;
  if(rules.segments.some(s=>s.kind==='clarify'||s.kind==='open')) {
    if(status.state!=='ready'){void prepareIntentEngine('request').catch(()=>{});}
    else {
      const controller=new AbortController(),abort=()=>controller.abort(signal?.reason);
      signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
      let timer:ReturnType<typeof setTimeout>|undefined;
      try {
        const work=(async()=>{const bank=await loadBank();return bank&&epoch===engineEpoch?interpret(request,{bank,embed:embedding(bank.model,trial),signal:controller.signal}):rules;})();
        result=await Promise.race([work,new Promise<typeof rules>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(rules);},2000);})]);
      }finally{if(timer)clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    }
  }
  updateIntentTrial(trial,{interpretationMs:performance.now()-started,source:result.segments.some(s=>s.evidence==='semantic')?'semantic':'rule',targets:result.segments.flatMap(s=>s.target?[s.target]:[]),kinds:result.segments.map(s=>s.kind),catalogVersion:VEL_CATALOG_VERSION,queryVersion:4});
  window.dispatchEvent(new CustomEvent('vel:intent-result',{detail:{version:result.version,segments:result.segments.map(({kind,target,evidence,similarity})=>({kind,target,evidence,similarity}))}}));
  return result;
}
