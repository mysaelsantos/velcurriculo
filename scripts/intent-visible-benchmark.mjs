/** End-to-end warmed chat timing: real DOM response and final resume, never a provider. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3019';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});let providerCalls=0;const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}return route.continue();});
 await mockDeveloperAccess(page);
 await page.addInitScript(()=>{
  window.measurements=null;window.addEventListener('vel:intent-measurements',event=>window.measurements=event.detail);
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
 const panel=await openIntentPanel(page);await panel.getByRole('button',{name:/^(Preparar modelo|Verificar modelo carregado)$/}).click();await panel.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});await closeIntentPanel(page);
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'}),trials=[];
 for(let i=0;i<100;i++){
  const semantic=i%2===1,field=semantic?'name':'age',value=semantic?`Beatriz Teste ${i}`:String(20+i%70),message=semantic?`Atualize como a pessoa se chama para ${value}`:`Coloque a idade como ${value} anos.`;
  await collapseComposer(page);await input.fill(message);await input.press('Enter');
  await page.waitForFunction(({id,field,value})=>{const trial=window.measurements?.trials.at(-1),draft=JSON.parse(localStorage.getItem('vel:draft:v1'));return trial?.id===id&&trial.visibleMs!==undefined&&draft.resume.personalInfo[field]===value;},{id:i+1,field,value});
  const trial=await page.evaluate(()=>window.measurements.trials.at(-1));assert.equal(trial.source,semantic?'semantic':'rule');assert.equal(trial.changed,true);assert(trial.visibleMs>=trial.processingMs);trials.push(trial);
 }
 const p95=list=>[...list].sort((a,b)=>a-b)[Math.ceil(list.length*.95)-1];
 const report={origin,requests:100,correct:100,measurement:'First painted response; word entrance animation may continue. Persistence waits are excluded from the measured response time.',providerCalls,physicalAndroid:false,visibleP95Ms:p95(trials.map(t=>t.visibleMs)),ruleVisibleP95Ms:p95(trials.filter(t=>t.source==='rule').map(t=>t.visibleMs)),semanticVisibleP95Ms:p95(trials.filter(t=>t.source==='semantic').map(t=>t.visibleMs)),inferenceP95Ms:p95(trials.filter(t=>t.source==='semantic').map(t=>t.inferenceMs)),trials:trials.map(({started,...t})=>t),errors};
 fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});fs.writeFileSync('artifacts/intent-engine/browser/visible-100.json',JSON.stringify(report,null,2));
 assert.equal(providerCalls,0);assert.equal(errors.length,0,errors.join('\n'));assert(report.visibleP95Ms<=500,`Visible desktop p95 ${report.visibleP95Ms.toFixed(1)} ms exceeds 500 ms`);
 console.log('PASS 100 warmed visible responses',JSON.stringify({p95:report.visibleP95Ms,semantic:report.semanticVisibleP95Ms,inference:report.inferenceP95Ms,providerCalls}));
}finally{await browser.close();}
