/** Real service module with controlled fetch/worker failures; independent of the model accuracy tests. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_LIFECYCLE_ORIGIN||'http://127.0.0.1:3018';
const baseline=process.env.INTENT_REVIEW_BEFORE==='1';
const browser=await chromium.launch({channel:'chrome',headless:true});
const reports=[];
async function fixture(){
 const page=await browser.newPage();
 await page.route(origin+'/?intentTest=1',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>Isolated engine lifecycle test</body></html>'}));
 await page.goto(origin+'/?intentTest=1');
 await page.evaluate(()=>{
  window.workers=[];window.holdJobs=false;window.rejectConstructor=false;window.rejectPost=false;window.jobError=false;window.jobFatal=false;
  window.lastWorkerError=null;window.fetchCalls=[];window.fetchSignals=[];window.deferManifest=false;
  window.measurements=null;window.addEventListener('vel:intent-measurements',event=>window.measurements=event.detail);
  const actualFetch=window.fetch.bind(window);
  window.fetch=async(...args)=>{
   const path=String(args[0]);if(path.includes('/models/vel-intent/')){window.fetchCalls.push(path);window.fetchSignals.push(args[1]?.signal);}
   if(path.endsWith('/manifest.json')&&window.deferManifest){window.deferManifest=false;await new Promise(resolve=>window.releaseManifest=resolve);return actualFetch(args[0]);}
   return actualFetch(...args);
  };
  window.Worker=class {
   constructor(url){this.extraction=String(url).includes('velExtraction.worker');if(this.extraction)return;if(window.rejectConstructor){window.rejectConstructor=false;throw new Error('Controlled Worker constructor failure');}this.jobs=[];this.terminated=false;window.workers.push(this);}
   postMessage(job){if(this.extraction){queueMicrotask(()=>this.onmessage?.({data:{id:job.id,extraction:null}}));return;}if(window.rejectPost){window.rejectPost=false;throw new Error('Controlled postMessage failure');}this.jobs.push(job);if(!window.holdJobs)setTimeout(()=>this.finish(job),0);}
   finish(job=this.jobs.at(-1)){
    if(window.jobError){window.jobError=false;this.onmessage?.({data:{id:job.id,error:'Controlled job failure',fatal:window.jobFatal}});return;}
    this.onmessage?.({data:{type:'telemetry',event:'ready',at:performance.timeOrigin+performance.now(),model:job.model}});
    this.onmessage?.({data:{id:job.id,vectors:job.texts.map(()=>Array(384).fill(1)),inferenceMs:1}});
   }
   terminate(){this.terminated=true;}
  };
 });
 await page.evaluate(async()=>{window.engine=await import('/services/velIntentEngine.ts');window.telemetry={getIntentMeasurements:()=>window.measurements};});
 return page;
}
async function test(name,run){const page=await fixture();try{await run(page);reports.push({name,passed:true});console.log('PASS',name);}catch(error){reports.push({name,passed:false,error:error.message});console.log('FAIL',name,error.message);if(!baseline)throw error;}finally{await page.close();}}
try{
 await test('slow-bank',async page=>{
  await page.route('**/banks/*.json',async route=>{await new Promise(resolve=>setTimeout(resolve,6000));await route.continue();});
  const result=await page.evaluate(async()=>{try{await window.engine.prepareIntentEngine('automatic');return window.engine.getIntentEngineStatus();}catch(error){return {state:'rejected',error:String(error)};}});
  assert.equal(result.state,'ready','A valid bank arriving after 6 seconds must still prepare');
 });
 await test('late-manifest-after-disposal',async page=>{
  await page.evaluate(()=>{window.deferManifest=true;window.preparation=window.engine.prepareIntentEngine().catch(()=>{});});
  await page.waitForFunction(()=>window.releaseManifest);await page.evaluate(()=>{window.engine.disposeIntentEngine();window.releaseManifest();});
  await page.evaluate(()=>window.preparation);
  const result=await page.evaluate(()=>({status:window.engine.getIntentEngineStatus(),workers:window.workers.length,signalAborted:window.fetchSignals[0]?.aborted}));
  assert.equal(result.status.state,'idle','A stale bank response must not change the disposed state');assert.equal(result.workers,0);assert.equal(result.signalAborted,true,'Disposal cancels the manifest fetch');
 });
 await test('reset-and-new-preparation',async page=>{
  await page.evaluate(()=>window.engine.prepareIntentEngine('automatic'));
  const idle=await page.evaluate(()=>{window.engine.disposeIntentEngine();return {status:window.engine.getIntentEngineStatus(),loading:window.telemetry.getIntentMeasurements().loading};});
  assert.equal(idle.status.state,'idle');assert.equal(idle.loading.state,'idle','Loading measurements must reset with the engine');
  await page.evaluate(()=>window.engine.prepareIntentEngine('manual'));
  assert.equal(await page.evaluate(()=>window.telemetry.getIntentMeasurements().loading.trigger),'manual');
 });
 await test('worker-constructor-failure',async page=>{
  const error=await page.evaluate(async()=>{window.rejectConstructor=true;await window.engine.prepareIntentEngine().catch(()=>{});return {status:window.engine.getIntentEngineStatus(),loading:window.telemetry.getIntentMeasurements().loading};});
  assert.equal(error.status.state,'error');assert.equal(error.loading.state,'error','Constructor failure must leave preparation retryable');
  await page.evaluate(()=>window.engine.prepareIntentEngine());assert.equal(await page.evaluate(()=>window.engine.getIntentEngineStatus().state),'ready');
 });
 await test('stale-worker-telemetry',async page=>{
  await page.evaluate(()=>window.engine.prepareIntentEngine('automatic'));
  await page.evaluate(()=>{window.oldWorker=window.workers[0];window.engine.disposeIntentEngine();window.holdJobs=true;window.preparation=window.engine.prepareIntentEngine('manual').catch(()=>{});});
  await page.waitForFunction(()=>window.workers.length===2);
  const loading=await page.evaluate(()=>{window.oldWorker.onmessage?.({data:{type:'telemetry',event:'ready',at:performance.timeOrigin+performance.now()}});return window.telemetry.getIntentMeasurements().loading;});
  assert.equal(loading.state,'loading','Terminated workers cannot mark a new preparation ready');
  await page.evaluate(()=>{window.workers[1].finish();});await page.evaluate(()=>window.preparation);
 });
 await test('nonfatal-job-preserves-ready-model',async page=>{
  await page.evaluate(()=>window.engine.prepareIntentEngine('automatic'));
  await page.evaluate(async()=>{
   window.jobError=true;
   await window.engine.interpretLocally({message:'Atualize como a pessoa se chama para João da Silva',domain:'vel.resume',catalogVersion:'vel-resume-2',context:{personalInfo:{name:'Ana',age:'30'},experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern'}}});
  });
  const result=await page.evaluate(()=>({status:window.engine.getIntentEngineStatus(),loading:window.telemetry.getIntentMeasurements().loading}));
  assert.equal(result.status.state,'ready','A rejected input does not invalidate the loaded model');assert.equal(result.loading.state,'ready');
 });
 await test('postMessage-failure-retry',async page=>{
  const failed=await page.evaluate(async()=>{window.rejectPost=true;await window.engine.prepareIntentEngine().catch(()=>{});return {status:window.engine.getIntentEngineStatus(),loading:window.telemetry.getIntentMeasurements().loading};});
  assert.equal(failed.status.state,'error');assert.equal(failed.loading.state,'error');assert.equal(failed.loading.trigger,'manual');
  await page.evaluate(()=>window.engine.prepareIntentEngine());assert.equal(await page.evaluate(()=>window.engine.getIntentEngineStatus().state),'ready');
 });
 await test('fatal-runtime-failure-creates-new-worker',async page=>{
  await page.evaluate(()=>window.engine.prepareIntentEngine());
  await page.evaluate(async()=>{window.jobFatal=true;window.jobError=true;await window.engine.interpretLocally({message:'Atualize como a pessoa se chama para João da Silva',domain:'vel.resume',catalogVersion:'vel-resume-2',context:{personalInfo:{name:'Ana',age:'30'},experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern'}}});});
  assert.equal(await page.evaluate(()=>window.workers[0].terminated),true);
  await page.evaluate(()=>window.engine.prepareIntentEngine());assert.equal(await page.evaluate(()=>window.workers.length),2);assert.equal(await page.evaluate(()=>window.engine.getIntentEngineStatus().state),'ready');
 });
 await test('timeout-preserves-diagnostic-and-recovers',async page=>{
  const failed=await page.evaluate(async()=>{
   const original=window.setTimeout;window.setTimeout=(callback,delay,...args)=>original(callback,[120000,15000].includes(delay)?30:delay,...args);
   window.holdJobs=true;await window.engine.prepareIntentEngine('automatic').catch(()=>{});window.setTimeout=original;
   return {status:window.engine.getIntentEngineStatus(),loading:window.telemetry.getIntentMeasurements().loading};
  });
  assert.equal(failed.status.state,'error');assert.equal(failed.loading.state,'error');assert.equal(failed.loading.trigger,'automatic');assert(failed.loading.started);
  await page.evaluate(()=>{window.holdJobs=false;return window.engine.prepareIntentEngine('manual');});assert.equal(await page.evaluate(()=>window.engine.getIntentEngineStatus().state),'ready');
 });
 await test('ready-is-after-warmup-response',async page=>{
  await page.evaluate(()=>{window.holdJobs=true;window.preparation=window.engine.prepareIntentEngine();});await page.waitForFunction(()=>window.workers.length===1);
  const state=await page.evaluate(()=>{window.workers[0].onmessage({data:{type:'telemetry',event:'ready',at:performance.timeOrigin+performance.now()}});return {loading:window.measurements.loading.state,engine:window.engine.getIntentEngineStatus().state};});
  assert.equal(state.loading,'loading');assert.equal(state.engine,'loading');await page.evaluate(()=>window.workers[0].finish());await page.evaluate(()=>window.preparation);assert.equal(await page.evaluate(()=>window.measurements.loading.state),'ready');
 });
 await test('warm-query-timeout-never-applies-late',async page=>{
  await page.evaluate(()=>window.engine.prepareIntentEngine());
  const result=await page.evaluate(async()=>{
   window.holdJobs=true;const start=performance.now();
   const interpreted=await window.engine.interpretLocally({message:'Atualize como a pessoa se chama para João da Silva',domain:'vel.resume',catalogVersion:'vel-resume-2',context:{personalInfo:{name:'Ana',age:'30'},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}}});
   const elapsed=performance.now()-start,before=JSON.stringify(interpreted);window.workers[0].finish();await new Promise(resolve=>setTimeout(resolve,50));return {elapsed,unchanged:before===JSON.stringify(interpreted),operations:interpreted.segments.flatMap(s=>s.operations),status:window.engine.getIntentEngineStatus().state};
  });
  assert(result.elapsed>=1900&&result.elapsed<3000);assert.equal(result.operations.length,0);assert.equal(result.unchanged,true);assert.equal(result.status,'ready');
 });
 fs.mkdirSync('artifacts/intent-engine',{recursive:true});fs.writeFileSync(`artifacts/intent-engine/lifecycle-${baseline?'before':'after'}.json`,JSON.stringify({reports},null,2));
}finally{await browser.close();}
