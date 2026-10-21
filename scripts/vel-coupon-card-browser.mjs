import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5186';
const base={personalInfo:{name:'Ana Silva',jobTitle:'Analista',email:'ana@example.invalid',phone:'37999745723',address:'',age:'',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],skills:[],languages:[],style:{template:'template-modern',color:'#002e9e',showQRCode:false}};
fs.mkdirSync('artifacts/coupon-card',{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),reports=[];
try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[],requests=[],payments=[];let providerCalls=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/enhance-text')providerCalls++;
    if(path==='/api/coupons/validate'){
      const body=route.request().postDataJSON();requests.push(body);
      const rejections={
        USADO:{reason:'already_used',message:'Você já utilizou este cupom até o limite permitido para seu cadastro.'},
        INATIVO:{reason:'inactive',message:'Este cupom não está mais ativo.'},
        LIMITE:{reason:'limit_reached',message:'Este cupom atingiu o limite de usos da campanha.'},
        RESTRITO:{reason:'not_eligible',message:'Este cupom não está disponível para este currículo.'},
        ERRADO:{reason:'not_found',message:'Confira o código e tente novamente.'},
      };
      if(body.code==='FALHA')return route.fulfill({status:503,json:{}});
      await new Promise(resolve=>setTimeout(resolve,200));
      return route.fulfill({status:body.code==='DEMO10'?200:400,json:body.code==='DEMO10'?{valid:true,coupon:{code:'DEMO10',isActive:true},discount:1,amount:4}:{valid:false,...rejections[body.code]}});
    }
    if(path==='/api/create-pix-payment'){
      const body=route.request().postDataJSON();payments.push(body);
      return route.fulfill({json:{paymentId:`fixture-${payments.length}`,copyPasteCode:'PIX-SIMULADO-SEM-COBRANCA',amount:body.coupon==='DEMO10'?4:5}});
    }
    return route.fulfill({json:{}});
  });
  await page.addInitScript(resume=>{
    sessionStorage.setItem('vel:intent:ai-enabled','1');
    localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'chat',step:'bin',open:true,list:false,edit:false,dir:1,done:['name','role'],msgs:[],bin:null,period:{start:{m:1,y:2022},end:{m:10,y:2026},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
  },base);
  await page.goto(origin+'/?ui=vel');await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
  if(width===1440){
    await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();
    await page.getByRole('checkbox').click();
    await Promise.all([page.waitForRequest(r=>new URL(r.url()).pathname==='/api/create-pix-payment'),page.locator('.vel-composer-glass').getByRole('button',{name:/^Continuar(?:\s+Continuar)?$/}).click()]);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.pix?.amount===5);
  }
  await page.getByRole('button',{name:/^Conversa/}).click();await collapseComposer(page);
  const message=page.getByRole('textbox',{name:'Mensagem para a Vel'});await message.fill('Quero cupom de desconto');await message.press('Enter');
  const card=page.getByRole('region',{name:'Cupom de desconto',exact:true}),panel=page.locator('.vel-composer-glass');
  await card.waitFor({state:'visible'});
  const code=card.getByLabel('Código do cupom'),validate=panel.getByRole('button',{name:'Validar cupom',exact:true});
  const initialAction=width===1440?panel.getByRole('button',{name:'Continuar sem cupom',exact:true}):validate;
  await initialAction.waitFor({state:'visible'});assert.equal(await initialAction.isDisabled(),width!==1440);
  assert.equal(await initialAction.locator('svg').count(),0,'Action button has no decorative arrow');
  await code.fill('RASCUNHO');await card.getByRole('button',{name:'Regras dos cupons',exact:true}).click();
  const terms=page.getByRole('region',{name:'Regras dos cupons',exact:true});await terms.waitFor();
  assert((await terms.innerText()).includes('Um novo cadastro ou uma nova tentativa não renova esse limite.'));
  assert.equal(await panel.getByRole('button',{name:'Entendi',exact:true}).locator('svg').count(),0);
  await page.waitForTimeout(500);await panel.screenshot({path:`artifacts/coupon-card/terms-${width}.png`});
  await panel.getByRole('button',{name:'Entendi',exact:true}).click();await card.waitFor();assert.equal(await code.inputValue(),'RASCUNHO');assert.equal(requests.length,0);
  await code.fill('');
  await page.waitForTimeout(500);await panel.screenshot({path:`artifacts/coupon-card/empty-${width}.png`});
  for(const [value,title] of [['ERRADO','Cupom não encontrado'],['USADO','Limite de uso atingido'],['INATIVO','Cupom inativo'],['LIMITE','Limite de usos atingido'],['RESTRITO','Cupom indisponível'],['FALHA','Não foi possível validar']]){
    await code.fill(value);await validate.click();await card.getByRole('alert').waitFor();
    assert((await card.getByRole('alert').textContent()).includes(title));
    assert.notEqual(await validate.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(6, 118, 71)');
    if(value==='USADO'){await page.waitForTimeout(500);await panel.screenshot({path:`artifacts/coupon-card/already-used-${width}.png`});}
  }
  await code.fill('demo10');assert.equal(await code.inputValue(),'DEMO10');await validate.click();
  const validating=panel.getByRole('button',{name:'Validando…',exact:true});await validating.waitFor();assert(await validating.isDisabled());
  await card.getByRole('status').waitFor();
  await card.getByRole('status').filter({hasText:'Total R$ 4,00'}).waitFor();await page.waitForTimeout(500);
  await panel.locator('.vel-step-scroll').evaluate(el=>{el.scrollTop=0;});
  const done=panel.getByRole('button',{name:'Pronto',exact:true});assert.equal(await done.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(6, 118, 71)');assert.equal(await done.locator('svg').count(),0);
  await panel.screenshot({path:`artifacts/coupon-card/approved-${width}.png`});
  await card.getByRole('button',{name:'Regras dos cupons',exact:true}).click();await terms.waitFor();await panel.getByRole('button',{name:'Entendi',exact:true}).click();
  await card.getByRole('status').waitFor();await page.waitForTimeout(500);assert.equal(await code.inputValue(),'DEMO10');assert.equal(await done.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(6, 118, 71)');
  await done.click();
  if(width===390){await page.getByText('Você já trabalhou antes?',{exact:true}).waitFor();await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();}
  await page.locator('.vel-checkout-price').waitFor();assert.equal(await page.locator('.vel-checkout-price').textContent(),'R$ 4,00');
  assert.equal(await panel.getByPlaceholder('Cupom de desconto',{exact:true}).count(),0,'No duplicate coupon input at checkout');
  assert.equal(await panel.getByRole('button',{name:'Aplicar',exact:true}).count(),0);
  assert.equal(await panel.getByRole('button',{name:'Tenho um cupom',exact:true}).count(),0);
  await panel.getByRole('button',{name:'Alterar cupom',exact:true}).click();await card.waitFor();assert.equal(await code.inputValue(),'DEMO10');
  await panel.getByRole('button',{name:'Pronto',exact:true}).click();await page.locator('.vel-checkout-price').waitFor();assert.equal(await page.locator('.vel-checkout-price').textContent(),'R$ 4,00');
  assert.equal(await page.getByRole('checkbox').getAttribute('aria-checked'),width===1440?'true':'false','Reading coupon rules must not accept purchase terms');
  if(await page.getByRole('checkbox').getAttribute('aria-checked')!=='true')await page.getByRole('checkbox').click();
  assert.equal(await page.getByRole('checkbox').getAttribute('aria-checked'),'true');
  await page.waitForTimeout(350);
  try{await Promise.all([page.waitForRequest(r=>new URL(r.url()).pathname==='/api/create-pix-payment'),panel.getByRole('button',{name:/^Continuar(?:\s+Continuar)?$/}).click()]);}catch(error){console.log(JSON.stringify({width,errors,payments,draft:await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))),text:await panel.innerText()}));throw error;}
  assert.equal(payments.length,width===1440?2:1);assert.equal(payments.at(-1).coupon,'DEMO10');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.pix?.couponCode==='DEMO10');
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
  assert.equal(saved.pix.amount,4);assert.equal(saved.couponCode,'DEMO10');assert(!('appliedCoupon' in saved));
  assert.equal(providerCalls,0);assert.deepEqual(errors,[]);assert.equal(requests.length,7,'Rules navigation must not revalidate or consume the coupon');
  assert(requests.every(r=>r.resume.personalInfo.name===base.personalInfo.name&&r.email===base.personalInfo.email));
  reports.push({width,localCard:true,rejections:['not_found','already_used','inactive','limit_reached','not_eligible','validation_error'],approved:true,greenButton:true,noActionArrows:true,termsRoundTrip:true,consentPreserved:true,paymentDiscount:true,paymentCodeSent:true,paymentsSimulated:payments.length,providerCalls,errors});
  await page.close();
}fs.writeFileSync('artifacts/coupon-card/browser-report.json',JSON.stringify(reports,null,2));console.log(JSON.stringify(reports,null,2));}finally{await browser.close();}
