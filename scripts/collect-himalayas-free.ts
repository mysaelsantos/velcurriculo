/** Read-only initial traversal; no paid endpoint, Google notification or credential creation. */
import fs from 'node:fs';
const root='artifacts/free-job-sources/himalayas-pages';fs.mkdirSync(root,{recursive:true});
const checkpoint=root+'/progress.json',day=new Date().toISOString().slice(0,10);
let progress=fs.existsSync(checkpoint)?JSON.parse(fs.readFileSync(checkpoint,'utf8')):{day,requests:0,nextPage:1,complete:false,received:0};
if(progress.day!==day)progress={...progress,day,requests:0};
if(progress.complete){console.log(JSON.stringify(progress));process.exit(0);}
let lastRequest=Date.now();
for(let page=progress.nextPage;page<=500&&progress.requests<500;page++){
  const first='artifacts/free-job-sources/himalayas.json',reuse=page===1&&fs.existsSync(first)&&Date.now()-fs.statSync(first).mtimeMs<3_600_000;
  let data:any,observedAt:string;
  if(reuse){data=JSON.parse(fs.readFileSync(first,'utf8'));observedAt=fs.statSync(first).mtime.toISOString();}
  else{
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,1200-(Date.now()-lastRequest))));lastRequest=Date.now();
    progress.requests++;fs.writeFileSync(checkpoint,JSON.stringify(progress));
    const response=await fetch('https://himalayas.app/jobs/api/search?country=BR&sort=recent&page='+page,{redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok){progress.stoppedStatus=response.status;progress.retryAfter=response.headers.get('retry-after');fs.writeFileSync(checkpoint,JSON.stringify(progress,null,2));console.log(JSON.stringify(progress));process.exitCode=1;break;}
    data=await response.json();observedAt=new Date().toISOString();
  }
  if(!Array.isArray(data.jobs)||data.jobs.length>20)throw Error('Invalid page');
  fs.writeFileSync(root+'/'+page+'.json',JSON.stringify({observedAt,data}));
  progress={...progress,nextPage:page+1,received:progress.received+data.jobs.length,matchingEstimate:data.totalCount,complete:data.jobs.length===0};
  fs.writeFileSync(checkpoint,JSON.stringify(progress,null,2));
  if(page%25===0||progress.complete)console.log(JSON.stringify(progress));
  if(progress.complete)break;
}
