import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5173';
const base={personalInfo:{name:'Marcos Mzaio',jobTitle:'vendedor',email:'Pessoa@Example.COM',phone:'3733334444',whatsappPhone:'',address:'',age:'',maritalStatus:'',cnh:'',linkedin:'https://linkedin.com/in/Case',profilePicture:''},summary:'',courses:[],experiences:[],skills:[],languages:[],education:[],style:{template:'template-modern',color:'#002e9e',showQRCode:false}};
const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
const output='artifacts/resume-presentation';fs.mkdirSync(output,{recursive:true});
try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];let providerCalls=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({json:{}});}return route.continue();});
  await page.addInitScript(resume=>{
    window.drawn=[];const fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...args){window.drawn.push(String(t));return fill.call(this,t,...args);};
    sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role'],msgs:[],bin:null,period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
  },base);
  await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  const input=page.getByRole('textbox',{name:'Mensagem para a Vel'}),read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
  const send=async text=>{await collapseComposer(page);await input.fill(text);await input.press('Enter');await page.waitForFunction(text=>{const d=JSON.parse(localStorage.getItem('vel:draft:v1'));return d.flow.msgs.some(m=>m.role==='user'&&m.text===text)&&d.flow.msgs.at(-1)?.role==='asst';},text,{timeout:90000});};
  await send('Troque o cargo para analista.');assert.equal((await read()).flow.msgs.at(-1).text,'Atualizei cargo para Analista.');
  await send('Meu número de telefone é 37 999 74 57 23.');let draft=await read();assert.equal(draft.flow.msgs.at(-1).text,'Atualizei telefone para 37 9 9974-5723.');assert.equal(draft.resume.personalInfo.phone.replace(/\D/g,''),'37999745723');
  await send('Meu WhatsApp é 37 9974-5723.');draft=await read();assert.equal(draft.flow.msgs.at(-1).text,'Atualizei WhatsApp para 37 9 9974-5723.');
  assert.equal(draft.resume.personalInfo.email,base.personalInfo.email);assert.equal(draft.resume.personalInfo.linkedin,base.personalInfo.linkedin);
  await page.getByRole('button',{name:'Currículo',exact:true}).click();await page.waitForFunction(()=>window.drawn.includes('Analista')&&window.drawn.includes('37 9 9974-5723'));
  await page.screenshot({path:`${output}/preview-${width}.png`});
  await page.getByRole('button',{name:/^Conversa/}).click();await page.screenshot({path:`${output}/chat-${width}.png`});
  for(const text of ['Reverta a última alteração','Reverta isso','Volte atrás'])await send(text);
  assert.deepEqual((await read()).resume,base);assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
  reports.push({width,capitalization:true,spokenPhone:true,legacyMobile:true,undo:true,providerCalls,errors});await page.close();
}fs.writeFileSync(`${output}/browser-report.json`,JSON.stringify(reports,null,2));console.log(JSON.stringify(reports,null,2));}finally{await browser.close();}
