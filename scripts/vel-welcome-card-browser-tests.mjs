/** Painel compartilhado: recolher preserva as boas-vindas, outra etapa as encerra. */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3001';
const output=new URL('../../artifacts/welcome-cards/',import.meta.url);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const resume={personalInfo:{name:'Ana Teste',jobTitle:'Assistente administrativa',email:'controlled@example.invalid'},summary:'Experiência em atendimento e organização.',experiences:[],education:[],skills:['Organização'],courses:[],languages:[],style:{template:'template-modern',color:'#002e9e'}};
try{
 for(const viewport of [{width:390,height:844},{width:320,height:568},{width:1440,height:900}].filter(item=>!process.env.WELCOME_TEST_WIDTH||item.width===Number(process.env.WELCOME_TEST_WIDTH))){
  const page=await browser.newPage({viewport,hasTouch:true}),errors=[];
  const touch=await page.context().newCDPSession(page);
  let variant='commercial';
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/continuar')return route.fulfill({contentType:'application/json',body:JSON.stringify({resume,etapas:{feitas:['style','summary'],bin:null},situacao:variant==='paid'?'pago':variant==='pix'?'pix_aberto':'aberto',downloadAuthorized:variant==='paid',...(variant==='commercial'?{commercial:{id:'a'.repeat(64),noticeVersion:1}}:{})})});
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  const panel=page.locator('.vel-composer-glass'),handle=page.locator('.vel-panel-handle');
  const welcome=page.getByRole('dialog',{name:'Oi, Ana! 👋'});
  const settle=()=>page.evaluate(async()=>{
   await document.fonts.ready;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   await Promise.all(document.querySelector('.vel-root').getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{})));
  });
  const drag=async(locator,delta)=>{
   const box=await locator.boundingBox(),x=box.x+box.width/2,y=box.y+Math.min(box.height/2,16);
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=6;i++){
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+delta*i/6}]});
    await page.waitForTimeout(25);
   }
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await settle();
  };
  const load=async()=>{
   await page.goto(origin+'/?ui=vel#continuar='+'c'.repeat(32),{waitUntil:'networkidle'});
   await welcome.waitFor();await settle();
   assert.equal(await welcome.evaluate(node=>node.contains(document.activeElement)),true);
   assert.equal(await panel.getAttribute('data-collapsed'),'false');
   assert.equal(await welcome.locator('.vel-panel-handle').count(),1,'Welcome is inside the actual draggable panel');
  };
  const collapse=async()=>{
   await drag(handle,140);assert.equal(await panel.getAttribute('data-collapsed'),'true');
   assert.equal(await welcome.count(),0,'Collapsed welcome is not exposed as an open dialog');
   assert.equal(await page.getByRole('button',{name:'Revisar e editar',exact:true}).count(),0,'Collapsed actions are inaccessible');
  };
  const reopen=async()=>{
   await drag(page.locator('.vel-text-composer'),-160);
   assert.equal(await panel.getAttribute('data-collapsed'),'false');
  };
  const editName=async()=>{
   if(viewport.width<1200)await page.getByRole('button',{name:'Etapas',exact:true}).click();
   else{const group=page.getByRole('button',{name:'Dados pessoais',exact:true});if(await group.getAttribute('aria-expanded')!=='true')await group.click();}
   await page.getByRole('button',{name:/^(?:✓ |[0-9]+ )?Nome(?: |$)/}).click();
   await page.getByPlaceholder('Ex.: maria da silva').waitFor();
  };
  for(variant of ['commercial','whatsapp','paid','pix'].filter(item=>!process.env.WELCOME_TEST_VARIANT||item===process.env.WELCOME_TEST_VARIANT)){
   await load();
   if(viewport.width===390&&variant==='commercial'){
    const box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+10;
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+90}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await settle();
    assert.equal(await panel.getAttribute('data-collapsed'),'false','Cancelled drag leaves welcome open');
   }
   const buttons=welcome.getByRole('button');
   for(const button of await buttons.all()){
    const box=await button.boundingBox();assert(box.y>=0&&box.y+box.height<=viewport.height,'Welcome footer stays visible');
   }
   if(viewport.width===320){
    const scroll=page.locator('.vel-step-scroll');
    await scroll.evaluate(node=>{node.scrollTop=node.scrollHeight;});
    await settle();
    const state=await scroll.evaluate(node=>({top:node.scrollTop,max:node.scrollHeight-node.clientHeight}));
    if(state.max>0)assert(state.top>0,'Tall welcome scrolls inside its panel');
    assert.equal(await buttons.first().isVisible(),true);
   }
   await page.screenshot({path:fileURLToPath(new URL(`${variant}-${viewport.width}.png`,output))});
   await collapse();await reopen();await welcome.waitFor();
   // A title drag uses the same path as the handle, and still only collapses.
   await drag(welcome.locator('.vel-sticky-title'),130);await reopen();await welcome.waitFor();
   if(variant==='commercial'){
    await welcome.getByRole('button',{name:'Informações sobre este currículo'}).click();
    const info=page.getByRole('dialog',{name:'Sobre este currículo'});await info.waitFor();
    await page.keyboard.press('Escape');await info.waitFor({state:'hidden'});
    assert.equal(await page.locator('[data-commercial-information]').evaluate(node=>node===document.activeElement),true);
   }
   await buttons.first().click();await settle();assert.equal(await welcome.count(),0,'Primary action retires welcome');
   if(await panel.getAttribute('data-collapsed')==='false')await drag(handle,130);
   await reopen();assert.equal(await welcome.count(),0,'Retired welcome does not return on drag');
   await drag(handle,130);
   console.log(`PASS ${variant} ${viewport.width}: native collapse/reopen, title drag, fixed actions and retirement`);
   if(viewport.width===390&&variant!=='commercial'){
    await load();await welcome.getByRole('button').last().click();await settle();
    if(await panel.getAttribute('data-collapsed')==='false')await drag(handle,130);
    await reopen();assert.equal(await welcome.count(),0,'Secondary WhatsApp action also retires welcome');
   }
  }
  if(viewport.width===390){
   variant='commercial';await load();await collapse();
   const message=page.getByRole('textbox',{name:'Mensagem para a Vel'});
   await message.fill('Meu nome é Ana Atualizada');await message.press('Enter');
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null')?.resume.personalInfo.name==='Ana Atualizada');
   await reopen();await welcome.waitFor();
   await welcome.getByRole('button',{name:'Revisar e editar'}).click();await settle();
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null')?.resume.personalInfo.name==='Ana Atualizada');
   console.log('PASS collapsed welcome preserves conversation edits when review starts');
  }
  variant='commercial';await load();await collapse();await editName();
  const name=page.getByPlaceholder('Ex.: maria da silva');await name.fill('Ana Revisada Pelo Card');
  await drag(handle,130);await reopen();assert.equal(await welcome.count(),0,'Another card retires welcome');
  assert.equal(await name.inputValue(),'Ana Revisada Pelo Card','Reopening preserves editing data');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null')?.resume.personalInfo.name==='Ana Revisada Pelo Card');
  // Opening an edit directly from the preview must work before accepting the welcome.
  if(viewport.width===390){
   await load();await collapse();
   const sheet=await page.locator('.vel-page-frame > div > .flex > div').boundingBox();
   await page.mouse.click(sheet.x+sheet.width*.25,sheet.y+sheet.height*.038);
   await name.waitFor();assert.equal(await welcome.count(),0,'Preview edit retires welcome');
   await drag(handle,130);await reopen();assert.equal(await welcome.count(),0);
  }
  assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close();}
