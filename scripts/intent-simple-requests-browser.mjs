import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3020';
const browser=await chromium.launch({channel:'chrome',headless:true});
const base={personalInfo:{name:'Ana Silva',jobTitle:'Caixa',email:'',phone:'11987654321',address:'',age:'30',maritalStatus:'Casado(a)',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[{id:'c1',name:'Excel',institution:'Escola A',completionDate:'2023'},{id:'c2',name:'Word',institution:'Escola B',completionDate:'2024'}],languages:[{id:'l1',language:'Inglês',proficiency:'Básico'}],skills:['Excel','Word','Organização e planejamento'],style:{template:'template-modern',color:'#065f46',showQRCode:false}};
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];let aiCalls=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(origin).origin)return route.abort();if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')aiCalls++;return route.fulfill({status:503,contentType:'application/json',body:'{"message":"Unavailable in regression fixture"}'});}return route.continue();});
 await page.addInitScript(resume=>{sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'period',open:true,list:false,edit:false,dir:1,done:['name','role','bin'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));},base);
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
 const send=async message=>{
  await collapseComposer(page);const before=(await read()).flow.msgs.length;
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill(message);await input.press('Enter');
  await page.waitForFunction(before=>{const d=JSON.parse(localStorage.getItem('vel:draft:v1'));return d.flow.msgs.length>=before+2&&d.flow.msgs.at(-1).role==='asst';},before);
  return read();
 };
 let d=await send('Mude a cor do currículo para a Azul.');
 assert.deepEqual(d.resume,{...base,style:{...base.style,color:'#0078e8'}});
 assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 d=await send('Troque o status de relacionamento para solteiro.');
 assert.equal(d.resume.personalInfo.maritalStatus,'Solteiro(a)');assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');
 assert(!/confirme|complete|referência|qual valor/i.test(d.flow.msgs.at(-1).text));
 const beforeGreeting=structuredClone(d.resume);
 d=await send('Mude a cor do currículo para a Azul.');assert.deepEqual(d.resume,beforeGreeting);
 assert.equal(d.flow.msgs.at(-1).action,undefined,'An unchanged value must not create undo');
 assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 for(const message of ['Oi, tudo bem?','Bom dia!','Boa noite, tudo bem com você?']){
  d=await send(message);assert.deepEqual(d.resume,beforeGreeting);assert.equal(d.flow.msgs.at(-1).action,undefined);
  assert(/Como posso ajudar/.test(d.flow.msgs.at(-1).text));assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 }
 // A greeting must preserve the pending age, without showing its card again.
 await send('Coloque idade 100');d=await send('Oi, tudo bem?');assert.equal(d.resume.personalInfo.age,'30');assert.equal(d.flow.msgs.at(-1).action,undefined);
 d=await send('24');assert.equal(d.resume.personalInfo.age,'24');
 d=await send('Bom dia, troque meu status de relacionamento para casada');assert.equal(d.resume.personalInfo.maritalStatus,'Casado(a)');
 assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');
 d=await send('Use o layout minimalista.');assert.equal(d.resume.style.template,'template-minimalist');assert.equal(d.resume.style.color,'#0078e8');
 assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 // Undo must restore only the template and preserve the previously chosen color.
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.template==='template-modern');
 d=await read();assert.equal(d.resume.style.color,'#0078e8');
 d=await send('Mude o template para o clássico.');assert.equal(d.resume.style.template,'template-classic');
 d=await send('Não, é moderno.');assert.equal(d.resume.style.template,'template-modern');assert.equal(d.resume.style.color,'#0078e8');
 d=await send('Estou com 25 anos.');assert.equal(d.resume.personalInfo.age,'25');assert.equal(d.resume.personalInfo.name,'Ana Silva');
 d=await send('Sou solteiro.');assert.equal(d.resume.personalInfo.maritalStatus,'Solteiro(a)');assert.equal(d.resume.personalInfo.jobTitle,'Caixa');
 d=await send('Mude o número do meu WhatsApp para 21987654321.');assert.equal(d.resume.personalInfo.whatsappPhone,'21987654321');assert.equal(d.resume.personalInfo.phone,'11987654321');
 d=await send('Mude o idioma inglês para intermediário.');assert.deepEqual(d.resume.languages,[{id:'l1',language:'Inglês',proficiency:'Intermediário'}]);
 const beforeSocial=structuredClone(d.resume);
 for(const message of ['Oi, Vel!','Oii, tudo bem?','Olá, tudo bem contigo?','Obrigado!','Tudo ótimo!']){
  d=await send(message);assert.deepEqual(d.resume,beforeSocial);assert.equal(d.flow.msgs.at(-1).action,undefined);assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 }
 for(const message of ['Mude o modelo para azul.','Mude a cor para clássico.']){
  d=await send(message);assert.deepEqual(d.resume,beforeSocial);assert(/modelos disponíveis|cor disponível/.test(d.flow.msgs.at(-1).text));
 }
 d=await send('Mude meu nome para Marcos Santos.');assert.equal(d.resume.personalInfo.name,'Marcos Santos');
 d=await send('Não, mude minha idade para 27.');assert.equal(d.resume.personalInfo.age,'27');assert.equal(d.resume.personalInfo.name,'Marcos Santos');
 const beforeNegation=structuredClone(d.resume);d=await send('Não, não altere meu nome.');assert.deepEqual(d.resume,beforeNegation);
 d=await send('Mude meu telefone para 31987654321 e copie o telefone para o WhatsApp.');assert.equal(d.resume.personalInfo.phone,'31987654321');assert.equal(d.resume.personalInfo.whatsappPhone,'31987654321');
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.phone==='11987654321');d=await read();assert.equal(d.resume.personalInfo.whatsappPhone,'21987654321');
 d=await send('Meu endereço é Avenida Mude e Troque, 10.');assert.equal(d.resume.personalInfo.address,'Avenida Mude e Troque, 10');
 d=await send('Meu nome é Ana Silva e estou com 26 anos.');assert.equal(d.resume.personalInfo.name,'Ana Silva');assert.equal(d.resume.personalInfo.age,'26');
 d=await send('Remova as habilidades "Organização e planejamento" e Excel.');assert.deepEqual(d.resume.skills,['Word']);
 d=await send('Remova os cursos Excel e Word.');assert.deepEqual(d.resume.courses,[]);
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.courses.length===2);d=await read();assert.deepEqual(d.resume.courses,base.courses);
 const beforeMissing=structuredClone(d.resume);d=await send('Remova os cursos Excel e inexistente.');assert.deepEqual(d.resume,beforeMissing);assert(/não foi encontrado|ambíguo/.test(d.flow.msgs.at(-1).text));
 d=await send('Mude meu cargo para Gerente.');assert.equal(d.resume.personalInfo.jobTitle,'Gerente');
 const beforeQuestion=structuredClone(d.resume);
 for(const message of ['Não, Recepcionista se você achar melhor.','Não, sou solteiro?']){d=await send(message);assert.deepEqual(d.resume,beforeQuestion);}
 d=await send('Mude meu nome para Ana Silva.');assert.equal(d.resume.personalInfo.name,'Ana Silva');
 d=await send('Não, não é Ana.');assert.equal(d.resume.personalInfo.name,'Ana Silva');
 d=await send('Beatriz');assert.equal(d.resume.personalInfo.name,'Beatriz');
 // Spoken grammar and ASR punctuation carry values; they must not open cards.
 d=await send('Use o layout minimalista.');assert.equal(d.resume.style.template,'template-minimalist');
 const beforeReported=structuredClone(d.resume);
 d=await send('Troca o template para a Moderna.');assert.deepEqual(d.resume,{...beforeReported,style:{...beforeReported.style,template:'template-modern'}});
 assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 d=await send('Adicione idade, 23 anos.');assert.deepEqual(d.resume,{...beforeReported,style:{...beforeReported.style,template:'template-modern'},personalInfo:{...beforeReported.personalInfo,age:'23'}});
 assert.equal(d.flow.msgs.at(-1).action?.label,'Desfazer');assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'),'true');
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();await page.waitForFunction(age=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age===age,beforeReported.personalInfo.age);
 d=await send('Tenho vinte e três anos de idade.');assert.equal(d.resume.personalInfo.age,'23');
 d=await send('Mude a cor, azul e o modelo, clássica.');assert.equal(d.resume.style.color,'#0078e8');assert.equal(d.resume.style.template,'template-classic');
 d=await send('Adicione endereço, Rua do meu irmão, 10.');assert.equal(d.resume.personalInfo.address,'Rua do meu irmão, 10');
 const beforeBadValues=structuredClone(d.resume);
 for(const message of ['Adicione idade, 23,5 anos.','Não troque o template para a moderna.','Adicione idade, 23 anos se você achar melhor.']){d=await send(message);assert.deepEqual(d.resume,beforeBadValues);}
 assert.equal(aiCalls,0,'Clear commands and greetings must work with AI unavailable');assert.deepEqual(errors,[]);
 mkdirSync('artifacts/intent-engine/browser',{recursive:true});
 writeFileSync(`artifacts/intent-engine/browser/simple-${width}.json`,JSON.stringify({origin,width,aiCalls,errors,messages:d.flow.msgs.length,passed:true},null,2));
 await page.screenshot({path:`artifacts/intent-engine/browser/simple-${width}.png`});await page.close();
 console.log(`PASS simple requests ${width}: real edits, no approval/card, natural greetings, pending continuation and no AI`);
}}finally{await browser.close();}
