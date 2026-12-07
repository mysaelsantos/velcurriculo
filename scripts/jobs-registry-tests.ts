import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {JobsCatalog} from '../server/jobs/jooble.js';
process.env.SUPABASE_URL='https://jobs-controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const objects=new Map<string,string>();
let sourceRequests=0,allowSourceRequests=false,registryReads=0,registryInfoReads=0,feedRequests=0;
globalThis.fetch=(async(input:unknown,init:RequestInit={})=>{
  const url=new URL(String(input));
  if(url.hostname==='br.jooble.org'&&allowSourceRequests){assert.equal(init.method,'HEAD');sourceRequests++;return new Response(null,{status:403});}
  if(url.hostname==='jobicy.com'){feedRequests++;assert.equal(url.pathname,'/api/jobs');return new Response(JSON.stringify({jobs:[],nextCursor:null,hasMore:false,success:true}));}
  if(url.hostname==='weworkremotely.com'){feedRequests++;return new Response('<rss><channel></channel></rss>');}
  if(url.hostname==='empregandobrasil.com.br'){feedRequests++;return new Response('<jobs></jobs>');}
  assert.equal(url.hostname,'jobs-controlled.supabase.invalid','No live providers in registry tests');
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  if(url.pathname.startsWith('/storage/v1/object/info/pdf-renders/')){
    const key=decodeURIComponent(url.pathname.slice('/storage/v1/object/info/pdf-renders/'.length));
    if(key==='jobs/publications/registry-v1.json')registryInfoReads++;
    return objects.has(key)?json({id:key,version:createHash('sha256').update(objects.get(key)!).digest('hex')}):json({statusCode:'404',message:'Object not found'},404);
  }
  if(init.method==='DELETE'){
    const body=JSON.parse(await new Response(init.body).text());for(const name of body.prefixes)objects.delete(name);return json([]);
  }
  if(url.pathname.startsWith('/storage/v1/object/list/')){
    const body=JSON.parse(await new Response(init.body).text());
    const names=[...objects.keys()].filter(key=>key.startsWith(body.prefix+'/')).map(key=>({name:key.slice(body.prefix.length+1)})).sort((a,b)=>a.name.localeCompare(b.name));
    return json(names.slice(body.offset||0,(body.offset||0)+(body.limit||100)));
  }
  const prefix='/storage/v1/object/pdf-renders/';assert(url.pathname.startsWith(prefix));
  const key=decodeURIComponent(url.pathname.slice(prefix.length));
  if(init.method==='POST'){
    if(objects.has(key)&&new Headers(init.headers).get('x-upsert')==='false')return json({statusCode:'409',error:'Duplicate',message:'The resource already exists'},400);
    objects.set(key,await new Response(init.body).text());return json({Key:'pdf-renders/'+key});
  }
  if(key==='jobs/publications/registry-v1.json')registryReads++;
  if(!objects.has(key))return json({statusCode:'404',error:'not_found',message:'Object not found'},404);
  assert(url.searchParams.get('cacheNonce'),'Mutable catalog and notification state must bypass stale CDN responses');
  return new Response(objects.get(key),{headers:{'Content-Type':'application/json'}});
}) as typeof fetch;
const {normalizeJooble}=await import('../server/jobs/jooble.js');
const {rememberCatalog,getPublicJobs,readPublicJobSnapshot,saveSourceChecks,savePublicationOverride,clearPublicationCache}=await import('../server/jobs/registry.js');
const {handleJobRoutes}=await import('../server/jobs/http.js');
const now=new Date('2026-10-19T18:00:00Z');
const first=normalizeJooble({title:'Analista',company:'Empresa',snippet:'Resumo',link:'https://br.jooble.org/away/123'},now.toISOString())!;
const catalog:JobsCatalog={version:1,provider:'Jooble',fetchedAt:now.toISOString(),jobs:[first]};
await rememberCatalog(catalog);assert.equal((await getPublicJobs(undefined,now)).length,1);
clearPublicationCache();const readsBefore=registryReads,infoBefore=registryInfoReads;const concurrent=await Promise.all(Array.from({length:20},()=>getPublicJobs(undefined,now)));assert(concurrent.every(rows=>rows.length===1));assert.equal(registryInfoReads-infoBefore,1,'Concurrent crawlers share one fresh version check');assert.equal(registryReads-readsBefore,0,'The unchanged catalog must not be downloaded again');
await rememberCatalog({...catalog,fetchedAt:'2026-10-20T18:00:00Z',jobs:[]});
assert.equal((await getPublicJobs(undefined,now))[0].state,'open','Omission from sample retains URL and previous confirmation');
assert.equal((await getPublicJobs(undefined,new Date('2026-10-22T18:00:00Z')))[0].state,'unverified');
await saveSourceChecks({[first.id]:{checkedAt:'2026-10-19T19:00:00Z',unavailable:true}});
assert.equal((await getPublicJobs(undefined,new Date('2026-10-19T20:00:00Z')))[0].state,'closed');
await rememberCatalog({...catalog,fetchedAt:'2026-10-20T18:00:00Z',jobs:[{...first,fetchedAt:'2026-10-20T18:00:00Z'}]});
assert.equal((await getPublicJobs(undefined,new Date('2026-10-20T19:00:00Z')))[0].state,'open','Newer confirmation supersedes earlier source failure');
await savePublicationOverride({jobId:first.id,reviewerId:'verified-admin',reviewedAt:'2026-10-20T19:00:00Z',evidenceUrl:'https://empresa.example/vaga',closed:true,fields:{}});
assert.equal((await getPublicJobs(catalog,new Date('2026-10-20T20:00:00Z')))[0].state,'closed','Manual closure overrides a repeated source entry');
assert.equal((JSON.parse(objects.get('jobs/publications/registry-v1.json')!).entries[first.id]).firstSeenAt,catalog.fetchedAt);
async function invoke(route:string,query:Record<string,string>={},method='GET',headers={}){
  const result={status:0,headers:{} as Record<string,string>,body:''};
  const res:any={setHeader:(key:string,value:string)=>{result.headers[key]=value;},status:(code:number)=>{result.status=code;return res;},send:(body:string)=>{result.body=body;},json:(body:unknown)=>{result.body=JSON.stringify(body);}};
  await handleJobRoutes({query,method,headers} as any,res,route);return result;
}
// No Jooble key is configured; routes continue serving persisted records.
delete process.env.JOOBLE_API_KEY;
const feedsBeforePublic=feedRequests;
const closed=await invoke('job-page',{jobId:first.id});assert.equal(closed.status,410);assert.equal(closed.headers['X-Robots-Tag'],'noindex,follow');assert(!closed.body.includes('application/ld+json'));
assert.equal((await invoke('job-page',{jobId:'missing'})).status,404);
assert.equal((await invoke('sitemap-index',{},'HEAD')).body,'');
assert.equal((await invoke('job-page',{},'POST')).status,405);
assert(!(await invoke('sitemap-jobs')).body.includes('<url>'));
const emptyListPage=await invoke('jobs-directory',{page:'999999'});assert.equal(emptyListPage.status,404);assert.equal(emptyListPage.headers['X-Robots-Tag'],'noindex,follow');assert.equal(emptyListPage.headers['Cache-Control'],'no-store');assert(!emptyListPage.body.includes('class="job-pagination"'),'Out-of-range pages must not form an infinite crawl chain');
assert.equal(feedRequests,feedsBeforePublic,'Rendering public pages and sitemaps must never refresh provider feeds');
await assert.rejects(invoke('jobs-maintenance'),(error:any)=>error.status===403);
await assert.rejects(invoke('jobs-indexing'),(error:any)=>error.status===403);
await assert.rejects(invoke('jobs-qualification'),(error:any)=>error.status===403);
process.env.CRON_SECRET='test-cron';assert.equal((await invoke('jobs-indexing',{},'POST',{authorization:'Bearer test-cron'})).status,405);delete process.env.CRON_SECRET;
// A blocked source is inconclusive, and its attempt is recorded for rotation.
const {maintainJobs}=await import('../server/jobs/maintenance.js');
const fresh=new Date().toISOString();
const more=Array.from({length:10},(_,index)=>normalizeJooble({title:'Analista',company:'Empresa',snippet:'Resumo',link:'https://br.jooble.org/away/'+(500+index)},fresh)!);
objects.set('jobs/jooble-br/catalog-v1.json',JSON.stringify({...catalog,fetchedAt:fresh,jobs:more}));
process.env.JOOBLE_API_KEY='controlled-key';allowSourceRequests=true;
const maintained=await maintainJobs();
assert('attempted' in maintained);assert.equal(maintained.attempted,10);assert.equal(maintained.checked,0);assert.equal(maintained.inconclusive,10);assert.equal(sourceRequests,10);
const checks=JSON.parse(objects.get('jobs/publications/checks-v1.json')!);
assert(checks[more[0].id].lastAttemptAt);assert.equal(checks[more[0].id].unavailable,false);
assert.equal((await maintainJobs() as {skipped:boolean}).skipped,true,'Daily lease prevents a duplicate run');assert.equal(sourceRequests,10);
const {normalizeJobicy}=await import('../server/jobs/jobicy.js');
const remote=normalizeJobicy({id:456,url:'https://jobicy.com/jobs/456-remote',jobTitle:'Analista',companyName:'Empresa',jobGeo:'Brazil',jobDescription:'<p>Descrição completa e requisitos.</p>',pubDate:'2026-10-18T12:00:00Z'},now.toISOString())!;
await rememberCatalog({provider:'Jobicy',fetchedAt:now.toISOString(),jobs:[remote]});
assert((await getPublicJobs()).some(entry=>entry.job.sourceName==='Jooble'),'Independent source registries preserve each other');
const later=new Date('2026-10-22T12:00:00Z');
const getRemote=async()=>(await getPublicJobs(undefined,later)).find(entry=>entry.job.id===remote.id)!;
assert.equal((await getRemote()).state,'unverified');
await saveSourceChecks({[remote.id]:{checkedAt:'2026-10-22T10:00:00Z',unavailable:false,sourceState:'active'}});
assert.equal((await getRemote()).state,'open','Official active status retains jobs after they leave the seven-day discovery feed');
await saveSourceChecks({[remote.id]:{checkedAt:'2026-10-22T10:00:00Z',unavailable:false,sourceState:'unknown'}});
assert.equal((await getRemote()).state,'unverified','Unknown is not assumed active or closed');
await saveSourceChecks({[remote.id]:{checkedAt:'2026-10-22T10:00:00Z',unavailable:true,sourceState:'closed'}});
assert.equal((await getRemote()).state,'closed');
assert.equal((await getPublicJobs({provider:'Jooble e Jobicy',fetchedAt:later.toISOString(),jobs:[{...remote,fetchedAt:later.toISOString()}]},later)).find(entry=>entry.job.id===remote.id)!.state,'closed','Discovery does not reopen a Jobicy listing with an explicit closed status');
await saveSourceChecks({[remote.id]:{checkedAt:'2026-10-22T11:00:00Z',unavailable:false,sourceState:'active'}});
assert.equal((await getRemote()).state,'open');
const mixed=await getPublicJobs({provider:'Jooble e Jobicy',fetchedAt:later.toISOString(),jobs:[{...first,fetchedAt:now.toISOString()},remote]},later);
assert.equal(mixed.find(entry=>entry.job.id===first.id)!.lastSeenAt,'2026-10-20T19:00:00Z','Fresh aggregate does not invent a new confirmation for stale source jobs');
const {empregandoCatalog,saveEmpregandoCatalog,getEmpregandoDetail}=await import('../server/jobs/empregando.js');
const imported=empregandoCatalog('<jobs><job><id>fixture-1</id><title>Analista financeiro</title><company>Empresa verificada</company><city>São Paulo</city><state>SP</state><url>https://empregandobrasil.com.br/vagas/analista-financeiro/</url><published>2026-10-19T10:00:00Z</published><description><![CDATA[<p>Descrição completa com requisitos.</p>]]></description></job></jobs>',now);
const index=await saveEmpregandoCatalog(imported);assert.equal(index.jobs[0].description,null);assert.equal(index.jobs[0].descriptionNeedsLoading,true);
assert.equal([...objects.keys()].filter(key=>key.startsWith('jobs/empregando-br/snapshots/')).length,16);
assert.equal((await getEmpregandoDetail(index.jobs[0])).description,imported.jobs[0].description,'Stored descriptions are retrieved from the matching snapshot shard');
await assert.rejects(getEmpregandoDetail({...index.jobs[0],applyUrl:'https://empregandobrasil.com.br/vagas/changed/'}),'A mismatched snapshot cannot return another listing');
const importedEntry=(await getPublicJobs(undefined,now)).find(entry=>entry.job.id===index.jobs[0].id)!;assert.equal(importedEntry.state,'open');
assert.equal((await getPublicJobs(undefined,new Date('2026-10-22T18:00:00Z'))).find(entry=>entry.job.id===index.jobs[0].id)!.state,'unverified','Feed omission never invents an expiry or an ongoing confirmation');
await assert.rejects(invoke('jobs-empregando-sync'),(error:any)=>error.status===403);
const {searchJobs}=await import('../server/jobs/search.js');
const clock=new Date('2026-11-01T12:00:00Z');
const timed={...normalizeJooble({title:'Analista de software',company:'Empresa sintética',snippet:'Descrição',link:'https://br.jooble.org/away/9998001'},clock.toISOString())!,validThrough:new Date(clock.getTime()+30).toISOString()};
await rememberCatalog({provider:'Jooble',fetchedAt:clock.toISOString(),jobs:[timed]});
const snapshot=await readPublicJobSnapshot(undefined,clock);
assert.equal(snapshot.find(entry=>entry.job.id===timed.id)!.state,'open');
assert.equal(snapshot,await readPublicJobSnapshot(undefined,new Date(clock.getTime()+1)),'Stable public reads reuse the projection');
assert(Object.isFrozen(snapshot)&&Object.isFrozen(snapshot.find(entry=>entry.job.id===timed.id)!.job));
assert.throws(()=>{snapshot.find(entry=>entry.job.id===timed.id)!.job.title='poison';});
for(const query of [{},{q:'ANALÍSTA'},{q:'software',pageSize:1},{ids:[timed.id]},{q:'not-present'},{mode:'Remoto'},{page:2,pageSize:1}])
  assert.deepEqual(searchJobs(snapshot,query),searchJobs([...snapshot],query),'Cached and mutable searches preserve filters, sorting, revision and pagination');
const beforeExpiry=searchJobs(snapshot).revision,expired=await readPublicJobSnapshot(undefined,new Date(clock.getTime()+30));
assert.notEqual(expired,snapshot);assert.equal(expired.find(entry=>entry.job.id===timed.id)!.state,'closed','Projection stops exactly at expiry, before the cache TTL');
assert.throws(()=>searchJobs(expired,{revision:beforeExpiry}),(error:any)=>error.status===409);
const future={...timed,id:'aaaaaaaa-0000-4000-8000-000000000000',validThrough:new Date(clock.getTime()+60000).toISOString(),fetchedAt:new Date(clock.getTime()+10).toISOString()};
await rememberCatalog({provider:'Jooble',fetchedAt:future.fetchedAt,jobs:[future]});
assert.equal((await readPublicJobSnapshot(undefined,clock)).find(entry=>entry.job.id===future.id)!.state,'unverified');
const confirmed=await readPublicJobSnapshot(undefined,new Date(clock.getTime()+10));
assert.equal(confirmed.find(entry=>entry.job.id===future.id)!.state,'open','Future confirmations cannot remain cached as unavailable');
const merged={provider:'Jooble',fetchedAt:future.fetchedAt,jobs:[future]};
await readPublicJobSnapshot(merged,new Date(clock.getTime()+10));
await savePublicationOverride({jobId:future.id,reviewerId:'verified-admin',reviewedAt:new Date(clock.getTime()+11).toISOString(),evidenceUrl:'https://empresa.example/vaga',closed:true,fields:{}});
assert.equal((await readPublicJobSnapshot(merged,new Date(clock.getTime()+11))).find(entry=>entry.job.id===future.id)!.state,'closed','A write invalidates public projections even when the merged catalog identity is unchanged');
const mutable=await getPublicJobs(undefined,new Date(clock.getTime()+11));mutable[0].job.title='caller-owned title';
assert(!(await readPublicJobSnapshot(undefined,new Date(clock.getTime()+11))).some(entry=>entry.job.title==='caller-owned title'));
const aging={...future,id:'bbbbbbbb-0000-4000-8000-000000000000',validThrough:undefined,fetchedAt:new Date(clock.getTime()-48*3600000+10).toISOString()};
await rememberCatalog({provider:'Jooble',fetchedAt:aging.fetchedAt,jobs:[aging]});
assert.equal((await readPublicJobSnapshot(undefined,clock)).find(entry=>entry.job.id===aging.id)!.state,'open');
assert.equal((await readPublicJobSnapshot(undefined,new Date(clock.getTime()+10))).find(entry=>entry.job.id===aging.id)!.state,'unverified','The 48-hour confirmation boundary invalidates the projection exactly');
assert.equal((await readPublicJobSnapshot(undefined,clock)).find(entry=>entry.job.id===aging.id)!.state,'open','A backwards clock does not reuse a future projection');
const editable={provider:'Jooble',fetchedAt:clock.toISOString(),jobs:[{...timed,tags:['original'],validThrough:undefined}]};
await readPublicJobSnapshot(editable,clock);
assert(!Object.isFrozen(editable.jobs[0].tags),'A read-only projection cannot freeze caller-owned catalog fields');
editable.jobs[0].title='Edited while the catalog identity is unchanged';
editable.jobs[0].tags.push('new tag');
const edited=await readPublicJobSnapshot(editable,new Date(clock.getTime()+1));
assert.equal(edited.find(entry=>entry.job.id===timed.id)!.job.title,editable.jobs[0].title,'Mutable catalogs cannot authorize projection reuse by identity');
assert.deepEqual(edited.find(entry=>entry.job.id===timed.id)!.job.tags,['original','new tag']);
const mutableNested=await getPublicJobs(undefined,clock),originalTags=[...mutableNested[0].job.tags];
mutableNested[0].job.tags.push('caller-owned nested edit');
assert.deepEqual((await getPublicJobs(undefined,clock))[0].job.tags,originalTags,'Mutable operational projections own nested fields as well');
const {freezeCatalog}=await import('../server/jobs/catalogJson.js');
const stableCatalog=freezeCatalog(structuredClone(editable));
assert.equal(await readPublicJobSnapshot(stableCatalog,clock),await readPublicJobSnapshot(stableCatalog,new Date(clock.getTime()+1)),'Owned, deeply frozen catalogs retain the projection optimization');
const aggregate=await (await import('../server/jobs/catalog.js')).getJobsCatalog();
assert(Object.isFrozen(aggregate)&&Object.isFrozen(aggregate.jobs)&&aggregate.jobs.every(job=>Object.isFrozen(job.tags)),'The public aggregate is deeply immutable before identity-based projection reuse');
console.log('PASS persistent jobs registry and actual HTTP handler: omissions, stale confirmation, newer source recovery, manual closure, 410/404/HEAD, sitemap exclusion and private cron. No live providers.');
