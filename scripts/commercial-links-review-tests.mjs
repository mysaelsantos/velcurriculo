import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
const browser=await chromium.launch({channel:'chrome',headless:true});
const problems=[],code='c'.repeat(32);
const resume={personalInfo:{name:'Ana Teste',jobTitle:'Assistente administrativa'},summary:'Controlled fixture.',experiences:[],education:[],skills:[],courses:[],languages:[],style:{template:'template-modern',color:'#002e9e'}};
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/continuar')return route.fulfill({contentType:'application/json',body:JSON.stringify({resume,etapas:{feitas:['style','summary'],bin:null},situacao:'aberto',downloadAuthorized:false,commercial:{id:'a'.repeat(64),noticeVersion:1}})});
  if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
  return route.continue();
 });
 await page.goto(origin+'/?ui=vel#continuar='+code,{waitUntil:'networkidle'});
 const welcome=page.getByRole('dialog',{name:'Oi, Ana! 👋'});await welcome.waitFor();
 if(!await welcome.evaluate(node=>node.contains(document.activeElement)))problems.push('Welcome does not receive keyboard focus');
 await welcome.getByRole('button',{name:'Informações sobre este currículo'}).click();
 const info=page.getByRole('dialog',{name:'Sobre este currículo'});await info.waitFor();
 if(!await info.evaluate(node=>node.contains(document.activeElement)))problems.push('Information card does not receive focus after transition');
 await info.locator('summary').click();
 for(let index=0;index<8;index++){await page.keyboard.press('Tab');if(!await info.evaluate(node=>node.contains(document.activeElement))){problems.push('Tab escapes behind the information card');break;}}
 await page.keyboard.press('Escape');
 if(!await welcome.isVisible())problems.push('Escape does not return from information to welcome');
 if(await info.isVisible())await info.getByRole('button',{name:'Voltar ao currículo'}).click();
 await welcome.getByRole('button',{name:'Revisar e editar'}).click();
 await page.getByRole('button',{name:'Etapas',exact:true}).click();await page.getByRole('button',{name:/^(?:✓ |[0-9]+ )?Nome(?: |$)/}).click();
 const name=page.getByPlaceholder('Ex.: maria da silva');await name.waitFor();
 await page.waitForFunction(()=>!!localStorage.getItem('vel:draft:v1'));
 await name.fill('Ana Alterada');
 // Deliberately leave before the normal 400 ms draft-save debounce.
 await page.reload({waitUntil:'networkidle'});
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null'));
 if(saved?.resume.personalInfo.name!=='Ana Alterada')problems.push('Immediate reload loses the last customer edit');
 if(saved?.commercial.id!=='a'.repeat(64))problems.push('Immediate reload loses commercial provenance');
 await page.close();
 const pending=await browser.newPage({viewport:{width:390,height:844}});let release,received;
 const ready=new Promise(resolve=>{received=resolve;}),hold=new Promise(resolve=>{release=resolve;});
 await pending.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/continuar'){received();await hold;return route.fulfill({contentType:'application/json',body:JSON.stringify({resume,etapas:{feitas:['style']},situacao:'aberto',commercial:{id:'a'.repeat(64),noticeVersion:1}})}).catch(()=>{});}
  if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});return route.continue();
 });
 await pending.goto(origin+'/?ui=vel#continuar='+code,{waitUntil:'domcontentloaded'});await ready;
 await pending.locator('button[aria-label="Novo currículo"]').click();release();
 await pending.waitForLoadState('networkidle');
 if(await pending.getByRole('dialog',{name:'Oi, Ana! 👋'}).count())problems.push('A late link response overwrites a fresh curriculum');
 await pending.close();
 assert.deepEqual(problems,[],'Commercial link edge-case regressions');
 console.log('PASS initial focus, information focus, Tab confinement, Escape return, immediate reload preserves latest local edit and provenance; cancelled continuation cannot overwrite a new curriculum');
}finally{await browser.close();}
