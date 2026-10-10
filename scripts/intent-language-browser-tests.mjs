import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3019';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
 const page=await browser.newPage({viewport});
 await page.route('**/api/**',route=>route.fulfill({contentType:'application/json',body:'{}'}));
 await page.addInitScript(()=>{
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],qrLinks:Array.from({length:4},(_,i)=>({id:'q'+i,platform:'github',url:'https://github.com/test'+i})),languages:[{id:'l1',language:'Inglês',proficiency:'Intermediário'},{id:'l2',language:'Espanhol',proficiency:''}],skills:[],style:{template:'template-modern',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.getByRole('button',{name:/^Conversa/}).click();await collapseComposer(page);
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill('Editar idiomas');await input.press('Enter');
 const group=page.getByRole('radiogroup',{name:'Nível de Inglês'});await group.waitFor();assert.equal(await group.getByRole('radio').count(),4);
 assert.equal(await group.getByRole('radio',{name:'Intermediário',exact:true}).getAttribute('aria-checked'),'true');
 assert.equal(await page.getByRole('radiogroup',{name:'Nível de Espanhol'}).locator('[aria-checked="true"]').count(),0,'Legacy empty level is not normalized');
 for(const level of ['Básico','Intermediário','Avançado','Fluente']){const box=await group.getByRole('radio',{name:level,exact:true}).boundingBox();assert(box&&box.width>0&&box.x>=0&&box.x+box.width<=viewport.width,level+' fits');}
 const intermediate=group.getByRole('radio',{name:'Intermediário',exact:true});await intermediate.focus();await intermediate.press('ArrowRight');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.languages[0].proficiency==='Avançado');assert.equal(await group.getByRole('radio',{name:'Avançado',exact:true}).evaluate(el=>el===document.activeElement),true);
 await group.getByRole('radio',{name:'Intermediário',exact:true}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.languages[0].proficiency==='Intermediário');
 const languages=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.languages);assert.deepEqual(languages,[{id:'l1',language:'Inglês',proficiency:'Intermediário'},{id:'l2',language:'Espanhol',proficiency:''}]);
 fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});await page.screenshot({path:`artifacts/intent-engine/browser/languages-${viewport.width}.png`});console.log('PASS four language levels, layout and arrow keyboard',viewport.width);
 // Manual contact entry must not displace a QR from a full four-link resume.
 await collapseComposer(page);
 await input.fill('Editar contato');await input.press('Enter');await page.getByPlaceholder('(11) 9 1234-5678',{exact:true}).fill('11999998888');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.phone.replace(/\D/g,'')==='11999998888');
 const contact=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume);assert.equal(contact.style.showQRCode,false);assert.deepEqual(contact.qrLinks.map(q=>q.id),['q0','q1','q2','q3']);
 console.log('PASS manual contact preserves all four existing QR links',viewport.width);await page.close();
}}finally{await browser.close();}
