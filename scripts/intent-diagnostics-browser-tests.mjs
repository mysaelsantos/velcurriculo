import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
/** Test the production UI in isolated tabs, with synthetic data and controlled external AI responses. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3006';
const browser=await chromium.launch({channel:'chrome',headless:true});
const directory='artifacts/intent-engine/browser';fs.mkdirSync(directory,{recursive:true});
const originalSummary='Atendimento ao público.';
try {
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const page=await browser.newPage({viewport}),errors=[],requests=[];
  await page.addInitScript(()=>{const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});});
  let delayed=false,release;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/enhance-text'){
    const body=route.request().postDataJSON();requests.push(body.mode||body.task);
    if(delayed)await new Promise(resolve=>{release=resolve;});
    return route.fulfill({contentType:'application/json',body:JSON.stringify({reply:body.mode==='generate'?'Melhorei seu resumo.':'Prepare exemplos das suas experiências para a entrevista.',edits:[{op:'set',field:'age',value:'77'},{op:'set',field:'summary',value:'Profissional com experiência em atendimento e vendas.'}],suggestions:[],open:null})}).catch(()=>{});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  await page.addInitScript(()=>{
   window.__intentMeasurements=null;
   window.addEventListener('vel:intent-measurements',event=>window.__intentMeasurements=event.detail);
   if(!localStorage.getItem('vel:draft:v1'))localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'Atendimento ao público.',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
  });
  const start=async()=>{
   const button=page.getByRole('button',{name:'Começar',exact:true});if(await button.isVisible())await button.click();
   const resume=page.getByRole('button',{name:'Continuar editando',exact:true});if(await resume.isVisible())await resume.click();
   await page.getByRole('button',{name:/^Conversa/}).click();
   const composer=page.locator('.vel-composer-glass');
   if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
   await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='true');
   await openIntentPanel(page);
  };
  await mockDeveloperAccess(page);
 await page.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'networkidle'});await start();
  const panel=page.getByRole('region',{name:'Medições de interpretação'});
  const toggle=panel.getByRole('switch',{name:/^IA externa nesta sessão/});
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
  const send=async message=>{await closeIntentPanel(page);await input.fill(message);await input.press('Enter');};
  const waitReply=message=>page.waitForFunction(message=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.some(m=>m.role==='asst'&&m.text===message),message);
  const value=field=>page.evaluate(field=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume[field],field);
  assert.equal(await panel.getByRole('progressbar').count(),2);
  assert.equal(await panel.locator('details').filter({has:page.getByText('Ver tempos e detalhes',{exact:true})}).getAttribute('open'),null);
  assert.equal(await panel.locator('[data-processing-diagnostics]').getAttribute('open'),null);
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await send('Qual o preço?');await waitReply('Custa R$ 5,00, em um pagamento único por Pix para o currículo de uma pessoa. Você pode atualizar o próprio currículo e baixar novas versões em PDF, Word e PNG sem pagar novamente. Para outra pessoa, é necessário um novo pagamento.');assert.equal(requests.length,0);
  await send('Coloque a idade como 23 anos.');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age==='23');
  await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
  await openIntentPanel(page);assert.equal(await panel.getByRole('progressbar',{name:'Uso do motor local'}).getAttribute('value'),'100');
  assert.equal(await panel.getByRole('progressbar',{name:'Uso de IA',exact:true}).getAttribute('value'),'0');
  await send('Melhore meu resumo');
  const blocked='A IA está desligada nesta sessão. Use o motor local ou edite pelo card.';
  await waitReply(blocked);assert.equal(requests.length,0);assert.equal(await value('summary'),originalSummary);
  await openIntentPanel(page);await panel.locator('[data-source="blocked"]').waitFor();
  // The local semantic model remains usable while external AI is blocked.
  await panel.getByRole('button',{name:'Preparar modelo',exact:true}).click();
  await panel.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});
  await send('Atualize como a pessoa se chama para João da Silva');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='João da Silva');
  await openIntentPanel(page);assert.equal(requests.length,0);assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
  await panel.getByRole('button',{name:'Errou',exact:true}).click();
  const phrase=panel.getByRole('textbox',{name:'Frase testada'}),expected=panel.getByRole('textbox',{name:'O que deveria acontecer?'});assert.equal(await phrase.inputValue(),'');assert.equal(await expected.inputValue(),'');await phrase.fill('Atualize como a pessoa se chama para João da Silva');await expected.fill('Alterar somente o nome para João da Silva');await panel.getByRole('button',{name:'Guardar exemplo revisado',exact:true}).click();await panel.getByText('Exemplo guardado nesta aba.',{exact:true}).waitFor();
  const [exampleDownload]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Exportar exemplos revisados',exact:true}).click()]);const examples=JSON.parse(fs.readFileSync(await exampleDownload.path(),'utf8'));assert.equal(examples.examples.length,1);assert.equal(examples.examples[0].expected,'Alterar somente o nome para João da Silva');assert(!JSON.stringify(examples).includes(originalSummary));await panel.getByRole('button',{name:'Fechar',exact:true}).click();
  await panel.getByRole('button',{name:'Acertou',exact:true}).click();
  await panel.evaluate(element=>{element.scrollTop=0;});
  await page.screenshot({path:`${directory}/usage-panel-${viewport.width}.png`});
  const bounds=await panel.boundingBox();await closeIntentPanel(page);const composer=await input.boundingBox();await openIntentPanel(page);
  assert(bounds.x+bounds.width<=viewport.width,'Panel stays within viewport');
  assert(bounds.y+bounds.height<=viewport.height,'Panel stays vertically inside the viewport');assert(composer,'Chat input becomes accessible when returning to the conversation');
  // Actual provider participation is counted; untrusted conversation edits stay ignored.
  await toggle.click();
  await send('Como me preparo para a entrevista?');await waitReply('Prepare exemplos das suas experiências para a entrevista.');
  assert.equal(requests.length,1);assert.equal(await value('summary'),originalSummary);
  assert.equal((await value('personalInfo')).age,'23');
  await openIntentPanel(page);assert(Number(await panel.getByRole('progressbar',{name:'Uso de IA',exact:true}).getAttribute('value'))>0);
  // Disable during generation, then re-enable before the delayed response arrives.
  delayed=true;await send('Melhore meu resumo');
  for(let i=0;i<100&&!release;i++)await new Promise(resolve=>setTimeout(resolve,50));assert(release);
  await openIntentPanel(page);await toggle.click();await waitReply(blocked);
  await toggle.click();release();delayed=false;
  await page.waitForTimeout(350);
  assert.equal(await value('summary'),originalSummary,'Cancelled AI cannot overwrite the resume after re-enabling');
  await toggle.click();
  const [download]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Exportar medições'}).click()]);
  const report=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(report.version,2);assert.equal(report.aiAllowed,false);assert(report.usage.ai>0);assert(report.usage.local>0);
  assert(!JSON.stringify(report).includes('João da Silva'));assert(!JSON.stringify(report).includes(originalSummary));
  fs.writeFileSync(`${directory}/usage-${viewport.width}.json`,JSON.stringify({origin,viewport,blockedCalls:0,allowedCalls:requests.length,lateResultRejected:true,panelBounds:bounds,composerBounds:composer,report,errors},null,2));
  await page.reload({waitUntil:'networkidle'});await start();
  assert.equal(await panel.getByRole('switch',{name:/^IA externa nesta sessão/}).getAttribute('aria-checked'),'false','Session preference survives reload');
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS usage panel',viewport.width,'two bars; blocked requests; active local model; provider counts; off/on late-result rejection; session persistence; private report; accessible composer');
  await page.close();
 }
} catch(error){for(const context of browser.contexts())for(const page of context.pages()){console.log('Diagnostic',await page.locator('body').innerText());console.log('Measurements',await page.evaluate(()=>window.__intentMeasurements));console.log('Resume',await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume));}throw error;} finally {await browser.close();}
