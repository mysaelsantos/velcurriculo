import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
/** Exercise a corrupted CacheStorage model with real Transformers.js/ONNX, without external AI. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3006';
const before=process.env.INTENT_REVIEW_BEFORE==='1';
const browser=await chromium.launch({channel:'chrome',headless:true});
const report={origin,before,physicalAndroid:false};
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),workers=[];let downloads=0;
 page.on('worker',worker=>workers.push(worker));
 await page.addInitScript(()=>{
  window.__statuses=[];window.addEventListener('vel:intent-status',e=>window.__statuses.push(e.detail));sessionStorage.setItem('vel:intent:ai-enabled','0');
  window.seedCache=caches.open('transformers-cache').then(cache=>cache.put('/models/whisper-sentinel/config.json',new Response('preserve voice cache')));
 });
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});if(url.pathname.endsWith('model_quantized.onnx')&&++downloads===1)return route.fulfill({status:200,contentType:'application/octet-stream',body:'Controlled corrupted model'});return route.continue();});
 await mockDeveloperAccess(page);
 await page.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__statuses.at(-1)?.state==='error',null,{timeout:30000});
 report.cachedAfterFailure=await page.evaluate(async()=>{const cache=await caches.open('transformers-cache');return (await cache.keys()).some(key=>key.url.includes('/models/vel-intent/')&&key.url.endsWith('model_quantized.onnx'));});
 const start=page.getByRole('button',{name:'Começar',exact:true});if(await start.isVisible())await start.click();
 await openIntentPanel(page);
 const count=await page.evaluate(()=>window.__statuses.length);
 await page.getByRole('button',{name:'Preparar modelo',exact:true}).click();await page.waitForFunction(count=>window.__statuses.length>count&&['ready','error'].includes(window.__statuses.at(-1)?.state),count,{timeout:120000});
 report.stateAfterRetry=await page.evaluate(()=>window.__statuses.at(-1)?.state);report.modelDownloads=downloads;
 report.preparationErrors=await page.evaluate(()=>window.__statuses.filter(status=>status.state==='error').map(status=>status.error));
 report.voiceCachePreserved=await page.evaluate(async()=>!!await(await caches.open('transformers-cache')).match('/models/whisper-sentinel/config.json'));
 assert.equal(report.stateAfterRetry,'ready','Manual retry must recover from a previously cached corrupt model');assert.equal(report.cachedAfterFailure,false);assert.equal(downloads,2);assert.equal(report.voiceCachePreserved,true);
 const model=(await(await page.request.get(origin+'/models/vel-intent/manifest.json')).json()).model;
 const runWorker=text=>workers.at(-1).evaluate(({text,model})=>new Promise(resolve=>{
  const original=self.postMessage.bind(self),id=98765;
  self.postMessage=(data,...args)=>{if(data.id===id){self.postMessage=original;resolve({error:data.error,fatal:data.fatal,modelReady:data.modelReady,dimension:data.vectors?.[0]?.length});}original(data,...args);};
  self.onmessage({data:{id,texts:[text],model}});
 }),{text,model});
 const long=await runWorker('palavra '.repeat(300));assert(long.error);assert.equal(long.fatal,false);assert.equal(long.modelReady,true);
 const short=await runWorker('nome completo');assert.equal(short.error,undefined);assert.equal(short.dimension,384);
 report.nonfatalRealWorkerPassed=true;report.passed=true;console.log('PASS corrupt model: selective cache cleanup; fresh download on manual retry; real WASM ready; voice cache preserved; overlong query rejected without invalidating model');
}catch(error){report.passed=false;report.error=error.message;console.log('FAIL corrupt model:',error.message);if(!before)throw error;}
finally{fs.mkdirSync('artifacts/intent-engine',{recursive:true});fs.writeFileSync(`artifacts/intent-engine/cache-${before?'before':'after'}.json`,JSON.stringify(report,null,2));await browser.close();}
