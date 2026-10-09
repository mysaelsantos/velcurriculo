import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
const results=[];
try {
 for(const [label,origin] of [['before','http://127.0.0.1:3004'],['after','http://127.0.0.1:3003']]) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  let requests=0;
  await page.route('**/api/**',route=>{requests++;return route.fulfill({contentType:'application/json',body:'{}'});});
  const loadSamples=[];
  for(let i=0;i<3;i++){const start=performance.now();await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});loadSamples.push(Math.round(performance.now()-start));}
  await page.evaluate(async()=>{
   const resources=performance.getEntriesByType('resource').map(entry=>entry.name);
   const reactModule=await import(resources.find(url=>/\/react.js\?/.test(url)));
   const React=reactModule.default??reactModule;
   const client=await import(resources.find(url=>/\/react-dom_client.js\?/.test(url)));
   const createRoot=client.createRoot??client.default.createRoot;
   const {default:Preview}=await import('/features/vel/VelResumePreview.tsx');
   const {emptyResume}=await import('/features/vel/velModel.ts');
   document.getElementById('root')?.remove();
   const base=emptyResume();base.personalInfo.name='Controlled User';base.personalInfo.jobTitle='Assistente';base.skills=['Excel'];
   window.previewBase=base;
   const host=document.createElement('div');host.id='security-preview';host.className='vel-root';host.style.cssText='position:fixed;inset:30px;background:white';document.body.append(host);
   function Fixture(){const[resume,setResume]=React.useState(base),[paid,setPaid]=React.useState(false);window.setPreviewResume=setResume;window.setPaid=setPaid;return React.createElement(Preview,{resume,isPaid:paid,showFillHints:false});}
   createRoot(host).render(React.createElement(Fixture));await document.fonts.ready;
  });
  await page.locator('#security-preview canvas').first().waitFor();await page.waitForTimeout(800);
  const startRequests=requests;
  const edits=[];
  for(let i=0;i<15;i++){
   const result=await page.evaluate(async i=>{
    const canvas=document.querySelector('#security-preview canvas'),before=canvas.toDataURL(),start=performance.now();
    window.setPreviewResume({...window.previewBase,personalInfo:{...window.previewBase.personalInfo,name:'Controlled User '+i}});
    await new Promise(resolve=>requestAnimationFrame(resolve));const responseMs=performance.now()-start;
    while(canvas.toDataURL()===before&&performance.now()-start<2500)await new Promise(resolve=>requestAnimationFrame(resolve));
    return {responseMs:Math.round(responseMs),previewMs:Math.round(performance.now()-start),changed:canvas.toDataURL()!==before};
   },i);assert(result.changed,'Preview did not update');edits.push(result);
  }
  assert.equal(requests-startRequests,0,'Editing added server requests');
  if(label==='after'){
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('#security-preview').evaluate(el=>getComputedStyle(el).display),'none');
   await page.evaluate(()=>window.setPaid(true));await page.waitForTimeout(120);
   assert.notEqual(await page.locator('#security-preview').evaluate(el=>getComputedStyle(el).display),'none');
   await page.emulateMedia({media:'screen'});
  }
  const average=k=>Math.round(edits.reduce((sum,e)=>sum+e[k],0)/edits.length);
  results.push({label,environment:'local Vite, Chrome headless, same updated dependencies',loadSamplesMs:loadSamples,editResponseMeanMs:average('responseMs'),previewUpdateMeanMs:average('previewMs'),requestsPer15Edits:requests-startRequests});
  await page.close();
 }
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/security-browser-performance.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
 console.log('PASS preview updates locally, no per-edit requests, unpaid print guard and paid printing.');
}finally{await browser.close();}
