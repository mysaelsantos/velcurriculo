import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005',code='c'.repeat(32);
const browser=await chromium.launch({channel:'chrome',headless:true});
const resume={personalInfo:{name:'Ana Teste',jobTitle:'Assistente administrativa',email:'controlled@example.invalid'},summary:'Experiência em atendimento e organização de documentos.',experiences:[],education:[],skills:['Organização'],courses:[],languages:[],style:{template:'template-modern',color:'#002e9e'}};
fs.mkdirSync('../artifacts/workspace-tests',{recursive:true});
try{
 for(const viewport of [{width:390,height:844},{width:1440,height:900},{width:360,height:640}]){
  const page=await browser.newPage({viewport}),errors=[];let id='a'.repeat(64),variant='commercial',reads=0,status=200;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/continuar'){
    reads++;assert.equal(route.request().postDataJSON().codigo,code);
    const body={resume,etapas:{feitas:['style','summary'],bin:null},situacao:variant==='paid'?'pago':variant==='pix'?'pix_aberto':'aberto',downloadAuthorized:variant==='paid',...(variant==='commercial'?{commercial:{id,noticeVersion:1}}:{})};
    return route.fulfill({status,contentType:'application/json',body:JSON.stringify(status===200?body:{message:'Link expirado ou invalido.'})});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  const open=()=>page.goto(origin+'/?ui=vel#continuar='+code,{waitUntil:'networkidle'});
  const editName=async()=>{
   if(viewport.width<1200)await page.getByRole('button',{name:'Etapas',exact:true}).click();
   else{const group=page.getByRole('button',{name:'Dados pessoais',exact:true});if(await group.getAttribute('aria-expanded')!=='true')await group.click();}
   await page.getByRole('button',{name:/^(?:✓ |[0-9]+ )?Nome(?: |$)/}).click();
  };
  const settled=el=>el.evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await open();
  let welcome=page.getByRole('dialog',{name:'Oi, Ana! 👋'});await welcome.waitFor();
  assert(!page.url().includes(code),'The bearer is removed from browser history');
  await welcome.getByText('Equipe comercial',{exact:true}).waitFor();
  assert.match(await welcome.innerText(),/equipe comercial.*IA da Vel.*informações profissionais públicas/s);
  assert.equal(await page.getByText('Modo desenvolvedor',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.cookie.includes('vel_workspace')),false);
  assert(await page.locator('.vel-preview-viewport').count(),'Proposal appears behind welcome');
  await welcome.getByRole('button',{name:'Informações sobre este currículo'}).click();
  const info=page.getByRole('dialog',{name:'Sobre este currículo'});await info.waitFor();
  for(const text of ['Como este currículo foi preparado','Revise antes de usar','Você decide','Sobre o compartilhamento'])await info.getByText(text,{exact:true}).waitFor();
  assert.match(await info.innerText(),/informações profissionais que você disponibilizou publicamente/);
  assert.match(await info.innerText(),/não significa contratar o serviço/);
  assert.equal(await info.locator('input[type=checkbox]').count(),0,'Reading information is not forced purchase consent');
  const box=await info.boundingBox();assert(box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,'Information card fits viewport');
  await settled(info);
  await page.screenshot({path:'../artifacts/workspace-tests/commercial-info-'+viewport.width+'.png'});
  const legal=info.locator('details');assert.equal(await legal.getAttribute('open'),null,'Legal details do not overwhelm the initial card');
  await legal.locator('summary').click();
  for(const title of ['Dados públicos também têm proteção','Finalidade e legítimo interesse','Seus direitos'])await legal.getByText(title,{exact:true}).waitFor({state:'visible'});
  assert.match(await legal.innerText(),/Lei nº 13\.709\/2018/);
  assert.match(await legal.innerText(),/não autoriza qualquer uso comercial/);
  assert.match(await legal.innerText(),/nas hipóteses legais/);
  assert.match(await legal.innerText(),/não façamos novos contatos comerciais/);
  const law=legal.getByRole('link',{name:'Consultar a LGPD'});assert.equal(await law.getAttribute('href'),'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm');
  for(const label of ['Consultar a LGPD','Orientações da ANPD']){const link=legal.getByRole('link',{name:label});assert.equal(await link.getAttribute('target'),'_blank');assert.equal(await link.getAttribute('rel'),'noopener noreferrer');}
  await info.getByText('Marcos Mysael de Jesus Santos · Vel Currículos',{exact:true}).waitFor();
  await info.getByText('Para assuntos de privacidade, responda à equipe pelo mesmo canal em que você recebeu este link.',{exact:true}).waitFor();
  assert.doesNotMatch(await legal.innerText(),/sem CNPJ|não temos empresa|empresa registrada|CNPJ:/i);
  const expanded=await info.boundingBox();assert(expanded.y>=0&&expanded.y+expanded.height<=viewport.height+1,'Expanded legal information stays within the viewport');
  assert(await info.locator('[data-commercial-info-body]').evaluate(node=>node.scrollHeight>=node.clientHeight));
  const backBox=await info.getByRole('button',{name:'Voltar ao currículo'}).boundingBox();assert(backBox&&backBox.y>=0&&backBox.y+backBox.height<=viewport.height,'Return action stays visible while legal details expand');
  await info.getByRole('button',{name:'Voltar ao currículo'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:'../artifacts/workspace-tests/commercial-legal-'+viewport.width+'.png'});
  await info.getByRole('button',{name:'Voltar ao currículo'}).click();await welcome.waitFor();
  await settled(welcome);
  await page.screenshot({path:'../artifacts/workspace-tests/commercial-welcome-'+viewport.width+'.png'});
  await welcome.getByRole('button',{name:'Revisar e editar'}).click();await welcome.waitFor({state:'hidden'});
  assert.equal(await page.getByRole('textbox',{name:'Mensagem para a Vel'}).isVisible(),true,'Editor opens for the client');
  // A real edit through the regular form, then reopening the same shared snapshot.
  await editName();
  const name=page.getByPlaceholder('Ex.: maria da silva');await name.waitFor();await name.fill('Ana Revisada');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null')?.resume.personalInfo.name==='Ana Revisada');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).commercial.id),id);
  const editedReads=reads;await open();
  const resumed=page.getByRole('dialog',{name:'Oi, Ana! 👋'}); // Greeting uses first name; full name is checked in the stored offer below.
  await resumed.waitFor();assert.equal(reads,editedReads+1);
  await resumed.getByRole('button',{name:'Revisar e editar'}).click();
  await editName();assert.equal(await name.inputValue(),'Ana Revisada','Same link preserves local edits');
  assert.equal(reads,editedReads+1,'Editing adds no remote verification requests');
  // A different proposal must not inherit data or edits from another link.
  id='b'.repeat(64);await open();await page.getByRole('dialog',{name:'Oi, Ana! 👋'}).getByRole('button',{name:'Revisar e editar'}).click();
  await editName();assert.equal(await name.inputValue(),'Ana Teste');
  // Existing WhatsApp payment copy and actions remain separate from commercial metadata.
  for(const next of ['paid','pix']){
   variant=next;await open();const wa=page.getByRole('dialog',{name:'Oi, Ana! 👋'});await wa.waitFor();await wa.getByText('via WhatsApp',{exact:true}).waitFor();
   await wa.getByText(next==='paid'?'✅ Já está pago.':'Pix em aberto no WhatsApp.',{exact:true}).waitFor();assert.equal(await wa.getByRole('button',{name:'Informações sobre este currículo'}).count(),0);
  }
  status=503;await open();await page.getByText('Nãofoipossívelabrirocurrículoagora.Tenteabrirolinknovamenteeminstantes.',{exact:true}).waitFor({state:'visible'});
  status=404;await open();await page.getByText('Esselinkparaocurrículovenceuoujánãovalemais.Peçaumnovoaquemenviou,oucomeceporaquimesmo.',{exact:true}).waitFor({state:'visible'});
  assert.equal(errors.length,0,errors.join('\n'));await page.close();
 }
 console.log('PASS commercial welcome and source-information card on mobile/desktop/small viewport; proposal preview; review/edit without login; local edits survive reopening; different links stay separate; no polling on edit; developer privilege absent; WhatsApp paid/Pix preserved; expired link rejected');
}finally{await browser.close();}
