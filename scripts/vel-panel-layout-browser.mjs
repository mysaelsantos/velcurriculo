import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-panel-layout';await mkdir(out,{recursive:true});
try{for(const width of process.env.PANEL_APP_ONLY?[]:[320,390,1440])for(const reducedMotion of ['no-preference','reduce']){
 const page=await browser.newPage({viewport:{width,height:844},reducedMotion}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/__panel_layout_test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'}));
 await page.goto(origin+'/__panel_layout_test');
 await page.evaluate(async()=>{const runtime=(await import('/@react-refresh')).default;runtime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;(await import('/scripts/vel-panel-layout-fixture.tsx')).mountPanelLayoutFixture();});
 const panel=page.locator('.vel-composer-glass'),action=page.getByRole('button',{name:'Salvar alterações',exact:true});await action.waitFor();await page.waitForTimeout(650);
 const stationary=async(label,change)=>{
  const initial=await action.boundingBox();
  await page.evaluate(()=>{window.panelSamples=[];window.panelSampling=true;const sample=()=>{const panel=document.querySelector('.vel-composer-glass'),button=[...panel.querySelectorAll('button')].find(node=>node.textContent==='Salvar alterações'),p=panel.getBoundingClientRect(),b=button.getBoundingClientRect();window.panelSamples.push({top:b.top,bottom:b.bottom,panelTop:p.top,panelHeight:p.height,panelBottom:p.bottom});if(window.panelSampling)requestAnimationFrame(sample);};requestAnimationFrame(sample);});
  await change();await page.waitForTimeout(620);
  const samples=await page.evaluate(()=>{window.panelSampling=false;return window.panelSamples;});
  const drift=Math.max(...samples.map(sample=>Math.abs(sample.bottom-(initial.y+initial.height))));
  await writeFile(`${out}/${process.env.PANEL_LAYOUT_LABEL||'current'}-${width}-${reducedMotion}-${label}.json`,JSON.stringify({drift,samples},null,2));
  assert(drift<1.5,`The bottom action stays fixed while ${label}: drift=${drift}px`);
  assert(samples.every(sample=>Math.abs(sample.panelBottom-824)<1),'The card remains anchored to the viewport bottom');
 };
 await stationary('growing',()=>page.getByRole('button',{name:'Aumentar conteúdo',exact:true}).click());
 await stationary('shrinking',()=>page.getByRole('button',{name:'Diminuir conteúdo',exact:true}).click());
 await stationary('rapid-changes',async()=>{await page.getByRole('button',{name:'Aumentar conteúdo',exact:true}).click();await page.waitForTimeout(80);await page.getByRole('button',{name:'Diminuir conteúdo',exact:true}).click();await page.waitForTimeout(80);await page.getByRole('button',{name:'Conteúdo longo',exact:true}).click();});
 const before=await action.boundingBox();await panel.locator('.vel-step-scroll').evaluate(node=>{node.scrollTop=node.scrollHeight;});
 await page.getByRole('textbox',{name:'Último campo',exact:true}).waitFor();const last=await page.getByRole('textbox',{name:'Último campo',exact:true}).boundingBox();
 assert(last.y+last.height<before.y,'The scrollable content leaves space above the fixed action');assert.deepEqual(await action.boundingBox(),before);
 await action.click();assert.equal(await page.locator('body').getAttribute('data-action-clicked'),'true');
 await page.screenshot({path:`${out}/footer-${width}-${reducedMotion}.png`});
 assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.close();console.log(`PASS fixed footer ${width}/${reducedMotion}: growth, shrink, retargeted transitions, scroll reserve and action`);
}
// Exercise the same surface through real forms and delayed validation responses.
for(const width of process.env.PANEL_APP_WIDTH?[Number(process.env.PANEL_APP_WIDTH)]:[390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];let providerCalls=0;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==origin||url.pathname.startsWith('/models/'))return route.abort();
  if(url.pathname==='/api/coupons/validate'){
   const {code}=route.request().postDataJSON();await new Promise(resolve=>setTimeout(resolve,150));
   return route.fulfill({status:code==='DEMO10'?200:400,json:code==='DEMO10'?{valid:true,coupon:{code:'DEMO10',isActive:true},discount:1,amount:4}:{valid:false,reason:'not_found',message:'Confira o código e tente novamente.'}});
  }
  if(url.pathname.startsWith('/api/')){if(url.pathname.includes('enhance-text'))providerCalls++;return route.fulfill({json:{}});}return route.continue();
 });
 await page.addInitScript(()=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  const resume={personalInfo:{name:'Ana Silva',jobTitle:'Analista',email:'ana@example.invalid',phone:'11999999999',address:'',age:'',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],skills:[],languages:[],style:{template:'template-classic',color:'#002e9e',showQRCode:false}};
  const now=new Date().toISOString();localStorage.setItem('vel:conversations:v1',JSON.stringify([{id:'panel-layout',resume,paidResume:resume,paymentId:'fixture-paid',createdAt:now,updatedAt:now,flow:{phase:2,view:'cv',step:'contact',done:['name','role','bin','contact'],bin:'no',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:[]}}]));
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('button',{name:'Opções do currículo de Ana Silva',exact:true}).click();await page.getByRole('menuitem',{name:'Editar',exact:true}).click();
 const panel=page.locator('.vel-composer-glass');
 if(width>=1200){const navigation=page.locator('.vel-steps-navigation');await navigation.getByRole('button',{name:/^Dados pessoais/}).click();await navigation.getByRole('button',{name:/^Contato/}).click();}
 else await panel.getByRole('button',{name:/Contato/}).click();
 await page.getByText('Seus contatos',{exact:true}).waitFor();await page.waitForTimeout(650);
 const stationary=async(label,change)=>{
  await page.evaluate(()=>{
   window.actualPanelSamples=[];window.actualPanelSampling=true;
   const sample=()=>{const footer=document.querySelector('.vel-composer-glass .vel-step-scroll + div'),button=[...footer.querySelectorAll('button')].find(node=>node.getClientRects().length>0);window.actualPanelSamples.push(button.getBoundingClientRect().bottom);if(window.actualPanelSampling)requestAnimationFrame(sample);};sample();
  });
  await change();await page.waitForTimeout(750);
  const samples=await page.evaluate(()=>{window.actualPanelSampling=false;return window.actualPanelSamples;});
  const drift=Math.max(...samples.map(value=>Math.abs(value-samples[0])));await writeFile(`${out}/app-${width}-${label}.json`,JSON.stringify({drift,samples},null,2));
  assert(drift<1.5,`Real ${label}: action moved ${drift}px`);
 };
 await stationary('contact-grow',()=>page.getByRole('button',{name:'WhatsApp diferente?',exact:true}).click());
 await stationary('contact-shrink',()=>page.getByRole('button',{name:'Usar o mesmo telefone',exact:true}).click());
 await panel.locator('.vel-panel-handle').click();await page.waitForTimeout(550);
 await page.getByRole('button',{name:'Conversa',exact:true}).click();
 const message=page.getByRole('textbox',{name:'Mensagem para a Vel'});await message.fill('Quero cupom de desconto');await message.press('Enter');
 const coupon=page.getByRole('region',{name:'Cupom de desconto',exact:true});await coupon.waitFor();await page.waitForTimeout(650);
 await coupon.getByRole('textbox',{name:'Código do cupom',exact:true}).fill('ERRADO');
 await stationary('coupon-error',async()=>{await panel.getByRole('button',{name:'Validar cupom',exact:true}).click();await coupon.getByRole('alert').waitFor();});
 await stationary('coupon-clear',()=>coupon.getByRole('button',{name:'Limpar cupom',exact:true}).click());
 await coupon.getByRole('textbox',{name:'Código do cupom',exact:true}).fill('DEMO10');
 await stationary('coupon-success',async()=>{await panel.getByRole('button',{name:'Validar cupom',exact:true}).click();await coupon.getByRole('status').waitFor();});
 await stationary('long-card',()=>coupon.getByRole('button',{name:'Regras dos cupons',exact:true}).click());
 await stationary('short-card',()=>panel.getByRole('button',{name:'Entendi',exact:true}).click());
 await page.screenshot({path:`${out}/app-${width}.png`});assert.equal(providerCalls,0);assert.deepEqual(errors,[]);await page.close();
 console.log(`PASS real cards ${width}: conditional contact fields, async coupon error/success, clear and long/short card transitions`);
}
}finally{await browser.close();}
