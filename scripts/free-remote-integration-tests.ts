import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
process.env.SUPABASE_URL='https://remote-controlled.supabase.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-token';
const objects=new Map<string,string>();const binaries=new Map<string,Uint8Array>();let failCatalog=false;
globalThis.fetch=(async(input,init={})=>{
  const url=new URL(String(input));assert.equal(url.hostname,'remote-controlled.supabase.invalid','No live requests in this suite');
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  if(url.pathname.startsWith('/storage/v1/object/info/pdf-renders/')){
    const key=decodeURIComponent(url.pathname.slice('/storage/v1/object/info/pdf-renders/'.length)),value=binaries.get(key)||objects.get(key);
    return value===undefined?json({statusCode:'404',message:'Object not found'},404):json({id:key,version:createHash('sha256').update(value).digest('hex')});
  }
  if(url.pathname.includes('/object/list/'))return json([]);
  if(init.method==='DELETE'){const body=JSON.parse(await new Response(init.body).text());for(const name of body.prefixes)objects.delete(name);return json([]);}
  const prefix='/storage/v1/object/pdf-renders/';assert(url.pathname.startsWith(prefix));const key=decodeURIComponent(url.pathname.slice(prefix.length));
  if(init.method==='POST'){
    if(failCatalog&&key.endsWith('/catalog-v1.json.gz'))return json({statusCode:'500',message:'controlled failure'},500);
    if(objects.has(key)&&new Headers(init.headers).get('x-upsert')==='false')return json({statusCode:'409',message:'The resource already exists'},400);
    if(key.endsWith('.gz'))binaries.set(key,new Uint8Array(await new Response(init.body).arrayBuffer()));else objects.set(key,await new Response(init.body).text());return json({Key:key});
  }
  if(binaries.has(key))return new Response(Buffer.from(binaries.get(key)!));
  return objects.has(key)?new Response(objects.get(key),{headers:{'Content-Type':'application/json'}}):json({statusCode:'404',message:'Object not found'},404);
}) as typeof fetch;
const {normalizeFreeRemote,invalidateRejectedSourceJobs,himalayasBrazil,remotiveBrazil,storeFreeRemotePage,getFreeRemoteDetail,mergeFreeRemote,saveFreeRemoteCatalog,getFreeRemoteCatalog,clearFreeRemoteCache,syncFreeRemoteBatch,freshProgress,retryTime}=await import('../server/jobs/freeRemote.js');
const {jobPosting,indexingIssues}=await import('../server/jobs/publication.js');
const {parseJobReview}=await import('../server/jobs/review.js');
const {reconcileIndexing}=await import('../server/jobs/googleIndexing.js');
const {getPublicJobs,hydratePublicJob}=await import('../server/jobs/registry.js');
const now=new Date(),stamp=now.toISOString();
const raw={title:'Analista de dados',companyName:'Empresa',companySlug:'empresa',guid:'https://himalayas.app/companies/empresa/jobs/analista',applicationLink:'https://himalayas.app/companies/empresa/jobs/analista?utm_source=api',locationRestrictions:['Brazil'],timezoneRestrictions:[-3],categories:['Analytics'],employmentType:'Full Time',minSalary:100,maxSalary:200,currency:'USD',salaryPeriod:'hourly',description:'<p>Descrição completa e requisitos.</p><script>discard</script>',pubDate:Math.floor(now.getTime()/1000)-3600,expiryDate:Math.floor(now.getTime()/1000)+86400};
const job=normalizeFreeRemote(raw,'Himalayas',stamp)!;assert(job);assert.equal(job.applyUrl,raw.applicationLink);assert.equal(job.description,'Descrição completa e requisitos.');assert.equal(job.salary,'USD 100 – 200 / hora');assert.equal(job.employmentType,'FULL_TIME');assert.equal(job.publicationDateIsOriginal,false);assert(job.tags.includes('UTC-3'));assert.deepEqual(job.applicantCountries,['BR']);
assert.equal(normalizeFreeRemote({...raw,title:'Título alterado'},'Himalayas',stamp)!.id,job.id);
assert.equal(normalizeFreeRemote({...raw,companyName:'<Vem pra Ponta>'},'Himalayas',stamp)!.company,'<Vem pra Ponta>');
assert(normalizeFreeRemote({...raw,guid:raw.guid.replace('/empresa/','/empresa_tech/'),applicationLink:raw.applicationLink.replace('/empresa/','/empresa_tech/')},'Himalayas',stamp));
assert(himalayasBrazil({...raw,locationRestrictions:[]}));
assert.equal(invalidateRejectedSourceJobs([job],[{...raw,locationRestrictions:['United States']}],'Himalayas',[])[0].status,'draft','New contradictory evidence immediately removes a previously accepted job from the available selection');
for(const description of ['<p>Location: Remote / EU</p>','<p>US-only remote role</p>','<p>You must be based in Canada.</p>','<p>Candidates must have authorization to work in the United States.</p>'])assert.equal(normalizeFreeRemote({...raw,description},'Himalayas',stamp),null,'Description restrictions take priority over global metadata');
assert(normalizeFreeRemote({...raw,description:'<p>We are headquartered in the United States. Candidates may work worldwide.</p>'},'Himalayas',stamp));
assert(normalizeFreeRemote({...raw,description:'<p>Location: This is a remote position available in EMEA and the Americas.</p>'},'Himalayas',stamp));
assert.equal(normalizeFreeRemote({...raw,description:'<p>We are not actively hiring and accept general interest applications.</p>'},'Himalayas',stamp),null);
for(const patch of [{locationRestrictions:['United States']},{timezoneRestrictions:[1,2]},{timezoneRestrictions:[]},{timezoneRestrictions:undefined},{applicationLink:'https://evil.example/track'},{applicationLink:raw.applicationLink+'&secret=bad'},{guid:raw.guid+'?query=bad'},{expiryDate:raw.pubDate},{pubDate:raw.expiryDate},{description:'<script>only script</script>'}])assert.equal(normalizeFreeRemote({...raw,...patch},'Himalayas',stamp),null,JSON.stringify(patch));
assert(remotiveBrazil('Worldwide'));assert(remotiveBrazil('LATAM'));assert(!remotiveBrazil('US only'));assert(!remotiveBrazil('North America'));assert(!remotiveBrazil('Worldwide except Brazil'));
const remotive={id:123,url:'https://remotive.com/remote-jobs/data/analista-123',title:'Analista',company_name:'Empresa',description:'<p>Descrição remota completa.</p>',candidate_required_location:'Worldwide',publication_date:new Date(now.getTime()-3600000).toISOString(),job_type:'contract'};
assert(normalizeFreeRemote(remotive,'Remotive',stamp));assert.equal(normalizeFreeRemote({...remotive,url:remotive.url+'4'},'Remotive',stamp),null);
const eligibleOtherwise={...job,publicationDateIsOriginal:true};assert.equal(indexingIssues(eligibleOtherwise,'open').length,1);assert.equal(jobPosting(eligibleOtherwise,'open'),null);
assert.throws(()=>parseJobReview({action:'publish',sourceConfirmed:true,permissionConfirmed:true,evidenceUrl:job.sourceUrl,description:job.description,publishedAt:job.publishedAt},job,'admin'),/não autoriza/);
const entry={job:eligibleOtherwise,state:'open' as const,firstSeenAt:stamp,lastSeenAt:stamp};assert.equal(Object.keys(reconcileIndexing({version:1,published:{},pending:{}},[entry]).pending).length,0,'Restricted sources cannot enter the Google queue even with otherwise perfect data');
const summaries=await storeFreeRemotePage([raw,{...raw,locationRestrictions:['Germany']}],'Himalayas',stamp);assert.equal(summaries.length,1);assert.equal(summaries[0].description,null);assert.equal((await getFreeRemoteDetail(summaries[0])).description,job.description);
await assert.rejects(getFreeRemoteDetail({...summaries[0],applyUrl:raw.guid}));
await saveFreeRemoteCatalog(summaries);clearFreeRemoteCache();assert.deepEqual((await getFreeRemoteCatalog()).jobs,summaries,'Compressed index survives a cold read');const persisted=(await getPublicJobs(undefined,now)).find(entry=>entry.job.id===job.id)!;assert(persisted);assert.equal((await hydratePublicJob(persisted)).job.description,job.description);
const older={...job,id:'00000000-0000-5000-a000-000000000001',fetchedAt:new Date(now.getTime()-86400000).toISOString()};assert.equal(mergeFreeRemote([older],[job],now).find(item=>item.id===older.id)!.fetchedAt,older.fetchedAt);
const path='jobs/free-remote/progress-v1.json',lock='jobs/free-remote/worker.json';
const progress={...freshProgress(),remotiveAt:stamp};objects.set(path,JSON.stringify(progress));let calls=0;
const request=(async(input,init)=>{calls++;assert.equal(init?.redirect,'error');assert(JSON.parse(objects.get(path)!).requestsToday>=calls,'Reserve before external request');const url=new URL(String(input));assert.equal(url.hostname,'himalayas.app');assert.equal(url.searchParams.get('country'),'BR');return new Response(JSON.stringify({jobs:url.searchParams.get('page')==='1'?[raw]:[],totalCount:99999}));}) as typeof fetch;
const first=await syncFreeRemoteBatch(request);assert('processed' in first);assert.equal(first.processed,2);assert.equal(calls,2);assert(first.progress.completedAt,'An empty page ends the walk, not totalCount');assert.equal(first.progress.nextPage,3);assert(!objects.has(lock));
calls=0;await syncFreeRemoteBatch(request);assert.equal(calls,0,'Completed daily cycle never refetches on user searches or repeated cron invocations');
objects.set(path,JSON.stringify({...progress,nextPage:17}));
const limited=await syncFreeRemoteBatch((async()=>{calls++;return new Response('{}',{status:429,headers:{'Retry-After':'3600'}});}) as typeof fetch);assert(limited.progress);assert.equal(limited.progress.nextPage,17);assert(Date.parse(limited.progress.retryUntil!)>Date.now()+3500000);assert.equal(limited.known,1);
calls=0;await syncFreeRemoteBatch(request);assert.equal(calls,0,'Backoff persists across invocations');
objects.set(path,JSON.stringify({...progress,requestsToday:500}));await syncFreeRemoteBatch(request);assert.equal(calls,0,'Persistent daily budget caps external requests');
objects.set(lock,'{}');const busy=await syncFreeRemoteBatch(request);assert('skipped' in busy);assert.equal(calls,0);objects.delete(lock);
objects.set(path,JSON.stringify({...progress,nextPage:7}));failCatalog=true;
await assert.rejects(syncFreeRemoteBatch((async()=>new Response(JSON.stringify({jobs:[]}))) as typeof fetch));failCatalog=false;
assert.equal(JSON.parse(objects.get(path)!).nextPage,7,'Failed index publication cannot advance the cursor');assert(!objects.has(lock));
assert(Date.parse(retryTime('120'))>=Date.now()+119000);assert(Date.parse(retryTime('invalid'))>Date.now());
console.log('PASS free sources: Brazil and timezone restrictions, expiry, exact attributed application URL, safe text, salary period, hard Google policy, durable detail snapshots, retention, resumable pagination, budget reservation, 429 backoff, worker exclusion and failed-commit recovery. No live providers.');
