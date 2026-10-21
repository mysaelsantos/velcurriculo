import type {PublicJob} from './registry.js';
import {readJobsObject,writeJobsObject} from './registry.js';
import {acquireJobsWorker} from './workerLease.js';
import {joobleApplyUrl} from './jooble.js';
import {priorityJob} from './priorityLocations.js';
import {jobUrl} from './publication.js';
const PATH='jobs/publications/origin-resolver-v1.json',LOCK='jobs/publications/origin-resolver-worker.json';
export type OriginFinding={checkedAt:string;sourceLink:string;status:'resolved'|'access-blocked'|'unresolved'|'employer-not-integrated';originalUrl?:string;originalJobId?:string;retryAt:string};
export type OriginResolverState={version:1;findings:Record<string,OriginFinding>;sourceRetryAt?:string;lastRun?:{at:string;attempted:number;resolved:number;blocked:number}};
/** Only exact public ATS detail URLs can become origin evidence. Arbitrary
 * redirect hosts, IPs, credentials, ports and URL-wrapped redirectors are refused. */
export function supportedOriginalUrl(value:string){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||[...u.searchParams.keys()].some(k=>!/^utm_(source|medium|campaign|content|term)$/.test(k)))return null;
 const valid=(['boards.greenhouse.io','job-boards.greenhouse.io'].includes(u.hostname)&&/^\/[a-z0-9_-]+\/jobs\/\d+\/?$/.test(u.pathname))
 ||u.hostname==='jobs.lever.co'&&/^\/[a-z0-9_-]+\/[a-f0-9-]{36}\/?$/.test(u.pathname)
 ||/^[a-z0-9][a-z0-9-]*\.vagas\.solides\.com\.br$/.test(u.hostname)&&/^\/vaga\/\d+\/?$/.test(u.pathname)
 ||/^[a-z0-9][a-z0-9-]*\.jobs\.recrut\.ai$/.test(u.hostname)&&/^\/job\/[A-Za-z0-9_]{6}\/?$/.test(u.pathname)
 ||/^[a-z0-9][a-z0-9-]*\.pandape\.infojobs\.com\.br$/.test(u.hostname)&&/^\/Detail\/[1-9]\d{0,9}\/?$/.test(u.pathname);
 if(!valid)return null;u.search='';u.pathname=u.pathname.replace(/\/$/,'');if(u.hostname==='boards.greenhouse.io')u.hostname='job-boards.greenhouse.io';return u.href;
 }catch{return null;}
}
export async function resolveOriginLink(link:string,request:typeof fetch=fetch,now=Date.now()):Promise<Omit<OriginFinding,'checkedAt'|'sourceLink'>>{
 const input=joobleApplyUrl(link);if(!input)throw Error('origin-source-url');
 const later=(hours:number)=>new Date(now+hours*3600_000).toISOString();
 try{
  // Read only the provider's public redirect. Never fetch an arbitrary target.
  const response=await request(input,{redirect:'manual',signal:AbortSignal.timeout(4000)});
  await response.body?.cancel();
  if([401,403,429].includes(response.status)){
   const header=response.headers.get('retry-after')||'',seconds=Number(header),retry=header&&Number.isFinite(seconds)?now+seconds*1000:Date.parse(header);
   return {status:'access-blocked',retryAt:new Date(Math.max(now+3600_000,Number.isFinite(retry)?retry:now+24*3600_000)).toISOString()};
  }
  const location=response.status>=300&&response.status<400?response.headers.get('location'):null;
  const originalUrl=location?supportedOriginalUrl(new URL(location,input).href):null;
  return originalUrl?{status:'employer-not-integrated',originalUrl,retryAt:later(24)}:{status:'unresolved',retryAt:later(24)};
 }catch{return {status:'unresolved',retryAt:later(1)};}
}
export function originResolverSummary(state:OriginResolverState|null,entries:PublicJob[],now=Date.now()){
 const eligible=entries.filter(e=>e.state==='open'&&e.job.sourceName==='Jooble'&&e.job.descriptionIsSnippet),reasons:Record<string,number>={};
 for(const e of eligible){const finding=state?.findings[e.job.id],valid=!!finding&&finding.sourceLink===e.job.applyUrl,status=valid?finding!.status:state?.sourceRetryAt&&Date.parse(state.sourceRetryAt)>now?'source-access-paused':'awaiting-resolution';reasons[status]=(reasons[status]||0)+1;}
 return {candidates:eligible.length,reasons,sourceRetryAt:state?.sourceRetryAt||null,lastRun:state?.lastRun||null};
}
/** Persist one compact ledger, bounded work and provider-wide backoff. Exact
 * original URLs join direct employer imports; approximate titles never do. */
export async function synchronizeOrigins(entries:PublicJob[],deadline=Date.now()+10_000,request:typeof fetch=fetch){
 const lease=await acquireJobsWorker(LOCK);if(!lease)return {skipped:true,reason:'worker-active'};
 try{
  const now=Date.now(),at=new Date(now).toISOString(),state=await readJobsObject<OriginResolverState>(PATH)||{version:1 as const,findings:{}};
  const originals=new Map(entries.filter(e=>e.state==='open'&&e.job.sourceName!=='Jooble').flatMap(e=>{const url=supportedOriginalUrl(e.job.sourceUrl||e.job.applyUrl||'');return url?[[url,e] as const]:[];}));
  const active=new Set(entries.filter(e=>e.state==='open').map(e=>e.job.id));for(const id of Object.keys(state.findings))if(!active.has(id))delete state.findings[id];
  for(const finding of Object.values(state.findings))if(finding.originalUrl){const exact=originals.get(finding.originalUrl);if(exact){finding.status='resolved';finding.originalJobId=exact.job.id;}else if(finding.status==='resolved'){finding.status='employer-not-integrated';delete finding.originalJobId;}}
  const pending=entries.filter(e=>e.state==='open'&&e.job.sourceName==='Jooble'&&e.job.descriptionIsSnippet&&joobleApplyUrl(e.job.applyUrl)&&(!state.findings[e.job.id]||state.findings[e.job.id].sourceLink!==e.job.applyUrl||Date.parse(state.findings[e.job.id].retryAt)<=now)).sort((a,b)=>Number(priorityJob(b.job))-Number(priorityJob(a.job))||Date.parse(state.findings[a.job.id]?.checkedAt||'1970-01-01')-Date.parse(state.findings[b.job.id]?.checkedAt||'1970-01-01'));
  let attempted=0,resolved=0,blocked=0;
  if(!state.sourceRetryAt||Date.parse(state.sourceRetryAt)<=now)for(const e of pending.slice(0,8)){
   if(Date.now()+5000>deadline)break;
   const result=await resolveOriginLink(e.job.applyUrl!,request);attempted++;const exact=result.originalUrl?originals.get(result.originalUrl):undefined;
   state.findings[e.job.id]={checkedAt:at,sourceLink:e.job.applyUrl!,...result,...(exact?{status:'resolved',originalJobId:exact.job.id}:{})};if(exact)resolved++;
   if(result.status==='access-blocked'){blocked++;state.sourceRetryAt=result.retryAt;break;}
  }
  state.lastRun={at,attempted,resolved,blocked};
  // At most 2,000 compact records; no per-job storage reads on public requests.
  state.findings=Object.fromEntries(Object.entries(state.findings).sort((a,b)=>b[1].checkedAt.localeCompare(a[1].checkedAt)).slice(0,2000));
  await writeJobsObject(PATH,state);return originResolverSummary(state,entries);
 }finally{await lease.release();}
}
export async function originResolutionReport(entries:PublicJob[]){
 const state=await readJobsObject<OriginResolverState>(PATH);return {...originResolverSummary(state,entries),discoveries:Object.entries(state?.findings||{}).filter(([,f])=>!!f.originalUrl).map(([id,f])=>{const original=entries.find(e=>e.job.id===f.originalJobId);return {jobId:id,...f,...(original?{publicUrl:jobUrl(original.job)}:{})};})};
}
