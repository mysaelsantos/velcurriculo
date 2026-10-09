/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = '/models/vel-intent/';
env.backends.onnx.wasm!.wasmPaths = '/ort/';
env.backends.onnx.wasm!.numThreads = 1;
let extractor: Promise<any> | null = null;
let activeModel = '';
let ready=false;
let queue = Promise.resolve();
const timestamp=()=>performance.timeOrigin+performance.now();
const originalFetch=self.fetch.bind(self);
self.fetch=async(...args:Parameters<typeof fetch>)=>{
  const url=String(args[0] instanceof Request?args[0].url:args[0]);
  if(url.includes('/models/vel-intent/')&&url.endsWith('/onnx/model_quantized.onnx'))self.postMessage({type:'telemetry',event:'request',at:timestamp()});
  return originalFetch(...args);
};
let lastProgress=0;
function progress(data:any){
  if(data.file!=='onnx/model_quantized.onnx')return;
  const at=timestamp();
  if(data.status==='progress'&&(at-lastProgress>=100||data.progress===100)){lastProgress=at;self.postMessage({type:'telemetry',event:'progress',at,loaded:data.loaded,total:data.total});}
  if(data.status==='done')self.postMessage({type:'telemetry',event:'downloaded',at});
}
/** A failed initialization must not keep serving the same broken model on explicit retry. */
async function discardFailedModelCache(model:string){
  if(!env.useBrowserCache||typeof caches==='undefined')return;
  try{
    if(!await caches.has('transformers-cache'))return;
    const cache=await caches.open('transformers-cache'),prefix=`/models/vel-intent/${model}/`;
    const entries=(await cache.keys()).filter(key=>{const url=new URL(key.url);return url.origin===self.location.origin&&url.pathname.startsWith(prefix);});
    await Promise.all(entries.map(key=>cache.delete(key)));
  }catch{/* Restricted storage must not obscure the initialization error or block the retry. */}
}
self.onmessage = event => {
  const {id,texts,model} = event.data;
  queue = queue.then(async () => {
    let initializing=false,inferencing=false;
    try {
      if (!/^[a-z0-9-]+$/.test(model) || !Array.isArray(texts) || texts.length > 12 || texts.some(t=>typeof t !== 'string' || t.length>4000)) throw new Error('Pedido inválido.');
      if (activeModel && activeModel !== model) throw new Error('Modelo incompatível com a sessão.');
      activeModel = model;
      const loading=!extractor;
      initializing=true;
      extractor ||= pipeline('feature-extraction', model, {device:'wasm',dtype:'q8',progress_callback:progress}).catch(async error=>{extractor=null;activeModel='';ready=false;await discardFailedModelCache(model);throw error;});
      const loaded = await extractor;
      initializing=false;ready=true;
      if(loading)self.postMessage({type:'telemetry',event:'ready',at:timestamp(),model});
      const inferenceStart=performance.now();
      const vectors = [], tokenIds = [];
      for (const text of texts) {
        const tokens = loaded.tokenizer(text,{truncation:false});
        if (tokens.input_ids.dims[1] > 128) throw new Error('Segmento acima de 128 tokens.');
        tokenIds.push(Array.from(tokens.input_ids.data, (id: any) => Number(id)));
        inferencing=true;
        const output = await loaded(text,{pooling:'mean',normalize:true,max_length:128,truncation:true});
        inferencing=false;
        vectors.push(Array.from(output.data));
      }
      self.postMessage({id,vectors,tokenIds,inferenceMs:performance.now()-inferenceStart});
    } catch (error) { self.postMessage({id,error:String(error),fatal:initializing||inferencing,modelReady:ready}); }
  });
};
