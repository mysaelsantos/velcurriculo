import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
process.env.SUPABASE_URL='https://queue-controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-token';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'controlled@project.iam.gserviceaccount.com',private_key:privateKey.export({format:'pem',type:'pkcs8'})});
const objects=new Map<string,string>(),path='jobs/publications/google-indexing-v1.json',lock='jobs/publications/google-indexing-worker.json';
let sent=0,active=0,peak=0,fail=false,block:Promise<void>|undefined,release:(()=>void)|undefined;
globalThis.fetch=(async(input,init={})=>{
  const url=new URL(String(input)),json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  if(url.hostname==='oauth2.googleapis.com')return json({access_token:'controlled',expires_in:3600});
  if(url.hostname==='indexing.googleapis.com'){
    sent++;active++;peak=Math.max(peak,active);if(block)await block;
    await new Promise(resolve=>setTimeout(resolve,1));active--;
    return json({},fail?429:200);
  }
  assert.equal(url.hostname,'queue-controlled.supabase.invalid','Never call live services');
  if(init.method==='DELETE'){const body=JSON.parse(await new Response(init.body).text());for(const name of body.prefixes)objects.delete(name);return json([]);}
  const key=decodeURIComponent(url.pathname.slice('/storage/v1/object/pdf-renders/'.length));
  if(init.method==='POST'){
    if(objects.has(key)&&new Headers(init.headers).get('x-upsert')==='false')return json({statusCode:'409',message:'The resource already exists'},400);
    objects.set(key,await new Response(init.body).text());return json({Key:key});
  }
  return objects.has(key)?new Response(objects.get(key),{headers:{'Content-Type':'application/json'}}):json({statusCode:'404',message:'Object not found'},404);
}) as typeof fetch;
const {processIndexingQueue,googleQuotaDay,reconcileIndexing}=await import('../server/jobs/googleIndexing.js');
const {normalizeJobicy}=await import('../server/jobs/jobicy.js');
const entries=Array.from({length:205},(_,index)=>{
  const job=normalizeJobicy({id:index+1,url:`https://jobicy.com/jobs/${index+1}-role`,jobTitle:'Role '+index,companyName:'Company',jobGeo:'Brazil',jobDescription:'<p>Full job and requirements</p>',pubDate:'2026-10-18T00:00:00Z'},new Date().toISOString())!;
  return {job,state:'open' as const,lastSeenAt:new Date().toISOString(),firstSeenAt:new Date().toISOString()};
});
assert.equal(googleQuotaDay(new Date('2026-10-20T02:00:00Z')),'2026-10-19');
assert.equal(googleQuotaDay(new Date('2026-10-20T08:00:00Z')),'2026-10-20');
const first=await processIndexingQueue(entries,200);assert.equal(first.notified,200);assert.equal(first.pending,5);assert.equal(sent,200);assert.equal(peak,4);assert(!objects.has(lock));
const capped=await processIndexingQueue(entries,200);assert.equal(capped.notified,0);assert.equal(sent,200,'Repeated invocations respect persistent daily quota');
let state=JSON.parse(objects.get(path)!);state.daily={date:'2026-10-01',attempted:200};objects.set(path,JSON.stringify(state));
const second=await processIndexingQueue(entries,200);assert.equal(second.notified,5);assert.equal(second.pending,0);assert.equal(sent,205);
assert.equal((await processIndexingQueue(entries)).notified,0,'Unchanged pages are not resent');
const changed=entries.map(entry=>({...entry,job:{...entry.job,title:entry.job.title+' updated'}}));
block=new Promise(resolve=>{release=resolve;});const running=processIndexingQueue(changed,4);
while(!active)await new Promise(resolve=>setTimeout(resolve,1));
const concurrent=await processIndexingQueue(changed,4);assert('skipped' in concurrent);assert.equal(concurrent.skipped,'worker-busy');
release!();await running;block=undefined;assert(!objects.has(lock));
state=JSON.parse(objects.get(path)!);state.daily.attempted=199;objects.set(path,JSON.stringify(state));fail=true;
const failed=await processIndexingQueue(changed,200);assert.equal(failed.failed,1);assert.equal(JSON.parse(objects.get(path)!).daily.attempted,200,'Failed requests consume budget conservatively');
const oldEntry=entries[0],oldQueued=reconcileIndexing({version:1,published:{},pending:{}},[oldEntry]);
const oldTask=Object.values(oldQueued.pending)[0];
const renamed=reconcileIndexing({version:1,published:{[oldEntry.job.id]:{url:oldTask.url,revision:oldTask.revision}},pending:{}},[changed[0]]);
assert.equal(Object.values(renamed.pending).filter(task=>task.type==='URL_DELETED').length,1,'A changed canonical slug removes the old URL');
assert.equal(Object.values(renamed.pending).filter(task=>task.type==='URL_UPDATED').length,1);
console.log('PASS Google queue: 200 daily persistent cap, Pacific reset, 4 parallel sends, worker exclusion, deduplication, failed-request reservations and changed canonical removals. No live services.');
