/** Read-only acceptance against the deployed HTML/API. No Google notifications. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {getPublicJobs} from '../server/jobs/registry.js';
import {jobUrl,indexingIssues} from '../server/jobs/publication.js';
const origin=process.argv[2]||'http://127.0.0.1:5189';assert(['http://127.0.0.1:5189','https://velcurriculo.com.br'].includes(origin));
const all=(await getPublicJobs()).filter(entry=>entry.state==='open'&&['Greenhouse','Lever'].includes(entry.job.sourceName||''));assert(all.length>100);
let schema=0,pending=0;
for(let offset=0;offset<all.length;offset+=4)await Promise.all(all.slice(offset,offset+4).map(async entry=>{
 const url=jobUrl(entry.job),response=await fetch(origin+new URL(url).pathname,{redirect:'error',signal:AbortSignal.timeout(25000)});assert.equal(response.status,200);const html=await response.text();assert.equal(response.headers.get('x-robots-tag'),'index,follow');assert(html.includes('<link rel="canonical" href="'+url+'">'));
 assert(html.includes('href="'+entry.job.sourceUrl+'"'));const matches=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
 if(!indexingIssues(entry.job,entry.state).length){assert.equal(matches.length,1);const data=JSON.parse(matches[0][1]);assert.equal(data['@type'],'JobPosting');assert.equal(data.datePosted,entry.job.publishedAt);assert.equal(data.hiringOrganization.name,entry.job.company);assert.equal(data.title,entry.job.title);assert.equal(data.url,url);assert(data.description.length>100);schema++;}else{assert.equal(matches.length,0);pending++;}
}));
const xml=await (await fetch(origin+'/sitemap-vagas.xml',{signal:AbortSignal.timeout(25000)})).text();assert(all.every(entry=>xml.includes(jobUrl(entry.job))));
for(let offset=0;offset<all.length;offset+=100){const ids=all.slice(offset,offset+100).map(entry=>entry.job.id);const data=await (await fetch(origin+'/api/jobs?pageSize=100&ids='+ids.join(','),{signal:AbortSignal.timeout(25000)})).json();assert.equal(data.total,ids.length);assert.equal(data.jobs.length,ids.length);assert(data.jobs.every((job:any)=>['Greenhouse','Lever'].includes(job.sourceName)&&job.description===null&&!('descriptionHash' in job)));}
const privateRoute=await fetch(origin+'/api/jobs/eligibility',{signal:AbortSignal.timeout(25000)});assert.equal(privateRoute.status,403);
const report={verifiedAt:new Date().toISOString(),origin,originalEmployerPages:all.length,pagesWithMatchingJobPosting:schema,pagesAwaitingEvidence:pending,allInSitemap:true,allSearchableById:true,qualificationRouteProtected:true};fs.writeFileSync('artifacts/jobs-employer-live-'+(origin.startsWith('https')?'production':'local')+'.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
