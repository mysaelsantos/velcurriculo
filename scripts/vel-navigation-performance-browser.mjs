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
 await page.getByRole('button',{name:'Menu',exact:true}).click();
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
 const move=async(dx,dy=0)=>{await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+dx,y:point.y+dy,id:1}]});};
 const up=async(cancel=false,wait=true)=>{await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});if(wait)await idle();};
 const matrix=screen=>page.locator(`[data-screen="${screen}"]`).evaluate(element=>({x:new DOMMatrixReadOnly(getComputedStyle(element).transform).m41,visible:getComputedStyle(element).visibility,opacity:getComputedStyle(element).opacity}));
 const box=await frame.boundingBox(),paperY=box.y+box.height*.6;
 const jobsMode=process.env.PERF_MODE==='jobs';
 if(jobsMode){await tabs.getByRole('button',{name:/Conversa/}).click();await current('chat');}

 await touch.send('Emulation.setCPUThrottlingRate',{rate:4});
 await touch.send('Performance.enable');
 await page.evaluate(()=>{window.framesSample=[];window.sampling=true;let last;function sample(now){if(last)window.framesSample.push(now-last);last=now;if(window.sampling)requestAnimationFrame(sample);}requestAnimationFrame(sample);});
 const before=await touch.send('Performance.getMetrics');
 await down(width*.75,jobsMode?320:paperY);
 for(let i=1;i<=40;i++)await move(-Math.sin(i/40*Math.PI)*width*.5);
 await up();
 const after=await touch.send('Performance.getMetrics');
 const frames=await page.evaluate(()=>{window.sampling=false;return window.framesSample;});
 const metric=name=>after.metrics.find(m=>m.name===name).value-before.metrics.find(m=>m.name===name).value;
 const result={frames:frames.length,over25ms:frames.filter(x=>x>25).length,maxFrameMs:Math.max(...frames),layoutCount:metric('LayoutCount'),layoutMs:metric('LayoutDuration')*1000,styleCount:metric('RecalcStyleCount'),styleMs:metric('RecalcStyleDuration')*1000,scriptMs:metric('ScriptDuration')*1000};
 console.log(JSON.stringify(result));await (await import('node:fs/promises')).writeFile('artifacts/vel-navigation/performance-'+(process.env.PERF_LABEL||'sample')+'.json',JSON.stringify(result,null,2));await page.close();

}
try{await setup(390);}finally{await browser.close();}
