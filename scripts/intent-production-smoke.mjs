import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'https://velcurriculo.com.br';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const apiRequests=[];
try{
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/')){apiRequests.push(url.pathname);return route.fulfill({contentType:'application/json',body:'{}'});}return route.continue();});
 await page.addInitScript(()=>{
  window.__intentMeasurements=null;window.__intentStatus=null;window.addEventListener('vel:intent-status',e=>window.__intentStatus=e.detail);window.addEventListener('vel:intent-measurements',e=>window.__intentMeasurements=e.detail);
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'networkidle'});
 const start=page.getByRole('button',{name:'Começar',exact:true});if(await start.isVisible())await start.click();
 await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
 await page.getByRole('button',{name:/^Conversa/}).click();
 assert.equal(await page.getByRole('button',{name:'Teste de interpretação',exact:true}).count(),0,'Public diagnostic trigger must stay hidden');
 await page.waitForFunction(()=>window.__intentStatus?.state==='ready',null,{timeout:120000});
 const composer=page.locator('.vel-composer-glass');
 if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
 await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='true');
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
 for(const name of ['João da Silva','Cláudia Costa','José Almeida']){
  await input.fill(`Atualize como a pessoa se chama para ${name}`);await input.press('Enter');
  await page.waitForFunction(name=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name===name,name,{timeout:20000});
  await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
 }
 const measurements=await page.evaluate(()=>window.__intentMeasurements);
 assert.equal(measurements.trials.length,3);for(const trial of measurements.trials){assert.equal(trial.source,'semantic');assert(trial.changed);assert(trial.inferenceMs>0);assert(trial.visibleMs>=trial.processingMs);}
 assert(!apiRequests.includes('/api/enhance-text'));assert.equal(errors.length,0,errors.join('\n'));
 const report={origin,model:measurements.model,loading:measurements.loading,trials:measurements.trials.map(({started,...trial})=>trial),cases:3,correct:3,physicalAndroid:false,providerCalls:0,errors};
 fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});fs.writeFileSync('artifacts/intent-engine/browser/production-warm.json',JSON.stringify(report,null,2));
 console.log('PASS hidden public diagnostics, automatic preparation and 3 warm semantic edits',JSON.stringify(report));
 await page.screenshot({path:'artifacts/intent-engine/browser/production-chat.png'});
}finally{await browser.close();}
