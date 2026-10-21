/** Publish already-fetched public API pages, preserving their actual observation times. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {storeFreeRemotePage,saveFreeRemoteCatalog,mergeFreeRemote,freshProgress,getFreeRemoteDetail} from '../server/jobs/freeRemote.js';
import {writeJobsObject} from '../server/jobs/registry.js';
import {jobPosting} from '../server/jobs/publication.js';
import type {JobPost} from '../types.js';
const root='artifacts/free-job-sources/himalayas-pages',progress=JSON.parse(fs.readFileSync(root+'/progress.json','utf8'));
assert(progress.complete,'Finish the initial page traversal first');
const files=fs.readdirSync(root).filter(name=>/^\d+\.json$/.test(name)).sort((a,b)=>Number(a.slice(0,-5))-Number(b.slice(0,-5)));
let jobs:JobPost[]=[],received=0,excluded=0,firstAt='';
for(let offset=0;offset<files.length;offset+=4){
  const batches=await Promise.all(files.slice(offset,offset+4).map(async(file,index)=>{
    assert.equal(Number(file.slice(0,-5)),offset+index+1,'No missing page in the bootstrap');
    const {observedAt,data}=JSON.parse(fs.readFileSync(root+'/'+file,'utf8'));if(!firstAt)firstAt=observedAt;
    assert(Date.now()-Date.parse(observedAt)<12*3600000,'Do not seed stale probes as fresh data');
    const result=await storeFreeRemotePage(data.jobs,'Himalayas',observedAt);received+=data.jobs.length;excluded+=data.jobs.length-result.length;return result;
  }));
  for(const batch of batches)jobs=mergeFreeRemote(jobs,batch);
  if(offset%40===0)console.log(JSON.stringify({pagesStored:Math.min(offset+4,files.length),imported:jobs.length}));
}
const path='artifacts/free-job-sources/remotive.json',raw=JSON.parse(fs.readFileSync(path,'utf8')),remotiveAt=fs.statSync(path).mtime.toISOString();
assert(Date.now()-Date.parse(remotiveAt)<12*3600000);
jobs=mergeFreeRemote(jobs,await storeFreeRemotePage(raw.jobs,'Remotive',remotiveAt));
await saveFreeRemoteCatalog(jobs);
const state={...freshProgress(),cycleStartedAt:firstAt,nextPage:progress.nextPage,received,excluded,completedAt:new Date().toISOString(),matchingEstimate:progress.matchingEstimate,requestsToday:progress.day===new Date().toISOString().slice(0,10)?progress.requests+2:0,remotiveAt,remotiveReceived:raw.jobs.length};
await writeJobsObject('jobs/free-remote/progress-v1.json',state);
for(const source of ['Himalayas','Remotive']){const job=jobs.find(job=>job.sourceName===source);assert(job,'Expected source '+source);const detail=await getFreeRemoteDetail(job);assert(detail.description&&detail.description.length>40);assert.equal(jobPosting(detail,'open'),null);}
const report={checkedAt:new Date().toISOString(),himalayas:{received,excluded,imported:jobs.filter(job=>job.sourceName==='Himalayas').length,uniqueIds:new Set(jobs.filter(job=>job.sourceName==='Himalayas').map(job=>job.id)).size,pages:files.length,searchTraversalComplete:progress.complete,matchingEstimate:progress.matchingEstimate},remotive:{received:raw.jobs.length,imported:jobs.filter(job=>job.sourceName==='Remotive').length},known:jobs.length,googleEligible:0,state};
fs.writeFileSync('artifacts/free-remote-initial-sync.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
