import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5173';
const base={personalInfo:{name:'Ana Silva',jobTitle:'Assistente',email:'',phone:'11911112222',address:'Rua Antiga, 10',age:'',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'Texto anterior.',courses:[],experiences:[],education:[],skills:[],languages:[],style:{template:'template-modern',color:'#002e9e',showQRCode:false}};
const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
try{
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];let providerCalls=0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/enhance-text')providerCalls++;return route.fulfill({json:{}});}return route.continue();
    });
    await page.addInitScript(resume=>{
      sessionStorage.setItem('vel:intent:ai-enabled','0');
      localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role'],msgs:[],bin:null,period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
    },base);
    await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
    const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
    const send=async(text,opensCard=false)=>{
      await collapseComposer(page);await input.fill(text);await input.press('Enter');
      if(opensCard){await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.step==='summary');return;}
      await page.waitForFunction(text=>{const d=JSON.parse(localStorage.getItem('vel:draft:v1'));return d.flow.msgs.some(m=>m.role==='user'&&m.text===text)&&d.flow.msgs.at(-1)?.role==='asst';},text,{timeout:90000});
    };
    await send('Meu nome é Carla Souza');await send('Meu telefone é 31987654321');
    await send('Reverta a última alteração');
    let draft=await read();assert.equal(draft.resume.personalInfo.phone,base.personalInfo.phone);assert.equal(draft.resume.personalInfo.name,'Carla Souza');assert.match(draft.flow.msgs.at(-1).text,/desfiz/iu);
    await send('Meu cargo é Analista');await send('Reverta a alteração do nome');
    draft=await read();assert.equal(draft.resume.personalInfo.name,base.personalInfo.name);assert.equal(draft.resume.personalInfo.jobTitle,'Analista');
    await send('Volte como estava');assert.deepEqual((await read()).resume,base);
    await send('Meu telefone é 21987654321');await send('Pode voltar atrás?');assert.deepEqual((await read()).resume,base);
    await send('Não reverta a última alteração');assert.deepEqual((await read()).resume,base);
    await send('Meu nome é Paula Souza');await send('Mude meu resumo para',true);
    await send('Não volte como estava');
    draft=await read();assert.equal(draft.resume.summary,base.summary);assert.equal(draft.resume.personalInfo.name,'Paula Souza');
    await send('Por favor, não reverta a última alteração');draft=await read();assert.equal(draft.resume.summary,base.summary);assert.equal(draft.resume.personalInfo.name,'Paula Souza');
    await send('Volta como estava antes');draft=await read();assert.equal(draft.resume.personalInfo.name,'Paula Souza');assert.equal(draft.resume.summary,base.summary);
    await send('Reverter a última edição');assert.deepEqual((await read()).resume,base);
    await send('Desfaz a última mudança');draft=await read();assert.deepEqual(draft.resume,base);assert.match(draft.flow.msgs.at(-1).text,/n[aã]o.*(?:dispon[ií]vel|altera[cç][aã]o)/iu);
    assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
    reports.push({width,latestUndo:true,scopedUndo:true,sequentialUndo:true,pendingCancel:true,negations:true,providerCalls,errors});await page.close();
  }
  fs.mkdirSync('artifacts/intent-engine/undo',{recursive:true});fs.writeFileSync('artifacts/intent-engine/undo/browser-report.json',JSON.stringify(reports,null,2));console.log(JSON.stringify(reports,null,2));
}finally{await browser.close();}
