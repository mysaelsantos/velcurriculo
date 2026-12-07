import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {emptyResume,FORM_STEPS} from '../features/vel/velModel.ts';
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-preview-zoom';await mkdir(out,{recursive:true});
async function run(width,{multiple=false,reducedMotion='no-preference'}={}){
 const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:width<768,reducedMotion}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin||url.pathname.startsWith('/models/'))return route.abort();
  if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});return route.continue();
 });
 const resume=emptyResume();Object.assign(resume.personalInfo,{name:'Ana Silva',jobTitle:'Atendente',email:'ana@example.invalid'});resume.style.template='template-classic';
 resume.summary='Experiência em atendimento e organização de processos.';
 if(multiple)resume.experiences=Array.from({length:6},(_,i)=>({id:'exp-'+i,company:'Empresa '+i,jobTitle:'Assistente administrativo',location:'São Paulo',startDate:'2020',endDate:'2024',description:'Atendimento e organização de processos. '.repeat(32)}));
 const now=new Date().toISOString(),thread={id:'zoom-test',resume,paidResume:resume,paymentId:'fixture-paid',createdAt:now,updatedAt:now,flow:{phase:2,view:'cv',step:'summary',done:FORM_STEPS,bin:'yes',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:[]}};
 await page.addInitScript(thread=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:conversations:v1',JSON.stringify([thread]));
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
 },thread);
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:/Atendente · Ana Silva/}).click();
 await page.getByRole('button',{name:'Currículo',exact:true}).click();
 const frame=page.locator('.vel-page-frame'),host=frame.locator('.vel-preview-render');
 try{await frame.locator('canvas').first().waitFor({timeout:10000});}
 catch(error){await page.screenshot({path:`${out}/setup-failure-${width}.png`});console.log(await page.evaluate(()=>({errors:[],root:{...document.querySelector('[data-active-view]')?.dataset},boxes:['.vel-preview-viewport','.vel-preview-layout','.vel-preview-sheet-slot','.vel-page-frame','.vel-preview-render','canvas'].map(selector=>{const e=document.querySelector(selector);return {selector,rect:e?.getBoundingClientRect().toJSON(),style:e&&{width:getComputedStyle(e).width,height:getComputedStyle(e).height,clip:getComputedStyle(e).clipPath,visibility:getComputedStyle(e).visibility,transform:getComputedStyle(e).transform}};})})));throw error;}
 await page.waitForFunction(()=>document.querySelector('[data-active-view]')?.dataset.activeView==='cv'&&!document.querySelector('[data-pager-ready]')?.dataset.swipePhase);
 await page.waitForTimeout(200);
 const initial=await frame.boundingBox();let expectedPage=await frame.getAttribute('data-page');
 await page.evaluate(()=>{const frame=document.querySelector('.vel-page-frame');window.zoomNodes={frame,host:frame.querySelector('.vel-preview-render'),canvas:frame.querySelector('canvas')};});
 const touch=await page.context().newCDPSession(page);
 const dispatch=(type,points=[])=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y,id])=>({x,y,id}))});
 const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const matrix=()=>host.evaluate(element=>{const m=new DOMMatrixReadOnly(getComputedStyle(element).transform);return {scale:m.a,x:m.m41,y:m.m42};});
 const bounds=async()=>{const m=await matrix(),box=await frame.boundingBox();assert(m.x<=1&&m.y<=1&&m.x>=-box.width*(m.scale-1)-1&&m.y>=-box.height*(m.scale-1)-1,'Panning cannot expose empty space: '+JSON.stringify({m,box}));return m;};
 const fixed=async()=>{
  const box=await frame.boundingBox();for(const key of ['x','y','width','height'])assert(Math.abs(box[key]-initial[key])<1,'The preview block keeps its '+key);
  assert(await page.evaluate(()=>{const n=window.zoomNodes;return n.frame===document.querySelector('.vel-page-frame')&&n.host===n.frame.querySelector('.vel-preview-render')&&n.canvas===n.frame.querySelector('canvas');}),'Zoom preserves the same frame, content and canvas');
  assert.equal(await page.locator('[data-active-view]').getAttribute('data-active-view'),'cv');assert.equal(await frame.getAttribute('data-page'),expectedPage);
  assert.equal(await page.locator('[data-swipe-drawer]').getAttribute('aria-hidden'),'true');
  assert.equal(await page.evaluate(()=>visualViewport.scale),1,'Only the sheet zooms, never the browser');
  assert.equal(await frame.getByText('Versão limpa disponível',{exact:true}).count(),0,'Pinching never starts a long-press shield');
 };
 const pinch=async(from,to,{oneLeft=false}={})=>{
  const b=await frame.boundingBox(),cx=b.x+b.width*.5,cy=b.y+b.height*.4;
  const a=[cx-b.width*from/2,cy,1],z=[cx+b.width*from/2,cy,2];
  await dispatch('touchStart',[a]);await dispatch('touchStart',[a,z]);
  for(let i=1;i<=5;i++){const span=from+(to-from)*i/5;await dispatch('touchMove',[[cx-b.width*span/2,cy,1],[cx+b.width*span/2,cy,2]]);}
  await flush();const held=await matrix();await bounds();await fixed();
  if(oneLeft){
   // Chrome's default CDP input path lists the released point for a partial end.
   const before=await matrix(),p=[cx-b.width*to/2,cy,1];await dispatch('touchEnd',[[cx+b.width*to/2,cy,2]]);await flush();assert.deepEqual(await matrix(),before,'Lifting one finger does not jump');
   await dispatch('touchMove',[[p[0]+24,p[1]+20,1]]);await flush();const moved=await matrix();assert(moved.x>before.x+20&&moved.y>before.y+16,'The remaining finger continues panning: '+JSON.stringify({before,moved,flags:await frame.evaluate(node=>({...node.dataset}))}));
  }
  await dispatch('touchEnd');await flush();return held;
 };
 const doubled=await pinch(.3,.6,{oneLeft:true});assert(Math.abs(doubled.scale-2)<.02);
 assert(Math.abs(doubled.x+initial.width*.5)<1&&Math.abs(doubled.y+initial.height*.4)<1,'Pinch keeps its focal point under the fingers');
 const pan=async(dx,dy,{edge=false,cancel=false}={})=>{
  const b=await frame.boundingBox(),x=edge?b.x+5:b.x+b.width*.5,y=b.y+b.height*.65;
  await dispatch('touchStart',[[x,y,1]]);await dispatch('touchMove',[[x+dx,y+dy,1]]);await flush();const held=await bounds();await fixed();
  await dispatch(cancel?'touchCancel':'touchEnd');await flush();assert.deepEqual(await matrix(),held,'Releasing/cancelling leaves the inspected position stable');return held;
 };
 const p=await matrix(),moved=await pan(30,25);assert(Math.abs(moved.x-p.x-30)<1&&Math.abs(moved.y-p.y-25)<1,'One-finger drag moves the zoom directly');
 await pan(40,0,{edge:true,cancel:true});
 if(width===390){
  const b=await frame.boundingBox(),x=b.x+b.width*.5,y=b.y+b.height*.5,before=await matrix();
  const points=[[x-30,y,1],[x+30,y,2],[x,y+40,3]];
  await dispatch('touchStart',[points[0]]);await dispatch('touchStart',points.slice(0,2));await dispatch('touchStart',points);
  await dispatch('touchMove',points.map(([x,y,id])=>[x+15,y+10,id]));await flush();assert.deepEqual(await matrix(),before,'A third finger interrupts zoom');
  await dispatch('touchEnd',[[x+15,y+50,3]]);await dispatch('touchMove',[[x-10,y+15,1],[x+50,y+15,2]]);await flush();assert.deepEqual(await matrix(),before,'The interrupted sequence stays cancelled until all fingers lift');
  await dispatch('touchEnd');await flush();
 }
 await page.screenshot({path:`${out}/zoom-${width}-${multiple}-${reducedMotion}.png`});
 assert(Math.abs((await pinch(.12,.9)).scale-4)<.01,'Zoom is capped at 4×');
 const topLeft=await pan(2000,2000);assert(Math.abs(topLeft.x)<1&&Math.abs(topLeft.y)<1);
 const bottomRight=await pan(-2000,-2000);assert(Math.abs(bottomRight.x+initial.width*3)<1&&Math.abs(bottomRight.y+initial.height*3)<1);
 assert(Math.abs((await pinch(.7,.025)).scale-1)<.01,'Pinching inward restores the fitted sheet');
 assert.deepEqual(await matrix(),{scale:1,x:0,y:0});assert.equal(await page.getByRole('button',{name:'Restaurar zoom',exact:true}).count(),0);
 const fitted=()=>page.waitForFunction(()=>{const frame=document.querySelector('.vel-page-frame');return frame?.dataset.previewZoom==='1'&&!frame.dataset.previewGesture;});
 await pinch(.3,.6);await page.getByRole('button',{name:'Restaurar zoom',exact:true}).click();
 if(reducedMotion==='no-preference'){
  await page.waitForTimeout(65);const returning=await bounds();assert(returning.scale>1&&returning.scale<1.95,'Ajustar animates through intermediate zoom levels');await fixed();
  await page.screenshot({path:`${out}/adjusting-${width}-${multiple}.png`});
 }else{await flush();assert.deepEqual(await matrix(),{scale:1,x:0,y:0},'Reduced motion fits immediately');}
 await fitted();assert.deepEqual(await matrix(),{scale:1,x:0,y:0});
 if(width===390&&reducedMotion==='no-preference'){
  await pinch(.3,.6);await page.getByRole('button',{name:'Restaurar zoom',exact:true}).click();await page.waitForTimeout(45);
  const b=await frame.boundingBox(),x=b.x+b.width*.5,y=b.y+b.height*.6;
  await dispatch('touchStart',[[x,y,1]]);await flush();const grabbed=await matrix();
  await dispatch('touchMove',[[x-12,y-10,1]]);await flush();const moved=await matrix();
  assert(Math.abs(moved.x-grabbed.x+12)<1&&Math.abs(moved.y-grabbed.y+10)<1,'A new drag takes over the animated position without jumping');
  await dispatch('touchEnd');await page.waitForTimeout(320);assert.deepEqual(await matrix(),moved,'The cancelled return cannot overwrite the new gesture');
  await page.getByRole('button',{name:'Restaurar zoom',exact:true}).click();await fitted();
 }
 if(multiple){
  assert(Number(await frame.getAttribute('data-page-count'))>1);await pinch(.3,.6);await page.getByRole('button',{name:'Restaurar zoom',exact:true}).click();await page.waitForTimeout(30);await page.getByRole('button',{name:'Página 2',exact:true}).click();await flush();assert.equal(await frame.getAttribute('data-page'),'2');expectedPage='2';assert.deepEqual(await matrix(),{scale:1,x:0,y:0},'Pagination cancels the animation and fits the next page');
 }else{
  // Normal editing remains available after fitting the sheet again.
  const b=await frame.boundingBox();await page.touchscreen.tap(b.x+b.width*100/794,b.y+b.height*55/1123);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.step==='name'&&JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.open);
  await page.locator('.vel-panel-handle').click();await page.waitForTimeout(550);
 }
 if(width===1440){
  const b=await frame.boundingBox();await page.mouse.move(b.x+b.width*.5,b.y+b.height*.5);await page.keyboard.down('Control');await page.mouse.wheel(0,-70);await page.keyboard.up('Control');await flush();assert((await matrix()).scale>1.9);
  const before=await matrix();await page.mouse.down();await page.mouse.move(b.x+b.width*.5+25,b.y+b.height*.5+20);await flush();await page.mouse.up();const after=await matrix();assert(Math.abs(after.x-before.x-25)<1&&Math.abs(after.y-before.y-20)<1,'Mouse dragging also pans');
 }
 await pinch(.3,.6);await page.setViewportSize({width:844,height:390});await page.waitForFunction(()=>document.querySelector('.vel-page-frame')?.dataset.previewZoom==='1');
 assert.deepEqual(await matrix(),{scale:1,x:0,y:0},'Orientation changes fit the new viewport');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
 await page.close();console.log(`PASS zoom ${width}/${multiple?'multiple':'single'}/${reducedMotion}: fixed block, anchored pinch, pan/limits, one-finger continuation, cancellation, controls, edit and resize`);
}
try{if(process.env.ZOOM_TEST_WIDTH)await run(Number(process.env.ZOOM_TEST_WIDTH));else{await run(320);await run(390);await run(1440);await run(390,{multiple:true});await run(390,{reducedMotion:'reduce'});}}finally{await browser.close();}
