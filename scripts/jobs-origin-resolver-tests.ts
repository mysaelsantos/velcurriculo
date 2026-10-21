import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://origins-controlled.supabase.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='controlled';
const objects=new Map<string,string>();let sourceCalls=0,blocked=true;
globalThis.fetch=(async(input:any,init:any={})=>{const url=new URL(String(input));const json=(value:any,status=200)=>new Response(JSON.stringify(value),{status});
 if(url.hostname==='br.jooble.org'){sourceCalls++;assert.equal(init.redirect,'manual');return blocked?new Response('',{status:403}):new Response('',{status:302,headers:{location:'https://jobs.lever.co/controlled/12345678-1234-1234-1234-123456789abc'}});}
 assert.equal(url.hostname,'origins-controlled.supabase.invalid');if(init.method==='DELETE'){const body=JSON.parse(await new Response(init.body).text());for(const name of body.prefixes)objects.delete(name);return json([]);}
 const path=decodeURIComponent(url.pathname.slice('/storage/v1/object/pdf-renders/'.length));if(init.method==='POST'){if(objects.has(path)&&new Headers(init.headers).get('x-upsert')==='false')return json({message:'already exists',statusCode:'409'},400);objects.set(path,await new Response(init.body).text());return json({});}return objects.has(path)?new Response(objects.get(path)):json({message:'not found',statusCode:'404'},404);
}) as typeof fetch;
const {supportedOriginalUrl,resolveOriginLink,synchronizeOrigins,originResolutionReport}=await import('../server/jobs/originResolver.js');
const {normalizeJooble}=await import('../server/jobs/jooble.js');
for(const url of ['http://jobs.lever.co/x/id','https://127.0.0.1/job/ABC123','https://jobs.lever.co.attacker.test/x/id','https://jobs.lever.co@127.0.0.1/x','https://x.jobs.recrut.ai:8443/job/ABC123','https://x.jobs.recrut.ai/job/ABC123?redirect=http://localhost'])assert.equal(supportedOriginalUrl(url),null);
assert.equal(supportedOriginalUrl('https://boards.greenhouse.io/x/jobs/123?utm_source=jooble'),'https://job-boards.greenhouse.io/x/jobs/123');
assert.equal(supportedOriginalUrl('https://gnxgroup.pandape.infojobs.com.br/Detail/3696328?utm_source=jooble'),'https://gnxgroup.pandape.infojobs.com.br/Detail/3696328');assert.equal(supportedOriginalUrl('https://gnxgroup.pandape.infojobs.com.br/Detail/3696328?redirect=https://evil.test'),null);assert.equal(supportedOriginalUrl('https://gnxgroup.pandape.infojobs.com.br.attacker.test/Detail/3696328'),null);
await assert.rejects(resolveOriginLink('https://127.0.0.1/private'));assert.equal(sourceCalls,0);
const at=new Date().toISOString(),job=normalizeJooble({title:'Role',company:'Company',location:'Nova Serrana, MG',snippet:'Summary only',link:'https://br.jooble.org/away/123'},at)!;
const entry={job,state:'open' as const,firstSeenAt:at,lastSeenAt:at};
await synchronizeOrigins([entry]);assert.equal(sourceCalls,1);await synchronizeOrigins([entry]);assert.equal(sourceCalls,1,'Provider-wide pause prevents repeated access attempts');assert.equal((await originResolutionReport([entry])).reasons['access-blocked'],1);
objects.delete('jobs/publications/origin-resolver-v1.json');blocked=false;const original={...entry,job:{...job,id:'11111111-1111-5111-a111-111111111111',sourceName:'Lever',sourceUrl:'https://jobs.lever.co/controlled/12345678-1234-1234-1234-123456789abc',descriptionIsSnippet:false}};
await synchronizeOrigins([entry,original]);const report=await originResolutionReport([entry,original]);assert.equal(report.reasons.resolved,1);assert.equal(report.discoveries[0].originalJobId,original.job.id);assert.equal(sourceCalls,2,'Never fetch redirect destinations');assert.equal(job.descriptionIsSnippet,true,'No approximate metadata rewriting');
console.log('PASS origins: exact URL joins, no arbitrary target fetching, provider-wide access backoff, private ledger and truthful unresolved results. No live services.');
