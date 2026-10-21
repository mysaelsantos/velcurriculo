/** One bounded country-wide traversal, preserving recent records. Five calls maximum. */
import fs from 'node:fs';
import {fetchJoobleCatalog,saveJoobleCatalog,type JobsCatalog} from '../server/jobs/jooble.js';
import {readJobsObject} from '../server/jobs/registry.js';
try{
  const previous=await readJobsObject<JobsCatalog>('jobs/jooble-br/catalog-v1.json');
  if(previous?.queries?.some(query=>query.keywords===''))throw new Error('Initial national expansion already completed; use regular maintenance');
  const probe='artifacts/jobs-api-access/jooble-countrywide-response.json',mtime=fs.existsSync(probe)?fs.statSync(probe).mtimeMs:0;
  let requests=0;
  const request=(async(input,init)=>{
    const body=JSON.parse(String(init?.body));
    if(body.page===1&&Date.now()-mtime<3_600_000)return new Response(fs.readFileSync(probe,'utf8'));
    requests++;return fetch(input,init);
  }) as typeof fetch;
  const next=await fetchJoobleCatalog(process.env.JOOBLE_API_KEY!,request,new Date(),previous||undefined);
  // Reused page observations retain the real time at which they were fetched.
  if(Date.now()-mtime<3_600_000){const raw=JSON.parse(fs.readFileSync(probe,'utf8'));const urls=new Set(raw.jobs.map((job:any)=>job.link));for(const job of next.jobs)if(urls.has(job.applyUrl))job.fetchedAt=new Date(mtime).toISOString();}
  await saveJoobleCatalog(next);
  const report={checkedAt:new Date().toISOString(),newRequests:requests,previous:previous?.jobs.length||0,current:next.jobs.length,queries:next.queries,nextPage:next.nextPage,coverageComplete:false};
  fs.writeFileSync('artifacts/jooble-national-sync.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch{console.error('A ampliação Jooble não concluiu. Nenhuma credencial foi exibida.');process.exitCode=1;}
