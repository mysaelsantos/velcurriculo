import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {emptyResume,FORM_STEPS} from '../features/vel/velModel.ts';
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-navigation';await mkdir(out,{recursive:true});
const resume=emptyResume();Object.assign(resume.personalInfo,{name:'Ana Silva',jobTitle:'Atendente',email:'ana@example.invalid'});
resume.experiences=[{id:'one',company:'Loja Central',jobTitle:'Atendente',location:'',startDate:'2020',endDate:'Atual',description:'Atendimento ao público.'}];
const now=new Date().toISOString(),flow={phase:2,view:'chat',step:'summary',done:FORM_STEPS,bin:'yes',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:Array.from({length:24},(_,i)=>({role:i%2?'user':'asst',text:`Mensagem ${i}: este histórico continua salvo ao navegar entre as telas. `.repeat(2)}))};
const fixture={id:'swipe-main',resume,paidResume:resume,paymentId:'fixture-paid',flow,createdAt:now,updatedAt:now};
async function setup(width,reducedMotion='no-preference'){
 const page=await browser.newPage({viewport:{width,height:width===320?640:844},hasTouch:true,isMobile:true,reducedMotion}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin||/\.(onnx|wasm)$/.test(url.pathname))return route.abort();
  if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(url.pathname==='/api/jobs'?{jobs:[],total:0,page:1,hasMore:false,revision:'fixture'}:{})});
  return route.continue();
 });
 await page.addInitScript(thread=>{sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:conversations:v1',JSON.stringify([thread]));},fixture);
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 try{await page.getByRole('button',{name:'Menu',exact:true}).click();}
 catch(error){await page.screenshot({path:`${out}/setup-failure-${width}-${reducedMotion}.png`});console.log({width,reducedMotion,errors,body:(await page.locator('body').innerText()).slice(0,2000)});throw error;}
 await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:/Atendente · Ana Silva/}).click();
 const root=page.locator('[data-pager-ready="true"]'),tabs=page.getByRole('group',{name:'Visualização do currículo'});
 const idle=()=>page.waitForFunction(()=>{const root=document.querySelector('[data-pager-ready]');return root&&!root.dataset.swipePhase;});
 const current=async view=>{await page.waitForFunction(view=>document.querySelector('[data-active-view]')?.dataset.activeView===view,view);await idle();};
 await current('chat');await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');
 const frame=page.locator('.vel-page-frame');await frame.locator('canvas').first().waitFor();
 assert.equal(await frame.getAttribute('data-page-count'),'1');
 const touch=await page.context().newCDPSession(page);
 let point;
 const down=async(x,y)=>{point={x,y};await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});};
 const move=async(dx,dy=0)=>{await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+dx,y:point.y+dy,id:1}]});await page.evaluate(()=>new Promise(requestAnimationFrame));};
 const up=async(cancel=false,wait=true)=>{await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});if(wait)await idle();};
 const matrix=screen=>page.locator(`[data-screen="${screen}"]`).evaluate(element=>({x:new DOMMatrixReadOnly(getComputedStyle(element).transform).m41,visible:getComputedStyle(element).visibility,opacity:getComputedStyle(element).opacity}));
 const colorsFollowProgress=async()=>{
  const sample=await page.evaluate(()=>{
   const chat=document.querySelector('[data-screen="chat"]'),buttons=[...document.querySelectorAll('.vel-view-switch > button')];
   const context=document.createElement('canvas').getContext('2d');
   const rgb=element=>{context.fillStyle=getComputedStyle(element).color;context.fillRect(0,0,1,1);return [...context.getImageData(0,0,1,1).data].slice(0,3);};
   return {position:1-new DOMMatrixReadOnly(getComputedStyle(chat).transform).m41/document.querySelector('[data-pager-ready]').clientWidth,colors:buttons.map(rgb)};
  });
  sample.colors.forEach((color,i)=>{
   const weight=Math.max(0,1-Math.abs(sample.position-i)),expected=[95,107,127].map(value=>value+(255-value)*weight);
   assert(color.every((value,channel)=>Math.abs(value-expected[channel])<5),`Tab ${i} color follows visual progress immediately: ${JSON.stringify(sample)}`);
  });
 };
 const box=await frame.boundingBox(),paperY=box.y+box.height*.6;
 if(reducedMotion==='no-preference'){
  await tabs.getByRole('button',{name:'Vagas',exact:true}).click();await page.waitForTimeout(45);await colorsFollowProgress();await current('jobs');
  await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await page.waitForTimeout(70);await colorsFollowProgress();await current('cv');
  await tabs.getByRole('button',{name:/Conversa/}).click();await page.waitForTimeout(65);
  await down(24,310);await move(180);await up();
  assert.equal(await page.locator('[data-swipe-drawer]').getAttribute('aria-hidden'),'false');
  assert(Math.abs((await matrix('cv')).x)<1,'Opening the drawer cancels a pending tab animation without leaving a displaced screen');
  await down(210,310);await move(-180);await up();await current('cv');
 }
 await down(width*.75,paperY);await move(-48);
 const cv=await matrix('cv'),chat=await matrix('chat');
 assert(Math.abs(cv.x+48)<2,`The current screen follows every dragged pixel: ${JSON.stringify(cv)}`);
 assert(Math.abs(chat.x-(width-48))<2,'The adjacent screen follows at exactly one screen width');
 assert.equal(chat.visible,'visible');assert.equal(chat.opacity,'1');assert.equal(await root.getAttribute('data-active-view'),'cv','Dragging alone does not commit navigation');
 await colorsFollowProgress();
 await page.screenshot({path:`${out}/partial-screen-${width}-${reducedMotion}.png`});
 await up(false,false);
 if(reducedMotion==='no-preference')assert.equal((await matrix('chat')).visible,'visible','The adjacent screen remains visible during the return animation');
 await idle();await current('cv');assert(Math.abs((await matrix('cv')).x)<1,'A short attempt returns to the same screen');
 await down(width*.75,paperY);await move(-width*.55);await colorsFollowProgress();await move(-20);await colorsFollowProgress();await up();await current('cv');
 await down(width*.75,paperY);await move(-width*.55);await up(true);await current('cv');
 if(reducedMotion==='no-preference'){
  await down(width*.75,paperY);await move(-width*.55);await up(false,false);await page.waitForTimeout(65);
  await colorsFollowProgress();
  await down(width*.6,paperY);const grabbed=(await matrix('chat')).x;await move(25);
  assert(Math.abs((await matrix('chat')).x-grabbed-25)<3,'A new drag grabs the current animation without jumping');
  await colorsFollowProgress();
  await up();await current('chat');
  await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');
 }
 await down(width*.75,paperY);await move(-width*.55);await page.waitForTimeout(1100);await up();await current('chat');
 const chatLayer=page.locator('[data-screen="chat"]');await chatLayer.evaluate(element=>element.scrollTop=element.scrollHeight);
 const before=await chatLayer.evaluate(element=>element.scrollTop);
 await down(width*.5,320);for(let i=1;i<=5;i++)await move(2*i,20*i);await up();await current('chat');
 const after=await chatLayer.evaluate(element=>element.scrollTop);assert(after<before,'Vertical conversation scrolling remains native');
 await down(width*.25,320);await move(45);await up();await current('chat');
 await down(width*.25,320);await move(width*.5);await up(true);await current('chat');
 await down(24,310);await move(48);
 const drawer=page.locator('[data-swipe-drawer]'),partial=await drawer.evaluate(element=>({x:new DOMMatrixReadOnly(getComputedStyle(element).transform).m41,width:element.offsetWidth}));
 assert(partial.x<0&&partial.x>-(partial.width+24),'The drawer reveals its progress before release');
 assert.equal(await drawer.getAttribute('aria-hidden'),'true','A partial reveal is not a committed open menu');
 await up();assert.equal(await drawer.getAttribute('aria-hidden'),'true');
 await down(24,310);await move(180);
 const dim=await page.locator('.vel-drawer-backdrop').evaluate(element=>Number(getComputedStyle(element).opacity));assert(dim>0&&dim<1);
 await page.screenshot({path:`${out}/partial-drawer-${width}-${reducedMotion}.png`});
 await up(false,false);
 if(reducedMotion==='no-preference'){
  await page.waitForTimeout(65);await down(140,310);
  const grabbed=await drawer.evaluate(element=>new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);await move(-20);
  assert(Math.abs((await drawer.evaluate(element=>new DOMMatrixReadOnly(getComputedStyle(element).transform).m41))-grabbed+20)<3,'A new drawer gesture grabs its current visual position');
  await up();
 }else await idle();
 assert.equal(await drawer.getAttribute('aria-hidden'),'false');assert(Math.abs(await drawer.evaluate(element=>new DOMMatrixReadOnly(getComputedStyle(element).transform).m41))<1);
 await down(210,310);await move(-35);await up();assert.equal(await drawer.getAttribute('aria-hidden'),'false','A short close attempt restores the open menu');
 await down(210,310);await move(-180);await up();assert.equal(await drawer.getAttribute('aria-hidden'),'true');await current('chat');
 await down(width*.75,320);await move(-width*.55);await up();await current('jobs');
 await down(width*.25,320);await move(width*.55);await up();await current('chat');
 await tabs.getByRole('button',{name:'Currículo',exact:true}).click();await current('cv');
 assert.equal(await frame.getAttribute('data-page'),'1');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.focus();
 await down(width*.75,320);await move(-width*.55);await up();await current('cv');await input.evaluate(element=>element.blur());
 await page.setViewportSize({width:1440,height:900});await page.waitForFunction(()=>document.querySelector('[data-view-swipe-enabled]')?.dataset.viewSwipeEnabled==='false');
 await down(500,320);await move(-230);await up();await current('cv');
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS continuous navigation ${width}/${reducedMotion}: per-pixel progress, short/reversed/cancelled/held drags, native scroll, drawer progress, jobs, input and desktop guards`);
}
try{await setup(320);await setup(390);await setup(390,'reduce');}finally{await browser.close();}
