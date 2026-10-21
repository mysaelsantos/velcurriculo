/// <reference lib="webworker" />
import { env,pipeline } from '@huggingface/transformers';
import { localAssetPath } from '../packages/intent-engine/src/assets';
import { alignSlotTokens,predictSlots,planFromSlots,validateSlotModel,type SlotModel } from '../packages/intent-engine/src/slotModel';
env.allowLocalModels=true;env.allowRemoteModels=false;env.localModelPath='/models/vel-intent/';
env.backends.onnx.wasm!.wasmPaths='/ort/';env.backends.onnx.wasm!.numThreads=1;
let preparation:Promise<{model:SlotModel;extractor:any}>|null=null;
let queue=Promise.resolve();
const cancelled=new Set<number>();
const queued=new Set<number>();
async function prepare(){
  if(!preparation)preparation=(async()=>{
    const response=await fetch('/models/vel-intent/extraction/manifest.json',{cache:'no-store'});
    if(!response.ok)throw new Error('Modelo de extração indisponível.');
    const manifest=await response.json();
    if(manifest.version!==1||manifest.enabled!==true||!/^ptbr-slots-[a-f0-9]{16}$/.test(manifest.encoder)||!localAssetPath(manifest.path)||!/^extraction\/slots-[a-f0-9]{16}\.json$/.test(manifest.path)||!/^[a-f0-9]{64}$/.test(manifest.sha256))throw new Error('Extrator local ainda não validado.');
    const payload=await fetch('/models/vel-intent/'+manifest.path);
    if(!payload.ok)throw new Error('Pesos de extração indisponíveis.');
    const bytes=await payload.arrayBuffer();if(bytes.byteLength>4_000_000)throw new Error('Pesos de extração inválidos.');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
    if(digest!==manifest.sha256)throw new Error('Integridade do extrator inválida.');
    const model=validateSlotModel(JSON.parse(new TextDecoder().decode(bytes)),manifest.encoder);
    if(model.encoderSha256!==manifest.encoderFiles?.['onnx/model_quantized.onnx']||model.tokenizerSha256!==manifest.encoderFiles?.['tokenizer.json'])throw new Error('Versões do extrator incompatíveis.');
    const extractor=await pipeline('feature-extraction',manifest.encoder,{device:'wasm',dtype:'q8'});
    return {model,extractor};
  })().catch(error=>{preparation=null;throw error;});
  return preparation;
}
self.onmessage=event=>{
  const {id,message}=event.data;
  if(event.data.type==='cancel'){if(queued.has(id))cancelled.add(id);return;}
  queued.add(id);
  queue=queue.then(async()=>{
    try{
      if(cancelled.has(id))return;
      if(!Number.isInteger(id)||typeof message!=='string'||!message.trim()||message.length>4000)throw new Error('Mensagem inválida.');
      self.postMessage({type:'status',state:'loading'});
      const {model,extractor}=await prepare();
      if(cancelled.has(id))return;
      const started=performance.now();
      const ids=extractor.tokenizer.encode(message);
      if(ids.length>128)throw new Error('Mensagem acima do limite do modelo local.');
      const pieces=extractor.tokenizer.model.convert_ids_to_tokens(ids);
      const offsets=alignSlotTokens(message,pieces);
      if(!offsets){self.postMessage({id,extraction:null,reason:'alignment'});return;}
      const hidden=await extractor(message,{pooling:'none',normalize:false});
      if(cancelled.has(id))return;
      const slots=predictSlots(model,hidden.data,offsets).map(slot=>{let {end}=slot;while(end>slot.start&&/[.!…,\s]/u.test(message[end-1]))end--;return {...slot,end};});
      const extraction=planFromSlots(message,slots);
      self.postMessage({id,extraction,spans:slots.map(s=>[s.start,s.end]),typedSpans:slots.map(s=>[s.start,s.end,s.field??null]),inferenceMs:performance.now()-started,model:model.encoder});
      self.postMessage({type:'status',state:'ready'});
    }catch{self.postMessage({type:'status',state:'unavailable'});self.postMessage({id,error:'Não consegui interpretar essa frase no aparelho. Informe o campo e o valor desejados.'});}
    finally{queued.delete(id);cancelled.delete(id);}
  });
};
