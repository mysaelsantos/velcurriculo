import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {emptyResume,FORM_STEPS} from '../features/vel/velModel.ts';
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-shared-dock';await mkdir(out,{recursive:true});
const resume=emptyResume();Object.assign(resume.personalInfo,{name:'Ana Silva',jobTitle:'Atendente',email:'ana@example.invalid'});
resume.experiences=[{id:'one',company:'Loja Central',jobTitle:'Atendente',location:'',startDate:'2020',endDate:'Atual',description:'Atendimento ao público.'}];
const now=new Date().toISOString(),flow={phase:2,view:'chat',step:'summary',done:FORM_STEPS,bin:'yes',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:Array.from({length:24},(_,i)=>({role:i%2?'user':'asst',text:`Mensagem ${i}: este histórico continua salvo ao navegar entre as telas. `.repeat(2)}))};
const fixture={id:'swipe-main',resume,paidResume:resume,paymentId:'fixture-paid',flow,createdAt:now,updatedAt:now};
const job={id:'00000000-0000-4000-8000-000000000001',title:'Atendente de loja',company:'Loja Exemplo',location:'São Paulo, SP',workMode:'Presencial',salary:'R$ 2.000',tags:['CLT'],status:'published',featured:false,applyUrl:'https://example.invalid/vaga',descriptionNeedsLoading:false,description:'Atendimento e organização da loja.'};
async function setup(width,reducedMotion='no-preference'){
 const page=await browser.newPage({viewport:{width,height:width===320?640:844},hasTouch:true,isMobile:true,reducedMotion}),errors=[];
 const requests=[];let providerCalls=0;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin||/\.(onnx|wasm)$/.test(url.pathname))return route.abort();
  if(url.pathname==='/api/jobs'){requests.push(Object.fromEntries(url.searchParams));return route.fulfill({contentType:'application/json',body:JSON.stringify({jobs:[job],total:1,page:1,hasMore:false,revision:'fixture'})});}
  if(url.pathname.startsWith('/api/jobs/'))return route.fulfill({contentType:'application/json',body:JSON.stringify({job,state:'open'})});
  if(url.pathname.startsWith('/api/')){if(url.pathname.includes('enhance-text'))providerCalls++;return route.fulfill({contentType:'application/json',body:'{}'});}
  return route.continue();
 });
 await page.addInitScript(thread=>{sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:conversations:v1',JSON.stringify([thread]));},fixture);
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:/Atendente · Ana Silva/}).click();
 const root=page.locator('[data-pager-ready="true"]'),tabs=page.getByRole('group',{name:'Visualização do currículo'});
 const idle=()=>page.waitForFunction(()=>{const root=document.querySelector('[data-pager-ready]');return root&&!root.dataset.swipePhase;});
 const current=async view=>{try{await page.waitForFunction(view=>document.querySelector('[data-active-view]')?.dataset.activeView===view,view);await idle();}catch(error){await page.screenshot({path:out+'/failure-'+width+'.png'});console.log(await page.evaluate(()=>({root:{...document.querySelector('[data-pager-ready]')?.dataset},flow:JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow,focus:document.activeElement?.outerHTML.slice(0,500)})));throw error;}};
 await current('chat');await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');
 const frame=page.locator('.vel-page-frame');await frame.locator('canvas').first().waitFor();
 assert.equal(await frame.getAttribute('data-page-count'),'1');
 const touch=await page.context().newCDPSession(page);
 let point;
 const down=async(x,y)=>{point={x,y};await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});};
 const move=async(dx,dy=0)=>{await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+dx,y:point.y+dy,id:1}]});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
 const up=async(cancel=false,wait=true)=>{await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});if(wait)await idle();};

 const dock=page.locator('[data-shared-dock]'),panel=dock.locator('.vel-composer-glass'),field=dock.locator('.vel-message-input');
 await page.evaluate(()=>{const dock=document.querySelector('[data-shared-dock]');window.sharedDockNodes={dock,panel:dock.querySelector('.vel-composer-glass'),bar:dock.querySelector('.vel-text-composer'),field:dock.querySelector('.vel-message-input'),mic:dock.querySelector('[aria-label="Ditar mensagem"]')};});
 const persistent=async()=>{
  assert.equal(await page.locator('.vel-composer-glass').count(),1,'Only one actual dock surface exists across the three screens');
  assert.equal(await dock.locator('.vel-message-input').count(),1,'There is only one editable composer input');
  assert(await page.evaluate(()=>{const {dock,panel,bar,field,mic}=window.sharedDockNodes;return dock===document.querySelector('[data-shared-dock]')&&panel===dock.querySelector('.vel-composer-glass')&&bar===dock.querySelector('.vel-text-composer')&&field===dock.querySelector('.vel-message-input')&&mic.isConnected;}),'Dock, bar, input and microphone retain their DOM identity');
 };
 const morph=async()=>{
  const values=await page.evaluate(()=>{const dock=document.querySelector('[data-shared-dock]'),chat=document.querySelector('[data-screen="chat"]'),bar=dock.querySelector('.vel-text-composer'),header=document.querySelector('.vel-header-actions');return {headerJobs:Number(getComputedStyle(header.querySelector('.vel-dock-jobs-controls')).opacity),headerResume:Number(getComputedStyle(header.querySelector('.vel-dock-resume-controls')).opacity),phase:document.querySelector('[data-pager-ready]').dataset.swipePhase,inline:bar.style.getPropertyValue('--vel-bar-position'),computed:getComputedStyle(bar).getPropertyValue('--vel-bar-position'),transition:getComputedStyle(bar).transition,progress:Math.max(0,Math.min(1,-new DOMMatrixReadOnly(getComputedStyle(chat).transform).m41/document.querySelector('[data-pager-ready]').clientWidth)),jobs:Number(getComputedStyle(bar.querySelector('.vel-dock-mode-stack>.vel-dock-jobs-controls')).opacity),resume:Number(getComputedStyle(bar.querySelector('.vel-dock-mode-stack>.vel-dock-resume-controls')).opacity),x:new DOMMatrixReadOnly(getComputedStyle(dock).transform).m41};});
  // Compositor transforms can be sampled one frame ahead of an interpolated
  // custom property. Dragged/idle values must still match pixel-for-pixel.
  const tolerance=values.phase==='settling'?.12:.035;
  assert(Math.abs(values.progress-values.jobs)<tolerance&&Math.abs(1-values.progress-values.resume)<tolerance,'Controls follow page progress without a second easing: '+JSON.stringify(values));
  assert(Math.abs(values.headerJobs-values.jobs)<.025&&Math.abs(values.headerResume-values.resume)<.025,'Header buttons share the dock transition: '+JSON.stringify(values));
  assert(Math.abs(values.x)<1,'The dock stays anchored, including a partially completed swipe');await persistent();
 };
 const header=page.locator('.vel-header-actions');
 await persistent();await field.fill('Mensagem que ainda não enviei');await field.evaluate(node=>node.blur());
 if(reducedMotion==='no-preference'){
  await tabs.getByRole('button',{name:'Vagas',exact:true}).click();await page.waitForTimeout(55);await morph();await current('jobs');await morph();
  await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await page.waitForTimeout(70);await morph();await current('cv');await morph();
 }
 await tabs.getByRole('button',{name:/Conversa/}).click();await current('chat');assert.equal(await field.inputValue(),'Mensagem que ainda não enviei');
 if(width<768){await down(width*.75,320);await move(-48);await morph();assert.equal(await root.getAttribute('data-active-view'),'chat');
 await page.screenshot({path:out+'/partial-'+width+'-'+reducedMotion+'.png'});await up();await current('chat');await morph();
 await down(width*.75,320);await move(-width*.55);await move(-20);await up();await current('chat');await morph();
 await down(width*.75,320);await move(-width*.55);await up(true);await current('chat');await morph();}
 await tabs.getByRole('button',{name:'Vagas',exact:true}).click();if(reducedMotion==='no-preference'){await page.waitForTimeout(55);await morph();}await current('jobs');await morph();
 assert.equal(await field.getAttribute('aria-label'),'Cargo ou empresa');assert.equal(await field.inputValue(),'');
 assert.equal(await header.getByRole('button',{name:'Salvos',exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Baixar currículo',exact:true}).count(),0,'Vagas exposes Salvos in the download slot');
 assert.equal(await page.locator('.vel-jobs-list-heading button').count(),0,'The old list action is removed');
 const heading=await page.getByRole('heading',{name:'Oportunidades',exact:true}).boundingBox();
 assert(Math.abs(heading.x+heading.width/2-width/2)<1,'Oportunidades is centered in the screen');
 assert.equal(await page.getByRole('heading',{name:'Oportunidades',exact:true}).evaluate(node=>getComputedStyle(node).fontSize),width<768?'22px':'24px');
 assert.equal(await page.getByRole('button',{name:'Etapas',exact:true}).count(),0,'The inactive actions are excluded from accessibility');
 await field.fill('atendente');await page.getByRole('button',{name:'Buscar vagas',exact:true}).click();await page.getByRole('button',{name:'Remover busca: atendente',exact:true}).waitFor();
 assert(requests.some(request=>request.q==='atendente'),'The shared input submits a job query, never a chat command');
 await page.getByRole('button',{name:'Salvar vaga: Atendente de loja',exact:true}).click();
 await header.getByRole('button',{name:'Salvos',exact:true}).click();
 assert.equal(await header.getByRole('button',{name:'Salvos',exact:true}).getAttribute('aria-pressed'),'true');
 await page.getByText('1 vaga salva',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Remover dos salvos: Atendente de loja',exact:true}).click();
 await page.getByText('0 vagas salvas',{exact:true}).waitFor();
 assert.equal(await page.locator('.vel-job-card').count(),0,'Removing the last saved job updates the filtered list');
 await header.getByRole('button',{name:'Salvos',exact:true}).click();
 await page.getByRole('button',{name:'Ver detalhes: Atendente de loja',exact:true}).waitFor();
 await page.getByRole('button',{name:/^Filtros de vagas/}).click();const filters=page.getByRole('dialog',{name:'Filtros de vagas'});await filters.waitFor();await persistent();
 await filters.getByRole('textbox',{name:'Cidade ou estado'}).fill('São Paulo');await filters.getByRole('button',{name:'Presencial',exact:true}).click();
 await filters.getByRole('button',{name:'Mostrar vagas',exact:true}).click();await filters.waitFor({state:'hidden'});await page.waitForTimeout(550);
 assert(requests.some(request=>request.location==='São Paulo'&&request.q==='atendente'),'Filters use the shared card and preserve the job query');
 await page.getByRole('button',{name:'Ver detalhes: Atendente de loja',exact:true}).click();await page.getByRole('region',{name:'Atendente de loja',exact:true}).waitFor();await persistent();
 await header.getByRole('button',{name:'Salvos',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-shared-dock] .vel-composer-glass')?.dataset.collapsed==='true');
 await page.getByText('0 vagas salvas',{exact:true}).waitFor();
 await header.getByRole('button',{name:'Salvos',exact:true}).click();
 await page.getByRole('button',{name:'Ver detalhes: Atendente de loja',exact:true}).waitFor();await page.waitForTimeout(550);
 await page.screenshot({path:out+'/jobs-'+width+'-'+reducedMotion+'.png'});
 await tabs.getByRole('button',{name:/Conversa/}).click();await current('chat');await persistent();assert.equal(await field.inputValue(),'Mensagem que ainda não enviei');
 assert.equal(await page.getByRole('button',{name:'Filtros de vagas',exact:true}).count(),0);
 assert.equal(await field.getAttribute('aria-label'),'Mensagem para a Vel');
 assert.equal(await header.getByRole('button',{name:'Baixar currículo',exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Salvos',exact:true}).count(),0,'Returning restores the download action');
 await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');await persistent();assert.equal(await field.inputValue(),'Mensagem que ainda não enviei');
 await page.getByRole('button',{name:width>=1200?'Anexos':'Etapas',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-shared-dock] .vel-composer-glass')?.dataset.collapsed==='false');
 // O cartão sobe com animação; sob carga 550 ms fixos podiam medir o puxador ainda em movimento.
 await page.waitForTimeout(550);
 await page.evaluate(()=>new Promise(resolve=>{const handle=document.querySelector('[data-shared-dock] .vel-panel-handle');let last=null,since=performance.now();const end=since+5000;const tick=()=>{const y=handle.getBoundingClientRect().y;if(y!==last){last=y;since=performance.now();}if(performance.now()-since>300||performance.now()>end)return resolve();requestAnimationFrame(tick);};tick();}));
 const handleBox=await panel.locator('.vel-panel-handle').boundingBox();
 await page.mouse.move(handleBox.x+handleBox.width/2,handleBox.y+10);await page.mouse.down();await page.mouse.move(handleBox.x+handleBox.width/2,handleBox.y+40);
 assert.equal(await panel.getAttribute('data-dragging'),'true');
 await tabs.getByRole('button',{name:'Vagas',exact:true}).evaluate(button=>button.click());await current('jobs');await page.mouse.up();
 assert.equal(await panel.getAttribute('data-dragging'),'false','Changing modes cancels the previous card pointer owner');
 assert.equal(await panel.getAttribute('data-collapsed'),'true','Releasing the old pointer cannot open the jobs card');
 await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');
 assert.equal(await panel.getAttribute('data-collapsed'),'false','The interrupted gesture cannot close the saved resume card');
 assert.equal(await panel.getAttribute('data-dragging'),'false');
 await tabs.getByRole('button',{name:'Vagas',exact:true}).click();await current('jobs');assert.equal(await panel.getAttribute('data-collapsed'),'true','The jobs mode starts collapsed without overwriting the resume card');
 await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');assert.equal(await panel.getAttribute('data-collapsed'),'false','Returning restores the expanded resume card');await persistent();
 await tabs.getByRole('button',{name:'Vagas',exact:true}).click();await current('jobs');await persistent();assert.equal(await field.inputValue(),'atendente');
 const savedFlow=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow);assert.equal(savedFlow.msgs.length,fixture.flow.msgs.length,'Search never enters the resume conversation history');
 // A late transcript from one mode cannot write into the other mode's draft.
 await page.evaluate(async()=>{
  const resource=performance.getEntriesByType('resource').filter(entry=>new URL(entry.name).pathname==='/services/voice/dictationSession.ts').at(-1)?.name;
  const {DictationSession}=await import(resource??'/services/voice/dictationSession.ts');
  DictationSession.prototype.start=async function(){window.oldDockDictation=this.options.callbacks;this.options.callbacks.onState('listening');};
  const cancel=DictationSession.prototype.cancel;
  DictationSession.prototype.cancel=function(){window.dockDictationCancelled=true;cancel.call(this);};
 });
 await page.getByRole('button',{name:'Ditar busca de vagas',exact:true}).click();await page.getByRole('button',{name:'Parar ditado',exact:true}).waitFor();
 await tabs.getByRole('button',{name:/Conversa/}).click();await current('chat');
 assert.equal(await page.evaluate(()=>window.dockDictationCancelled),true,'Changing mode cancels the previous recording');
 await page.evaluate(()=>window.oldDockDictation.onText({phrases:['Texto atrasado'],tentative:'',pending:0}));
 assert.equal(await field.inputValue(),'Mensagem que ainda não enviei','A late search transcript cannot overwrite the resume draft');
 await persistent();
 assert.equal(providerCalls,0);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.close();console.log('PASS shared dock '+width+'/'+reducedMotion+': same surface/input/mic, anchored progress/cancel, preserved drafts/cards, search/filters/details, late dictation isolation and correct routing');
}
try{if(process.env.SHARED_DOCK_WIDTH)await setup(Number(process.env.SHARED_DOCK_WIDTH));else{if(!process.env.SHARED_DOCK_REDUCED_ONLY){await setup(320);await setup(390);await setup(1440);}await setup(390,'reduce');}}finally{await browser.close();}
