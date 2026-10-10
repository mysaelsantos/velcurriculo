import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN || 'http://127.0.0.1:3006';
const reference=JSON.parse(fs.readFileSync('artifacts/intent-engine/parity.json','utf8'));
const fixture=JSON.parse(fs.readFileSync('packages/intent-engine/lab/evaluation.json','utf8'));
const queryFile=fs.existsSync('artifacts/intent-engine/queries-v2.json')?JSON.parse(fs.readFileSync('artifacts/intent-engine/queries-v2.json','utf8')):null;
const manifest=JSON.parse(fs.readFileSync('public/models/vel-intent/manifest.json','utf8')),v2=process.env.INTENT_CATALOG_V2==='1';
const bank=JSON.parse(fs.readFileSync(`public/models/vel-intent/${v2?manifest.catalogs['vel-resume-2'].path:reference.model+'/bank.json'}`,'utf8'));
if(v2){const records=[...fixture.calibration,...fixture.test];const queries=JSON.parse(execFileSync(process.execPath,['--import','tsx','packages/intent-engine/lab/prepare_queries.ts'],{input:JSON.stringify(records),encoding:'utf8'}));fixture.test=fixture.test.map((record,index)=>({...record,query:queries[fixture.calibration.length+index].text,blocked:queries[fixture.calibration.length+index].blocked}));}
else if((bank.queryVersion??1)>=2)fixture.test=fixture.test.map((record,index)=>({...record,...queryFile.cases[fixture.calibration.length+index]}));
const workerAsset=fs.readdirSync('dist/assets').find(name=>/^velIntent\.worker-.*\.js$/.test(name));assert(workerAsset,'Run npm run build before testing the worker');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const cdp=await browser.newBrowserCDPSession();
async function memorySnapshot(){
 const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
 const ids=processInfo.map(p=>Number(p.id)).filter(id=>Number.isSafeInteger(id)&&id>0);
 if(!ids.length)return null;
 const command=`@(Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ id=$_.Id; privateBytes=$_.PrivateMemorySize64; workingSetBytes=$_.WorkingSet64 } }) | ConvertTo-Json -Compress`;
 const output=execFileSync('powershell.exe',['-NoProfile','-Command',command],{encoding:'utf8',windowsHide:true});
 const parsed=JSON.parse(output);const processes=Array.isArray(parsed)?parsed:[parsed];
 return {privateBytes:processes.reduce((sum,p)=>sum+p.privateBytes,0),workingSetBytes:processes.reduce((sum,p)=>sum+p.workingSetBytes,0),processes:processes.length,note:'Own Chrome process tree; private committed memory and summed working sets including application, WASM and browser overhead; shared working-set pages may be counted more than once.'};
}
try {
 await page.route('**/api/**',route=>route.fulfill({contentType:'application/json',body:'{}'}));
 // Measure one isolated worker. Loading the application here would also start
 // its automatic worker, contaminating memory and cold inference measurements.
 await page.route(origin+'/?intentModelParity=1',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>Isolated model parity</body></html>'}));
 await page.goto(origin+'/?intentModelParity=1',{waitUntil:'domcontentloaded'});
 const baselineMemory=await memorySnapshot();await page.exposeFunction('intentMemorySnapshot',memorySnapshot);
 const result=await page.evaluate(async ({reference,workerAsset,fixture,bank})=>{
  const worker=new Worker('/assets/'+workerAsset,{type:'module'});let sequence=0;const waiting=new Map();
  worker.onmessage=e=>{const task=waiting.get(e.data.id);if(!task)return;waiting.delete(e.data.id);e.data.error?task.reject(Error(e.data.error)):task.resolve(e.data);};
  worker.onerror=e=>{for(const task of waiting.values())task.reject(Error(e.message));waiting.clear();};
  const request=texts=>new Promise((resolve,reject)=>{const id=++sequence;waiting.set(id,{resolve,reject});worker.postMessage({id,texts,model:reference.model});});
  const before=performance.now();await request([reference.cases[0].text]);const coldMs=performance.now()-before;
  const loadedMemory=await window.intentMemorySnapshot();
  const vectors=[],timings=[],tokenIds=[];
  for(const c of reference.cases){const start=performance.now();const response=await request([c.text]);timings.push(performance.now()-start);vectors.push(response.vectors[0]);tokenIds.push(response.tokenIds[0]);}
  const cosine=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0)/Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)*b.reduce((sum,v)=>sum+v*v,0));
  const decisions=[];
  for(const c of fixture.test){const {vectors:[v]}=await request([c.query || c.text]);const scores=bank.entries.map(e=>({id:e.id,score:Math.max(...e.vectors.map(p=>cosine(v,p))),negative:Math.max(-1,...e.negatives.map(p=>cosine(v,p))),threshold:e.threshold,margin:e.margin})).sort((a,b)=>b.score-a.score);const top=scores[0];decisions.push(!c.blocked&&top.score>=top.threshold&&top.score>top.negative&&top.score-scores[1].score>=top.margin?top.id:null);}
  let overLimitRejected=false;try{await request(['palavra '.repeat(300)]);}catch{overLimitRejected=true;}
  const warmMemory=await window.intentMemorySnapshot();worker.terminate();
  const second=new Worker('/assets/'+workerAsset,{type:'module'});const cachedStart=performance.now();
  const cached=await new Promise((resolve,reject)=>{second.onmessage=e=>{if(e.data.type==='telemetry')return;e.data.error?reject(Error(e.data.error)):resolve(e.data);};second.onerror=e=>reject(Error(e.message));second.postMessage({id:999,texts:[reference.cases[0].text],model:reference.model});});
  const cachedLoadMs=performance.now()-cachedStart;second.terminate();
  return {coldMs,cachedLoadMs,timings,vectors,tokenIds,decisions,overLimitRejected,loadedMemory,warmMemory,heap:performance.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize,totalJSHeapSize:performance.memory.totalJSHeapSize,note:'JS heap only; full process measurements reported separately'}:null,userAgent:navigator.userAgent,cacheSupported:typeof caches!=='undefined',cachedVector:cached.vectors[0]};
 },{reference,workerAsset,fixture,bank});
 let maxDifference=0;for(let c=0;c<reference.cases.length;c++){assert.deepEqual(result.tokenIds[c],reference.cases[c].ids,`Tokenizer mismatch: ${reference.cases[c].text}`);assert.equal(result.vectors[c].length,384);for(let i=0;i<384;i++)maxDifference=Math.max(maxDifference,Math.abs(result.vectors[c][i]-reference.cases[c].vector[i]));}
 const sorted=[...result.timings].sort((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*0.95)-1];
 const similarities=result.vectors.map((a,index)=>{const b=reference.cases[index].vector;return a.reduce((sum,v,i)=>sum+v*b[i],0)/Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)*b.reduce((sum,v)=>sum+v*v,0));});
 const accepted=result.decisions.filter(Boolean).length,correct=result.decisions.filter((p,i)=>p&&p===fixture.test[i].target).length,criticalErrors=result.decisions.filter((p,i)=>p&&p!==fixture.test[i].target&&fixture.test[i].critical).length;
 const recoveryContext=await browser.newContext();const recoveryPage=await recoveryContext.newPage();let interrupted=false;
 await recoveryPage.route('**/models/**/onnx/model_quantized.onnx',route=>{if(!interrupted){interrupted=true;return route.abort();}return route.continue();});
 await recoveryPage.route(origin+'/?intentModelParity=1',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>Isolated recovery</body></html>'}));
 await recoveryPage.goto(origin+'/?intentModelParity=1',{waitUntil:'domcontentloaded'});
 const interruptedDownloadRecovered=await recoveryPage.evaluate(async({model,workerAsset})=>{
  const worker=new Worker('/assets/'+workerAsset,{type:'module'});
  const request=id=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Recovery timeout')),120000);worker.onmessage=e=>{if(e.data.type==='telemetry')return;clearTimeout(timer);e.data.error?reject(Error(e.data.error)):resolve(e.data);};worker.postMessage({id,model,texts:['nome completo']});});
  try{let rejected=false;try{await request(1);}catch{rejected=true;}const result=await request(2);return rejected&&result.vectors[0].length===384;}finally{worker.terminate();}
 },{model:reference.model,workerAsset});await recoveryContext.close();
 const report={...result,baselineMemory,totalMemoryMeasured:!!(baselineMemory&&result.loadedMemory&&result.warmMemory),interruptedDownloadRecovered,realMemoryPressureTested:false,model:reference.model,tokenizerParityPassed:true,runtimeErrors:errors,maxDifference,minCosine:Math.min(...similarities),similarities,p95,vectorTolerance:0.002,physicalAndroidValidated:false,browser:'headless Chrome desktop',vectorCount:reference.cases.length,semanticEvaluation:{cases:fixture.test.length,accepted,correct,precision:accepted?correct/accepted:0,coverage:correct/fixture.test.filter(c=>c.target).length,criticalErrors}};delete report.vectors;delete report.cachedVector;
 fs.writeFileSync(`artifacts/intent-engine/browser-model-report${v2?'-v4':''}.json`,JSON.stringify(report,null,2));
 console.log('Model report',JSON.stringify({maxDifference,minCosine:report.minCosine,p95,semanticEvaluation:report.semanticEvaluation}));
 assert(maxDifference<=0.002,`Q8 browser parity differs by ${maxDifference}`);assert(result.overLimitRejected);assert(interruptedDownloadRecovered,'Interrupted download must recover without disabling the model');assert.equal(errors.length,0,errors.join('\n'));
 console.log('PASS model browser: Q8 parity, long-input rejection, worker reload/cache;',JSON.stringify({maxDifference,p95,coldMs:result.coldMs,cachedLoadMs:result.cachedLoadMs}));
 assert.equal(criticalErrors,0);assert(correct/accepted>=.99);
 assert(p95<=500,'Desktop latency exceeds 500ms');
} finally {await browser.close();}
