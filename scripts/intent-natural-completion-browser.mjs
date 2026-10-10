import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3019';
const browser=await chromium.launch({channel:'chrome',headless:true});
const base={personalInfo:{name:'Ana Silva',jobTitle:'Caixa',email:'',phone:'11987654321',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',courses:[{id:'c1',name:'Excel',institution:'Escola A',completionDate:'2022'},{id:'c2',name:'Word',institution:'Escola B',completionDate:'2023'},{id:'c3',name:'PowerPoint',institution:'Escola C',completionDate:'2024'}],experiences:[{id:'e1',company:'Farma',jobTitle:'Caixa',description:'',location:'',startDate:'2022',endDate:'2023'},{id:'e2',company:'Farma',jobTitle:'Atendente',description:'',location:'',startDate:'2024',endDate:'Atual'}],skills:['Excel','Word'],languages:[],education:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}};
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];let providerCalls=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}return route.continue();});
 await mockDeveloperAccess(page);
 await page.addInitScript(resume=>{window.measurements=null;window.addEventListener('vel:intent-measurements',event=>window.measurements=event.detail);sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'yes',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));},base);
 // The UI is usable while the automatic model download is active. Network idle
 // would incorrectly turn a slow cold download into a page-readiness failure.
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await openIntentPanel(page);await closeIntentPanel(page);
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'}),read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))),trial=()=>page.evaluate(()=>window.measurements.trials.at(-1));
 let sequence=0;
 const send=async text=>{await closeIntentPanel(page);await collapseComposer(page);await input.fill(text);await input.press('Enter');const id=++sequence;await page.waitForFunction(id=>window.measurements?.trials.at(-1)?.id===id&&window.measurements.trials.at(-1).visibleMs!==undefined,id);await page.waitForFunction(text=>{const draft=JSON.parse(localStorage.getItem('vel:draft:v1'));return draft.flow.msgs.some(m=>m.role==='user'&&m.text===text)&&draft.flow.msgs.at(-1)?.role==='asst';},text);return trial();};
 let t=await send('substitua Excel por Power BI');assert.equal(t.taskStatus,'needs_information');assert.deepEqual((await read()).resume,base);
 t=await send('habilidades');assert.equal(t.taskStatus,'completed');assert.equal(t.taskId,1);assert.deepEqual((await read()).resume.skills,['Word','Power BI'],JSON.stringify({trial:t,draft:await read()}));assert.deepEqual((await read()).resume.courses,base.courses);
 await send('substitua o curso Excel por Excel'); // Explicit section establishes focus while preserving metadata rules.
 t=await send('apague todos menos Excel');assert.equal(t.taskStatus,'completed');assert.equal((await read()).resume.courses.length,1);assert((await read()).flow.msgs.some(m=>m.text==='Removi dois cursos e mantive Excel.'));
 t=await send('coloque idade 23 e estado civil solteira');assert.equal(t.taskStatus,'completed');assert.equal((await read()).resume.personalInfo.age,'23');assert.equal((await read()).resume.personalInfo.maritalStatus,'Solteiro(a)');
 t=await send('apague a experiência da Farma');assert.equal(t.taskStatus,'needs_information');assert.equal((await read()).resume.experiences.length,2);
 t=await send('2024');assert.equal(t.taskStatus,'completed');assert.equal(t.taskId,sequence-1);assert.deepEqual((await read()).resume.experiences,[base.experiences[0]]);
 t=await send('Meu nome não é Ana');assert.equal(t.taskStatus,'needs_information');assert.equal((await read()).resume.personalInfo.name,'Ana Silva');
 t=await send('Beatriz');assert.equal(t.taskStatus,'completed');assert.equal(t.taskId,sequence-1);assert.equal((await read()).resume.personalInfo.name,'Beatriz');
 t=await send('coloque idade 100');assert.equal(t.taskStatus,'rejected');assert.equal((await read()).resume.personalInfo.age,'23');
 t=await send('altere o abacaxi para amarelo');assert.equal(t.taskStatus,'unrecognized');
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();sequence++;await page.waitForFunction(id=>window.measurements?.trials.at(-1)?.id===id&&window.measurements.trials.at(-1).visibleMs!==undefined,sequence);t=await trial();assert.equal(t.kinds[0],'undo');assert.equal(t.taskStatus,'completed');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name==='Ana Silva');assert.deepEqual((await read()).resume.experiences,[base.experiences[0]]);
 assert.deepEqual(t.targets,['name'],'Undo diagnostics use the restored patches, not the remaining journal entries');
 await send('Mude o nome do curso Excel para Excel avançado');assert.equal((await read()).resume.courses[0].name,'Excel avançado');
 await send('Coloque nome Templete Silva');assert.equal((await read()).resume.personalInfo.name,'Templete Silva');
 t=await send('Desfaça só o nome do curso');assert.equal(t.taskStatus,'completed');assert.equal((await read()).resume.courses[0].name,'Excel');assert.equal((await read()).resume.personalInfo.name,'Templete Silva');
 t=await send('Desfaça só a mudança do nome');assert.equal(t.taskStatus,'completed');assert.equal((await read()).resume.personalInfo.name,'Ana Silva');
 await send('Adicione o curso Word');assert.equal((await read()).resume.courses.length,2);
 await send('Mude o nome do curso Excel para Excel avançado');
 await send('Mude o nome do curso Word para Word avançado');
 t=await send('Desfaça o nome do curso Excel avançado');assert.equal(t.taskStatus,'completed');assert.deepEqual((await read()).resume.courses.map(c=>c.name),['Excel','Word avançado']);
 const panel=await openIntentPanel(page);await panel.getByRole('button',{name:'Errou',exact:true}).click();
 const exportEvent=page.waitForEvent('download');await panel.getByRole('button',{name:'Exportar medições',exact:true}).click();const download=await exportEvent,path=await download.path(),report=JSON.parse(fs.readFileSync(path,'utf8'));
 assert.equal(report.version,2);assert.equal(report.tasks.needsInformation,0);assert.equal(report.tasks.unrecognized,1);assert.equal(report.tasks.rejected,1);assert.equal(report.tasks.incorrectEdits,1);assert.equal(report.tasks.completed,15);assert.equal(report.tasks.tasks,17);assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
 assert(!JSON.stringify(report).includes('Ana Silva'));assert(!JSON.stringify(report).includes('Farma'));assert(!JSON.stringify(report).includes('Power BI'));assert(!JSON.stringify(report).includes('abacaxi'));
 await panel.getByRole('button',{name:'Fechar',exact:true}).click();await panel.locator('[data-intent-task-summary]').scrollIntoViewIfNeeded();const box=await panel.locator('[data-intent-task-summary]').boundingBox();assert(box.x>=0&&box.x+box.width<=width);
 fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});fs.writeFileSync(`artifacts/intent-engine/browser/natural-${width}.json`,JSON.stringify({origin,width,requests:sequence,providerCalls,tasks:report.tasks,errors},null,2));await page.screenshot({path:`artifacts/intent-engine/browser/natural-${width}.png`});await page.close();console.log(`PASS natural dialogue ${width}: scoped selection, exception, compact fields, dated ambiguity, value clarification, task continuation, rejection, unrecognized, button undo and private metrics; no provider.`);
}}finally{await browser.close();}
