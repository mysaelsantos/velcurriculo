import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN || 'http://127.0.0.1:3006';
const browser=await chromium.launch({channel:'chrome',headless:true});
if(process.env.INTENT_DEPLOY_COOKIE_FILE){
 const cookies=fs.readFileSync(process.env.INTENT_DEPLOY_COOKIE_FILE,'utf8').split(/\r?\n/).filter(line=>line&&!line.startsWith('#')||line.startsWith('#HttpOnly_')).map(line=>{const [rawDomain,subdomains,path,secure,expires,name,value]=line.split('\t');return {domain:rawDomain.replace(/^#HttpOnly_/,''),path,secure:secure==='TRUE',expires:Number(expires)||-1,name,value,httpOnly:rawDomain.startsWith('#HttpOnly_')};});
 globalThis.intentDeployCookies=cookies;
}
const snapshot=()=>({personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'Atendimento ao público.',experiences:[{id:'e1',company:'Empresa A',jobTitle:'Caixa',location:'',description:'',startDate:'Jan 2020',endDate:'Dez 2021'},{id:'e2',company:'Empresa B',jobTitle:'Vendedora',location:'',description:'',startDate:'Jan 2022',endDate:'Atual'}],education:process.env.INTENT_COLLECTION_ONLY==='1'?[{id:'d1',degree:'Ensino médio',institution:'Escola São José',startDate:'2020',endDate:'2022'}]:[],courses:process.env.INTENT_COLLECTION_ONLY==='1'?Array.from({length:20},(_,i)=>({id:`c${i}`,name:i===0?'Excel':`Curso ${i}`,institution:'Escola São José',completionDate:'2024'})):[],languages:[{id:'l1',language:'Inglês',proficiency:'Fluente'}],skills:process.env.INTENT_COLLECTION_ONLY==='1'?['Excel','Atendimento']:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}});
const read=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
const waitMessage=(page,text)=>page.waitForFunction(text=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.some(m=>m.role==='asst'&&m.text===text),text);
fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});
try {
 for(const viewport of process.env.INTENT_INITIAL_ONLY==='1'?[]:[{width:390,height:844},{width:1440,height:900}]) {
  const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // Keep this regression focused on on-demand rules/semantics; automatic startup has its own suite.
  await page.addInitScript(()=>{const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});});
  if(globalThis.intentDeployCookies)await page.context().addCookies(globalThis.intentDeployCookies);
  await page.addInitScript(()=>{window.__intentResults=[];window.addEventListener('vel:intent-result',event=>window.__intentResults.push(event.detail));window.addEventListener('vel:intent-status',event=>window.__intentStatus=event.detail);window.addEventListener('vel:intent-measurements',event=>window.__intentMeasurements=event.detail);});
  const requests=[];let delay=false,release;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/enhance-text'){
    const body=route.request().postDataJSON();requests.push(body);
    if(delay)await new Promise(resolve=>{release=resolve;});
    return route.fulfill({contentType:'application/json',body:JSON.stringify({reply:body.mode==='generate'?'Melhorei seu resumo.':'Prepare exemplos das suas experiências para a entrevista.',edits:[{op:'set',field:'age',value:'77'},{op:'set',field:'summary',value:'Profissional com experiência em atendimento e vendas.'}],suggestions:[],open:null})});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  await page.addInitScript(resume=>localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','exp','period','age'],msgs:[],bin:'yes',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:1,eduIdx:0,rateShown:false}})),snapshot());
  await mockDeveloperAccess(page);
 await page.goto(origin+'/?ui=vel&intentTest=1',{waitUntil:'domcontentloaded'});
  const start=page.getByRole('button',{name:'Começar',exact:true});if(await start.isVisible())await start.click();
  await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  await page.getByRole('button',{name:/^Conversa/}).click();
  await collapseComposer(page);
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
  const send=async text=>{await collapseComposer(page);await input.fill(text);await input.press('Enter');};
  const waitAge=age=>page.waitForFunction(age=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age===age,age);
  if(process.env.INTENT_NAME_ONLY==='1'){
   const before=structuredClone((await read(page)).resume);
   for(const [message,name]of [['Mude o nome do currículo para Marcos Santos','Marcos Santos'],['Quero mudar o nome completo do meu currículo para João e Maria Santos','João e Maria Santos'],['Atualize o nome completo para Marcos Santos','Marcos Santos'],['Mude o nome que aparece no currículo para Marcos Santos','Marcos Santos'],['Mude o nome nesse currículo para Marcos Santos','Marcos Santos']]){
    await send(message);await page.waitForFunction(name=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name===name,name);
    assert.deepEqual((await read(page)).resume,{...before,personalInfo:{...before.personalInfo,name}},message+' changes only the name');
    await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
    assert((await read(page)).flow.msgs.at(-1).text.includes(name),'Confirmation includes the actual name');
    await send('Desfazer');await page.waitForFunction(expected=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(expected),before);
   }
   await send('Não mude o nome do currículo para Marcos Santos');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.at(-1)?.text==='Nenhuma alteração foi feita.');
   const spellingMessage='Troque o nome para Gleice Kelly com Gleice com Y e S.';
   const spellingQuestion='Como devo escrever o nome completo? Digite a grafia exata, sem as instruções sobre letras.';
   await send(spellingMessage);await waitMessage(page,spellingQuestion);assert.deepEqual((await read(page)).resume,before);
   await send('com Y e S');await page.waitForFunction(question=>{const msgs=JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs;return msgs.at(-1)?.role==='asst'&&msgs.at(-1)?.text===question&&msgs.filter(m=>m.text===question).length===2;},spellingQuestion);
   assert.deepEqual((await read(page)).resume,before,'Repeated spelling instructions cannot be saved as a name');
   // This is an explicit test answer, never an inferred spelling.
   await send('Gleysy Kelly');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='Gleysy Kelly');
   assert.deepEqual((await read(page)).resume,{...before,personalInfo:{...before.personalInfo,name:'Gleysy Kelly'}});
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.at(-1)?.text.includes('Gleysy Kelly'));
   await send('Desfazer');await page.waitForFunction(expected=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(expected),before);
   assert.deepEqual((await read(page)).resume,before);assert.equal(requests.length,0);assert.equal(errors.length,0,errors.join('\n'));
   fs.writeFileSync(`artifacts/intent-engine/browser/scoped-name-${viewport.width}.json`,JSON.stringify({origin,viewport,exactMessage:'Mude o nome do currículo para Marcos Santos',onlyNameChanged:true,fullAliasesPassed:true,conjunctionPreserved:true,spellingMessage,spellingQuestion,spellingInstructionsNotSaved:true,explicitSpellingAnswerPassed:true,undoPassed:true,negationPassed:true,providerCalls:requests.length,errors},null,2));
   console.log('PASS scoped name',viewport.width,'qualified aliases, name only, spelling clarification/answer, conjunction, undo, negation, no provider');await page.close();continue;
  }
  if(process.env.INTENT_COLLECTION_ONLY==='1'){
   const composer=page.locator('.vel-composer-glass');if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();
   await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='true');
   const original=structuredClone((await read(page)).resume);
   const cases=[['Apague todos os cursos complementares','courses'],['Exclua todos os idiomas','languages'],['Limpe todas as habilidades','skills'],['Remova todas as formações acadêmicas','education'],['Apague todas as experiências profissionais','experiences']];
   for(const [message,collection]of cases){
    await send(message);await page.waitForFunction(collection=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume[collection].length===0,collection);
    const after=(await read(page)).resume;for(const key of Object.keys(original))if(key!==collection)assert.deepEqual(after[key],original[key],message+' preserves '+key);
    await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
    if(collection==='courses'){
     await waitMessage(page,'Removi 20 cursos.');
     await page.screenshot({path:`artifacts/intent-engine/browser/collections-${viewport.width}.png`});
     await send(message);await waitMessage(page,'O currículo já está assim.');
    }
    await send('Desfazer');await page.waitForFunction(original=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(original),original);
   }
   await send('Não apague todos os cursos complementares');await waitMessage(page,'Nenhuma alteração foi feita.');assert.deepEqual((await read(page)).resume,original);
   await send('Remova todos os idiomas e apague todos os cursos complementares');
   await page.waitForFunction(()=>{const r=JSON.parse(localStorage.getItem('vel:draft:v1')).resume;return r.courses.length===0&&r.languages.length===0;});
   assert.deepEqual((await read(page)).resume.skills,original.skills);await send('Desfazer');
   await page.waitForFunction(original=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(original),original);
   await send('Apague o curso Excel');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses.length===19);
   assert((await read(page)).resume.courses.every(c=>c.id!=='c0'));await send('Desfazer');
   await page.waitForFunction(original=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(original),original);
   const modelRequests=await page.evaluate(()=>performance.getEntriesByType('resource').filter(entry=>entry.name.includes('/models/vel-intent/')).length);
   assert.equal(requests.length,0);assert.equal(modelRequests,0);assert.equal(errors.length,0,errors.join('\n'));
   fs.writeFileSync(`artifacts/intent-engine/browser/collections-${viewport.width}.json`,JSON.stringify({origin,viewport,bulkSections:5,initialCourses:20,allItemsRemoved:true,unrelatedDataPreserved:true,singleTargetPassed:true,negationPassed:true,multipleSectionsPassed:true,undoPassed:true,emptyListPassed:true,providerCalls:requests.length,modelRequests,errors},null,2));
   console.log('PASS collection removal',viewport.width,'20 courses; five sections; unrelated data; negation; multiple sections; single item; empty list; undo; no provider or model download');await page.close();continue;
  }
  const beforeStyle=structuredClone((await read(page)).resume);
  for(const [message,template]of [['troque o template para classico','template-classic'],['Atualize meu template para minimalista','template-minimalist'],['Mude o layout para moderno','template-modern']]){
   await send(message);await page.waitForFunction(template=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.template===template,template);
   assert.deepEqual((await read(page)).resume.skills,beforeStyle.skills);assert.equal(requests.length,0);
   await waitMessage(page,'Atualizei o visual do seu currículo.');
   await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
  }
  await send('troque o template para classico');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.template==='template-classic');
  await send('Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.template==='template-modern');
  assert.deepEqual((await read(page)).resume,beforeStyle);
  await page.waitForFunction(()=>window.__intentMeasurements?.trials.at(-1)?.visibleMs!==undefined);
  const templateTrials=await page.evaluate(()=>window.__intentMeasurements.trials.slice(0,4).map(({started,...trial})=>trial));
  assert(templateTrials.every(trial=>trial.source==='rule'&&trial.targets.length===1&&trial.targets[0]==='style'));
  if(process.env.INTENT_TEMPLATE_ONLY==='1'){
   const modelRequests=await page.evaluate(()=>performance.getEntriesByType('resource').filter(entry=>entry.name.includes('/models/vel-intent/')).length);
   assert.equal(modelRequests,0,'Explicit template edits need no model download');assert.equal(errors.length,0,errors.join('\n'));
   fs.writeFileSync(`artifacts/intent-engine/browser/template-${viewport.width}.json`,JSON.stringify({origin,viewport,templateEdits:4,correct:4,skillsPreserved:true,undoPassed:true,providerCalls:requests.length,modelRequests,trials:templateTrials,errors},null,2));
   await page.screenshot({path:`artifacts/intent-engine/browser/template-${viewport.width}.png`});
   console.log('PASS template regression',viewport.width,'classic/minimalist/modern; skills preserved; undo; no provider or model download');await page.close();continue;
  }
  const beforeReported=structuredClone((await read(page)).resume);
  await send('Adicione Photoshop nas habilidades');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.skills.includes('Photoshop'));
  await send('Emovabilidade Photoshop.');await waitMessage(page,'Você quer remover Photoshop das habilidades?');assert((await read(page)).resume.skills.includes('Photoshop'));
  assert.equal(await page.getByRole('button',{name:'Preencher idade',exact:true}).count(),0);
  await send('Eu quis dizer para remover a habilidade Photoshop.');await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('vel:draft:v1')).resume.skills.includes('Photoshop'));
  assert.deepEqual((await read(page)).resume,beforeReported);assert.equal(requests.length,0);
  await send('Troque o status de solteira para casada.');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.maritalStatus==='Casado(a)');
  assert.deepEqual((await read(page)).resume,{...beforeReported,personalInfo:{...beforeReported.personalInfo,maritalStatus:'Casado(a)'}});
  await send('Desfazer');await page.waitForFunction(expected=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(expected),beforeReported);
  assert.equal(requests.length,0);
  await send('Coloque a idade como 23 anos.');await waitAge('23');assert.equal(requests.length,0);
  assert((await read(page)).flow.done.includes('age'));
  await send('Desfazer');await waitAge('30');
  await send('Coloque a idade como 23 anos e altere meu email para ana@example.com');await waitAge('23');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.email==='ana@example.com');assert.equal(requests.length,0);
  await send('Remova a primeira experiência');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.experiences.length===1);
  let current=await read(page);assert.equal(current.resume.experiences[0].id,'e2');assert.equal(current.flow.expIdx,0);
  await send('Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.experiences.length===2);assert.equal((await read(page)).flow.expIdx,1);
  const prior=JSON.stringify((await read(page)).resume);
  await send('Não altere minha idade');await waitMessage(page,'Nenhuma alteração foi feita.');assert.equal(JSON.stringify((await read(page)).resume),prior);assert.equal(requests.length,0);
  await send('Quanto custa baixar em Word?');await waitMessage(page,'Custa R$ 5,00, em um pagamento único por Pix para o currículo de uma pessoa. Você pode atualizar o próprio currículo e baixar novas versões em PDF, Word e PNG sem pagar novamente. Para outra pessoa, é necessário um novo pagamento.');
  assert.equal(requests.length,0);assert.equal(JSON.stringify((await read(page)).resume),prior);
  await send('Como me preparo para a entrevista?');await waitMessage(page,'Prepare exemplos das suas experiências para a entrevista.');
  assert.equal(requests.at(-1).mode,'conversation');assert.equal(JSON.stringify((await read(page)).resume),prior);
  const beforeRevision=structuredClone((await read(page)).resume),beforeRevisionCalls=requests.length;
  const revisionMessage='Revise o meu resumo profissional e corrija erros';
  await send(revisionMessage);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.summary.startsWith('Profissional com experiência'));
  assert.equal(requests.length,beforeRevisionCalls+1,'The complete revision instruction needs exactly one provider call');
  assert.equal(requests.at(-1).message,revisionMessage);assert.equal(requests.at(-1).mode,'generate');assert.deepEqual(requests.at(-1).generation,{target:'summary'});
  assert.deepEqual((await read(page)).resume,{...beforeRevision,summary:'Profissional com experiência em atendimento e vendas.'},'Unrequested age returned by the provider is discarded');
  assert.deepEqual((await page.evaluate(()=>window.__intentResults.at(-1))).segments.map(s=>[s.kind,s.target]),[['generate','summary']]);
  await send('Desfazer');await page.waitForFunction(expected=>JSON.stringify(JSON.parse(localStorage.getItem('vel:draft:v1')).resume)===JSON.stringify(expected),beforeRevision);
  await send('Não revise meu resumo');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.at(-1)?.text==='Nenhuma alteração foi feita.');
  assert.equal(requests.length,beforeRevisionCalls+1);assert.deepEqual((await read(page)).resume,beforeRevision);
  await send('Coloque a idade como 24 anos e melhore meu resumo');await waitAge('24');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.summary.startsWith('Profissional com experiência'));
  assert.equal(requests.at(-1).message,'melhore meu resumo');assert.equal(requests.at(-1).mode,'generate');assert.equal(requests.at(-1).resume.personalInfo.age,'24','Generation receives the locally updated context');assert.equal((await read(page)).resume.personalInfo.age,'24');
  await send('Desfazer');await waitAge('23');assert.equal((await read(page)).resume.summary,snapshot().summary);
  // Keep a real card open while generation is pending, then change its value manually.
  await send('Editar contato');await page.getByPlaceholder('E-mail',{exact:true}).waitFor();
  delay=true;await send('Melhore meu resumo');
  for(let i=0;i<50&&!release;i++)await new Promise(resolve=>setTimeout(resolve,100));assert(release);
  // A collapsed card is inert; perform the competing edit through the open UI.
  assert(await page.getByPlaceholder('E-mail',{exact:true}).evaluate(node=>!!node.closest('[inert]')));
  await page.locator('.vel-composer-glass > div').first().click();
  await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='false');
  assert.equal(await page.getByPlaceholder('E-mail',{exact:true}).evaluate(node=>!!node.closest('[inert]')),false);
  await page.getByPlaceholder('E-mail',{exact:true}).fill('manual@example.com');release();delay=false;
  await waitMessage(page,'Você editou o currículo enquanto eu respondia. Não apliquei o pedido para preservar suas alterações. Pode enviar novamente.');
  current=await read(page);assert.equal(current.resume.personalInfo.email,'manual@example.com');assert.equal(current.resume.summary,snapshot().summary);assert.equal(current.resume.personalInfo.age,'23');assert(!Object.hasOwn(current.resume,'qrLinks'));
  await send('Coloque a idade como 25 anos');await waitAge('25');
  await page.locator('.vel-composer-glass > div').first().click();
  await page.waitForFunction(()=>document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed')==='false');
  await page.getByPlaceholder('E-mail',{exact:true}).fill('manual-posterior@example.com');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.email==='manual-posterior@example.com');
  await send('Desfazer');await waitAge('23');assert.equal((await read(page)).resume.personalInfo.email,'manual-posterior@example.com');
  if(process.env.INTENT_GENERATION_ONLY==='1'){
   assert.equal(errors.length,0,errors.join('\n'));
   fs.writeFileSync(`artifacts/intent-engine/browser/generation-${viewport.width}.json`,JSON.stringify({origin,viewport,exactRevisionMessage:revisionMessage,singleProviderCall:true,scope:'summary',negationBlocked:true,mixedContextUpdated:requests.find(r=>r.message==='melhore meu resumo')?.resume.personalInfo.age==='24',unrequestedAgeDiscarded:true,undoPassed:true,manualConcurrentEditProtected:true,errors},null,2));
   console.log('PASS generation',viewport.width,'exact phrase, one scoped call, negation, mixed data edit, undo, manual concurrency');await page.close();continue;
  }
  // Pending slots survive independent edits; an older choice cannot answer a newer request.
  const beforeDialogueCalls=requests.length;
  await send('Adicione espanhol');
  // Na tela larga a edição manual acima deixa a aba Currículo aberta: a pergunta chega pelo aviso
  // flutuante, e as opções ficam na Conversa. Abrir pelo aviso é o caminho real da pessoa.
  if((await read(page)).flow.view==='cv'){const toast=page.getByRole('button',{name:'Abrir conversa',exact:true});await toast.waitFor();await toast.click();}
  await page.getByRole('button',{name:'Intermediário',exact:true}).waitFor();
  await send('Coloque a idade como 26 anos');await waitAge('26');
  await page.getByRole('button',{name:'Intermediário',exact:true}).click();
  await waitMessage(page,'Essa escolha pertence a um pedido anterior. Envie novamente.');
  assert.equal((await read(page)).resume.languages.length,1);
  await send('Intermediário');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.languages.some(l=>l.language==='Espanhol'&&l.proficiency==='Intermediário'));
  await send('Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.languages.length===1);
  assert.equal((await read(page)).resume.languages[0].id,'l1');
  await send('Desfazer');await waitAge('23');
  await send('Adicione curso de Excel');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses.length===1);
  const courseId=(await read(page)).resume.courses[0].id;
  await send('Mude o nome do curso para Excel avançado');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses[0].name==='Excel avançado');
  await send('Mude o ano do curso para 2024');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses[0].completionDate==='2024');
  await send('Não, é 2025');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses[0].completionDate==='2025');
  assert.equal((await read(page)).resume.courses[0].id,courseId);assert.equal((await read(page)).resume.courses.length,1);
  await send('Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses[0].completionDate==='2024');
  assert.equal(requests.length,beforeDialogueCalls,'Local dialogue edits do not add provider calls');
  // Real WASM model: this wording is deliberately absent from the field aliases.
  const panel=await openIntentPanel(page);await panel.getByRole('button',{name:/^(Preparar modelo|Verificar modelo carregado)$/}).click();await panel.getByText('Modelo pronto',{exact:true}).waitFor({timeout:120000});await closeIntentPanel(page);
  const beforeSemanticCalls=requests.length;
  await send('Atualize como a pessoa se chama para João da Silva');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='João da Silva',null,{timeout:120000});
  assert.equal(requests.length,beforeSemanticCalls,'A semantic data edit must not call DeepSeek');
  const semantic=await page.evaluate(()=>({status:window.__intentStatus,results:window.__intentResults}));
  assert.equal(semantic.status?.state,'ready');assert.equal(semantic.status?.mode,'experimental');
  assert(semantic.results.some(result=>result.segments.some(s=>s.kind==='edit'&&s.target==='name'&&s.evidence==='semantic')));
  await openIntentPanel(page);
  await page.waitForFunction(()=>document.querySelector('[data-intent-trial]')?.textContent.includes('Modelo no aparelho'));
  await page.getByRole('button',{name:'Acertou',exact:true}).click();
  await page.getByText('1 acertos em 1 pedidos avaliados (100%). A avaliação é manual.',{exact:true}).waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exportar medições'}).click()]);
  const report=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(report.trials.at(-1).source,'semantic');assert.equal(report.trials.at(-1).rating,'correct');assert(report.trials.at(-1).inferenceMs>0);assert(report.loading.readyMs>0);assert(report.loading.firstRequestMs>=0);assert(report.loading.firstByteMs>=report.loading.firstRequestMs);
  assert(!JSON.stringify(report).includes('João da Silva'));assert(!JSON.stringify(report).includes('manual-posterior@example.com'));
  fs.writeFileSync(`artifacts/intent-engine/browser/${process.env.INTENT_REPORT_PREFIX||'measurements'}-${viewport.width}.json`,JSON.stringify(report,null,2));
  await closeIntentPanel(page);
  await send('Desfazer');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='Ana Silva');
  assert.equal(errors.length,0,errors.join('\n'));
  await page.screenshot({path:`artifacts/intent-engine/browser/chat-${viewport.width}.png`});await page.close();
  console.log('PASS browser',viewport.width,'age, undo, multi edits, IDs, negation, generation isolation, manual edits, real experimental WASM semantic edit without DeepSeek');
 }
 // Initial conversation still advances after an explicit name/cargo command.
 if(process.env.INTENT_TEMPLATE_ONLY!=='1'&&process.env.INTENT_COLLECTION_ONLY!=='1'&&process.env.INTENT_GENERATION_ONLY!=='1'&&process.env.INTENT_NAME_ONLY!=='1'){
 const page=await browser.newPage();await page.route('**/api/**',route=>route.fulfill({contentType:'application/json',body:'{}'}));
 if(globalThis.intentDeployCookies)await page.context().addCookies(globalThis.intentDeployCookies);
 await mockDeveloperAccess(page);
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Começar',exact:true}).click();await page.getByRole('button',{name:/Começar do zero/}).click();
 await page.getByPlaceholder('Ex.: maria da silva').waitFor();
 await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
 await input.fill('Ana Silva com dois N');await input.press('Enter');
 // No draft is persisted until a step is completed. Check the rendered question
 // and untouched name input while the first step is still pending.
 await page.waitForFunction(text=>document.body.textContent.replace(/\s+/g,'').includes(text.replace(/\s+/g,'')),'Como devo escrever o nome completo? Digite a grafia exata, sem as instruções sobre letras.');
 assert.equal(await page.getByPlaceholder('Ex.: maria da silva').inputValue(),'');
 await collapseComposer(page);await input.fill('João Silva');await input.press('Enter');await waitMessage(page,'Prazer, João! Qual cargo você está buscando?');
 await collapseComposer(page);
 await input.fill('Meu cargo é Recepcionista');await input.press('Enter');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.phase===2);
 console.log('PASS initial name/role flow');await page.close();
 }
} catch(error) {
 for(const context of browser.contexts()) for(const page of context.pages()) { console.log('Browser diagnostic',await page.locator('body').innerText());console.log('Draft diagnostic',JSON.stringify(await read(page))); }
 throw error;
} finally {await browser.close();}
