import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PERFIS} from './resume-showcase-profiles.ts';
import {buildCanvasDocument} from '../services/canvaDocument.ts';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5186',baseline=process.env.REVIEW_BASELINE==='1';
const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
const base=structuredClone(PERFIS[0].resume);base.personalInfo.profilePicture='/perfil.png';base.personalInfo.email='review@example.invalid';
base.experiences=Array.from({length:4},(_,i)=>({...base.experiences[0],id:`review-${i}`}));
async function fixture(candidate=base){
 const page=await browser.newPage({viewport:{width:390,height:950}});page.errors=[];page.providerCalls=0;page.payments=[];
 page.on('pageerror',error=>page.errors.push(error.message));
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/enhance-text')page.providerCalls++;
  if(path==='/api/coupons/validate')return route.fulfill({json:{valid:true,coupon:{code:'DEMO10',isActive:true},discount:1,amount:4}});
  if(path==='/api/create-pix-payment'){page.payments.push(route.request().postDataJSON());return route.fulfill({json:{paymentId:'review-simulated',amount:5,copyPasteCode:'SIMULATED-NOT-A-PIX'}});}
  return route.fulfill({json:{}});
 });
 await page.addInitScript(resume=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role','bin'],msgs:[],bin:'yes',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 },candidate);
 await page.goto(origin+'/?ui=vel');await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.getByRole('button',{name:/^Conversa/}).click();
 return page;
}
async function send(page,text){await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill(text);await input.press('Enter');}
async function waitReply(page){await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.at(-1)?.role==='asst');}
async function test(name,run,candidate=base){const page=await fixture(candidate);try{await run(page);assert.deepEqual(page.errors,[]);assert.equal(page.providerCalls,0);reports.push({name,passed:true});console.log('PASS',name);}catch(error){reports.push({name,passed:false,error:error.message});console.log('FAIL',name,error.message);}finally{await page.close();}}
try{
 for(const message of ['Troque o cargo para Analista e deixe o currículo em uma página','Deixe o currículo em uma página e troque o cargo para Analista'])await test('mixed: '+message,async page=>{
  await send(page,message);await waitReply(page);
  let saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
  assert.equal(saved.resume.personalInfo.jobTitle,'Analista');assert.equal(buildCanvasDocument(saved.resume).pages.length,1);
  await send(page,'Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.at(-1)?.text==='Pronto, desfiz a alteração.');
  saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));assert.deepEqual(saved.resume,base,'One undo restores both parts of one request');
 });
 await test('clear coupon returns to checkout',async page=>{
  await send(page,'Quero cupom de desconto');const card=page.getByRole('region',{name:'Cupom de desconto',exact:true});await card.waitFor();
  await card.getByLabel('Código do cupom').fill('DEMO10');const panel=page.locator('.vel-composer-glass');await panel.getByRole('button',{name:'Validar cupom',exact:true}).click();await card.getByRole('status').waitFor();await panel.getByRole('button',{name:'Pronto',exact:true}).click();
  await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();await page.getByRole('button',{name:'Alterar cupom',exact:true}).click();await card.getByRole('button',{name:'Limpar cupom',exact:true}).click();
  const proceed=panel.getByRole('button',{name:'Continuar sem cupom',exact:true});assert.equal(await proceed.count(),1,'User can leave checkout coupon editor after clearing the code');
  await proceed.click();await page.locator('.vel-checkout-price').waitFor();assert.equal(await page.locator('.vel-checkout-price').textContent(),'R$ 5,00');
 });
 await test('late Pix cannot attach to a new resume',async page=>{
  let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
  await page.route('**/api/create-pix-payment',async route=>{entered();await gate;await route.fulfill({json:{paymentId:'late-simulated',amount:5,copyPasteCode:'NOT-A-REAL-PIX'}});});
  await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();await page.getByRole('checkbox').click();await page.locator('.vel-composer-glass').getByRole('button',{name:/^Continuar(?:\s+Continuar)?$/}).click();await pending;
  await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Novo currículo',exact:true}).click();
  release();await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(()=>localStorage.getItem('vel:pix-session:v1')),null,'A stale payment response must not be saved in the new session');
  assert.equal(await page.getByText('Seu currículo está pronto',{exact:true}).count(),0);
 });
 if(!baseline){
  await test('late layout analysis is ignored after reset',async page=>{
   let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
   await page.route('**/*resumePageAdjustment*',async route=>{entered();await gate;await route.continue();});
   await send(page,'Deixe o currículo em uma página');await pending;
   await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Novo currículo',exact:true}).click();
   release();await page.waitForTimeout(800);
   assert.equal(await page.getByText('Ajustei seu currículo para uma página, preservando todo o conteúdo.',{exact:true}).count(),0);
   await page.getByRole('button',{name:/^Começar do zero/}).waitFor();
   assert.equal(await page.evaluate(()=>localStorage.getItem('vel:pix-session:v1')),null);
  });
  await test('stale coupon response cannot approve a changed resume',async page=>{
   let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
   await page.route('**/api/coupons/validate',async route=>{entered();await gate;await route.fulfill({json:{valid:true,coupon:{code:'DEMO10',isActive:true},discount:1,amount:4}});});
   await send(page,'Quero cupom de desconto');const card=page.getByRole('region',{name:'Cupom de desconto',exact:true});await card.waitFor();
   await card.getByLabel('Código do cupom').fill('DEMO10');await page.locator('.vel-composer-glass').getByRole('button',{name:'Validar cupom',exact:true}).click();await pending;
   await send(page,'Meu e-mail é outro@example.invalid');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.email==='outro@example.invalid');
   release();await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();await page.locator('.vel-checkout-price').waitFor();await page.waitForTimeout(500);
   assert.equal(await page.locator('.vel-checkout-price').textContent(),'R$ 5,00');assert.equal(await page.getByRole('button',{name:'Alterar cupom',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Tenho um cupom',exact:true}).count(),1);
  });
  await test('mixed request with missing data preserves all fields',async page=>{
   await send(page,'Troque o cargo e deixe o currículo em uma página');await waitReply(page);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume),base);
  });
  await test('scoped undo preserves the other part of a mixed request',async page=>{
   await send(page,'Troque o cargo para Analista e deixe o currículo em uma página');await waitReply(page);
   await send(page,'Reverta a alteração do cargo');await page.waitForFunction(title=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.jobTitle===title,base.personalInfo.jobTitle);
   let saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));assert.equal(buildCanvasDocument(saved.resume).pages.length,1);
   await send(page,'Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.style.spacingScale===undefined);
   saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));assert.deepEqual(saved.resume,base);
  });
  await test('late Pix is ignored after a resume edit',async page=>{
   let release,entered;const gate=new Promise(resolve=>release=resolve),pending=new Promise(resolve=>entered=resolve);
   await page.route('**/api/create-pix-payment',async route=>{entered();await gate;await route.fulfill({json:{paymentId:'late-edited',amount:5,copyPasteCode:'NOT-A-REAL-PIX'}});});
   await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();await page.getByRole('checkbox').click();await page.locator('.vel-composer-glass').getByRole('button',{name:/^Continuar(?:\s+Continuar)?$/}).click();await pending;
   await send(page,'Meu cargo é Engenheiro');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.jobTitle==='Engenheiro');
   release();await page.waitForTimeout(600);assert.equal(await page.evaluate(()=>localStorage.getItem('vel:pix-session:v1')),null);
  });
  await test('quoted instructions remain data rather than a layout command',async page=>{
   await send(page,'Meu resumo é "Deixe em uma página e mude o cargo para Analista"');await waitReply(page);
   const resume=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume);
   assert.equal(resume.summary,'Deixe em uma página e mude o cargo para Analista');assert.deepEqual(resume.style,base.style);assert.equal(resume.personalInfo.jobTitle,base.personalInfo.jobTitle);
  });
  const long={...base,experiences:Array.from({length:10},(_,i)=>({...base.experiences[0],id:`long-${i}`}))};
  await test('mixed request reports partial success when one page is unsafe',async page=>{
   await send(page,'Troque o cargo para Analista e deixe o currículo em uma página');await waitReply(page);
   const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));assert.equal(saved.resume.personalInfo.jobTitle,'Analista');assert.deepEqual(saved.resume.style,long.style);assert(saved.flow.msgs.at(-1).text.includes('Não consegui acomodar'));
   await send(page,'Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.at(-1)?.text==='Pronto, desfiz a alteração.');assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume),long);
  },long);
 }
 fs.mkdirSync('artifacts/checkout-layout-review',{recursive:true});fs.writeFileSync(`artifacts/checkout-layout-review/${baseline?'baseline':'report'}.json`,JSON.stringify(reports,null,2));
 if(!baseline)assert(reports.every(report=>report.passed),JSON.stringify(reports.filter(report=>!report.passed)));
}finally{await browser.close();}
