/** Read-only comparison of Jobicy's documented public search and seven-day feed. */
import fs from 'node:fs';
const initial=JSON.parse(fs.readFileSync('artifacts/jobicy-search-probe.json','utf8').replace(/^\uFEFF/,''));
const feed=JSON.parse(fs.readFileSync('artifacts/jobicy-probe.json','utf8').replace(/^\uFEFF/,''));
const jobs=new Map<string,unknown>();
let page=initial,pages=0;
for(;;){
  if(!Array.isArray(page.jobs))throw new Error('Invalid public search response');
  for(const job of page.jobs)jobs.set(String(job.id),job);
  pages++;
  if(!page.hasMore||!page.nextCursor||pages>=20)break;
  const url=new URL('https://jobicy.com/api/v2/jobicy-mcp-public');
  url.search=new URLSearchParams({action:'search_jobs',geo:'brazil',limit:'50',cursor:page.nextCursor}).toString();
  const response=await fetch(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10_000)});
  if(!response.ok)throw new Error('Public search HTTP '+response.status);
  page=await response.json();
}
const values=[...jobs.values()] as Record<string,any>[];
const feedIds=new Set((feed.jobs||feed.data?.jobs||[]).map((job:any)=>String(job.id)));
const dates=values.map(job=>Date.parse(job.pubDate)).sort((a,b)=>a-b);
const report={checkedAt:new Date().toISOString(),pages,count:values.length,complete:!page.hasMore,
  hasMore:page.hasMore,nextCursor:page.nextCursor,olderThan7Days:dates.filter(date=>date<Date.now()-7*86400000).length,
  oldest:new Date(dates[0]).toISOString(),newest:new Date(dates.at(-1)!).toISOString(),
  alreadyInFeed:values.filter(job=>feedIds.has(String(job.id))).length,
  geography:Object.fromEntries([...new Set(values.map(job=>job.jobGeo))].map(geo=>[geo,values.filter(job=>job.jobGeo===geo).length])),jobs:values};
fs.writeFileSync('artifacts/jobicy-discovery-audit.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,jobs:undefined,nextCursor:report.nextCursor?'available':null},null,2));
