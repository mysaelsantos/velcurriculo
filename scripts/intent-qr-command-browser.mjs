import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {mockDeveloperAccess,openIntentPanel,closeIntentPanel,collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3019';
const initial={personalInfo:{name:'Ana Silva',jobTitle:'Recepcionista',email:'',phone:'11988887777',whatsappPhone:'11977776666',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'https://linkedin.com/in/ana',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],qrLinks:[{id:'github-1',platform:'github',url:'https://github.com/ana'}],style:{template:'template-modern',color:'#0078e8',showQRCode:true,showLinkedinQr:true}};
const browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}});const errors=[];let providerCalls=0;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/models/'))return route.abort();if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}return route.continue();});
 await mockDeveloperAccess(page);
 await page.addInitScript(resume=>{
  window.measurements=null;window.addEventListener('vel:intent-measurements',event=>window.measurements=event.detail);
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age','contact'],msgs:[],bin:'no',period:{start:{m:0,y:2022},end:{m:9,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 },initial);
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await openIntentPanel(page);await closeIntentPanel(page);
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'}),read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
 const send=async(message)=>{await collapseComposer(page);const previous=await page.evaluate(()=>window.measurements?.trials.at(-1)?.id||0);const before=(await read()).flow.msgs.filter(m=>m.role==='user').length;await input.fill(message);await input.press('Enter');await page.waitForFunction(previous=>{const trial=window.measurements?.trials.at(-1);return trial?.id>previous&&trial.visibleMs!==undefined;},previous);await page.waitForFunction(before=>{const draft=JSON.parse(localStorage.getItem('vel:draft:v1'));return draft.flow.msgs.filter(m=>m.role==='user').length>before&&draft.flow.msgs.at(-1)?.role==='asst';},before);return read();};
 let draft=await send('Desativa o QR Code do WhatsApp.');const expected=structuredClone(initial);expected.style.showQRCode=false;assert.deepEqual(draft.resume,expected);assert.equal(draft.flow.msgs.at(-1).text,'Desativei o QR Code do WhatsApp.');assert.equal(await page.evaluate(()=>window.measurements.trials.at(-1).source),'rule');
 await page.getByRole('button',{name:'Desfazer',exact:true}).last().click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.showQRCode===true);assert.deepEqual((await read()).resume,initial);
 draft=await send('Desativa o QR Code do WhatsApp e desliga o QR Code do LinkedIn.');expected.style.showLinkedinQr=false;assert.deepEqual(draft.resume,expected);assert(draft.flow.msgs.at(-1).text.includes('Desativei o QR Code do WhatsApp.'));assert(draft.flow.msgs.at(-1).text.includes('Desativei o QR Code do LinkedIn.'));
 draft=await send('Desfaça o QR do WhatsApp.');expected.style.showQRCode=true;assert.deepEqual(draft.resume,expected);
 draft=await send('Desativa o QR Code do WhatsApp.');expected.style.showQRCode=false;assert.deepEqual(draft.resume,expected);
 draft=await send('Ativa o QR Code do WhatsApp.');expected.style.showQRCode=true;assert.deepEqual(draft.resume,expected);assert.equal(draft.flow.msgs.at(-1).text,'Ativei o QR Code do WhatsApp.');
 draft=await send('Não desative o QR Code do WhatsApp.');assert.deepEqual(draft.resume,expected);
 draft=await send('Meu nome é Ana, mas não desativa o QR Code do WhatsApp.');expected.personalInfo.name='Ana';assert.deepEqual(draft.resume,expected);
 draft=await send('Coloque idade 23 e desativa o QR Code do WhatsApp.');expected.personalInfo.age='23';expected.style.showQRCode=false;assert.deepEqual(draft.resume,expected);
 assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
 fs.mkdirSync('artifacts/intent-engine/browser',{recursive:true});fs.writeFileSync(`artifacts/intent-engine/browser/qr-command-${width}.json`,JSON.stringify({origin,width,passed:true,providerCalls,modelUnavailable:true,errors},null,2));await page.screenshot({path:`artifacts/intent-engine/browser/qr-command-${width}.png`,fullPage:true});
 console.log('PASS QR screenshot command UI',width,'exact command, undo, both contact QRs, activation, negation, preserved data; model unavailable; no provider');await page.close();
}}finally{await browser.close();}
