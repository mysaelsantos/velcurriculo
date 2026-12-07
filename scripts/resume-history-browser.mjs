import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { emptyResume,FORM_STEPS } from '../features/vel/velModel.ts';
import { assessResumeOwnership } from '../shared/resumeOwnership.ts';
import { collapseComposer } from './intent-browser-helpers.mjs';
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/resume-history';await mkdir(out,{recursive:true});
const ana=emptyResume();Object.assign(ana.personalInfo,{name:'Ana Silva',jobTitle:'Atendente',email:'ana@example.invalid',phone:'37999991234'});
ana.experiences=[{id:'exp-1',company:'Loja Central',jobTitle:'Atendente',location:'',startDate:'2020',endDate:'Atual',description:'Atendimento ao público.'}];
const bruno={...structuredClone(ana),personalInfo:{...ana.personalInfo,name:'Bruno Costa',jobTitle:'Vendedor',email:'bruno@example.invalid'}};
const edited={...structuredClone(ana),summary:'Resumo profissional atualizado',style:{...ana.style,color:'#ef4444'}};
const other={...structuredClone(ana),personalInfo:{...ana.personalInfo,name:'Maria Oliveira',jobTitle:'Médica',email:'maria@example.invalid',phone:'11955559876'},experiences:[{...ana.experiences[0],company:'Clínica Saúde',jobTitle:'Médica'}]};
const flow=text=>({phase:2,view:'chat',step:'summary',done:FORM_STEPS,bin:'yes',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:[{role:'user',text},{role:'asst',text:'Tudo certo. '+text}]});
const stamp=new Date(Date.now()-10000).toISOString();
const threads=[
 {id:'chat-ana',resume:edited,paidResume:ana,paymentId:'paid-ana',flow:flow('Minha experiência na Loja Central faz parte desta conversa.'),createdAt:stamp,updatedAt:stamp},
 {id:'chat-bruno',resume:bruno,paidResume:bruno,paymentId:'paid-bruno',flow:flow('Esta é a conversa exclusiva de Bruno.'),createdAt:stamp,updatedAt:stamp},
 {id:'chat-other',resume:other,paidResume:ana,paymentId:'paid-ana',flow:flow('Agora quero preparar um currículo para Maria.'),createdAt:stamp,updatedAt:stamp},
];
async function create(viewport){
 const page=await browser.newPage({viewport});
 const errors=[],authorizations=[],renders=new Map(),renderRequests=[];let payments=0,downloads=0,checkGate=null;
 page.on('download',()=>downloads++);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),json=(v,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(v)});
  if(url.origin!==origin||/\.(onnx|wasm)$/.test(url.pathname))return route.abort();
  if(url.pathname.startsWith('/fixture/'))return route.fulfill({contentType:'application/pdf',body:'%PDF-1.4\nControlled file\n%%EOF'});
  if(url.pathname==='/api/profile'&&['download-authorize','download-check'].includes(url.searchParams.get('route'))){
   if(url.searchParams.get('route')==='download-check'&&checkGate)await checkGate;
   const body=route.request().postDataJSON();authorizations.push(body);
   const source=(body.paymentId==='paid-bruno'?bruno:ana),assessment=assessResumeOwnership(source,body.resume);
   assert(body.statusSecret||body.paymentProofs?.length,'A local history row alone cannot authorize the download');
   if(assessment.decision!=='same_person')return json({code:'RESUME_OWNER_CHANGED',paidResume:source,paymentId:body.paymentId||'paid-ana',assessment},409);
   const token='render-'+authorizations.length;renders.set(token,body.resume);
   return json({renderToken:token,eligible:true,paidResume:source,paymentId:body.paymentId||'paid-ana'});
  }
  if(url.pathname==='/api/pdf/render'){
   const body=route.request().postDataJSON(),data=renders.get(body.renderToken);assert(data);renderRequests.push(body);
   return json({files:[{fileName:data.personalInfo.name+'.'+body.formats[0],downloadUrl:origin+'/fixture/paid.pdf'}]});
  }
  if(url.pathname.includes('create-pix-payment')){payments++;return json({message:'No real payment allowed'},500);}
  if(url.pathname.startsWith('/api/'))return json({});
  return route.continue();
 });
 await page.addInitScript(threads=>{
  if(!localStorage.getItem('history-fixture')){localStorage.setItem('vel:conversations:v1',JSON.stringify(threads));localStorage.setItem('history-fixture','1');}
  sessionStorage.setItem('vel:intent:ai-enabled','0');
 },threads);
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 await page.evaluate(async({ana,bruno})=>{const {rememberDownloadProof}=await import('/services/paidDownloads.ts');for(const [resume,id]of[[ana,'paid-ana'],[bruno,'paid-bruno']])rememberDownloadProof(resume,{paymentId:id,externalReference:'ref-'+id,statusSecret:'secret-'+id});},{ana,bruno});
 return {page,errors,authorizations,renderRequests,get payments(){return payments;},get downloads(){return downloads;},holdChecks(){let release;checkGate=new Promise(resolve=>release=resolve);return ()=>{checkGate=null;release();};}};
}
async function openThread(page,label){
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 const menu=page.getByRole('navigation',{name:'Menu',exact:true});
 await menu.getByRole('button',{name:label}).click();
}
const chat=page=>page.locator('.vel-view-layer[data-active="true"]');
const header=page=>page.locator('.vel-header-actions').getByRole('button',{name:'Baixar currículo',exact:true});
async function rowActions(page,id){
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 const row=page.locator(`[data-conversation-id="${id}"]`);
 await row.getByRole('button',{name:/^Opções do currículo/}).click();
 return {row,menu:page.getByRole('menu')};
}
async function editName(page,name){
 if(page.viewportSize().width>=1200){
  const sidebar=page.getByRole('complementary',{name:'Etapas do currículo',exact:true});
  const group=sidebar.getByRole('button',{name:'Dados pessoais',exact:true});
  if(await group.getAttribute('aria-expanded')!=='true')await group.click();
  await sidebar.getByRole('button',{name:/\bNome\b/}).click();
 }else{
  await collapseComposer(page);await page.getByRole('button',{name:'Etapas',exact:true}).click();
  await page.locator('.vel-step-scroll').getByRole('button',{name:/\bNome\b/}).click();
 }
 await page.getByPlaceholder('Ex.: maria da silva',{exact:true}).fill(name);
 assert.equal(await header(page).isEnabled(),true,'Editing a paid résumé keeps Download enabled');
}
const settlePanel=page=>page.locator('.vel-resume-dock .vel-composer-glass').evaluate(async element=>{
 await new Promise(requestAnimationFrame);
 await Promise.allSettled(element.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
});
try{
 for(const viewport of[{width:320,height:568},{width:390,height:844},{width:1440,height:900}]){
  const s=await create(viewport),{page}=s;
  const first=await rowActions(page,'chat-ana');
  assert.deepEqual(await first.menu.getByRole('menuitem').allTextContents(),['Baixar','Editar','Excluir']);
  assert.equal(await page.getByRole('navigation',{name:'Menu',exact:true}).getByText('Meus currículos',{exact:true}).count(),1);
  assert.equal(await first.row.getByRole('button',{name:/^Atendente/}).getAttribute('aria-current'),null,'Opening the actions does not select a conversation');
  const bounds=await first.menu.boundingBox();assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width&&bounds.y+bounds.height<=viewport.height,'The dropdown stays inside the viewport');
  await first.menu.evaluate(element=>Promise.allSettled(element.getAnimations().map(animation=>animation.finished)));
  await page.screenshot({path:`${out}/drawer-actions-${viewport.width}.png`});
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('menu').count(),0);
  assert.equal(await first.row.getByRole('button',{name:/^Opções/}).evaluate(element=>element===document.activeElement),true,'Escape restores focus to the three-dot button');
  await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  await page.waitForFunction(()=>{const draft=JSON.parse(localStorage.getItem('vel:draft:v1'));return draft?.conversationId==='chat-ana'&&draft.flow.view==='cv';});
  if(viewport.width<1200)await page.locator('.vel-step-scroll').getByText('Etapas do currículo',{exact:true}).waitFor();
  const second=await rowActions(page,'chat-bruno');await second.menu.getByRole('menuitem',{name:'Baixar',exact:true}).click();
  await page.locator('.vel-step-scroll').getByText('Word (.docx)',{exact:true}).waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Bruno Costa');
  assert.equal(s.downloads,0,'The row download action opens formats without downloading automatically');
  const deleting=await rowActions(page,'chat-ana');await deleting.menu.getByRole('menuitem',{name:'Excluir',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(await deleting.row.count(),1,'Cancelling deletion retains the conversation');
  await deleting.row.getByRole('button',{name:/^Opções/}).click();await page.getByRole('menuitem',{name:'Excluir',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Excluir currículo',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[data-conversation-id="chat-ana"]'));
  assert.equal(await page.locator('[data-conversation-id="chat-bruno"] [aria-current="page"]').count(),1,'Deleting another chat preserves the active résumé');
  await page.locator('[data-conversation-id="chat-bruno"]').getByRole('button',{name:/^Opções/}).click();await page.getByRole('menuitem',{name:'Excluir',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Excluir currículo',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[data-conversation-id="chat-bruno"]'));
  await page.evaluate(async bruno=>{localStorage.setItem('savedResumes',JSON.stringify([{...bruno,savedAt:new Date().toISOString()}]));await new Promise(resolve=>{const open=indexedDB.open('vel-resume-conversations',1);open.onsuccess=()=>{const tx=open.result.transaction('conversations');tx.oncomplete=()=>resolve();};});},bruno);
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  assert.equal(await page.locator('[data-conversation-id="chat-ana"], [data-conversation-id="chat-bruno"]').count(),0,'Deleted chats stay hidden after reload and legacy history import');
  assert.equal(await page.locator('[data-conversation-id="chat-other"]').count(),1);
  assert.equal(s.payments,0);assert.deepEqual(s.errors,[]);await page.close();
  console.log(`PASS drawer actions ${viewport.width}: dropdown, keyboard, edit, format selection, confirmed deletion, retained active chat and durable removal`);
 }
 for(const viewport of[{width:390,height:844},{width:1440,height:900}]){
  const s=await create(viewport),{page}=s;
  await openThread(page,/Atendente · Ana Silva/);
  await chat(page).getByText(threads[0].flow.msgs[0].text,{exact:true}).waitFor();
  await header(page).click();
  await page.locator('.vel-step-scroll').getByText('Baixar currículo',{exact:true}).waitFor();
  const file=page.waitForEvent('download');await page.locator('.vel-step-scroll').getByRole('button',{name:/^PDF /}).click();await file;
  assert.equal(s.authorizations.at(-1).resume.style.color,'#ef4444','The updated file is rendered under the original purchase');
  assert.equal(s.payments,0);
  await page.locator('.vel-google-invite').getByRole('button',{name:'Agora não',exact:true}).click();
  await openThread(page,/Vendedor · Bruno Costa/);
  await chat(page).getByText(threads[1].flow.msgs[0].text,{exact:true}).waitFor();
  assert.equal(await chat(page).getByText(threads[0].flow.msgs[0].text,{exact:true}).count(),0,'Switching conversations never mixes their messages');
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  await openThread(page,/Atendente · Ana Silva/);
  await chat(page).getByText(threads[0].flow.msgs[0].text,{exact:true}).waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.color==='#ef4444');
  await openThread(page,/Médica · Maria Oliveira/);
  const release=s.holdChecks();
  const check=page.waitForRequest(request=>request.url().includes('route=download-check'));
  await header(page).click();await check;
  assert.equal(await header(page).isEnabled(),true,'The header remains clickable while ownership verification is pending');
  assert.equal(await header(page).evaluate(element=>getComputedStyle(element).opacity),'1','Verification does not fade the download button');
  const retryCheck=page.waitForRequest(request=>request.url().includes('route=download-check'));
  await header(page).click();await retryCheck;
  release();
  await page.getByText('Currículo de outra pessoa?',{exact:true}).waitFor();
  assert.equal(s.payments,0,'Opening the ownership card never creates a charge');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('.vel-step-scroll').getByRole('button',{name:'Pagar R$ 5,00 por este currículo',exact:true}).waitFor();
  await settlePanel(page);
  await page.screenshot({path:`${out}/owner-change-${viewport.width}.png`});
  assert.equal(await page.getByRole('button',{name:'Revisar alterações',exact:true}).count(),0);
  const downloadsBefore=s.downloads,rendersBefore=s.renderRequests.length;
  await page.getByRole('button',{name:'Baixar versão já paga',exact:true}).click();
  const confirmation=page.getByRole('alertdialog',{name:'Voltar à versão paga?'});
  await confirmation.getByText(/As alterações feitas neste currículo serão perdidas/).waitFor();
  await confirmation.evaluate(element=>Promise.allSettled(element.getAnimations({subtree:true}).map(animation=>animation.finished)));await page.screenshot({path:`${out}/restore-confirmation-${viewport.width}.png`});
  assert.equal(s.downloads,downloadsBefore);assert.equal(s.renderRequests.length,rendersBefore,'Opening confirmation never renders a file');
  await confirmation.getByRole('button',{name:'Manter alterações',exact:true}).click();
  await page.getByText('Currículo de outra pessoa?',{exact:true}).waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Maria Oliveira');
  await page.getByRole('button',{name:'Baixar versão já paga',exact:true}).click();
  await confirmation.getByRole('button',{name:'Restaurar versão paga',exact:true}).click();
  const formats=page.locator('.vel-step-scroll');
  await formats.getByText('Baixar currículo',{exact:true}).waitFor();
  for(const name of ['PDF','Word (.docx)','Imagem (PNG)'])await formats.getByText(name,{exact:true}).first().waitFor();
  assert.equal(s.downloads,downloadsBefore);assert.equal(s.renderRequests.length,rendersBefore,'Confirming restores the original without starting a download');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Ana Silva');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume),ana,'Restoration discards every edited résumé field');
  await settlePanel(page);await page.screenshot({path:`${out}/restored-formats-${viewport.width}.png`});
  const original=page.waitForEvent('download');await formats.getByRole('button',{name:/Word \(\.docx\)/}).click();
  assert.equal((await original).suggestedFilename(),'Ana Silva.docx');
  assert.equal(s.authorizations.at(-1).resume.personalInfo.name,'Ana Silva');
  assert.equal(s.payments,0,'Restoring and downloading the original never charges');
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  await openThread(page,/Atendente · Ana Silva.*Agora quero preparar/);
  await chat(page).getByText(threads[2].flow.msgs[0].text,{exact:true}).waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Ana Silva');
  await openThread(page,/Atendente · Ana Silva.*Minha experiência/);
  await editName(page,'Ana Silv');
  await header(page).click();
  await page.locator('.vel-step-scroll').getByText('Baixar currículo',{exact:true}).waitFor();
  assert.equal(await page.getByText('Currículo de outra pessoa?',{exact:true}).count(),0,'Correcting the name recovers the same-person download');
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await page.getByRole('navigation',{name:'Menu',exact:true}).evaluate(element=>Promise.all(element.getAnimations().map(a=>a.finished)));
  await page.screenshot({path:`${out}/conversation-list-${viewport.width}.png`});
  assert.deepEqual(s.errors,[]);await page.close();console.log(`PASS saved chats ${viewport.width}: enabled download, compact ownership card, cancel/confirm restoration, format selection, original Word download and persisted conversations`);
 }
 // A separate scenario verifies explicit payment navigation and preserving the old paid original.
 const s=await create({width:390,height:844});await openThread(s.page,/Médica · Maria Oliveira/);await header(s.page).click();
 await s.page.getByRole('button',{name:'Pagar R$ 5,00 por este currículo',exact:true}).click();
 await s.page.locator('.vel-step-scroll').getByText('R$ 5,00',{exact:true}).waitFor();
 assert.equal(s.payments,0,'Payment requires the ordinary checkout confirmation');
 await s.page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Maria Oliveira');
 assert.deepEqual(s.errors,[]);await s.page.close();console.log('PASS ownership-change checkout: R$ 5, edited draft preserved, no automatic payment');
 const quota=await create({width:390,height:844});
 await openThread(quota.page,/Atendente · Ana Silva/);
 await quota.page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(['vel:draft:v1','savedResumes'].includes(key))throw new DOMException('Controlled quota','QuotaExceededError');return original.call(this,key,value);};});
 await header(quota.page).click();const completed=quota.page.waitForEvent('download');await quota.page.locator('.vel-step-scroll').getByRole('button',{name:/^PDF /}).click();await completed;
 await quota.page.evaluate(async()=>{localStorage.removeItem('vel:conversations:v1');localStorage.removeItem('vel:draft:v1');await new Promise(resolve=>{const r=indexedDB.open('vel-resume-conversations',1);r.onsuccess=()=>{const tx=r.result.transaction('conversations');tx.oncomplete=()=>resolve();};});});
 await quota.page.reload({waitUntil:'networkidle'});
 await openThread(quota.page,/Atendente · Ana Silva/);
 await chat(quota.page).getByText(threads[0].flow.msgs[0].text,{exact:true}).waitFor();
 assert.deepEqual(quota.errors,[]);await quota.page.close();console.log('PASS full localStorage: IndexedDB retains the résumé and its conversation after reload');
}finally{await browser.close();}
