/** Isolated synthetic resume; only workspace entry reaches the live API. No shared links or payments are created. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3006',live=process.env.WORKSPACE_LIVE==='1';
const entry=process.env.WORKSPACE_TEST_ENTRY||(live?'':'314159');
assert(/^\d{6}$/.test(entry),'Provide WORKSPACE_TEST_ENTRY for a live authenticated test');
const browser=await chromium.launch({channel:'chrome',headless:true});
const directory='artifacts/intent-engine/browser';fs.mkdirSync(directory,{recursive:true});
try{
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const page=await browser.newPage({viewport}),errors=[],apiRequests=[];
  await page.addInitScript(()=>{const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});});
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/profile'&&url.searchParams.get('route')==='workspace-entry'){
    apiRequests.push('workspace-entry');
    if(live)return route.continue();
    assert.equal(route.request().postDataJSON().entry,entry);
    return route.fulfill({contentType:'application/json',headers:{'Set-Cookie':'vel_workspace=controlled-session; Path=/; HttpOnly; SameSite=Strict; Max-Age=900'},body:JSON.stringify({expiresAt:Date.now()+900000})});
   }
   if(url.pathname.startsWith('/api/')){apiRequests.push(url.pathname);return route.fulfill({contentType:'application/json',body:'{}'});}
   return route.continue();
  });
  await page.addInitScript(()=>{
   window.__intentMeasurements=null;window.addEventListener('vel:intent-measurements',event=>window.__intentMeasurements=event.detail);
   localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  const start=page.getByRole('button',{name:'Começar',exact:true});if(await start.isVisible())await start.click();
  await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  await page.getByRole('button',{name:/^Conversa/}).click();
  const composer=page.locator('.vel-composer-glass');
  if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
  await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='true');
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
  const send=async text=>{await input.fill(text);await input.press('Enter');};
  const card=page.getByRole('region',{name:'Modo desenvolvedor'});
  const openTest=async()=>{const cached=page.getByRole('button',{name:'Modo desenvolvedor',exact:true});if(await cached.count()){await page.getByRole('button',{name:'Menu',exact:true}).click();await cached.click();}else await send(entry);await card.waitFor({state:'visible',timeout:45000});await card.getByRole('button',{name:/^Teste de interpretação /}).click();};
  assert.equal(await page.locator('[data-intent-diagnostics]').count(),0);
  const paidBefore=await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>/paid|payment|pag/i.test(key)));
  await openTest();
  const cookie=(await page.context().cookies()).find(cookie=>cookie.name===(live?'__Host-vel_workspace':'vel_workspace'));
  assert(cookie?.httpOnly);if(live){assert(cookie.secure);assert.equal(cookie.sameSite,'Strict');}
  await page.screenshot({path:`${directory}/workspace-tools-${viewport.width}.png`});
  await card.getByRole('button',{name:/^(Preparar modelo|Verificar modelo carregado)$/}).click();
  await card.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});
  await card.getByRole('button',{name:'Ir para a conversa',exact:true}).click();await card.waitFor({state:'hidden'});
  assert.equal(await page.locator('[data-intent-diagnostics]').count(),0,'Diagnostics stay inside the developer card');
  const cases=[
   {message:'Atualize como a pessoa se chama para João da Silva',field:'name',value:'João da Silva',source:'semantic'},
   {message:'Atualize como a pessoa se chama para Cláudia Costa',field:'name',value:'Cláudia Costa',source:'semantic'},
   {message:'Coloque a idade como 23 anos.',field:'age',value:'23',source:'rule'},
  ];
  for(let index=0;index<cases.length;index++){
   const test=cases[index];await send(test.message);
   await page.waitForFunction(({field,value})=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo[field]===value,test,{timeout:20000});
   await page.waitForFunction(id=>window.__intentMeasurements?.trials.at(-1)?.id===id&&window.__intentMeasurements.trials.at(-1).visibleMs!==undefined,index+1);
   await openTest();
   assert.equal(await page.evaluate(()=>window.__intentMeasurements.trials.length),index+1,'Opening the developer card is not an interpretation trial');
   await card.getByRole('button',{name:'Acertou',exact:true}).click();
   if(index<cases.length-1)await card.getByRole('button',{name:'Ir para a conversa',exact:true}).click();
  }
  const measurements=await page.evaluate(()=>window.__intentMeasurements);
  assert.equal(measurements.trials.length,cases.length);
  for(let i=0;i<cases.length;i++){const trial=measurements.trials[i];assert.equal(trial.source,cases[i].source);assert.equal(trial.rating,'correct');assert(trial.changed);assert(trial.visibleMs>=trial.processingMs);if(trial.source==='semantic')assert(trial.inferenceMs>0);}
  assert(!apiRequests.includes('/api/enhance-text'),'Data edits never call DeepSeek');
  assert.deepEqual(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>/paid|payment|pag/i.test(key))),paidBefore);
  assert(!await page.evaluate(code=>document.querySelector('.vel-msgs')?.textContent?.includes(code),entry));
  assert(!await page.evaluate(code=>Object.values(localStorage).some(value=>value.includes(code)),entry));
  assert.equal(new URL(page.url()).searchParams.has('intentTest'),false);
  assert.equal(errors.length,0,errors.join('\n'));
  const [download]=await Promise.all([page.waitForEvent('download'),card.getByRole('button',{name:'Exportar medições',exact:true}).click()]);
  const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(exported.trials.length,3);assert(!JSON.stringify(exported).includes('João da Silva'));assert(!JSON.stringify(exported).includes(entry));
  const report={origin,liveWorkspace:live,viewport,model:measurements.model,loading:measurements.loading,trials:exported.trials,cases:3,correct:3,providerCalls:0,noQueryFlag:true,httpOnlySession:cookie.httpOnly,secureSession:cookie.secure,physicalAndroid:false,errors};
  fs.writeFileSync(`${directory}/workspace-intent-${viewport.width}.json`,JSON.stringify(report,null,2));
  await page.screenshot({path:`${directory}/workspace-diagnostics-${viewport.width}.png`});
  console.log('PASS developer card, real WASM, two semantic edits and age, ratings/export, no URL flag, no provider calls',JSON.stringify(report));
  await page.close();
 }
}finally{await browser.close();}
