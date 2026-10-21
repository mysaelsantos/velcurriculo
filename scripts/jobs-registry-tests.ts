import assert from 'node:assert/strict';
import type {JobsCatalog} from '../server/jobs/jooble.js';
process.env.SUPABASE_URL='https://jobs-controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const objects=new Map<string,string>();
let sourceRequests=0,allowSourceRequests=false,registryReads=0,feedRequests=0;
globalThis.fetch=(async(input:unknown,init:RequestInit={})=>{
  const url=new URL(String(input));
  if(url.hostname==='br.jooble.org'&&allowSourceRequests){assert.equal(init.method,'HEAD');sourceRequests++;return new Response(null,{status:403});}
  if(url.hostname==='jobicy.com'){feedRequests++;assert.equal(url.pathname,'/api/jobs');return new Response(JSON.stringify({jobs:[],nextCursor:null,hasMore:false,success:true}));}
  if(url.hostname==='weworkremotely.com'){feedRequests++;return new Response('<rss><channel></channel></rss>');}
  if(url.hostname==='empregandobrasil.com.br'){feedRequests++;return new Response('<jobs></jobs>');}
  assert.equal(url.hostname,'jobs-controlled.supabase.invalid','No live providers in registry tests');
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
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
const {rememberCatalog,getPublicJobs,saveSourceChecks,savePublicationOverride,clearPublicationCache}=await import('../server/jobs/registry.js');
const {handleJobRoutes}=await import('../server/jobs/http.js');
const now=new Date('2026-10-19T18:00:00Z');
const first=normalizeJooble({title:'Analista',company:'Empresa',snippet:'Resumo',link:'https://br.jooble.org/away/123'},now.toISOString())!;
const catalog:JobsCatalog={version:1,provider:'Jooble',fetchedAt:now.toISOString(),jobs:[first]};
await rememberCatalog(catalog);assert.equal((await getPublicJobs(undefined,now)).length,1);
clearPublicationCache();const readsBefore=registryReads;const concurrent=await Promise.all(Array.from({length:20},()=>getPublicJobs(undefined,now)));assert(concurrent.every(rows=>rows.length===1));assert.equal(registryReads-readsBefore,1,'Concurrent crawler requests must share the same registry read');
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
console.log('PASS persistent jobs registry and actual HTTP handler: omissions, stale confirmation, newer source recovery, manual closure, 410/404/HEAD, sitemap exclusion and private cron. No live providers.');
