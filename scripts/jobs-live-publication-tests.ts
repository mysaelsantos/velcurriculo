/** HTTP acceptance test against our local server or public production domain; never sends indexing notifications. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseWwrRss} from '../server/jobs/wwr.js';
const origin=process.argv[2]||'http://127.0.0.1:5189';
assert(['http://127.0.0.1:5189','https://velcurriculo.com.br'].includes(origin));
const read=async(path:string)=>{const response=await fetch(origin+path,{signal:AbortSignal.timeout(20000),redirect:'error'}).catch(error=>{throw new Error('GET '+path+' failed: '+error.name);});assert.equal(response.status,200,path);return response;};
const feed=await (await read('/api/jobs?pageSize=100')).json();
const all:any[]=[...feed.jobs];
for(let offset=2;offset<=Math.ceil(feed.total/100);offset+=6){
  const pages=await Promise.all(Array.from({length:Math.min(6,Math.ceil(feed.total/100)-offset+1)},(_,index)=>read('/api/jobs?pageSize=100&page='+(offset+index)+'&revision='+feed.revision).then(response=>response.json())));
  for(const page of pages){assert.equal(page.total,feed.total);assert.equal(page.revision,feed.revision);all.push(...page.jobs);}
}
assert.equal(all.length,feed.total);assert.equal(new Set(all.map(job=>job.id)).size,all.length,'Pagination must not duplicate or lose records');
assert(all.every(job=>job.description===null&&job.descriptionNeedsLoading&&!('sourceSnapshot' in job)));
const full=all.filter((job:any)=>['Jobicy','We Work Remotely'].includes(job.sourceName));assert(full.length>0);
const sitemap=await (await read('/sitemap-vagas.xml')).text();
const urls=new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]));
assert.equal(urls.size,all.length,'Every available public job page is included in the web sitemap');
const source=JSON.parse(fs.readFileSync('artifacts/jobicy-probe.json','utf8')).jobs;
const originals=new Map(source.map((job:any)=>['Jobicy:'+job.id,job]));
for(const item of parseWwrRss(fs.readFileSync('artifacts/wwr-probe.xml','utf8').replace(/^\uFEFF/,''))){
  const separator=item.title.indexOf(':');
  originals.set('We Work Remotely:'+item.link.split('/').at(-1),{companyName:item.title.slice(0,separator).trim(),url:item.link,pubDate:item.pubDate});
}
let checked=0;
for(let offset=0;offset<full.length;offset+=6){
  await Promise.all(full.slice(offset,offset+6).map(async(job:any)=>{
    assert(urls.has(job.publicUrl));const raw:any=originals.get(job.sourceName+':'+job.externalId);assert(raw);
    assert.equal(job.company,raw.companyName);assert.equal(job.applyUrl,raw.url);assert.equal(job.publishedAt,new Date(raw.pubDate).toISOString());assert.equal(job.descriptionIsSnippet,false);
    const detail=await (await read('/api/jobs/'+job.id)).json();assert.equal(detail.state,'open');assert(detail.job.description.length>100);assert(!('sourceSnapshot' in detail.job));
    const response=await read(new URL(job.publicUrl).pathname),html=await response.text();
    assert.equal(response.headers.get('x-robots-tag'),'index,follow');
    const matches=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];assert.equal(matches.length,1);
    const posting=JSON.parse(matches[0][1]);assert.equal(posting['@type'],'JobPosting');assert.equal(posting.datePosted,new Date(raw.pubDate).toISOString());assert.equal(posting.hiringOrganization.name,raw.companyName);assert.equal(posting.url,job.publicUrl);assert.equal(posting.jobLocationType,'TELECOMMUTE');assert(posting.applicantLocationRequirements.some((country:any)=>country.name==='BR'));
    assert(html.includes('href="'+raw.url+'"'));assert(html.includes('Fonte: <a href="'+(job.sourceName==='Jobicy'?'https://jobicy.com/':'https://weworkremotely.com/')+'"'));
    assert(html.includes('<link rel="canonical" href="'+job.publicUrl+'">'));
    checked++;
  }));
}
const empregando=all.filter(job=>job.sourceName==='Empregando Brasil');assert(empregando.length>=5000);
for(const job of empregando.slice(0,4)){
  const detail=await (await read('/api/jobs/'+job.id)).json();assert.equal(detail.state,'open');assert(detail.job.description.length>100);assert.equal(detail.job.publicationDateIsOriginal,false);assert(!('sourceSnapshot' in detail.job));
  const response=await read(new URL(job.publicUrl).pathname),html=await response.text();assert.equal(response.headers.get('x-robots-tag'),'index,follow');assert(!html.includes('application/ld+json'));assert(urls.has(job.publicUrl));assert(html.includes('Publicada na fonte em'));assert(html.includes('https://empregandobrasil.com.br/'));
}
const category=await (await read('/api/jobs?category='+encodeURIComponent('Saúde e Bem-estar'))).json();assert(category.total>24);assert(category.jobs.every((job:any)=>job.category==='Saúde e Bem-estar'));
const free=all.filter(job=>['Himalayas','Remotive'].includes(job.sourceName));
assert(free.some(job=>job.sourceName==='Himalayas'));assert(free.some(job=>job.sourceName==='Remotive'));
for(const sourceName of ['Himalayas','Remotive']){
  const job=free.find(job=>job.sourceName===sourceName)!;
  const detail=await (await read('/api/jobs/'+job.id)).json();assert.equal(detail.state,'open');assert(detail.job.description.length>40);assert.equal(detail.job.applyUrl,job.applyUrl);assert(!('sourceSnapshot' in detail.job));assert.deepEqual(job.applicantCountries,['BR']);
  const page=await read(new URL(job.publicUrl).pathname),html=await page.text();assert.equal(page.headers.get('x-robots-tag'),'index,follow');assert(!html.includes('application/ld+json'));assert(urls.has(job.publicUrl));assert(html.includes(sourceName));assert(html.includes('href="'+job.applyUrl+'"'));
}
const directory=await (await read('/vagas?page=2')).text();assert(directory.includes('Página 2 de'));assert(directory.includes('Próxima'));assert.equal((directory.match(/class="job-card"/g)||[]).length,24);
const report={origin,listed:all.length,jooble:all.filter(job=>job.sourceName==='Jooble').length,empregando:empregando.length,jobicy:full.filter((job:any)=>job.sourceName==='Jobicy').length,wwr:full.filter((job:any)=>job.sourceName==='We Work Remotely').length,himalayas:free.filter(job=>job.sourceName==='Himalayas').length,remotive:free.filter(job=>job.sourceName==='Remotive').length,sitemapUrls:urls.size,pagesWithMatchingSourceDataAndSchema:checked,paginationWithoutDuplicates:true,empregandoDetailChecked:4,freeSourceDetailChecked:2,freeSourcesGoogleJobsBlocked:true,ordinaryWebIndexable:urls.size,healthCategory:category.total};
fs.writeFileSync('artifacts/jobs-live-publication-'+(origin.startsWith('https')?'production':'local')+'.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
