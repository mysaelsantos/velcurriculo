import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
import {extractionEvidence,assertEvidenceUnchanged} from './intent-extraction-evidence.mjs';
const evidence=extractionEvidence();
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5173';
const base={personalInfo:{name:'Marcos Silva',jobTitle:'Assistente',email:'marcos@example.com',phone:'11911112222',address:'Rua Antiga, 10',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',courses:[],experiences:[],education:[],skills:[],languages:[],style:{template:'template-modern',color:'#002e9e',showQRCode:false}};
const browser=await chromium.launch({channel:'chrome',headless:true});const results=[];
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});let providerCalls=0;const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({json:{}});}
   return route.continue();
  });
  await page.addInitScript(resume=>{
   window.extractionEvents=[];window.addEventListener('vel:intent-result',e=>window.extractionEvents.push(e.detail));
   sessionStorage.setItem('vel:intent:ai-enabled','0');
   localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role'],msgs:[],bin:null,period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
  },base);
  await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  const manifest=await page.evaluate(async()=>fetch('/models/vel-intent/extraction/manifest.json',{cache:'no-store'}).then(r=>r.json()));
  assert.equal(manifest.enabled,true,'Exercise the real enabled manifest, without model overrides');
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
  const send=async(text,opensCard=false)=>{
   await collapseComposer(page);await input.fill(text);await input.press('Enter');
   try{
    if(opensCard)await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.step==='address');
    else await page.waitForFunction(text=>{const draft=JSON.parse(localStorage.getItem('vel:draft:v1'));return draft.flow.msgs.some(m=>m.role==='user'&&m.text===text)&&draft.flow.msgs.at(-1)?.role==='asst';},text,{timeout:90000});
   }catch(error){console.log(JSON.stringify({text,draft:await read(),errors,events:await page.evaluate(()=>window.extractionEvents)}));throw error;}
  };
  await send('Altere endereço',true);
  await send('Quem quiser me telefonar deve ligar para 71999887766.');
  let draft=await read();assert.equal(draft.resume.personalInfo.phone,'71999887766');assert.equal(draft.resume.personalInfo.address,base.personalInfo.address);
  await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.phone==='11911112222');
  await send('Corrigindo aquela informação de endereço: Rua Nova, 65.');
  draft=await read();assert.equal(draft.resume.personalInfo.address,'Rua Nova, 65');assert.equal(draft.resume.personalInfo.name,base.personalInfo.name);
  await send('Eu não autorizei trocar nome para Bia Almeida.');
  assert.equal((await read()).resume.personalInfo.name,base.personalInfo.name);
  const events=await page.evaluate(()=>window.extractionEvents);
  assert(events.some(e=>e.segments.some(s=>s.evidence==='semantic')),'At least one visible chat edit must use neural extraction');
  assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
  fs.mkdirSync('artifacts/intent-engine/extraction/v2',{recursive:true});
  await page.screenshot({path:`artifacts/intent-engine/extraction/v2/active-chat-${width}.png`});
  assertEvidenceUnchanged(evidence);
  results.push({evidence,width,encoder:manifest.encoder,enabled:manifest.enabled,providerCalls,neuralEdit:true,undo:true,pendingAddressPreserved:true,denialPreserved:true,errors});await page.close();
 }
 fs.writeFileSync('artifacts/intent-engine/extraction/v2/flow-browser-report.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
}finally{await browser.close();}
