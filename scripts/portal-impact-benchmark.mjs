import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const target=new URL(process.env.PORTAL_IMPACT_URL||process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005');
assert(['http:','https:'].includes(target.protocol)&&['127.0.0.1','localhost','[::1]'].includes(target.hostname)&&!target.username&&!target.password,
 'Portal impact benchmark requires a local loopback URL without credentials');
const origin=target.origin;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const samples=[];
try{
 for(const viewport of [{width:390,height:844},{width:1440,height:1000}]){
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  const page=await context.newPage();let calls=[];
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.pathname.startsWith('/rest/v1/')){
    const table=url.pathname.slice('/rest/v1/'.length);
    calls.push({kind:'database',table,method:request.method()});
    const rows=table==='store_settings'?[{key:'loading.enabled',value:'false'},{key:'hero.title',value:'Controlled portal baseline'}]:[];
    return route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(rows)});
   }
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith('/api/')){
    calls.push({kind:'api',table:url.pathname,method:request.method()});
    const data=url.pathname==='/api/portal/settings'?{settings:[{key:'loading.enabled',value:'false'},{key:'hero.title',value:'Controlled portal baseline'}]}:url.pathname==='/api/portal/jobs'?{jobs:[]}:{};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   }
   return route.continue();
  });
  for(let run=0;run<3;run++){
   calls=[];const start=performance.now();
   if(run===0)await page.goto(origin+'/#/portal',{waitUntil:'domcontentloaded'});
   else await page.reload({waitUntil:'domcontentloaded'});
   await page.getByText('Controlled portal baseline',{exact:true}).waitFor();
   const visibleMs=Math.round(performance.now()-start);
   await page.waitForLoadState('networkidle');
   assert.equal(errors.length,0,'Portal runtime error');
   assert(calls.every(call=>call.method==='GET'),'Anonymous portal unexpectedly attempted a mutation');
   samples.push({viewport,run:run+1,visibleMs,settledMs:Math.round(performance.now()-start),calls:[...calls]});
  }
  await context.close();
 }
 const directory=path.resolve('..','artifacts','security-validation');fs.mkdirSync(directory,{recursive:true});
 const report={checkedAt:new Date().toISOString(),environment:process.env.PORTAL_IMPACT_ENV||'Vite development local; Chrome headless; empty controlled data; requests intercepted; no real user or provider',
  limitations:['Warm module/browser caches affect repeated samples.','Local timings exclude network latency and production caches; they are a baseline, not a production performance guarantee.','Only anonymous portal mount is measured; authenticated and administrative flows need their own fixtures.'],samples};
 fs.writeFileSync(path.join(directory,'portal-impact-baseline.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(samples.map(sample=>({width:sample.viewport.width,run:sample.run,visibleMs:sample.visibleMs,settledMs:sample.settledMs,requestCount:sample.calls.length,tables:[...new Set(sample.calls.map(call=>call.table))]})),null,2));
}finally{await browser.close();}
