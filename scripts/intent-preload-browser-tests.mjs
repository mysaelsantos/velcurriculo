import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3006';
const browser=await chromium.launch({channel:'chrome',headless:true});
const directory='artifacts/intent-engine/browser';fs.mkdirSync(directory,{recursive:true});
const reports=[];
// Desde 21/10/2026 o modelo de extração (ptbr-slots-*) também tem um model_quantized.onnx e é baixado
// depois do de intenções. Esta suíte mede só o modelo de intenções publicado no manifest.
const intentModel=JSON.parse(fs.readFileSync('public/models/vel-intent/manifest.json','utf8')).model;
try{
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage(),errors=[],modelRequests=[];let releaseModel;
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.__status=null;window.__measurements=null;window.__unhandled=[];
  window.addEventListener('vel:intent-status',e=>window.__status=e.detail);window.addEventListener('vel:intent-measurements',e=>window.__measurements=e.detail);
  window.addEventListener('unhandledrejection',e=>window.__unhandled.push(String(e.reason)));
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  if(!localStorage.getItem('vel:draft:v1'))localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'Atendimento ao público.',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 let held=true,apiCalls=0;
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')apiCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}
  if(url.pathname.endsWith('model_quantized.onnx')&&url.pathname.includes(`/${intentModel}/`)){modelRequests.push(url.pathname);if(held)await new Promise(resolve=>{releaseModel=resolve;});}
  return route.continue();
 });
 await mockDeveloperAccess(page);
 await page.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Continuar editando',exact:true}).waitFor();
 for(let i=0;i<300&&!releaseModel;i++)await new Promise(resolve=>setTimeout(resolve,50));assert(releaseModel,'Automatic preparation starts without clicking or sending anything');
 const loading=await page.evaluate(()=>({loading:window.__measurements?.loading,paint:performance.getEntriesByType('paint').map(({name,startTime})=>({name,startTime})),trials:window.__measurements?.trials.length}));
 assert.equal(loading.loading?.trigger,'automatic');assert.equal(loading.trials,0);assert.equal(modelRequests.length,1);assert.equal(apiCalls,0);
 const paint=loading.paint.find(entry=>entry.name==='first-contentful-paint');assert(paint);assert(loading.loading.startAfterPageMs>paint.startTime,'Download waits until the interface is painted');
 await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.getByRole('button',{name:/^Conversa/}).click();
 const composer=page.locator('.vel-composer-glass');if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'}),send=async message=>{await input.fill(message);await input.press('Enter');};
 await send('Coloque a idade como 23 anos.');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age==='23',null,{timeout:5000});
 assert.equal(await page.evaluate(()=>window.__measurements.loading.state),'loading','Local rules work while the model is still downloading');
 await send('Atualize como a pessoa se chama para João da Silva');await page.waitForTimeout(250);assert.equal(modelRequests.length,1);
 held=false;releaseModel();
 await page.waitForFunction(()=>window.__status?.state==='ready',null,{timeout:120000});
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name),'Ana Silva','A cold-model request must not apply later');
 await collapseComposer(page);await send('Atualize como a pessoa se chama para João da Silva');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='João da Silva');
 assert.equal(apiCalls,0);assert.equal(modelRequests.length,1);
 const cold=await page.evaluate(()=>window.__measurements.loading);
 assert.equal(cold.trigger,'automatic');assert(cold.readyMs>0);
 await openIntentPanel(page);await page.screenshot({path:`${directory}/preload-ready.png`});
 // The model cache is retained across reloads in the same browser context.
 const count=modelRequests.length;
 await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__status?.state==='ready',null,{timeout:120000});
 const warm=await page.evaluate(()=>window.__measurements.loading);
 assert.equal(warm.trigger,'automatic');assert.equal(warm.cached,true);assert.equal(modelRequests.length,count,'A cached model is not downloaded again');
 assert.equal((await page.evaluate(()=>window.__unhandled)).length,0);assert.equal(errors.length,0,errors.join('\n'));
 reports.push({scenario:'automatic',coldPreparationDownloadHeld:true,cold,warm,paint:paint.startTime,modelDownloads:modelRequests.length,rulesDuringDownload:true,semanticDuringPreparation:true,apiCalls,errors});
 console.log('PASS automatic: starts after paint without a click; rules during held download; shared semantic request; external AI off; one download; cache on reload');
 // Save-Data blocks automatic preparation, while a manual preparation still works.
 const dataPage=await context.newPage();let dataRequests=0;
 await dataPage.addInitScript(()=>{const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});window.__status=null;window.__measurements=null;window.addEventListener('vel:intent-status',e=>window.__status=e.detail);window.addEventListener('vel:intent-measurements',e=>window.__measurements=e.detail);});
 await dataPage.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});if(url.pathname.startsWith('/models/vel-intent/'))dataRequests++;return route.continue();});
 await mockDeveloperAccess(dataPage);
 await dataPage.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'networkidle'});await dataPage.waitForTimeout(2200);assert.equal(dataRequests,0);
 await dataPage.getByRole('button',{name:'Continuar editando',exact:true}).click();
 await openIntentPanel(dataPage);await dataPage.getByRole('button',{name:'Preparar modelo',exact:true}).click();
 await dataPage.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});assert(dataRequests>0);assert.equal(await dataPage.evaluate(()=>window.__measurements.loading.trigger),'manual');
 reports.push({scenario:'data-saver',automaticRequests:0,manualAllowed:true});await dataPage.close();console.log('PASS Save-Data: no automatic model requests; explicit preparation remains available');
 // A failed automatic request does not retry in a loop or prevent using the app.
 const failed=await context.newPage();let manifests=0;
 await failed.addInitScript(()=>{window.__status=null;window.__measurements=null;window.addEventListener('vel:intent-status',e=>window.__status=e.detail);window.addEventListener('vel:intent-measurements',e=>window.__measurements=e.detail);});
 await failed.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});if(url.pathname.endsWith('/vel-intent/manifest.json')&&++manifests===1)return route.fulfill({status:503,body:'Controlled unavailable model'});return route.continue();});
 await mockDeveloperAccess(failed);
 await failed.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'domcontentloaded'});await failed.waitForFunction(()=>window.__status?.state==='error');
 await failed.waitForTimeout(1500);assert.equal(manifests,1);assert(await failed.getByRole('button',{name:'Continuar editando',exact:true}).isVisible());
 await failed.getByRole('button',{name:'Continuar editando',exact:true}).click();
 await openIntentPanel(failed);await failed.getByRole('button',{name:'Preparar modelo',exact:true}).click();
 await failed.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});assert.equal(manifests,2);assert.equal(await failed.evaluate(()=>window.__measurements.loading.trigger),'manual');
 reports.push({scenario:'failure',automaticAttempts:1,manualRetryReady:true});await failed.close();console.log('PASS failure: one automatic attempt; interface usable; manual retry recovers');
 // The normal production URL also starts preparing without a diagnostic parameter.
 const freshContext=await browser.newContext({viewport:{width:1440,height:900}});
 const normal=await freshContext.newPage();const freshRequests=[];
 await normal.addInitScript(()=>{window.__status=null;window.addEventListener('vel:intent-status',e=>window.__status=e.detail);});
 await normal.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});if(url.pathname.startsWith('/models/vel-intent/')||url.pathname.startsWith('/ort/'))freshRequests.push({path:url.pathname,at:Date.now()});return route.continue();});
 await normal.goto(origin+'/',{waitUntil:'domcontentloaded'});await normal.waitForFunction(()=>window.__status?.state==='ready',null,{timeout:120000});assert(freshRequests.length>0);assert(!new URL(normal.url()).searchParams.has('intentTest'));
 const fresh=await normal.evaluate(()=>({timeOrigin:performance.timeOrigin,readyAfterPageMs:performance.now(),paint:performance.getEntriesByType('paint').map(({name,startTime})=>({name,startTime}))}));
 // Requests issued by the Web Worker have a separate ResourceTiming timeline.
 const assets=freshRequests.map(({path,at})=>({path,startAfterPageMs:Math.max(0,at-fresh.timeOrigin)}));delete fresh.timeOrigin;
 assert(assets.some(entry=>entry.path.endsWith('model_quantized.onnx')),'A fresh visit downloads the model without a click');
 reports.push({scenario:'normal-url',freshBrowser:true,noClick:true,noDiagnosticParameter:true,ready:true,...fresh,assets});await freshContext.close();console.log('PASS normal site URL: fresh browser prepares automatically without test mode or any click');
 fs.writeFileSync(`${directory}/preload.json`,JSON.stringify({origin,reports,physicalAndroid:false},null,2));
 await context.close();
}finally{await browser.close();}
