import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {collapseComposer,mockDeveloperAccess,openIntentPanel} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3019';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const scenario of (process.env.INTENT_IMPORT_SCENARIOS?.split(',')||['valid','age-units','inverted-dates','unknown-dates','duplicate-id','manual-concurrent','new-session'])){
 const page=await browser.newPage({viewport:{width:1440,height:900}});let release;const errors=[];let analyses=0;
 page.on('pageerror',error=>errors.push(error.message));
 const imported={personalInfo:{name:'Beatriz Importada',jobTitle:'Recepcionista',age:'24'},summary:'Atendimento ao público.',experiences:[],education:[],courses:[{id:'c1',name:'Excel',institution:'Escola A',completionDate:'2024'}],languages:[{id:'l1',language:'Espanhol',proficiency:'Intermediário'}],skills:[]};
 if(scenario==='age-units')imported.personalInfo.age='23 anos anos';
 if(scenario==='duplicate-id')imported.courses.push({...imported.courses[0],name:'Word'});
 if(scenario==='inverted-dates')imported.experiences.push({id:'e1',company:'Empresa',jobTitle:'Caixa',location:'',description:'Atendimento.',startDate:'2024',endDate:'2022'});
 if(scenario==='unknown-dates'){imported.courses[0].completionDate='Segundo semestre de 2024';imported.education.push({id:'d1',degree:'Ensino médio',institution:'Escola',startDate:'Em andamento',endDate:''});}
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname==='/api/analyze-resume-pdf'){analyses++;if(['manual-concurrent','new-session'].includes(scenario))await new Promise(resolve=>{release=resolve;});return route.fulfill({contentType:'application/json',body:JSON.stringify(imported)});}if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});return route.continue();});
 await mockDeveloperAccess(page);
 await page.addInitScript(()=>{
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Caixa',email:'ana@example.com',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-classic',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.getByRole('button',{name:/^Conversa/}).click();
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
 const send=async text=>{await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill(text);await input.press('Enter');};
 const before=structuredClone((await read()).resume);
 await send('Importar currículo');await page.getByText('Selecionar arquivo',{exact:true}).waitFor();
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=16;c.getContext('2d').fillRect(0,0,16,16);return c.toDataURL('image/png').split(',')[1];});
 await page.locator('input[type="file"][accept^=".pdf,.docx"]').setInputFiles({name:'teste.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.getByText('teste.png',{exact:true}).waitFor();
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/analyze-resume-pdf');
 void response.catch(()=>{});
 await page.getByRole('button',{name:/Analisar arquivo/}).click();
 if(['manual-concurrent','new-session'].includes(scenario)){
  for(let i=0;i<100&&!release;i++)await page.waitForTimeout(50);assert(release,'Analysis request reached the simulated provider');
  if(scenario==='manual-concurrent'){await send('Editar contato');await page.getByPlaceholder('E-mail',{exact:true}).fill('manual@example.com');}
  else{await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Novo currículo',exact:true}).click();}
  release();
 }
 await response;
 if(scenario==='valid'||scenario==='age-units'){
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Beatriz Importada');
  const result=(await read()).resume;assert.equal(result.courses[0].id,'c1');assert.equal(result.languages[0].proficiency,'Intermediário');assert.deepEqual(result.style,before.style);assert(!Object.hasOwn(result,'qrLinks'));
  assert.equal(result.personalInfo.age,scenario==='age-units'?'23':'24');
  // Wait for the import's scheduled transition before entering developer mode.
  await page.waitForFunction(()=>{const flow=JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow;return flow?.view==='cv'&&flow.step==='bin';});
  const panel=await openIntentPanel(page);await panel.locator('[data-processing-diagnostics] summary').click();
  await panel.getByText('Preparação no aparelho',{exact:true}).waitFor();await panel.getByText('Imagem · Concluído',{exact:true}).waitFor();
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'Exportar medições',exact:true}).click();const file=await download;const fs=await import('node:fs/promises');const exported=JSON.parse(await fs.readFile(await file.path(),'utf8'));assert.equal(exported.processing.length,1);assert.equal(exported.processing[0].kind,'image');assert.equal(exported.processing[0].attempts,1);assert(!JSON.stringify(exported).includes('Beatriz Importada'),'Timing export leaked resume data');
  await panel.getByRole('button',{name:'Limpar teste',exact:true}).click();await panel.getByText('Faça uma transcrição ou importe um arquivo para medir.',{exact:true}).waitFor();
 }else if(['inverted-dates','unknown-dates'].includes(scenario)){
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Beatriz Importada');
  const result=(await read()).resume;assert.deepEqual(result.experiences,imported.experiences);assert.deepEqual(result.education,imported.education);assert.deepEqual(result.courses,imported.courses);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.msgs.some(m=>m.text.includes('Mantive as datas como foram lidas do arquivo')));
  // The import's scheduled preview transition must finish before switching tabs.
  await page.waitForFunction(step=>{const f=JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow;return f?.phase===2&&f.view==='cv'&&f.step===step;},scenario==='inverted-dates'?'edu':'bin');
  await page.getByRole('button',{name:/^Conversa/}).click();
  // Animated messages render words in separate spans, with visual spacing.
  await page.waitForFunction(()=>document.querySelector('.vel-view-layer[data-active="true"]')?.textContent.replace(/\s+/g,'').includes('Mantiveasdatascomoforamlidasdoarquivo'));
  assert.equal((await read()).flow.msgs.some(m=>m.text.includes('Não apliquei a importação')),false);
 }else if(scenario==='duplicate-id'){
  await page.getByText(/Não apliquei a importação: Há IDs repetidos/).waitFor();assert.deepEqual((await read()).resume,before);
 }else if(scenario==='manual-concurrent'){
  await send('Importar currículo');await page.getByText('Você editou o currículo durante a importação. Confira o arquivo e importe novamente.',{exact:true}).waitFor();const expected=structuredClone(before);expected.personalInfo.email='manual@example.com';assert.deepEqual((await read()).resume,expected);
 }else{await page.waitForTimeout(1700);assert.equal(await page.evaluate(()=>localStorage.getItem('vel:draft:v1')),null);assert(!await page.getByText(/Beatriz Importada/).count(),'No late response or card enters the new resume');}
 assert.equal(analyses,1);assert.deepEqual(errors,[]);console.log('PASS import',scenario,'real file preparation; simulated provider; IDs, contracts and session/revision protection');await page.close();
}}catch(error){for(const context of browser.contexts())for(const page of context.pages()){console.log('Import fixture diagnostic', (await page.locator('body').innerText()).slice(-3000));console.log('Import flow diagnostic',await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow));}throw error;}finally{await browser.close();}
