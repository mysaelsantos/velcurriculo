import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.JOBS_TEST_ORIGIN||'http://127.0.0.1:3029';
const output='artifacts/vel-jobs-redesign';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const dockBlur=(page,selector='.vel-jobs-dock-blur')=>page.locator(selector).evaluate(band=>{
  const fill=band.nextElementSibling,panel=band.parentElement.querySelector(':scope > .vel-composer-glass');
  const b=band.getBoundingClientRect(),p=panel.getBoundingClientRect(),f=fill.getBoundingClientRect();
  return {height:b.height,overlap:Math.round(b.bottom-p.top),left:Math.round(p.left-b.left),right:Math.round(b.right-p.right),fillTop:Math.round(f.top-p.top),fillFilter:getComputedStyle(fill).backdropFilter,mask:getComputedStyle(fill).maskImage,filter:getComputedStyle(band.querySelector('.gradual-blur-inner').lastElementChild).backdropFilter,opacities:[...band.querySelector('.gradual-blur-inner').children].map(child=>Number(getComputedStyle(child).opacity)),fillOpacity:Number(getComputedStyle(fill).opacity)};
});
try{
  for(const width of process.env.JOBS_APP_ONLY?[]:[320,390,768,1440]){
    const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/scripts/vel-jobs-preview.html');
    await page.getByLabel('Estado da prévia').selectOption('ready');
    await page.locator('.vel-job-card').first().waitFor();
    assert.equal(await page.locator('.vel-job-card').count(),4);
    assert.equal(await page.getByText('Seu próximo passo.').count(),0);
    const collapsedBlur=await dockBlur(page);
    assert(collapsedBlur.opacities.every(opacity=>opacity===0)&&collapsedBlur.fillOpacity===0,'Collapsed search has no external blur');
    if(width===390){
      const sampleMotion=opening=>page.evaluate(async opening=>{
        const panel=document.querySelector('.vel-jobs-composer'),bar=panel.querySelector('.vel-jobs-search-bar'),card=panel.querySelector('.vel-jobs-filter-card'),input=bar.querySelector('textarea');
        const before=panel.getBoundingClientRect().height,samples=[],start=performance.now();
        panel.querySelector(opening?'.vel-jobs-filter-toggle':'.vel-panel-handle').click();
        while(performance.now()-start<600){await new Promise(requestAnimationFrame);samples.push({height:panel.getBoundingClientRect().height,bar:Number(getComputedStyle(bar).opacity),card:Number(getComputedStyle(card).opacity)});}
        return {before,samples,sameNodes:bar===panel.querySelector('.vel-jobs-search-bar')&&card===panel.querySelector('.vel-jobs-filter-card')&&input===panel.querySelector('textarea')};
      },opening);
      for(const opening of [true,false]){
        const motion=await sampleMotion(opening),last=motion.samples.at(-1),min=Math.min(motion.before,last.height),max=Math.max(motion.before,last.height);
        assert(motion.sameNodes,'Search and filters stay mounted throughout the transition');
        assert(motion.samples.some(sample=>sample.card>0&&sample.card<1&&sample.bar>0&&sample.bar<1),'Both contents crossfade during the morph');
        assert(motion.samples.every(sample=>sample.height>=min-1&&sample.height<=max+1),'Panel changes height without overshooting');
        assert.equal(last.card,opening?1:0);assert.equal(last.bar,opening?0:1);
      }
    }
    const search=page.getByRole('textbox',{name:'Cargo ou empresa'});
    await search.fill('designer');await search.press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('.vel-job-card').length===1);
    assert.match(await page.locator('.vel-job-card').innerText(),/Designer de produto/);
    await page.getByRole('button',{name:'Limpar tudo',exact:true}).click();
    await page.getByRole('button',{name:'Filtros de vagas',exact:true}).click();
    const filters=page.getByRole('dialog',{name:'Filtros de vagas'});
    await filters.waitFor();
    await filters.getByRole('button',{name:'Remoto',exact:true}).click();
    await filters.getByRole('button',{name:'Mostrar vagas',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.vel-job-card').length===1);
    assert.match(await page.locator('.vel-job-card').innerText(),/Designer de produto/);
    await page.getByRole('button',{name:'Limpar tudo',exact:true}).click();
    // The same gesture works with a mouse and pointer events on touch devices.
    await page.waitForFunction(()=>document.querySelector('.vel-jobs-composer').getBoundingClientRect().height===76);
    const handle=await page.getByRole('button',{name:'Expandir filtros',exact:true}).boundingBox();
    await page.mouse.move(handle.x+handle.width/2,handle.y+10);await page.mouse.down();
    await page.mouse.move(handle.x+handle.width/2,handle.y-150,{steps:10});
    assert(await page.locator('.vel-jobs-filter-card').evaluate(element=>Number(getComputedStyle(element).opacity)>0),'Filter content appears while dragging before release');
    await page.mouse.up();
    await filters.waitFor();
    const category=filters.getByRole('combobox',{name:'Área de atuação'});
    await category.fill('marketing');await category.press('Enter');
    await filters.getByRole('button',{name:'Mostrar vagas',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.vel-job-card').length===1);
    assert.match(await page.locator('.vel-job-card').innerText(),/Designer de produto/);
    await page.getByRole('button',{name:'Limpar tudo',exact:true}).click();
    await page.getByRole('button',{name:'Salvar vaga: Assistente administrativo',exact:true}).click();
    await page.getByRole('button',{name:'Salvos',exact:true}).click();
    assert.equal(await page.locator('.vel-job-card').count(),1);
    await page.getByRole('button',{name:'Abrir vaga: Assistente administrativo',exact:true}).click();
    const jobCard=page.getByRole('region',{name:'Assistente administrativo',exact:true});
    await jobCard.waitFor();
    assert.equal(await page.locator('.vel-job-overlay,.vel-job-dialog').count(),0,'Details use the composer card instead of a modal');
    assert.equal(await page.locator('.vel-jobs-filter-backdrop').count(),0,'Job cards do not block the rest of the app');
    assert.equal(await jobCard.locator('.vel-sticky-title>span').first().textContent(),'Assistente administrativo');
    assert.equal(await jobCard.getByText('Sobre a oportunidade',{exact:true}).count(),0);
    assert.equal(await page.locator('.vel-root[data-active-view]').evaluate(element=>element.inert),false,'The app remains available behind the card');
    await page.waitForTimeout(550);
    const jobScroll=jobCard.locator('.vel-step-scroll');
    await jobScroll.evaluate(element=>{element.scrollTop=180;});
    const titleBlur=jobCard.locator('.vel-title-scroll-blur');
    const scrollable=await jobScroll.evaluate(element=>element.scrollHeight>element.clientHeight+1);
    assert.equal(await titleBlur.evaluate(element=>getComputedStyle(element).opacity),scrollable?'1':'0','Title blur follows the shared card scroll state');
    assert.equal(await titleBlur.locator('.gradual-blur-inner>div').count(),5);
    await page.screenshot({path:`${output}/job-details-${width}.png`});
    await page.keyboard.press('Escape');
    await jobCard.waitFor({state:'hidden'});
    // Selecting the same job again reopens it; the bar can also restore the last card.
    await page.getByRole('button',{name:'Abrir vaga: Assistente administrativo',exact:true}).click();await jobCard.waitFor();
    await jobCard.locator('[data-close-job]').click();
    await page.waitForFunction(()=>document.querySelector('.vel-jobs-composer').getBoundingClientRect().height===76);
    await page.getByRole('button',{name:'Expandir vaga',exact:true}).click();await jobCard.waitFor();
    await jobCard.locator('[data-close-job]').click();
    await page.getByRole('button',{name:'Salvos',exact:true}).click();
    await page.waitForTimeout(350);
    await page.waitForFunction(()=>document.querySelector('.vel-jobs-composer').getBoundingClientRect().height===76);
    const geometry=await page.evaluate(()=>{
      const cards=[...document.querySelectorAll('.vel-job-card')].map(el=>el.getBoundingClientRect());
      const bar=document.querySelector('.vel-jobs-composer').getBoundingClientRect();
      return {overflow:document.documentElement.scrollWidth>innerWidth,cards:cards.map(({left,right,top,bottom})=>({left,right,top,bottom})),bar:{left:bar.left,right:bar.right,bottom:bar.bottom,height:bar.height}};
    });
    assert.equal(geometry.overflow,false);
    assert.equal(geometry.bar.height,76);
    assert(geometry.bar.left>=0&&geometry.bar.right<=width&&geometry.bar.bottom<=844);
    assert(geometry.cards.every(card=>card.left>=0&&card.right<=width));
    if(width<=390)assert(geometry.cards[1].bottom<geometry.bar.bottom-76,'Two complete cards fit above the search dock');
    await page.screenshot({path:`${output}/jobs-${width}.png`});
    await page.getByRole('button',{name:'Filtros de vagas',exact:true}).click();
    await page.waitForTimeout(550);
    const expandedBlur=await dockBlur(page);
    assert(expandedBlur.opacities.every(opacity=>opacity===1)&&expandedBlur.fillOpacity===1,'Expanded filters enable both blur layers');
    assert.equal(expandedBlur.height,96);assert.equal(expandedBlur.overlap,56);
    assert.equal(expandedBlur.fillTop,32);assert.equal(expandedBlur.filter,'blur(32px)');
    await page.screenshot({path:`${output}/filters-${width}.png`});
    await filters.locator('[data-close-filters]').click();
    await page.getByLabel('Estado da prévia').selectOption('empty');
    await page.getByText('Novas oportunidades estão a caminho.').waitFor();
    await page.getByLabel('Estado da prévia').selectOption('error');
    await page.getByRole('alert').getByText('As vagas não carregaram.').waitFor();
    assert.deepEqual(errors,[]);
    console.log(`PASS jobs ${width}px: search, filters, custom dropdown, swipe, saved, details, states and bounds`);
    await page.close();
  }
  // Verify the real app shell, API parameters and native touch gesture together.
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const requests=[],errors=[];let detailRequests=0;page.on('pageerror',error=>errors.push(error.message));
  const job={id:'00000000-0000-4000-8000-000000000001',title:'Analista de atendimento',company:'Conecta',location:'São Paulo, SP',workMode:'Híbrido',salary:'R$ 3.000',tags:['CLT'],status:'published',featured:false,applyUrl:'https://example.com/vaga',descriptionNeedsLoading:true,description:'Atendimento ao cliente e organização de processos.'};
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(origin).origin)return route.abort();
    if(url.pathname==='/api/jobs'){requests.push(Object.fromEntries(url.searchParams));return route.fulfill({contentType:'application/json',body:JSON.stringify({jobs:[job],total:1,page:1,pageSize:24,hasMore:false,revision:'test'})});}
    if(url.pathname===`/api/jobs/${job.id}`){
      detailRequests++;
      if(detailRequests===1)return route.fulfill({status:503,contentType:'application/json',body:'{}'});
      return route.fulfill({contentType:'application/json',body:JSON.stringify({job:{...job,descriptionNeedsLoading:false,description:('Atendimento ao cliente, organização de processos e colaboração com a equipe.\n\n').repeat(45)},state:'open'})});
    }
    if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
    if(url.pathname.startsWith('/models/'))return route.abort();return route.continue();
  });
  await page.addInitScript(()=>{
    const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
    const resume={personalInfo:{name:'Ana Teste',jobTitle:'Analista',email:'',phone:'',address:'',age:'23',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-classic',color:'#0078e8',showQRCode:false}};
    const now=new Date().toISOString();localStorage.setItem('vel:conversations:v1',JSON.stringify([{id:'jobs-app-fixture',resume,paidResume:resume,paymentId:'fixture-paid',createdAt:now,updatedAt:now,flow:{phase:2,view:'cv',step:'contact',open:false,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:1,y:2023},current:true},expIdx:0,eduIdx:0,rateShown:false}}]));
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:/Analista · Ana Teste/}).click();
  await page.getByRole('button',{name:'Vagas',exact:true}).click();
  await page.getByRole('button',{name:'Abrir vaga: Analista de atendimento',exact:true}).waitFor();
  const search=page.getByRole('textbox',{name:'Cargo ou empresa'});await search.fill('analista');
  await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname==='/api/jobs'&&new URL(response.url()).searchParams.get('q')==='analista'),search.press('Enter')]);
  const touch=await page.context().newCDPSession(page);
  const swipe=async(dy)=>{
    const box=await (dy<0?page.locator('.vel-jobs-search-bar'):page.getByRole('button',{name:'Recolher filtros',exact:true}).first()).boundingBox();
    const x=box.x+box.width/2,y=box.y+(dy<0?box.height/2:10);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=6;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+dy*i/6}]});
    if(dy<0){
      await page.screenshot({path:`${output}/app-touch-drag-held.png`});
      const held=await page.locator('.vel-jobs-composer').evaluate(panel=>({height:panel.getBoundingClientRect().height,card:Number(getComputedStyle(panel.querySelector('.vel-jobs-filter-card')).opacity),bar:Number(getComputedStyle(panel.querySelector('.vel-jobs-search-bar')).opacity)}));
      assert(held.card>.2&&held.bar<.5,`Filters must be visible while the finger is held on the text bar: ${JSON.stringify(held)}`);
      assert((await dockBlur(page)).fillOpacity>.2,'External blur follows the held text-bar gesture');
    }
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  await swipe(-160);
  const filters=page.getByRole('dialog',{name:'Filtros de vagas'});await filters.waitFor();
  await filters.getByRole('textbox',{name:'Cidade ou estado'}).fill('São Paulo');
  await filters.getByRole('button',{name:'Híbrido',exact:true}).click();
  await filters.getByRole('combobox',{name:'Área de atuação'}).fill('atendimento');
  await filters.getByRole('option',{name:'Atendimento ao Cliente',exact:true}).click();
  await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('location')==='São Paulo'),filters.getByRole('button',{name:'Mostrar vagas',exact:true}).click()]);
  assert.deepEqual(requests.at(-1),{q:'analista',location:'São Paulo',mode:'Híbrido',category:'Atendimento ao Cliente',page:'1'});
  await page.waitForFunction(()=>document.querySelector('.vel-jobs-composer').getBoundingClientRect().height===76);
  await page.screenshot({path:`${output}/app-mobile.png`});
  assert.equal(await page.getByRole('button',{name:'Ensino Fundamental',exact:true}).isVisible(),false,'Resume form content stays hidden on jobs');
  const barBounds=await page.locator('.vel-jobs-composer').boundingBox();
  assert(barBounds.x>=0&&barBounds.x+barBounds.width<=390,'App dock stays within the viewport');
  await page.getByRole('button',{name:/^Filtros de vagas/}).click();await filters.waitFor();
  await page.waitForTimeout(550);await page.screenshot({path:`${output}/app-filters-mobile.png`});
  const jobsBlur=await dockBlur(page);
  await swipe(140);await filters.waitFor({state:'hidden'});
  assert.equal(await page.locator('[data-active-view]').getAttribute('data-active-view'),'jobs');
  await page.getByRole('button',{name:/^Conversa/}).click();
  const resumePanel=page.locator('.vel-composer-glass:not(.vel-jobs-composer)');
  if(await resumePanel.getAttribute('data-collapsed')==='true')await resumePanel.locator('.vel-panel-handle').click();
  await page.waitForTimeout(550);
  assert.deepEqual(jobsBlur,await dockBlur(page,'.vel-dock-blur:not(.vel-jobs-dock-blur)'),'Jobs filters use the original resume dock blur configuration');
  if(await resumePanel.getAttribute('data-collapsed')==='false')await resumePanel.locator('.vel-panel-handle').click();
  await page.getByRole('textbox',{name:'Mensagem para a Vel'}).waitFor();
  await page.getByRole('button',{name:'Vagas',exact:true}).click();
  assert.equal(await page.getByRole('textbox',{name:'Cargo ou empresa'}).inputValue(),'analista');
  // Compare real held touch gestures on the text field, before touchEnd, in all three views.
  const heldByView={};
  for(const view of ['chat','cv','jobs']){
    await page.getByRole('button',{name:view==='chat'?/^Conversa/:view==='cv'?'Currículo':'Vagas',exact:view!=='chat'}).click();
    const panel=page.locator(view==='jobs'?'.vel-jobs-composer':'.vel-composer-glass:not(.vel-jobs-composer)');
    const toggle=()=>view==='jobs'?panel.locator('button.vel-panel-handle'):panel.locator('.vel-panel-handle');
    if(await panel.getAttribute('data-collapsed')==='true')await toggle().click();
    await page.waitForTimeout(550);const full=(await panel.boundingBox()).height;
    await toggle().click();await page.waitForTimeout(550);
    const collapsed=(await panel.boundingBox()).height,input=await panel.locator('textarea').boundingBox();
    const x=input.x+input.width/2,y=input.y+input.height/2;
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    const samples=[];
    for(const fraction of [.2,.5,.8]){
      const dy=-(full-collapsed)*fraction;
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+dy}]});
      await page.evaluate(()=>new Promise(requestAnimationFrame));
      const held=await panel.evaluate(panel=>{
        const content=panel.querySelector('.vel-step-scroll > div'),bar=panel.querySelector('.vel-text-composer'),band=panel.parentElement.querySelector('.vel-dock-blur');
        return {height:panel.getBoundingClientRect().height,content:Number(getComputedStyle(content).opacity),bar:Number(getComputedStyle(bar).opacity),blur:Number(getComputedStyle(band.querySelector('.gradual-blur-inner > div')).opacity),dragging:panel.dataset.dragging,transition:getComputedStyle(panel).transitionDuration};
      });
      assert(Math.abs(held.height-(collapsed-dy))<1,`${view}: height tracks the held finger`);
      assert.equal(held.dragging,'true');assert.equal(held.transition,'0s');
      assert(held.content>0&&held.blur>0,`${view}: content and blur appear before release`);
      samples.push({content:held.content,bar:held.bar,blur:held.blur});
      if(view==='jobs'&&fraction===.5)await page.screenshot({path:`${output}/app-touch-drag-held-jobs-50.png`});
    }
    heldByView[view]=samples;
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await page.waitForTimeout(550);
    assert.equal(await panel.getAttribute('data-collapsed'),'true','Cancelled gestures restore the collapsed bar');
  }
  for(const view of ['cv','jobs'])for(let i=0;i<3;i++)for(const property of ['content','bar','blur'])assert(Math.abs(heldByView[view][i][property]-heldByView.chat[i][property])<.01,`${view}: held ${property} matches conversation at step ${i}`);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:/^Filtros de vagas/}).click();await page.getByRole('dialog',{name:'Filtros de vagas'}).waitFor();
  await page.getByRole('dialog',{name:'Filtros de vagas'}).locator('[data-close-filters]').click();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.getByRole('button',{name:`Abrir vaga: ${job.title}`,exact:true}).click();
  const detailCard=page.getByRole('region',{name:job.title,exact:true});await detailCard.waitFor();
  await detailCard.getByRole('alert').waitFor();
  assert.equal(await detailCard.getByRole('link',{name:'Ver candidatura',exact:true}).count(),0,'Unconfirmed details do not expose an application link');
  await detailCard.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await detailCard.getByRole('link',{name:'Ver candidatura',exact:true}).waitFor();
  assert.equal(detailRequests,2);
  assert.equal(await detailCard.getByRole('link',{name:'Ver candidatura',exact:true}).getAttribute('href'),job.applyUrl);
  await page.waitForTimeout(550);
  const detailScroll=detailCard.locator('.vel-step-scroll');await detailScroll.evaluate(element=>{element.scrollTop=240;});
  const title=detailCard.locator('.vel-job-details .vel-sticky-title');
  assert.equal(await title.locator('>span').first().textContent(),job.title);
  assert.equal(await title.locator('.vel-title-scroll-blur').evaluate(element=>getComputedStyle(element).opacity),'1');
  const titleBox=await title.boundingBox(),scrollBox=await detailScroll.boundingBox();
  assert(Math.abs(titleBox.y-scrollBox.y-20)<1,'The job title stays in the same sticky header position as other cards');
  assert.equal(await page.locator('.vel-job-overlay,[aria-modal="true"]').count(),0);
  assert.equal(await page.locator('.vel-jobs-filter-backdrop').count(),0);
  await page.screenshot({path:`${output}/app-job-detail-scrolled.png`});
  const x=titleBox.x+titleBox.width/2,y=titleBox.y+12;
  const before=(await detailCard.boundingBox()).height;
  const titleTarget=await page.evaluate(({x,y})=>{const element=document.elementFromPoint(x,y);return {tag:element?.tagName,className:element?.className,title:!!element?.closest('.vel-sticky-title'),touch:element?getComputedStyle(element).touchAction:null};},{x,y});
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=6;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+180*i/6}]});
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  const titleHeld=await detailCard.evaluate(element=>({height:element.getBoundingClientRect().height,dragging:element.dataset.dragging}));
  await page.screenshot({path:`${output}/app-job-title-drag-held.png`});
  assert(titleHeld.height<before-150,`Dragging the job title collapses the card before release: ${JSON.stringify({before,titleBox,titleTarget,titleHeld})}`);
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await detailCard.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.vel-jobs-composer').getBoundingClientRect().height===76);
  assert.equal(await page.getByRole('textbox',{name:'Cargo ou empresa'}).inputValue(),'analista');
  const searchBox=await page.getByRole('textbox',{name:'Cargo ou empresa'}).boundingBox();
  const sx=searchBox.x+searchBox.width/2,sy=searchBox.y+searchBox.height/2;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:sx,y:sy}]});
  for(let i=1;i<=6;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:sx,y:sy-220*i/6}]});
  assert(await page.locator('.vel-jobs-detail-card').evaluate(element=>Number(getComputedStyle(element).opacity)>.2),'The last job card reappears during the text-bar drag');
  await page.screenshot({path:`${output}/app-job-detail-drag-held.png`});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await detailCard.waitFor();
  await detailCard.getByRole('button',{name:'Salvar',exact:true}).click();
  await detailCard.getByRole('button',{name:'Salva',exact:true}).waitFor();
  await detailCard.locator('[data-close-job]').click();
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS app integration: shared dock gestures, job detail retry, sticky title blur, native title collapse, text-bar reopen, saved state and application link');
}finally{await browser.close();}
