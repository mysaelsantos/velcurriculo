import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {extractionEvidence,assertEvidenceUnchanged} from './intent-extraction-evidence.mjs';
const evidence=extractionEvidence();
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5173';
const manifest=JSON.parse(fs.readFileSync(process.env.INTENT_EXTRACTION_MANIFEST||'public/models/vel-intent/extraction/manifest.json','utf8'));
const reference=JSON.parse(fs.readFileSync(process.env.INTENT_EXTRACTION_REFERENCE||'artifacts/intent-engine/extraction/v2/browser-reference.json','utf8'));
assert.equal(reference.encoder,manifest.encoder);
const browser=await chromium.launch({channel:'chrome',headless:true});
let testModel=false,providerCalls=0,holdManifest=false,releaseManifest,manifestSeen;
const errors=[],requests=[];
try{
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());requests.push(url.pathname);
    if(url.origin!==origin){providerCalls++;return route.abort();}
    if(url.pathname.startsWith('/api/')){providerCalls++;return route.abort();}
    if(url.pathname==='/__extraction-test')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local extraction validation</title>'});
    // Exercise both disabled policy and the selected local candidate in isolation.
    if(url.pathname==='/models/vel-intent/extraction/manifest.json'){
      if(testModel&&holdManifest){manifestSeen();await new Promise(resolve=>{releaseManifest=resolve;});}
      return route.fulfill({json:{...manifest,enabled:testModel}});
    }
    return route.continue();
  });
  await page.goto(origin+'/__extraction-test');
  const unavailable=await page.evaluate(async()=>{
    const service=await import('/services/velLocalExtraction.ts');
    const value=await service.extractOnDevice('O que deve ficar registrado para nome é Ana Silva.');
    service.disposeLocalExtraction();return value;
  });
  assert.equal(unavailable,null);assert(!requests.some(p=>p.endsWith('.onnx')),'Disabled model must not load weights');
  const cancelled=await page.evaluate(async()=>{
    const service=await import('/services/velLocalExtraction.ts');const c=new AbortController();c.abort();
    return service.extractOnDevice('Nome Ana Silva',c.signal);
  });assert.equal(cancelled,null);
  testModel=true;
  const output=await page.evaluate(async cases=>{
    const worker=new Worker('/workers/velExtraction.worker.ts?worker_file&type=module',{type:'module'});
    const result=[];
    try{
      for(let i=0;i<cases.length;i++){
        const data=await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(new Error('Extraction worker timeout')),90000);
          worker.onmessage=e=>{if(e.data.id===i){clearTimeout(timer);resolve(e.data);}};
          worker.onerror=e=>{clearTimeout(timer);reject(new Error(e.message));};
          worker.postMessage({id:i,message:cases[i].text});
        });result.push(data);
      }
    }finally{worker.terminate();}
    return result;
  },reference.cases);
  for(let i=0;i<output.length;i++){
    assert(!output[i].error,`${i}: ${JSON.stringify(output[i])}`);
    assert.deepEqual(output[i].spans,reference.cases[i].spans,reference.cases[i].text);
    if(reference.cases[i].typedSpans)assert.deepEqual(output[i].typedSpans,reference.cases[i].typedSpans,reference.cases[i].text);
    for(const c of output[i].extraction?.candidates||[])assert.equal(reference.cases[i].text.slice(c.start,c.end),c.value);
  }
  holdManifest=true;
  const requested=new Promise(resolve=>{manifestSeen=resolve;});
  await page.evaluate(async()=>{
    const service=await import('/services/velLocalExtraction.ts');window.abortExtraction=new AbortController();
    window.pendingExtraction=service.extractOnDevice('O que deve ficar registrado para nome é Ana Silva.',window.abortExtraction.signal);
  });
  await requested;
  assert.equal(await page.evaluate(async()=>{window.abortExtraction.abort();return window.pendingExtraction;}),null);
  releaseManifest();holdManifest=false;
  await page.evaluate(async()=>{const service=await import('/services/velLocalExtraction.ts');service.disposeLocalExtraction();});
  assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
  const times=output.map(r=>r.inferenceMs).sort((a,b)=>a-b);
  assertEvidenceUnchanged(evidence);
  const report={evidence,encoder:manifest.encoder,checkpointEnabled:manifest.enabled,cases:output.length,spanParity:true,disabledWeightsNotLoaded:true,inFlightCancellation:true,providerCalls,desktopHeadless:true,physicalAndroid:false,p95Ms:times[Math.ceil(times.length*.95)-1],errors};
  fs.mkdirSync('artifacts/intent-engine/extraction',{recursive:true});
  fs.writeFileSync('artifacts/intent-engine/extraction/v2/browser-report.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
