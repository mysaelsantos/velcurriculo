import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://lease-controlled.supabase.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='controlled';
const objects=new Map<string,string>();
globalThis.fetch=(async(input,init={})=>{
  const url=new URL(String(input));assert.equal(url.hostname,'lease-controlled.supabase.invalid');
  const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  if(init.method==='DELETE'){const body=JSON.parse(await new Response(init.body).text());for(const key of body.prefixes)objects.delete(key);return json([]);}
  const key=decodeURIComponent(url.pathname.slice('/storage/v1/object/pdf-renders/'.length));
  if(init.method==='POST'){const body=await new Response(init.body).text();if(objects.has(key)&&new Headers(init.headers).get('x-upsert')==='false')return json({statusCode:'409',message:'The resource already exists'},400);objects.set(key,body);return json({Key:key});}
  return objects.has(key)?new Response(objects.get(key),{headers:{'Content-Type':'application/json'}}):json({statusCode:'404',message:'Object not found'},404);
}) as typeof fetch;
const {acquireJobsWorker}=await import('../server/jobs/workerLease.js');
const path='jobs/publications/test-worker.json',now=Date.now();
const active=await acquireJobsWorker(path,now);assert(active);assert.equal(await acquireJobsWorker(path,now),null);await active.release();assert(!objects.has(path));
objects.set(path,JSON.stringify({startedAt:new Date(now-700000).toISOString(),runId:'abandoned'}));
const attempts=await Promise.all([acquireJobsWorker(path,now),acquireJobsWorker(path,now)]);assert.equal(attempts.filter(Boolean).length,1,'Concurrent recovery permits only one new worker');
const winner=attempts.find(Boolean)!;assert.equal(JSON.parse(objects.get(path)!).runId,winner.runId);assert.equal([...objects.keys()].filter(key=>key.includes('.recovery-')).length,1);
objects.set(path,JSON.stringify({startedAt:new Date(now).toISOString(),runId:'different-worker'}));await winner.release();assert(objects.has(path),'An old worker cannot release a newer lease');
await assert.rejects(acquireJobsWorker('../private'));
console.log('PASS worker leases: mutual exclusion, abandoned worker recovery, one winner under concurrent recovery, owner-only release and bounded paths. No live storage.');
