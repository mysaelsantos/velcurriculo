import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PERFIS} from './resume-showcase-profiles.ts';
import {buildCanvasDocument} from '../services/canvaDocument.ts';
import {isSafeSinglePageCanvas,hasSameCanvasContent} from '../services/canvaFitToPage.ts';
import {versionId} from '../features/vel/velServices.ts';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5186',output='artifacts/single-page-chat';
fs.mkdirSync(output,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
try{for(const [width,scenario] of [[390,'fit'],[1440,'fit'],[390,'single'],[390,'long'],[390,'paid']]){
 const page=await browser.newPage({viewport:{width,height:950}}),errors=[];let providerCalls=0,couponChecks=0,payments=0;
 const resume=structuredClone(PERFIS[0].resume);resume.personalInfo.profilePicture='/perfil.png';
 resume.experiences=Array.from({length:scenario==='single'?1:scenario==='long'?10:4},(_,i)=>({...resume.experiences[0],id:`chat-page-${i}`}));
 const original=buildCanvasDocument(resume);
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/enhance-text')providerCalls++;
  if(url.pathname==='/api/create-pix-payment')payments++;
  if(url.pathname==='/api/coupons/validate'){couponChecks++;return route.fulfill({json:{valid:true,coupon:{code:'DEMO10',isActive:true},discount:1,amount:4}});}
  if(url.pathname.startsWith('/api/'))return route.fulfill({json:{}});
  return route.continue();
 });
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(({resume,paid})=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  if(paid)localStorage.setItem('vel:paid-snapshots:v1',JSON.stringify([paid]));
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role','bin'],msgs:[],bin:'yes',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 },{resume,paid:scenario==='paid'?versionId(resume):null});
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
 const reply=async(text)=>{await page.waitForFunction(text=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.at(-1)?.text===text,text);};
 const send=async(text)=>{await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill(text);await input.press('Enter');};
 await page.goto(origin+'/?ui=vel');await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.getByRole('button',{name:/^Conversa/}).click();
 if(scenario==='fit'){
  assert.equal(original.pages.length,2);
  await send('Quero cupom de desconto');const card=page.getByRole('region',{name:'Cupom de desconto',exact:true});await card.waitFor();
  await card.getByLabel('Código do cupom').fill('DEMO10');const panel=page.locator('.vel-composer-glass');await panel.getByRole('button',{name:'Validar cupom',exact:true}).click();
  await card.getByRole('status').waitFor();await panel.getByRole('button',{name:'Pronto',exact:true}).click();
 }
 await send('Deixar o currículo em uma página só.');
 if(scenario==='fit'||scenario==='paid'){
  await reply('Ajustei seu currículo para uma página, preservando todo o conteúdo.');const fitted=(await read()).resume;
  assert(isSafeSinglePageCanvas(buildCanvasDocument(fitted)));assert(hasSameCanvasContent(original,buildCanvasDocument(fitted)));
  assert.deepEqual({...fitted,style:resume.style},resume);
  await page.waitForTimeout(800);await page.screenshot({path:`${output}/${scenario}-${width}.png`});
  await page.getByRole('button',{name:'Desfazer',exact:true}).click();await reply('Pronto, desfiz a alteração.');assert.deepEqual((await read()).resume,resume);
  await send('Pode deixar em uma página?');await reply('Ajustei seu currículo para uma página, preservando todo o conteúdo.');
  await send('Desfazer');await reply('Pronto, desfiz a alteração.');assert.deepEqual((await read()).resume,resume);
  await send('Deixe meu currículo em uma única página');await reply('Ajustei seu currículo para uma página, preservando todo o conteúdo.');
  if(scenario==='fit'){
   await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.vel-checkout-price')?.textContent==='R$ 4,00');
   assert.equal(couponChecks,2,'Changed layout refreshes eligibility before payment');
   assert.equal(await page.getByPlaceholder('Cupom de desconto',{exact:true}).count(),0);
   await page.getByRole('button',{name:'Alterar cupom',exact:true}).waitFor();
   await page.waitForTimeout(800);await page.locator('.vel-composer-glass .vel-step-scroll').evaluate(el=>{el.scrollTop=0;});
   await page.locator('.vel-composer-glass').screenshot({path:`${output}/checkout-${width}.png`});
  }else assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:paid-snapshots:v1'))),[versionId(resume)],'Layout edits never grant a new paid version');
 }else{
  await reply(scenario==='single'?'Seu currículo já está em uma página. Não foi preciso alterar.':'Não consegui acomodar todo o conteúdo em uma página com segurança. Mantive seu currículo como está.');
  assert.deepEqual((await read()).resume,resume);
 }
 assert.equal(providerCalls,0);assert.equal(payments,0);assert.deepEqual(errors,[]);
 reports.push({width,scenario,pagesBefore:original.pages.length,pagesAfter:buildCanvasDocument((await read()).resume).pages.length,couponChecks,providerCalls,payments,errors});
 await page.close();
}fs.writeFileSync(`${output}/report.json`,JSON.stringify(reports,null,2));console.log(JSON.stringify(reports,null,2));}finally{await browser.close();}
