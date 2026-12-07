import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
const browser=await chromium.launch({channel:'chrome',headless:true});
fs.mkdirSync('../artifacts/workspace-tests',{recursive:true});
try{
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const page=await browser.newPage({viewport});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let exportStatus=200,pages=1,defer=false,release,entryStatus=200,aiCalls=0,entryLifetime=900000;
  const requests=[];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/profile'&&url.searchParams.get('route')?.startsWith('workspace-')){
    const body=route.request().postDataJSON(),action=url.searchParams.get('route'),headers=await route.request().allHeaders();requests.push({action,body,cookie:headers.cookie});
    const send=(value,status=200,headers={})=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(value)}).catch(()=>{});
    if(action==='workspace-entry')return body.entry==='314159'?send({expiresAt:Date.now()+entryLifetime},entryStatus,entryStatus===200?{'Set-Cookie':'vel_workspace=controlled-cookie-session; Path=/; HttpOnly; SameSite=Strict; Max-Age=900'}:{}):send({message:'Acesso indisponível.'},404);
    if(!headers.cookie?.includes('vel_workspace=controlled-cookie-session'))return send({message:'Acesso indisponível.'},403);
    if(defer)await new Promise(resolve=>{release=resolve;});
    if(exportStatus!==200)return send({message:'Acesso indisponível.'},exportStatus);
    if(action==='workspace-share')return send({url:origin+'/?ui=vel#continuar='+'c'.repeat(32),expiresAt:new Date(Date.now()+7*86400000).toISOString()});
    if(body.format==='json')return send({json:JSON.stringify(body.resume,null,2)});
    return send({files:Array.from({length:body.format==='png'?pages:1},(_,index)=>({fileName:'controlled'+(index?'-'+index:'')+'.'+body.format,downloadUrl:origin+'/controlled-file/'+body.format+'/'+index}))});
   }
   if(url.pathname.startsWith('/controlled-file/'))return route.fulfill({body:Buffer.from('Controlled download fixture'),contentType:'application/octet-stream'});
   if(url.pathname.startsWith('/api/')){if(url.pathname.includes('chat')||url.pathname==='/api/enhance-text')aiCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}
   return route.continue();
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Começar',exact:true}).click();
  const message=page.getByRole('textbox',{name:'Mensagem para a Vel'});
  await message.waitFor({state:'visible'});
  const send=async()=>{
   const composer=page.locator('.vel-composer-glass');
   // Depois de uma resposta na etapa inicial, o painel reabre ~200ms mais tarde para mostrar as
   // opções de início. Espera o estado ficar estável por 600ms antes de decidir se recolhe.
   for(let last=null,stableSince=Date.now(),start=Date.now();Date.now()-start<10000;await page.waitForTimeout(100)){
    const now=await composer.getAttribute('data-collapsed');if(now!==last){last=now;stableSince=Date.now();}else if(Date.now()-stableSince>=600)break;
   }
   if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
   await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='true');
   await message.fill('314159');await message.press('Enter');
  };
  assert.equal(await page.getByRole('region',{name:'Modo desenvolvedor'}).count(),0);
  assert(!(await page.evaluate(()=>performance.getEntriesByType('resource').some(entry=>entry.name.includes('VelWorkspaceCard')))),'Card stays lazy before entry');
  await message.fill('123456');await message.press('Enter');
  await page.getByText('Acessoindisponível.Confiraocódigoetentenovamente.',{exact:true}).waitFor();
  assert.equal(aiCalls,0,'Unknown six-digit codes never reach AI');
  assert(!await page.evaluate(()=>document.querySelector('.vel-msgs')?.textContent?.includes('123456')));
  await send();
  const dialog=page.getByRole('region',{name:'Modo desenvolvedor'});await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.getByRole('button').count(),8);
  assert.equal(await dialog.locator('form,input').count(),0,'Correct code opens export controls directly without login');
  assert(!await page.evaluate(()=>document.cookie.includes('vel_workspace')),'Grant is not accessible to JavaScript');
  assert((await page.context().cookies()).find(cookie=>cookie.name==='vel_workspace')?.httpOnly);
  assert.equal(await page.evaluate(()=>!!document.querySelector('.vel-workspace-card')?.closest('.vel-composer-glass')),true,'Uses the existing card panel');
  assert.equal(await page.locator('dialog:visible').count(),0,'No modal is introduced');
  assert.equal(await dialog.locator('.vel-hover-soft.vel-press-sm').count(),8,'Same option component as the start card');
  assert(!await page.evaluate(()=>document.querySelector('.vel-msgs')?.textContent?.includes('314159')),'Shortcut is not a chat message');
  assert(!await page.evaluate(()=>Object.values(localStorage).some(value=>value.includes('314159'))),'Shortcut is not stored');
  assert.equal(aiCalls,0,'Shortcut never reaches AI');
  await page.waitForFunction(()=>{const r=document.querySelector('.vel-workspace-card')?.getBoundingClientRect();return r&&r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;});
  const rect=await dialog.boundingBox();assert(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height);
  await page.locator('.vel-composer-glass').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({path:'../artifacts/workspace-tests/card-'+viewport.width+'.png'});
  const intentToggle=dialog.getByRole('button',{name:/^Teste de interpretação /});
  await intentToggle.click();
  const diagnostics=dialog.getByRole('region',{name:'Medições de interpretação'});
  await diagnostics.waitFor({state:'visible'});
  assert.equal(await diagnostics.getByRole('button',{name:/^(Preparar modelo|Verificar modelo carregado)$/}).isEnabled(),true);
  assert.equal(new URL(page.url()).searchParams.has('intentTest'),false,'Developer card works without a query flag');
  assert.equal(await page.locator('[data-intent-diagnostics]').count(),1,'No duplicate floating panel');
  await page.screenshot({path:'../artifacts/workspace-tests/intent-'+viewport.width+'.png'});
  await dialog.getByRole('button',{name:'Voltar às ferramentas',exact:true}).click();await diagnostics.waitFor({state:'hidden'});
  await dialog.getByRole('button',{name:/^Teste de voz /}).click();
  const voiceTest=dialog.getByRole('complementary',{name:'Teste de voz',exact:true});await voiceTest.waitFor();
  // Desde 11/10/2026 (a3a2c91) a transcrição é só pelo Groq no servidor: não há mais seletor de motor.
  assert.match(await voiceTest.innerText(),/Transcrição pelo Groq/);
  assert.equal(await voiceTest.getByRole('combobox').count(),0,'Voice test has a single server engine');
  assert.equal(await voiceTest.getByRole('status').innerText(),'Microfone desligado.','Opening voice diagnostics keeps the microphone off');
  assert.equal(await page.locator('body > aside[aria-label="Teste de voz"]').count(),0,'Voice diagnostics stay inside developer card');
  assert.equal(aiCalls,0,'Opening voice diagnostics does not send audio');
  await dialog.getByRole('button',{name:'Voltar às ferramentas',exact:true}).click();await voiceTest.waitFor({state:'hidden'});
  const paidBefore=await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>/paid|payment|pag/i.test(key)));
  for(const [label,format]of [['PDF','pdf'],['Word','docx'],['PNG','png']]){
   const download=page.waitForEvent('download');await dialog.getByRole('button',{name:new RegExp('^'+label+' ')}).click();
   assert.equal((await download).suggestedFilename(),'controlled.'+format);
   await dialog.getByRole('status').getByText('Download iniciado.').waitFor();
  }
  pages=2;
  const zip=page.waitForEvent('download');await dialog.getByRole('button',{name:/^PNG /}).click();assert.equal((await zip).suggestedFilename(),'controlled.zip');
  await dialog.getByRole('status').getByText('Download iniciado.').waitFor();
  // Browsers may deny clipboard access: the user must still be able to copy manually.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Controlled clipboard denial');}}}));
  await dialog.getByRole('button',{name:/^Copiar JSON /}).click();
  const json=dialog.getByRole('textbox',{name:'JSON do currículo'});await json.waitFor();assert(JSON.parse(await json.inputValue()).personalInfo);
  await dialog.getByRole('button',{name:'Selecionar JSON'}).click();
  assert.equal(await json.evaluate(el=>el.selectionEnd-el.selectionStart),await json.evaluate(el=>el.value.length));
  await dialog.getByRole('button',{name:/^Copiar link /}).click();
  const sharedLink=dialog.getByRole('textbox',{name:'Link para o cliente'});await sharedLink.waitFor();
  assert.equal(await sharedLink.inputValue(),origin+'/?ui=vel#continuar='+'c'.repeat(32));
  await dialog.getByRole('button',{name:'Selecionar link'}).click();
  assert.equal(await sharedLink.evaluate(el=>el.selectionEnd-el.selectionStart),await sharedLink.evaluate(el=>el.value.length));
  await page.evaluate(()=>{window.controlledCopied='';Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.controlledCopied=value;}}});});
  await dialog.getByRole('button',{name:/^Copiar JSON /}).click();await dialog.getByRole('status').getByText('JSON copiado.').waitFor();
  assert(JSON.parse(await page.evaluate(()=>window.controlledCopied)).personalInfo);
  await dialog.getByRole('button',{name:/^Copiar link /}).click();await dialog.getByRole('status').getByText(/^Link copiado\. Válido até /).waitFor();
  assert.equal(await page.evaluate(()=>window.controlledCopied),origin+'/?ui=vel#continuar='+'c'.repeat(32));
  assert.deepEqual(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>/paid|payment|pag/i.test(key))),paidBefore);
  // Server rejection locks exports; reopening with the code starts another session.
  exportStatus=403;await dialog.getByRole('button',{name:/^PDF /}).click();await dialog.getByRole('alert').getByText('Esse acesso venceu. Feche o card e envie o código novamente.').waitFor();
  assert.equal(await dialog.locator('.vel-workspace-options button[disabled]').count(),4);
  assert.equal(await dialog.getByRole('button',{name:/^Copiar link /}).isDisabled(),true);
  assert.equal(await intentToggle.isDisabled(),true);
  assert.equal(await dialog.locator('form,input').count(),0);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  exportStatus=200;defer=true;await send();await dialog.waitFor({state:'visible'});
  const request=page.waitForRequest(req=>req.url().includes('workspace-export'));
  await dialog.getByRole('button',{name:/^PDF /}).click();await request;
  await page.waitForFunction(()=>!!document.querySelector('.vel-workspace-options button[disabled]'));
  await page.getByRole('button',{name:'Pronto',exact:true}).click();await dialog.waitFor({state:'hidden'});release?.();defer=false;
  await send();await dialog.waitFor({state:'visible'});await dialog.getByRole('button',{name:/^Copiar JSON /}).waitFor();
  await dialog.getByRole('button',{name:/^Copiar JSON /}).click();await dialog.getByRole('status').getByText('JSON copiado.').waitFor();
  assert(requests.at(-1).cookie?.includes('vel_workspace=controlled-cookie-session'));
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  entryLifetime=1800;await send();await dialog.waitFor({state:'visible'});
  const beforeExpiry=requests.length;
  await dialog.getByRole('alert').getByText('Esse acesso venceu. Feche o card e envie o código novamente.').waitFor();
  assert.equal(await dialog.locator('button[disabled]').count(),8,'Session expiry disables controls without waiting for an API denial');
  assert.equal(requests.length,beforeExpiry,'Expiration does not poll or add verification requests');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});entryLifetime=900000;
  entryStatus=503;await send();await page.getByText('Nãofoipossívelacessar.Tentenovamente.',{exact:true}).waitFor();
  assert.equal(aiCalls,0);assert.equal(errors.length,0,errors.join('\n'));
  assert(requests.filter(({action})=>action==='workspace-entry').every(({body})=>['314159','123456'].includes(body.entry)));
  assert(requests.filter(({action})=>action==='workspace-export').every(({body})=>!('entry'in body)),'Shortcut is sent only for entry');
  await page.close();
 }
 console.log('PASS mobile/desktop; developer interpretation card without URL flag; shared panel; HttpOnly session; lazy card; invalid codes kept from AI; PDF/Word/PNG/ZIP; clipboard and fallback; unpaid state unchanged; expired session and reopening; close abort; outage visible; no runtime errors');
}finally{await browser.close();}
