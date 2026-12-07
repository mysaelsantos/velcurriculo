import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {emptyResume,FORM_STEPS} from '../features/vel/velModel.ts';

const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-panel-performance';await mkdir(out,{recursive:true});
const resume=emptyResume();Object.assign(resume.personalInfo,{name:'Ana Silva',jobTitle:'Analista',email:'ana@example.invalid',phone:'11999999999'});
const now=new Date().toISOString();
const thread={id:'panel-performance',resume,paidResume:resume,paymentId:'fixture-paid',createdAt:now,updatedAt:now,flow:{phase:2,view:'cv',step:'contact',done:FORM_STEPS,bin:'no',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:Array.from({length:24},(_,i)=>({role:i%2?'user':'asst',text:`Mensagem ${i}: o histórico permanece salvo. `.repeat(3)}))}};
const results=[];
try{for(let run=0;run<3;run++){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),errors=[];
 page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());if(url.origin!==origin||/\.(onnx|wasm)$/.test(url.pathname))return route.abort();
  if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/jobs'?{jobs:[],total:0,page:1,hasMore:false}: {}});
  return route.continue();
 });
 await page.addInitScript(thread=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');localStorage.setItem('vel:conversations:v1',JSON.stringify([thread]));
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
  // Observe React commits without changing application code. Total commits can
  // stay constant while their work becomes much smaller.
  window.__panelCommits=0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,renderers:new Map(),inject(renderer){this.renderers.set(1,renderer);return 1;},onScheduleFiberRoot:()=>{},onCommitFiberRoot:()=>window.__panelCommits++,onCommitFiberUnmount:()=>{},checkDCE:()=>{}};
 },thread);
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 assert.deepEqual(errors,[]);
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 await page.getByRole('button',{name:'Opções do currículo de Ana Silva',exact:true}).click();
 await page.getByRole('menuitem',{name:'Editar',exact:true}).click();
 const panel=page.locator('.vel-composer-glass');
 await panel.getByRole('button',{name:/Contato/}).click();await page.getByText('Seus contatos',{exact:true}).waitFor();await page.waitForTimeout(700);
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});await cdp.send('Performance.enable');
 const measure=async(label,operation)=>{
  await page.evaluate(()=>{window.__panelCommits=0;window.framesSample=[];window.sampling=true;let last;function sample(now){if(last)window.framesSample.push(now-last);last=now;if(window.sampling)requestAnimationFrame(sample);}requestAnimationFrame(sample);});
  const before=await cdp.send('Performance.getMetrics');await operation();
  const after=await cdp.send('Performance.getMetrics');
  const sample=await page.evaluate(()=>{window.sampling=false;return {frames:window.framesSample,commits:window.__panelCommits};});
  const metric=name=>after.metrics.find(m=>m.name===name).value-before.metrics.find(m=>m.name===name).value;
  const result={run,label,frames:sample.frames.length,over25ms:sample.frames.filter(x=>x>25).length,maxFrameMs:Math.max(...sample.frames),commits:sample.commits,layoutCount:metric('LayoutCount'),layoutMs:metric('LayoutDuration')*1000,styleCount:metric('RecalcStyleCount'),styleMs:metric('RecalcStyleDuration')*1000,scriptMs:metric('ScriptDuration')*1000};
  results.push(result);console.log(JSON.stringify(result));
 };
 await measure('resize',async()=>{
  await page.getByRole('button',{name:'WhatsApp diferente?',exact:true}).click();await page.waitForTimeout(650);
  await page.getByRole('button',{name:'Usar o mesmo telefone',exact:true}).click();await page.waitForTimeout(650);
 });
 await measure('drag',async()=>{
  const handle=await panel.locator('.vel-panel-handle').boundingBox();const x=195,y=handle.y+10;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  for(let i=1;i<=40;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+Math.sin(i/40*Math.PI)*160,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(600);
 });
 if(run===0){
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  const capture=async state=>{
   const geometry=await panel.evaluate(panel=>{
    const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    const style=node=>{const s=getComputedStyle(node);return {opacity:s.opacity,filter:s.backdropFilter,mask:s.maskImage,transition:s.transition,shadow:s.boxShadow};};
    const band=panel.parentElement.querySelector('.vel-dock-blur'),body=panel.querySelector('.vel-step-scroll'),footer=body.nextElementSibling,content=body.firstElementChild;
    return {panel:{...rect(panel),...style(panel)},content:style(content),footer:{...rect(footer),...style(footer)},bar:style(panel.querySelector('.vel-text-composer')),layers:[...band.querySelectorAll('.gradual-blur-inner>div')].map(style),fill:style(band.nextElementSibling),chatPadding:getComputedStyle(document.querySelector('[data-screen="chat"]>div')).paddingBottom,scrim:rect(document.querySelector('.vel-resume-scrim'))};
   });
   await writeFile(`${out}/${process.env.PERF_LABEL||'sample'}-${state}.json`,JSON.stringify(geometry,null,2));
   await page.screenshot({path:`${out}/${process.env.PERF_LABEL||'sample'}-${state}.png`});
  };
  await capture('open');
  const handle=await panel.locator('.vel-panel-handle').boundingBox(),x=195,y=handle.y+10;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+120,id:1}]});await page.waitForTimeout(80);
  await capture('held');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
 }
 assert.deepEqual(errors,[]);await page.close();
}}finally{await browser.close();}
await writeFile(`${out}/${process.env.PERF_LABEL||'sample'}.json`,JSON.stringify(results,null,2));
